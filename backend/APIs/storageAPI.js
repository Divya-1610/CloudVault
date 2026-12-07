import express from "express";
import multer from "multer";
import crypto from "crypto";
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

// GET Cluster & User Storage Overview
storageApp.get("/overview/:userId", async (req, res) => {
  try {
    const { userId } = req.params;
    const nodes = await StorageNodeModel.find().sort({ nodeId: 1 }).lean();

    const totalCapacityBytes = nodes.reduce((acc, n) => acc + (n.capacityBytes || 0), 0);
    const totalUsedBytes = nodes.reduce((acc, n) => acc + (n.usedBytes || 0), 0);
    const onlineNodes = nodes.filter((n) => n.status === "online").length;
    const offlineNodes = nodes.length - onlineNodes;

    const userFiles = await FileModel.find(
      { user: userId, storageMode: "distributed" },
      { size: 1, encryptedSize: 1, totalChunks: 1, isDeleted: 1 }
    ).lean();

    const activeFiles = userFiles.filter((f) => !f.isDeleted);
    const trashedFiles = userFiles.filter((f) => f.isDeleted);
    const totalChunks = userFiles.reduce((acc, f) => acc + (f.totalChunks || 0), 0);
    const totalOriginalBytes = activeFiles.reduce((acc, f) => acc + (f.size || 0), 0);
    const totalEncryptedBytes = userFiles.reduce((acc, f) => acc + (f.encryptedSize || 0), 0);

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
          totalFiles: activeFiles.length,
          trashedFiles: trashedFiles.length,
          totalChunks,
          totalOriginalBytes,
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

// GET Active & Trashed Distributed Files for User
storageApp.get("/files/:userId", async (req, res) => {
  try {
    const { userId } = req.params;
    const files = await FileModel.find({
      user: userId,
      storageMode: "distributed",
    })
      .sort({ createdAt: -1 })
      .lean();

    const sanitized = files.map(sanitizeFileForClient);
    const activeFiles = sanitized.filter((f) => !f.isDeleted);
    const trashedFiles = sanitized.filter((f) => f.isDeleted);

    return res.status(200).json({
      payload: { activeFiles, trashedFiles },
    });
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

    const { buffer, verificationReport } = await reassembleAndVerifyFile(file);
    const userEmail = await resolveUserEmail(file.user);

    await recordAuditLog({
      user: file.user,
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
      user: file.user,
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

// POST Live SHA-256 & AES-256-GCM Integrity Check (without downloading)
storageApp.post("/verify/:fileId", async (req, res) => {
  try {
    const file = await FileModel.findById(req.params.fileId);
    if (!file) {
      return res.status(404).json({ message: ["File not found"] });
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

// PATCH Update Share & Access Control Settings
storageApp.patch("/share/:fileId", async (req, res) => {
  try {
    const file = await FileModel.findById(req.params.fileId);
    if (!file) {
      return res.status(404).json({ message: ["File not found"] });
    }

    const { accessLevel, sharedWith, expiresInDays, regenerateToken } = req.body;

    if (["private", "restricted", "public_link"].includes(accessLevel)) {
      file.accessLevel = accessLevel;
    }

    if (file.accessLevel === "public_link") {
      if (!file.shareToken || regenerateToken) {
        file.shareToken = crypto.randomBytes(16).toString("hex");
      }
      if (expiresInDays) {
        file.shareExpiresAt = new Date(
          Date.now() + Number(expiresInDays) * 24 * 60 * 60 * 1000
        );
      } else if (expiresInDays === null) {
        file.shareExpiresAt = null;
      }
    } else if (file.accessLevel === "private") {
      file.shareToken = null;
      file.shareExpiresAt = null;
    }

    if (Array.isArray(sharedWith)) {
      file.sharedWith = sharedWith
        .filter((u) => u?.email)
        .map((u) => ({
          email: String(u.email).trim().toLowerCase(),
          permission: u.permission === "view" ? "view" : "download",
          addedAt: u.addedAt || new Date(),
        }));
    }

    await file.save();
    const userEmail = await resolveUserEmail(file.user);

    await recordAuditLog({
      user: file.user,
      userEmail,
      action: "SHARE_UPDATE",
      status: "SUCCESS",
      fileId: file._id,
      filename: file.filename,
      details: `Updated access policy for ${file.filename} to ${file.accessLevel.toUpperCase()} (${file.sharedWith.length} collaborator(s))`,
      metadata: {
        accessLevel: file.accessLevel,
        collaborators: file.sharedWith.map((s) => s.email),
      },
    });

    return res.status(200).json({
      message: "Access control settings saved",
      payload: sanitizeFileForClient(file),
    });
  } catch (err) {
    return res.status(500).json({ message: [err.message] });
  }
});

// GET Shared File Metadata or Reassembled Download via Share Token
storageApp.get("/shared/:shareToken", async (req, res) => {
  try {
    const file = await FileModel.findOne({
      shareToken: req.params.shareToken,
      isDeleted: false,
    });

    if (!file || file.accessLevel !== "public_link") {
      return res.status(404).json({ message: ["Shared link is invalid or revoked"] });
    }

    if (file.shareExpiresAt && file.shareExpiresAt <= new Date()) {
      return res.status(410).json({ message: ["Shared link has expired"] });
    }

    if (req.query.download === "true") {
      const { buffer, verificationReport } = await reassembleAndVerifyFile(file);

      await recordAuditLog({
        user: file.user,
        userEmail: "shared-link-guest",
        action: "SHARED_ACCESS",
        status: "SUCCESS",
        fileId: file._id,
        filename: file.filename,
        details: `Shared link download of ${file.filename} (SHA-256 verified across ${verificationReport.chunksVerified} chunks)`,
        metadata: { shareTokenPrefix: req.params.shareToken.slice(0, 8) },
      });

      res.setHeader("Content-Type", file.mimeType || "application/octet-stream");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${encodeURIComponent(file.filename)}"`
      );
      res.setHeader("X-Integrity-Verified", "true");
      return res.send(buffer);
    }

    return res.status(200).json({
      payload: {
        filename: file.filename,
        filetype: file.filetype,
        size: file.size,
        algorithm: file.algorithm,
        fileSha256: file.fileSha256,
        totalChunks: file.totalChunks,
        integrityStatus: file.integrityStatus,
        shareExpiresAt: file.shareExpiresAt,
        createdAt: file.createdAt,
      },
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
      details: `Restored ${file.filename} and its ${file.totalChunks} encrypted chunks from Trash`,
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
    const { action } = req.query;

    const filter = {
      $or: [{ user: userId }, { action: "NODE_STATUS_CHANGE" }],
    };

    if (action && action !== "ALL") {
      filter.action = action;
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
