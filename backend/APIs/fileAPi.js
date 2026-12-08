import express from 'express';
import multer from 'multer';
import { FileModel } from '../models/FileModel.js';
import { UserModel } from '../models/UserModel.js';
import { recordAuditLog } from '../services/auditLogger.js';
import { processAndDistributeUpload, purgeFileChunksAndRecord } from '../services/distributedStorage.js';
import { RETENTION_DAYS } from '../services/retentionScheduler.js';
import { getAuthenticatedUser } from '../services/authentication.js';

export const fileApp = express.Router();

const storage = multer.memoryStorage();
const upload = multer({ storage, limits: { fileSize: 50 * 1024 * 1024 } });

// Classic View uploads use the same encrypted distributed pipeline as the vault.
fileApp.post('/upload', upload.single('file'), async (req, res) => {
    try {
        const { userId } = req.body;
        if (!req.file) return res.status(400).json({ message: ["No file attached"] });
        if (!userId) return res.status(400).json({ message: ["User ID context is missing"] });

        const user = await getAuthenticatedUser(req);
        if (!user) return res.status(401).json({ message: ["Please sign in before uploading files"] });
        if (String(user._id) !== String(userId)) {
            return res.status(403).json({ message: ["You can only upload files to your own vault"] });
        }

        const newFile = await processAndDistributeUpload({
            buffer: req.file.buffer,
            originalname: req.file.originalname,
            mimetype: req.file.mimetype,
            userId,
            userEmail: user.email,
        });

        const payload = newFile.toObject();
        delete payload.encryptedFileKey;
        delete payload.fileKeyIv;
        delete payload.fileKeyAuthTag;
        return res.status(201).json({
            message: "File encrypted and distributed across storage nodes!",
            payload,
        });
    } catch (err) {
        return res.status(500).json({ message: [err.message] });
    }
});

// GET List (Excludes files moved to Trash)
fileApp.get('/list/:userId', async (req, res) => {
    try {
        const { userId } = req.params;
        const user = await getAuthenticatedUser(req);
        if (!user) return res.status(401).json({ message: ["Please sign in to view your files"] });
        if (String(user._id) !== String(userId)) {
            return res.status(403).json({ message: ["You can only view files in your own vault"] });
        }

        const [userFiles, sharedDocuments] = await Promise.all([
          FileModel.find({
            user: userId,
            isDeleted: { $ne: true },
          }).sort({ createdAt: -1 }).lean(),
          FileModel.find({
            user: { $ne: userId },
            sharingEnabled: true,
            accessLevel: 'restricted',
            isDeleted: { $ne: true },
            'sharedWith.email': user.email.trim().toLowerCase(),
          }).sort({ createdAt: -1 }).lean(),
        ]);
        const ownedPayload = userFiles.map((file) => {
            const safeFile = { ...file };
            delete safeFile.encryptedFileKey;
            delete safeFile.fileKeyIv;
            delete safeFile.fileKeyAuthTag;
            if (safeFile.sharingEnabled !== true) {
                safeFile.sharingEnabled = false;
                safeFile.accessLevel = 'private';
                safeFile.sharedWith = [];
            }
            return safeFile;
        });
        const ownerIds = [...new Set(sharedDocuments.map((file) => String(file.user)))];
        const owners = await UserModel.find({ _id: { $in: ownerIds } }, { email: 1 }).lean();
        const ownerEmails = new Map(owners.map((owner) => [String(owner._id), owner.email]));
        const sharedPayload = sharedDocuments.map((file) => {
            const matchingPermissions = (file.sharedWith || [])
              .filter((person) => person.email?.trim().toLowerCase() === user.email.trim().toLowerCase())
              .map((person) => person.permission);
            const permission = matchingPermissions.length && matchingPermissions.every((value) => value === 'download')
              ? 'download'
              : 'view';
            const safeFile = { ...file };
            delete safeFile.encryptedFileKey;
            delete safeFile.fileKeyIv;
            delete safeFile.fileKeyAuthTag;
            delete safeFile.sharedWith;
            delete safeFile.user;
            delete safeFile.fileUrl;
            delete safeFile.cloudinaryId;
            return {
              ...safeFile,
              isSharedWithMe: true,
              sharePermission: permission,
              sharedBy: ownerEmails.get(String(file.user)) || 'Vault owner',
            };
        });
        const payload = [...ownedPayload, ...sharedPayload].sort(
          (left, right) => new Date(right.createdAt || 0) - new Date(left.createdAt || 0)
        );
        return res.status(200).json({ payload });
    } catch (err) {
        return res.status(500).json({ message: [err.message] });
    }
});

// DELETE File (Soft-deletes to 30-day Trash by default so Distributed Vault monitors & purges cleanly)
fileApp.delete('/delete/:id', async (req, res) => {
    try {
        const file = await FileModel.findById(req.params.id);
        if (!file) {
            return res.status(404).json({ message: ["File not found"] });
        }

        const user = await getAuthenticatedUser(req);
        if (!user) return res.status(401).json({ message: ["Please sign in to manage files"] });
        if (String(user._id) !== String(file.user)) {
            return res.status(403).json({ message: ["You can only manage files in your own vault"] });
        }

        if (req.query.permanent === 'true') {
            const filename = file.filename;
            const userId = file.user;
            await purgeFileChunksAndRecord(file);

            await recordAuditLog({
                user: userId,
                userEmail: user?.email || 'user',
                action: 'PERMANENT_PURGE',
                status: 'WARNING',
                filename,
                details: `Permanently deleted ${filename} from Classic View`,
            });

            return res.status(200).json({ message: "File permanently deleted." });
        }

        const now = new Date();
        const purgeAt = new Date(now.getTime() + RETENTION_DAYS * 24 * 60 * 60 * 1000);
        file.isDeleted = true;
        file.deletedAt = now;
        file.purgeAt = purgeAt;
        await file.save();

        await recordAuditLog({
            user: file.user,
            userEmail: user?.email || 'user',
            action: 'SOFT_DELETE',
            status: 'WARNING',
            fileId: file._id,
            filename: file.filename,
            details: `Moved ${file.filename} to Trash from Classic View (${RETENTION_DAYS}-day retention)`,
            metadata: { purgeAt, totalChunks: file.totalChunks || 0 },
        });

        return res.status(200).json({
            message: `Moved to Trash (${RETENTION_DAYS}-day retention in Distributed Vault).`,
        });
    } catch (err) {
        return res.status(500).json({ message: [err.message] });
    }
});
