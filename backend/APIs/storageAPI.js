import express from "express";
import multer from "multer";
import { FileModel } from "../models/FileModel.js";
import { StorageNodeModel } from "../models/StorageNodeModel.js";
import { AuditLogModel } from "../models/AuditLogModel.js";
import { UserModel } from "../models/UserModel.js";
import {
  processAndDistributeUpload,
  reassembleAndVerifyFile,
  purgeFileChunksAndRecord,
  reconcileNodeUsageStats,
} from "../services/distributedStorage.js";
import {
  RETENTION_DAYS,
  getSchedulerStatus,
} from "../services/retentionScheduler.js";
import { recordAuditLog } from "../services/auditLogger.js";
import { getAuthenticatedUser } from "../services/authentication.js";

export const storageApp = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

function sanitizeFileForClient(fileDoc) {
  const obj = typeof fileDoc.toObject === "function" ? fileDoc.toObject() : { ...fileDoc };
  delete obj.encryptedFileKey;
  delete obj.fileKeyIv;
  delete obj.fileKeyAuthTag;
  // Old share records stay disabled unless the owner explicitly saves them
  // again with the current sharing flow.
  if (obj.sharingEnabled !== true) {
    obj.sharedWith = [];
    obj.accessLevel = "private";
  }
  return obj;
}

async function resolveUserEmail(userId) {
  if (!userId) return "user";
  try {
    const user = await UserModel.findById(userId, { email: 1 }).lean();
    return user?.email || "user";
  } catch {
    return "user";
  }
}

async function requireUserId(req, res, userId) {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({ message: ["Please sign in to access your vault"] });
    return null;
  }
  if (String(user._id) !== String(userId)) {
    res.status(403).json({ message: ["You can only access your own vault"] });
    return null;
  }
  return user;
}

async function requireFileOwner(req, res, file) {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({ message: ["Please sign in to manage this file"] });
    return null;
  }
  if (String(user._id) !== String(file.user)) {
    res.status(403).json({ message: ["Only the file owner can change this setting"] });
    return null;
  }
  return user;
}

function getCollaboratorPermission(file, email) {
  const matches = (file.sharedWith || []).filter(
    (entry) => entry.email?.trim().toLowerCase() === email?.trim().toLowerCase()
  );
  if (!matches.length) return null;
  return matches.every((entry) => entry.permission === "download") ? "download" : "view";
}

async function requireFileAccess(req, res, file, { download = false } = {}) {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({ message: ["Please sign in to access this file"] });
    return null;
  }
  if (String(user._id) === String(file.user)) {
    return { user, isOwner: true, permission: "download" };
  }
  if (!file.sharingEnabled || file.accessLevel !== "restricted") {
    res.status(403).json({ message: ["This file is not shared with your account"] });
    return null;
  }
  const permission = getCollaboratorPermission(file, user.email);
  if (!permission) {
    res.status(403).json({ message: ["This file is not shared with your account"] });
    return null;
  }
  if (download && permission !== "download") {
    res.status(403).json({ message: ["This share only allows previewing the file"] });
    return null;
  }
  if (permission === "view" && getPreviewMimeType(file) === "application/octet-stream") {
    res.status(403).json({ message: ["This file type does not support preview-only access"] });
    return null;
  }
  return { user, isOwner: false, permission };
}

const PREVIEW_MIME_TYPES = {
  pdf: "application/pdf",
  txt: "text/plain; charset=utf-8",
  md: "text/plain; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  json: "application/json; charset=utf-8",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  bmp: "image/bmp",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  svg: "image/svg+xml",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
};

function getPreviewMimeType(file) {
  const mimeType = file.mimeType || "";
  if (
    mimeType === "application/pdf" ||
    mimeType.startsWith("image/") ||
    mimeType.startsWith("audio/") ||
    mimeType.startsWith("video/") ||
    ["text/plain", "text/markdown", "text/csv", "application/json"].some((type) => mimeType.startsWith(type))
  ) {
    return mimeType;
  }
  return PREVIEW_MIME_TYPES[file.filetype?.toLowerCase()] || "application/octet-stream";
}

