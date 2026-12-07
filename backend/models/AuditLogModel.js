import { Schema, model } from "mongoose";

const auditLogSchema = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "user",
      default: null,
    },
    userEmail: {
      type: String,
      default: "system",
    },
    action: {
      type: String,
      enum: [
        "UPLOAD",
        "DOWNLOAD",
        "SHA256_VERIFY",
        "JWT_LOGIN",
        "JWT_LOGOUT",
        "SOFT_DELETE",
        "RESTORE",
        "PERMANENT_PURGE",
        "AUTO_PURGE",
        "SHARE_UPDATE",
        "SHARED_ACCESS",
        "NODE_STATUS_CHANGE",
      ],
      required: true,
    },
    status: {
      type: String,
      enum: ["SUCCESS", "VERIFIED", "WARNING", "FAILED"],
      default: "SUCCESS",
    },
    fileId: {
      type: Schema.Types.ObjectId,
      ref: "file",
      default: null,
    },
    filename: {
      type: String,
      default: null,
    },
    details: {
      type: String,
      required: true,
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
    strict: "throw",
  }
);

auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ user: 1, createdAt: -1 });

export const AuditLogModel = model("auditLog", auditLogSchema);
