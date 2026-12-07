import { AuditLogModel } from "../models/AuditLogModel.js";

/**
 * Persists a security or storage activity audit entry.
 */
export async function recordAuditLog({
  user = null,
  userEmail = "system",
  action,
  status = "SUCCESS",
  fileId = null,
  filename = null,
  details,
  metadata = {},
}) {
  try {
    await AuditLogModel.create({
      user,
      userEmail,
      action,
      status,
      fileId,
      filename,
      details,
      metadata,
    });
  } catch (err) {
    console.error("AuditLog write failed:", err.message);
  }
}