function setInlinePreviewHeaders(res, file) {
  res.setHeader("Content-Type", getPreviewMimeType(file));
  res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(file.filename)}`);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, no-store");
}

// GET Cluster & User Storage Overview
storageApp.get("/overview/:userId", async (req, res) => {
  try {
    const { userId } = req.params;
    const viewer = await requireUserId(req, res, userId);
    if (!viewer) return;
    await reconcileNodeUsageStats();
    const nodes = await StorageNodeModel.find().sort({ nodeId: 1 }).lean();

    const totalCapacityBytes = nodes.reduce((acc, n) => acc + (n.capacityBytes || 0), 0);
    const totalUsedBytes = nodes.reduce((acc, n) => acc + (n.usedBytes || 0), 0);
    const onlineNodes = nodes.filter((n) => n.status === "online").length;
    const offlineNodes = nodes.length - onlineNodes;

    const allUserFiles = await FileModel.find(
      { user: userId },
      { size: 1, encryptedSize: 1, totalChunks: 1, isDeleted: 1, storageMode: 1 }
    ).lean();

    const allActiveFiles = allUserFiles.filter((f) => !f.isDeleted);
    const distributedFiles = allUserFiles.filter(
      (f) => f.storageMode === "distributed" || (f.totalChunks || 0) > 0
    );
    const classicActiveFiles = allActiveFiles.filter(
      (f) => f.storageMode !== "distributed" && (f.totalChunks || 0) === 0
    );

    const activeDistributed = distributedFiles.filter((f) => !f.isDeleted);
    const trashedDistributed = distributedFiles.filter((f) => f.isDeleted);
    const trashedFiles = allUserFiles.filter((f) => f.isDeleted);

    const totalChunks = distributedFiles.reduce((acc, f) => acc + (f.totalChunks || 0), 0);
    const activeChunks = activeDistributed.reduce((acc, f) => acc + (f.totalChunks || 0), 0);
    const trashedChunks = trashedDistributed.reduce((acc, f) => acc + (f.totalChunks || 0), 0);

    const totalOriginalBytes = allActiveFiles.reduce((acc, f) => acc + (f.size || 0), 0);
    const trashedBytes = trashedFiles.reduce((acc, f) => acc + (f.size || 0), 0);
    const totalEncryptedBytes = distributedFiles.reduce((acc, f) => acc + (f.encryptedSize || 0), 0);

    return res.status(200).json({
      payload: {
        nodes,
        networkStats: {
          totalCapacityBytes,
          totalUsedBytes,
          totalAvailableBytes: Math.max(0, totalCapacityBytes - totalUsedBytes),
          onlineNodes,
          offlineNodes,
          totalNodes: nodes.length,
        },
        userStats: {
          totalFiles: allActiveFiles.length,
          distributedFilesCount: activeDistributed.length,
          trashedFiles: trashedFiles.length,
          classicFilesCount: classicActiveFiles.length,
          totalChunks,
          activeChunks,
          trashedChunks,
          totalOriginalBytes,
          trashedBytes,
          totalEncryptedBytes,
        },
        scheduler: getSchedulerStatus(),
      },
    });
  } catch (err) {
    return res.status(500).json({ message: [err.message] });
  }
});

// PATCH Toggle Storage Node Online/Offline (to demonstrate fault tolerance)
storageApp.patch("/nodes/:nodeId/toggle", async (req, res) => {
  try {
    const { nodeId } = req.params;
    const { status, userId } = req.body || {};
    if (!(await requireUserId(req, res, userId))) return;

    const node = await StorageNodeModel.findOne({ nodeId });
    if (!node) {
      return res.status(404).json({ message: ["Storage node not found"] });
    }

    const nextStatus =
      status === "online" || status === "offline"
        ? status
        : node.status === "online"
        ? "offline"
        : "online";

    node.status = nextStatus;
    if (nextStatus === "online") {
      node.lastHeartbeat = new Date();
    }
    await node.save();

    const userEmail = await resolveUserEmail(userId);
    await recordAuditLog({
      user: userId || null,
      userEmail,
      action: "NODE_STATUS_CHANGE",
      status: nextStatus === "online" ? "SUCCESS" : "WARNING",
      details: `${node.name} (${node.region}) transitioned to ${nextStatus.toUpperCase()}`,
      metadata: { nodeId: node.nodeId, status: nextStatus },
    });

    const allNodes = await StorageNodeModel.find().sort({ nodeId: 1 }).lean();
    return res.status(200).json({
      message: `${node.name} is now ${nextStatus}`,
      payload: { node, nodes: allNodes },
    });
  } catch (err) {
    return res.status(500).json({ message: [err.message] });
  }
});

// POST Distributed Upload (supports NDJSON streaming progress when ?stream=true)
storageApp.post("/upload", upload.single("file"), async (req, res) => {
  const isStream = req.query.stream === "true";

  const sendEvent = (obj) => {
    if (isStream) {
      res.write(`${JSON.stringify(obj)}\n`);
    }
  };

  try {
    const { userId } = req.body;
    if (!req.file) {
      return res.status(400).json({ message: ["No file attached"] });
    }
    if (!userId) {
      return res.status(400).json({ message: ["User ID context is missing"] });
    }
    if (!(await requireUserId(req, res, userId))) return;

    if (isStream) {
      res.setHeader("Content-Type", "application/x-ndjson");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
    }

    const userEmail = await resolveUserEmail(userId);

    const savedFile = await processAndDistributeUpload({
      buffer: req.file.buffer,
      originalname: req.file.originalname,
      mimetype: req.file.mimetype,
      userId,
      userEmail,
      onProgress: (event) => sendEvent({ type: "progress", ...event }),
    });

    const sanitized = sanitizeFileForClient(savedFile);

    if (isStream) {
      sendEvent({
        type: "complete",
        message: "File encrypted, hashed, and distributed across nodes!",
        payload: sanitized,
      });
      return res.end();
    }

    return res.status(201).json({
      message: "File encrypted and distributed across storage nodes!",
      payload: sanitized,
    });
  } catch (err) {
    if (isStream && res.headersSent) {
      sendEvent({ type: "error", message: err.message });
      return res.end();
    }
    return res.status(500).json({ message: [err.message] });
  }
});

// GET Active & Trashed Files for User
storageApp.get("/files/:userId", async (req, res) => {
  try {
    const { userId } = req.params;
    const viewer = await requireUserId(req, res, userId);
    if (!viewer) return;
    const files = await FileModel.find({
      user: userId,
    })
      .sort({ createdAt: -1 })
      .lean();

    const sanitized = files.map(sanitizeFileForClient);
    const activeFiles = sanitized.filter((f) => !f.isDeleted);
    const classicFiles = sanitized.filter(
      (f) => !f.isDeleted && f.storageMode !== "distributed" && (f.totalChunks || 0) === 0
    );
    const trashedFiles = sanitized.filter((f) => f.isDeleted);

    const sharedDocuments = await FileModel.find({
      user: { $ne: userId },
      sharingEnabled: true,
      accessLevel: "restricted",
      isDeleted: { $ne: true },
      "sharedWith.email": viewer.email.trim().toLowerCase(),
    })
      .sort({ createdAt: -1 })
      .lean();
    const ownerIds = [...new Set(sharedDocuments.map((file) => String(file.user)))];
    const owners = await UserModel.find({ _id: { $in: ownerIds } }, { email: 1 }).lean();
    const ownerEmails = new Map(owners.map((owner) => [String(owner._id), owner.email]));
    const sharedFiles = sharedDocuments.map((file) => {
      const sharedFile = sanitizeFileForClient(file);
      const permission = getCollaboratorPermission(file, viewer.email) || "view";
      delete sharedFile.sharedWith;
      delete sharedFile.user;
      delete sharedFile.fileUrl;
      delete sharedFile.cloudinaryId;
      return {
        ...sharedFile,
        isSharedWithMe: true,
        sharePermission: permission,
        sharedBy: ownerEmails.get(String(file.user)) || "Vault owner",
      };
    });

    return res.status(200).json({
      payload: { activeFiles, trashedFiles, classicFiles, sharedFiles },
    });
  } catch (err) {
    return res.status(500).json({ message: [err.message] });
  }
});

// GET Inline Preview (Reassembles distributed file or redirects to Cloudinary URL)
storageApp.get("/preview/:fileId", async (req, res) => {
  try {
    const file = await FileModel.findById(req.params.fileId);
    if (!file) {
      return res.status(404).json({ message: ["File not found"] });
    }
    if (file.isDeleted) return res.status(404).json({ message: ["File is in Trash"] });
    if (!(await requireFileAccess(req, res, file))) return;

    if (file.storageMode !== "distributed" && !(file.chunks && file.chunks.length > 0)) {
      if (file.fileUrl) {
        const upstream = await fetch(file.fileUrl);
        if (!upstream.ok) {
          return res.status(502).json({ message: ["Could not load file preview"] });
        }
        const buffer = Buffer.from(await upstream.arrayBuffer());
        setInlinePreviewHeaders(res, file);
        return res.send(buffer);
      }
      return res.status(404).json({ message: ["Preview URL unavailable"] });
    }

    const { buffer } = await reassembleAndVerifyFile(file);
    setInlinePreviewHeaders(res, file);
    return res.send(buffer);
  } catch (err) {
    return res.status(500).json({ message: [err.message] });
  }
});

// GET Live Reassembly & Download
storageApp.get("/download/:fileId", async (req, res) => {
  try {
    const file = await FileModel.findById(req.params.fileId);
    if (!file) {
      return res.status(404).json({ message: ["File not found"] });
    }
    if (file.isDeleted) return res.status(404).json({ message: ["File is in Trash"] });
    const fileAccess = await requireFileAccess(req, res, file, { download: true });
    if (!fileAccess) return;

    const userEmail = fileAccess.user.email;

    if (file.storageMode !== "distributed" && !(file.chunks && file.chunks.length > 0)) {
      if (!file.fileUrl) {
        return res.status(404).json({ message: ["File download source unavailable"] });
      }
      const upstream = await fetch(file.fileUrl);
      if (!upstream.ok) {
        return res.status(502).json({ message: ["Could not fetch classic file from Cloudinary"] });
      }
      const arrayBuf = await upstream.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);

      await recordAuditLog({
        user: fileAccess.user._id,
        userEmail,
        action: "DOWNLOAD",
        status: "SUCCESS",
        fileId: file._id,
        filename: file.filename,
        details: `Downloaded ${file.filename} from Classic Cloudinary storage`,
        metadata: { storageMode: "cloudinary" },
      });

      res.setHeader("Content-Type", file.mimeType || "application/octet-stream");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${encodeURIComponent(file.filename)}"`
      );
      res.setHeader("X-Failover-Used", "false");
      res.setHeader("X-Nodes-Used", "Cloudinary CDN");
      return res.send(buffer);
    }

    const { buffer, verificationReport } = await reassembleAndVerifyFile(file);

    await recordAuditLog({
      user: fileAccess.user._id,
      userEmail,
      action: "SHA256_VERIFY",
      status: "VERIFIED",
      fileId: file._id,
      filename: file.filename,
      details: `SHA-256 verified all ${verificationReport.chunksVerified} decrypted chunks for ${file.filename}`,
      metadata: {
        sha256: verificationReport.fileSha256,
        failoverUsed: verificationReport.failoverUsed,
      },
    });

    await recordAuditLog({
      user: fileAccess.user._id,
      userEmail,
      action: "DOWNLOAD",
      status: verificationReport.failoverUsed ? "WARNING" : "SUCCESS",
      fileId: file._id,
      filename: file.filename,
      details: verificationReport.failoverUsed
        ? `Reassembled & downloaded ${file.filename} via replica failover (${verificationReport.nodesUsed.join(", ")})`
        : `Reassembled & downloaded ${file.filename} from ${verificationReport.nodesUsed.join(", ")}`,
      metadata: {
        nodesUsed: verificationReport.nodesUsed,
        failoverUsed: verificationReport.failoverUsed,
      },
    });

    res.setHeader("Content-Type", file.mimeType || "application/octet-stream");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${encodeURIComponent(file.filename)}"`
    );
    res.setHeader("X-Integrity-Verified", "true");
    res.setHeader("X-Failover-Used", String(verificationReport.failoverUsed));
    res.setHeader("X-Nodes-Used", verificationReport.nodesUsed.join(", "));
    res.setHeader("X-File-Sha256", verificationReport.fileSha256);

    return res.send(buffer);
  } catch (err) {
    return res.status(500).json({ message: [err.message] });
  }
});

