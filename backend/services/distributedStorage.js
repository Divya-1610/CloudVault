import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { StorageNodeModel } from "../models/StorageNodeModel.js";
import { FileModel } from "../models/FileModel.js";
import { recordAuditLog } from "./auditLogger.js";
import cloudinary from "../config/cloudinary.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STORAGE_ROOT = path.resolve(__dirname, "../storage_nodes");

const DEFAULT_NODES = [
  {
    nodeId: "node-1",
    name: "Node 1",
    region: "us-east-1 (Primary)",
    status: "online",
    capacityBytes: 250 * 1024 * 1024,
  },
  {
    nodeId: "node-2",
    name: "Node 2",
    region: "eu-central-1 (Mirror)",
    status: "online",
    capacityBytes: 250 * 1024 * 1024,
  },
  {
    nodeId: "node-3",
    name: "Node 3",
    region: "ap-south-1 (Standby)",
    status: "offline",
    capacityBytes: 250 * 1024 * 1024,
  },
  {
    nodeId: "node-4",
    name: "Node 4",
    region: "us-west-2 (Replica)",
    status: "online",
    capacityBytes: 250 * 1024 * 1024,
  },
];

function getMasterKey() {
  const secret =
    process.env.ENCRYPTION_KEY ||
    process.env.JWT_SECRET ||
    "digivault_distributed_master_key_v1";
  return crypto.createHash("sha256").update(secret).digest();
}

function sha256Hex(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function encryptAes256Gcm(buffer, keyBuffer) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", keyBuffer, iv);
  const encrypted = Buffer.concat([cipher.update(buffer), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    encrypted,
    iv: iv.toString("hex"),
    authTag: authTag.toString("hex"),
  };
}

function decryptAes256Gcm(encryptedBuffer, keyBuffer, ivHex, authTagHex) {
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    keyBuffer,
    Buffer.from(ivHex, "hex")
  );
  decipher.setAuthTag(Buffer.from(authTagHex, "hex"));
  return Buffer.concat([decipher.update(encryptedBuffer), decipher.final()]);
}

function computeChunkSize(totalBytes) {
  if (totalBytes <= 0) return 1024;
  if (totalBytes <= 256 * 1024) {
    // Split smaller files into up to 4 chunks for multi-node distribution
    return Math.max(512, Math.ceil(totalBytes / 4));
  }
  const standard = 64 * 1024; // 64 KB
  if (totalBytes / standard > 128) {
    return Math.ceil(totalBytes / 128);
  }
  return standard;
}