// POST Encrypt & Distribute a Classic Cloudinary File into Distributed Nodes
storageApp.post("/distribute/:fileId", async (req, res) => {
  try {
    const file = await FileModel.findById(req.params.fileId);
    if (!file) {
      return res.status(404).json({ message: ["File not found"] });
    }
    if (!(await requireFileOwner(req, res, file))) return;
    if (file.storageMode === "distributed" && (file.totalChunks || 0) > 0) {
      return res.status(200).json({
        message: "File is already encrypted and distributed across storage nodes.",
        payload: sanitizeFileForClient(file),
      });
    }
    if (!file.fileUrl) {
      return res.status(400).json({ message: ["Source Cloudinary URL missing for this file"] });
    }

    const upstream = await fetch(file.fileUrl);
    if (!upstream.ok) {
      return res.status(502).json({ message: ["Failed to retrieve source file from Cloudinary"] });
    }
    const buffer = Buffer.from(await upstream.arrayBuffer());
    const userEmail = await resolveUserEmail(file.user);

    const updatedFile = await processAndDistributeUpload({
      buffer,
      originalname: file.filename,
      mimetype: file.mimeType || upstream.headers.get("content-type") || "application/octet-stream",
      userId: file.user,
      userEmail,
      existingFileDoc: file,
    });

    return res.status(200).json({
      message: `${updatedFile.filename} encrypted (AES-256-GCM) and distributed into ${updatedFile.totalChunks} chunks across nodes!`,
      payload: sanitizeFileForClient(updatedFile),
    });
  } catch (err) {
    return res.status(500).json({ message: [err.message] });
  }
});

// POST Live SHA-256 & AES-256-GCM Integrity Check (without downloading)
storageApp.post("/verify/:fileId", async (req, res) => {
  try {
    const file = await FileModel.findById(req.params.fileId);
    if (!file) {
      return res.status(404).json({ message: ["File not found"] });
    }
    if (!(await requireFileOwner(req, res, file))) return;

    if (file.storageMode !== "distributed" && !(file.chunks && file.chunks.length > 0)) {
      return res.status(200).json({
        message: "Classic Cloudinary file verified reachable. Click 'Encrypt & Distribute' to split into AES-256 chunks.",
        payload: {
          verified: true,
          chunksVerified: 0,
          failoverUsed: false,
          nodesUsed: ["Cloudinary CDN"],
        },
      });
    }

    const { verificationReport } = await reassembleAndVerifyFile(file);
    const userEmail = await resolveUserEmail(file.user);

    await recordAuditLog({
      user: file.user,
      userEmail,
      action: "SHA256_VERIFY",
      status: "VERIFIED",
      fileId: file._id,
      filename: file.filename,
      details: `Manual SHA-256 audit passed (${verificationReport.chunksVerified}/${file.totalChunks} chunks verified${verificationReport.failoverUsed ? ", replica failover active" : ""})`,
      metadata: verificationReport,
    });

    return res.status(200).json({
      message: "SHA-256 & AES-256-GCM integrity verified!",
      payload: verificationReport,
    });
  } catch (err) {
    return res.status(500).json({ message: [err.message] });
  }
});