function getChunkFilePath(nodeId, chunkId) {
  return path.join(STORAGE_ROOT, nodeId, `${chunkId}.enc`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Ensures storage node directories exist, seeds initial cluster nodes if needed,
 * and recalculates per-node storage metrics from persisted distributed file chunks.
 */
export async function initializeStorageCluster() {
  await fs.mkdir(STORAGE_ROOT, { recursive: true });

  for (const nodeDef of DEFAULT_NODES) {
    const nodeDir = path.join(STORAGE_ROOT, nodeDef.nodeId);
    await fs.mkdir(nodeDir, { recursive: true });

    const existing = await StorageNodeModel.findOne({ nodeId: nodeDef.nodeId });
    if (!existing) {
      await StorageNodeModel.create({
        ...nodeDef,
        storagePath: `storage_nodes/${nodeDef.nodeId}`,
        lastHeartbeat: new Date(),
      });
    }
  }

  await reconcileNodeUsageStats();
}

/**
 * Recomputes usedBytes and chunkCount on every StorageNode from FileModel chunk replicas.
 */
export async function reconcileNodeUsageStats() {
  const nodes = await StorageNodeModel.find();
  const usageMap = new Map();
  for (const node of nodes) {
    usageMap.set(node.nodeId, { usedBytes: 0, chunkCount: 0 });
  }

  const distributedFiles = await FileModel.find(
    { storageMode: "distributed" },
    { chunks: 1 }
  ).lean();

  for (const file of distributedFiles) {
    for (const chunk of file.chunks || []) {
      for (const replica of chunk.replicas || []) {
        const entry = usageMap.get(replica.nodeId);
        if (entry) {
          entry.usedBytes += chunk.encryptedSize || 0;
          entry.chunkCount += 1;
        }
      }
    }
  }

  await Promise.all(
    nodes.map((node) => {
      const stats = usageMap.get(node.nodeId) || { usedBytes: 0, chunkCount: 0 };
      node.usedBytes = stats.usedBytes;
      node.chunkCount = stats.chunkCount;
      if (node.status === "online") {
        node.lastHeartbeat = new Date();
      }
      return node.save();
    })
  );
}

/**
 * Runs the 4-stage distributed upload pipeline:
 * 1. Chunking -> 2. AES-256-GCM Encrypting -> 3. SHA-256 Hashing -> 4. Distributing to Online Nodes.
 */
export async function processAndDistributeUpload({
  buffer,
  originalname,
  mimetype,
  userId,
  userEmail = "user",
  onProgress = () => {},
  existingFileDoc = null,
}) {
  const onlineNodes = await StorageNodeModel.find({ status: "online" }).sort({
    nodeId: 1,
  });

  if (onlineNodes.length === 0) {
    throw new Error(
      "All distributed storage nodes are currently offline. Bring at least one node online to upload."
    );
  }

  const fileIdPrefix = crypto.randomBytes(6).toString("hex");
  const totalSize = buffer.length;
  const chunkSize = computeChunkSize(totalSize);

  // --- STEP 1: CHUNKING ---
  onProgress({
    step: 1,
    stage: "chunking",
    status: "in_progress",
    progress: 20,
    detail: `Splitting ${originalname} (${totalSize} bytes) into fragments...`,
  });

  const rawChunks = [];
  if (totalSize === 0) {
    rawChunks.push(Buffer.alloc(0));
  } else {
    for (let offset = 0; offset < totalSize; offset += chunkSize) {
      rawChunks.push(buffer.subarray(offset, Math.min(offset + chunkSize, totalSize)));
    }
  }

  await sleep(120);
  onProgress({
    step: 1,
    stage: "chunking",
    status: "completed",
    progress: 100,
    detail: `Split into ${rawChunks.length} chunk${rawChunks.length > 1 ? "s" : ""} (~${Math.max(1, Math.round(chunkSize / 1024))} KB/chunk)`,
    totalChunks: rawChunks.length,
  });

  // --- STEP 2: AES-256-GCM ENCRYPTING ---
  onProgress({
    step: 2,
    stage: "encrypting",
    status: "in_progress",
    progress: 15,
    detail: `Generating 256-bit DEK & encrypting ${rawChunks.length} chunks with AES-256-GCM...`,
  });

  const fileKey = crypto.randomBytes(32);
  const masterKey = getMasterKey();
  const wrappedKey = encryptAes256Gcm(fileKey, masterKey);

  const encryptedChunks = [];
  for (let i = 0; i < rawChunks.length; i++) {
    const raw = rawChunks[i];
    const enc = encryptAes256Gcm(raw, fileKey);
    encryptedChunks.push({
      chunkIndex: i,
      chunkId: `${fileIdPrefix}_c${i}`,
      raw,
      encrypted: enc.encrypted,
      iv: enc.iv,
      authTag: enc.authTag,
      plaintextSize: raw.length,
      encryptedSize: enc.encrypted.length,
    });

    if (i === rawChunks.length - 1 || i % Math.max(1, Math.floor(rawChunks.length / 3)) === 0) {
      const pct = Math.round(((i + 1) / rawChunks.length) * 100);
      onProgress({
        step: 2,
        stage: "encrypting",
        status: i === rawChunks.length - 1 ? "in_progress" : "in_progress",
        progress: pct,
        detail: `AES-256-GCM encrypted ${i + 1}/${rawChunks.length} chunks`,
      });
    }
  }

  await sleep(120);
  onProgress({
    step: 2,
    stage: "encrypting",
    status: "completed",
    progress: 100,
    detail: `Encrypted ${rawChunks.length}/${rawChunks.length} chunks using AES-256-GCM`,
  });

  // --- STEP 3: SHA-256 HASHING ---
  onProgress({
    step: 3,
    stage: "hashing",
    status: "in_progress",
    progress: 35,
    detail: "Computing SHA-256 integrity digests for file & encrypted shards...",
  });

  const fileSha256 = sha256Hex(buffer);
  for (const item of encryptedChunks) {
    item.plaintextSha256 = sha256Hex(item.raw);
    item.encryptedSha256 = sha256Hex(item.encrypted);
  }

  await sleep(120);
  onProgress({
    step: 3,
    stage: "hashing",
    status: "completed",
    progress: 100,
    detail: `SHA-256 verified: ${fileSha256.slice(0, 14)}…${fileSha256.slice(-6)}`,
    fileSha256,
  });

  // --- STEP 4: DISTRIBUTING TO NODES ---
  const replicationFactor = Math.min(2, onlineNodes.length);
  onProgress({
    step: 4,
    stage: "distributing",
    status: "in_progress",
    progress: 10,
    detail: `Distributing shards (${replicationFactor}x replication) across ${onlineNodes.length} online nodes...`,
  });

  const chunkDocs = [];
  let totalEncryptedBytes = 0;
  const touchedNodes = new Set();

  for (let i = 0; i < encryptedChunks.length; i++) {
    const item = encryptedChunks[i];
    totalEncryptedBytes += item.encryptedSize;
    const replicas = [];

    for (let r = 0; r < replicationFactor; r++) {
      const targetNode = onlineNodes[(i + r) % onlineNodes.length];
      const targetPath = getChunkFilePath(targetNode.nodeId, item.chunkId);
      await fs.mkdir(path.dirname(targetPath), { recursive: true });
      await fs.writeFile(targetPath, item.encrypted);

      replicas.push({
        nodeId: targetNode.nodeId,
        nodeName: targetNode.name,
        role: r === 0 ? "primary" : "replica",
        storedAt: new Date(),
      });
      touchedNodes.add(targetNode.name);
    }

    chunkDocs.push({
      chunkIndex: item.chunkIndex,
      chunkId: item.chunkId,
      plaintextSize: item.plaintextSize,
      encryptedSize: item.encryptedSize,
      iv: item.iv,
      authTag: item.authTag,
      plaintextSha256: item.plaintextSha256,
      encryptedSha256: item.encryptedSha256,
      replicas,
    });

    const pct = Math.round(((i + 1) / encryptedChunks.length) * 100);
    onProgress({
      step: 4,
      stage: "distributing",
      status: "in_progress",
      progress: pct,
      detail: `Placed chunk ${i + 1}/${encryptedChunks.length} on ${replicas.map((x) => x.nodeName).join(" + ")}`,
    });
  }

  const ext = path.extname(originalname).replace(".", "").toLowerCase() || "bin";
  const distributedFields = {
    filename: originalname,
    filetype: ext,
    mimeType: mimetype || "application/octet-stream",
    fileUrl: null,
    cloudinaryId: null,
    size: totalSize,
    encryptedSize: totalEncryptedBytes,
    user: userId,
    storageMode: "distributed",
    algorithm: "AES-256-GCM",
    encryptedFileKey: wrappedKey.encrypted.toString("base64"),
    fileKeyIv: wrappedKey.iv,
    fileKeyAuthTag: wrappedKey.authTag,
    fileSha256,
    integrityStatus: "verified",
    lastVerifiedAt: new Date(),
    chunkSize,
    totalChunks: chunkDocs.length,
    replicationFactor,
    chunks: chunkDocs,
  };

  let newFile;
  const previousCloudinaryId = existingFileDoc?.cloudinaryId;
  if (existingFileDoc) {
    Object.assign(existingFileDoc, distributedFields);
    newFile = await existingFileDoc.save();
  } else {
    newFile = await FileModel.create(distributedFields);
  }

  if (previousCloudinaryId) {
    await cloudinary.uploader.destroy(previousCloudinaryId).catch(() => {});
  }

  await reconcileNodeUsageStats();

  const nodeNames = Array.from(touchedNodes);
  await recordAuditLog({
    user: userId,
    userEmail,
    action: "UPLOAD",
    status: "SUCCESS",
    fileId: newFile._id,
    filename: originalname,
    details: `Split ${originalname} into ${chunkDocs.length} AES-256-GCM chunks (${replicationFactor}x replicated across ${nodeNames.join(", ")})`,
    metadata: {
      size: totalSize,
      totalChunks: chunkDocs.length,
      replicationFactor,
      nodes: nodeNames,
      sha256Prefix: fileSha256.slice(0, 16),
    },
  });

  await recordAuditLog({
    user: userId,
    userEmail,
    action: "SHA256_VERIFY",
    status: "VERIFIED",
    fileId: newFile._id,
    filename: originalname,
    details: `Initial SHA-256 digest locked for ${originalname} (${fileSha256.slice(0, 12)}…)`,
    metadata: { sha256: fileSha256 },
  });

  await sleep(100);
  onProgress({
    step: 4,
    stage: "distributing",
    status: "completed",
    progress: 100,
    detail: `Distributed ${chunkDocs.length} chunks across ${nodeNames.join(", ")}`,
  });

  return newFile;
}

/**
 * Reads encrypted chunks from currently online nodes (failing over to replicas if primary is offline),
 * verifies SHA-256 hashes, decrypts AES-256-GCM, and reassembles the original buffer.
 */
export async function reassembleAndVerifyFile(fileDoc) {
  if (fileDoc.storageMode !== "distributed" || !fileDoc.chunks?.length) {
    throw new Error("File is not stored in distributed chunk mode.");
  }

  const masterKey = getMasterKey();
  const fileKey = decryptAes256Gcm(
    Buffer.from(fileDoc.encryptedFileKey, "base64"),
    masterKey,
    fileDoc.fileKeyIv,
    fileDoc.fileKeyAuthTag
  );

  const nodes = await StorageNodeModel.find().lean();
  const nodeStatusMap = new Map(nodes.map((n) => [n.nodeId, n.status]));

  const sortedChunks = [...fileDoc.chunks].sort(
    (a, b) => a.chunkIndex - b.chunkIndex
  );

  const decryptedParts = [];
  const chunkReports = [];
  let failoverUsed = false;
  const nodesUsed = new Set();

  for (const chunk of sortedChunks) {
    let chunkBuffer = null;
    let servedBy = null;

    // Sort replicas: online primary first, then online replicas
    const orderedReplicas = [...(chunk.replicas || [])].sort((a, b) => {
      if (a.role === "primary" && b.role !== "primary") return -1;
      if (a.role !== "primary" && b.role === "primary") return 1;
      return 0;
    });

    for (let idx = 0; idx < orderedReplicas.length; idx++) {
      const replica = orderedReplicas[idx];
      if (nodeStatusMap.get(replica.nodeId) !== "online") {
        continue;
      }

      const filePath = getChunkFilePath(replica.nodeId, chunk.chunkId);
      try {
        const encData = await fs.readFile(filePath);
        const encDigest = sha256Hex(encData);
        if (encDigest !== chunk.encryptedSha256) {
          throw new Error(
            `Encrypted SHA-256 mismatch on ${replica.nodeName} for chunk #${chunk.chunkIndex}`
          );
        }

        const plain = decryptAes256Gcm(
          encData,
          fileKey,
          chunk.iv,
          chunk.authTag
        );
        const plainDigest = sha256Hex(plain);
        if (plainDigest !== chunk.plaintextSha256) {
          throw new Error(
            `Plaintext SHA-256 mismatch on chunk #${chunk.chunkIndex}`
          );
        }

        chunkBuffer = plain;
        servedBy = replica;
        if (replica.role !== "primary" || idx > 0) {
          failoverUsed = true;
        }
        break;
      } catch (err) {
        if (err.code === "ENOENT") {
          continue;
        }
        throw err;
      }
    }

    if (!chunkBuffer || !servedBy) {
      throw new Error(
        `Chunk #${chunk.chunkIndex} unavailable: all nodes holding this chunk (${orderedReplicas
          .map((r) => r.nodeName)
          .join(", ")}) are offline or unreachable.`
      );
    }

    nodesUsed.add(servedBy.nodeName);
    decryptedParts.push(chunkBuffer);
    chunkReports.push({
      chunkIndex: chunk.chunkIndex,
      servedBy: servedBy.nodeName,
      role: servedBy.role,
      verified: true,
    });
  }

  const fullBuffer = Buffer.concat(decryptedParts);
  const fullSha256 = sha256Hex(fullBuffer);
  if (fullSha256 !== fileDoc.fileSha256) {
    await FileModel.findByIdAndUpdate(fileDoc._id, {
      integrityStatus: "tampered",
    });
    throw new Error("Final reassembled file SHA-256 verification failed!");
  }

  await FileModel.findByIdAndUpdate(fileDoc._id, {
    integrityStatus: "verified",
    lastVerifiedAt: new Date(),
  });

  return {
    buffer: fullBuffer,
    verificationReport: {
      verified: true,
      fileSha256: fullSha256,
      chunksVerified: chunkReports.length,
      failoverUsed,
      nodesUsed: Array.from(nodesUsed),
      chunkReports,
    },
  };
}

/**
 * Deletes all physical encrypted chunk files for a file from every storage node
 * and removes the MongoDB file record.
 */
export async function purgeFileChunksAndRecord(fileDoc) {
  if (fileDoc.storageMode === "distributed" || (fileDoc.chunks && fileDoc.chunks.length > 0)) {
    for (const chunk of fileDoc.chunks || []) {
      for (const replica of chunk.replicas || []) {
        const chunkPath = getChunkFilePath(replica.nodeId, chunk.chunkId);
        await fs.unlink(chunkPath).catch(() => {});
      }
    }
  }

  if (fileDoc.cloudinaryId) {
    await cloudinary.uploader.destroy(fileDoc.cloudinaryId).catch(() => {});
  }

  await FileModel.findByIdAndDelete(fileDoc._id);
  await reconcileNodeUsageStats();
}