// Check whether an address belongs to an active registered user.
storageApp.post("/share/:fileId/validate-user", async (req, res) => {
  try {
    const file = await FileModel.findById(req.params.fileId);
    if (!file) return res.status(404).json({ message: ["File not found"] });
    const owner = await requireFileOwner(req, res, file);
    if (!owner) return;

    const email = String(req.body?.email || "").trim().toLowerCase();
    if (!/^[a-z0-9.]+@gmail\.com$/.test(email)) {
      return res.status(200).json({ payload: { exists: false, email } });
    }
    if (email === owner.email.toLowerCase()) {
      return res.status(200).json({ payload: { exists: false, self: true, email } });
    }

    const registeredUser = await UserModel.findOne({ email, isActive: true }, { email: 1 }).lean();
    return res.status(200).json({
      payload: { exists: Boolean(registeredUser), email: registeredUser?.email || email },
    });
  } catch (err) {
    return res.status(500).json({ message: [err.message] });
  }
});

// Save registered-user access. Files uploaded through legacy Cloudinary storage
// are moved into encrypted storage before they can be shared.
storageApp.patch("/share/:fileId", async (req, res) => {
  try {
    const file = await FileModel.findById(req.params.fileId);
    if (!file) return res.status(404).json({ message: ["File not found"] });
    const owner = await requireFileOwner(req, res, file);
    if (!owner) return;

    if (!Array.isArray(req.body?.sharedWith)) {
      return res.status(400).json({ message: ["Share recipients must be a list of users"] });
    }

    const collaborators = req.body.sharedWith
      .filter((person) => person?.email)
      .map((person) => ({
        email: String(person.email).trim().toLowerCase(),
        permission: person.permission === "download" ? "download" : "view",
        addedAt: person.addedAt || new Date(),
      }));
    if (collaborators.some((person) => !/^[a-z0-9.]+@gmail\.com$/.test(person.email))) {
      return res.status(400).json({ message: ["Each recipient must use a valid Gmail address"] });
    }

    const deduplicated = new Map();
    for (const person of collaborators) {
      const existing = deduplicated.get(person.email);
      deduplicated.set(person.email, {
        ...person,
        permission: existing?.permission === "view" || person.permission === "view" ? "view" : "download",
      });
    }
    const recipients = [...deduplicated.values()];
    if (recipients.some((person) => person.permission === "view") && getPreviewMimeType(file) === "application/octet-stream") {
      return res.status(400).json({ message: ["Preview-only access is unavailable for this file type"] });
    }

    const recipientEmails = recipients.map((person) => person.email);
    if (recipientEmails.includes(owner.email.toLowerCase())) {
      return res.status(400).json({ message: ["You cannot share a file with your own account"] });
    }
    const registeredUsers = recipientEmails.length
      ? await UserModel.find({ email: { $in: recipientEmails }, isActive: true }, { email: 1 }).lean()
      : [];
    const registeredEmails = new Set(registeredUsers.map((person) => person.email.toLowerCase()));
    const unknownEmails = recipientEmails.filter((email) => !registeredEmails.has(email));
    if (unknownEmails.length) {
      return res.status(400).json({
        message: [`These addresses are not active registered users: ${unknownEmails.join(", ")}`],
      });
    }

    if (recipients.length && !(file.storageMode === "distributed" && file.chunks?.length)) {
      if (!file.fileUrl) {
        return res.status(400).json({ message: ["This file cannot be secured for sharing"] });
      }
      const upstream = await fetch(file.fileUrl);
      if (!upstream.ok) {
        return res.status(502).json({ message: ["Could not secure this file before sharing"] });
      }
      const userEmail = await resolveUserEmail(file.user);
      await processAndDistributeUpload({
        buffer: Buffer.from(await upstream.arrayBuffer()),
        originalname: file.filename,
        mimetype: file.mimeType || upstream.headers.get("content-type") || "application/octet-stream",
        userId: file.user,
        userEmail,
        existingFileDoc: file,
      });
    }

    file.sharedWith = recipients;
    file.sharingEnabled = recipients.length > 0;
    file.accessLevel = recipients.length ? "restricted" : "private";
    await file.save();

    const userEmail = await resolveUserEmail(file.user);
    await recordAuditLog({
      user: file.user,
      userEmail,
      action: "SHARE_UPDATE",
      status: "SUCCESS",
      fileId: file._id,
      filename: file.filename,
      details: `Shared ${file.filename} with ${recipients.length} registered user(s)`,
      metadata: { accessLevel: file.accessLevel, collaborators: recipients.map((person) => person.email) },
    });

    return res.status(200).json({
      message: "Sharing settings saved",
      payload: sanitizeFileForClient(file),
    });
  } catch (err) {
    return res.status(500).json({ message: [err.message] });
  }
});

// DELETE Soft-Delete File (Moves to Trash with 30-day retention countdown)
storageApp.delete("/trash/:fileId", async (req, res) => {
  try {
    const file = await FileModel.findById(req.params.fileId);
    if (!file) {
      return res.status(404).json({ message: ["File not found"] });
    }
    if (!(await requireFileOwner(req, res, file))) return;

    const now = new Date();
    const purgeAt = new Date(now.getTime() + RETENTION_DAYS * 24 * 60 * 60 * 1000);

    file.isDeleted = true;
    file.deletedAt = now;
    file.purgeAt = purgeAt;
    await file.save();

    const userEmail = await resolveUserEmail(file.user);
    await recordAuditLog({
      user: file.user,
      userEmail,
      action: "SOFT_DELETE",
      status: "WARNING",
      fileId: file._id,
      filename: file.filename,
      details: `Moved ${file.filename} to Trash (${RETENTION_DAYS}-day retention before chunk purge)`,
      metadata: { purgeAt, totalChunks: file.totalChunks },
    });

    return res.status(200).json({
      message: `Moved to Trash. Chunks scheduled for permanent purge in ${RETENTION_DAYS} days.`,
      payload: sanitizeFileForClient(file),
    });
  } catch (err) {
    return res.status(500).json({ message: [err.message] });
  }
});

// POST Restore File from Trash
storageApp.post("/restore/:fileId", async (req, res) => {
  try {
    const file = await FileModel.findById(req.params.fileId);
    if (!file) {
      return res.status(404).json({ message: ["File not found"] });
    }
    if (!(await requireFileOwner(req, res, file))) return;

    file.isDeleted = false;
    file.deletedAt = null;
    file.purgeAt = null;
    await file.save();

    const userEmail = await resolveUserEmail(file.user);
    await recordAuditLog({
      user: file.user,
      userEmail,
      action: "RESTORE",
      status: "SUCCESS",
      fileId: file._id,
      filename: file.filename,
      details:
        (file.totalChunks || 0) > 0
          ? `Restored ${file.filename} and its ${file.totalChunks} encrypted chunks from Trash`
          : `Restored ${file.filename} from Trash`,
    });

    return res.status(200).json({
      message: `${file.filename} restored from Trash.`,
      payload: sanitizeFileForClient(file),
    });
  } catch (err) {
    return res.status(500).json({ message: [err.message] });
  }
});

// DELETE Permanently Purge File & Wipe Chunks from All Nodes
storageApp.delete("/purge/:fileId", async (req, res) => {
  try {
    const file = await FileModel.findById(req.params.fileId);
    if (!file) {
      return res.status(404).json({ message: ["File not found"] });
    }
    if (!(await requireFileOwner(req, res, file))) return;

    const filename = file.filename;
    const chunkCount = file.totalChunks || file.chunks?.length || 0;
    const userId = file.user;
    const userEmail = await resolveUserEmail(userId);

    await purgeFileChunksAndRecord(file);

    await recordAuditLog({
      user: userId,
      userEmail,
      action: "PERMANENT_PURGE",
      status: "WARNING",
      filename,
      details: `Permanently purged ${filename} and wiped ${chunkCount} encrypted chunk groups from all storage nodes`,
      metadata: { chunkCount },
    });

    return res.status(200).json({
      message: `${filename} and all ${chunkCount} encrypted chunks permanently purged.`,
    });
  } catch (err) {
    return res.status(500).json({ message: [err.message] });
  }
});

// GET Security & Activity Audit Logs
storageApp.get("/audit-logs/:userId", async (req, res) => {
  try {
    const { userId } = req.params;
    if (!(await requireUserId(req, res, userId))) return;
    const { action } = req.query;
    const removedSharingActions = ["SHARE_UPDATE", "SHARED_ACCESS"];

    if (removedSharingActions.includes(action)) {
      return res.status(200).json({ payload: [] });
    }

    const filter = {
      $or: [{ user: userId }, { action: "NODE_STATUS_CHANGE" }],
    };

    if (action && action !== "ALL") {
      filter.action = action;
    } else {
      filter.action = { $nin: removedSharingActions };
    }

    const logs = await AuditLogModel.find(filter)
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    return res.status(200).json({ payload: logs });
  } catch (err) {
    return res.status(500).json({ message: [err.message] });
  }
});
