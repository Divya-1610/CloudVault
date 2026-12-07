import { Schema, model } from "mongoose";

const chunkReplicaSchema = new Schema(
  {
    nodeId: { type: String, required: true },
    nodeName: { type: String, required: true },
    role: { type: String, enum: ["primary", "replica"], default: "primary" },
    storedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const chunkSchema = new Schema(
  {
    chunkIndex: { type: Number, required: true },
    chunkId: { type: String, required: true },
    plaintextSize: { type: Number, required: true },
    encryptedSize: { type: Number, required: true },
    iv: { type: String, required: true },
    authTag: { type: String, required: true },
    plaintextSha256: { type: String, required: true },
    encryptedSha256: { type: String, required: true },
    replicas: { type: [chunkReplicaSchema], default: [] },
  },
  { _id: false }
);

const sharedUserSchema = new Schema(
  {
    email: { type: String, required: true, lowercase: true, trim: true },
    permission: { type: String, enum: ["view", "download"], default: "download" },
    addedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const fileschema = new Schema(
  {
    filename: {
      type: String,
      minLength: 1,
      required: [true, "file name required"],
    },
    filetype: {
      type: String,
      lowercase: true,
      default: "bin",
    },
    mimeType: {
      type: String,
      default: "application/octet-stream",
    },
    fileUrl: {
      type: String,
      default: null,
    },
    cloudinaryId: {
      type: String,
      default: null,
    },
    size: {
      type: Number,
      required: true,
    },
    encryptedSize: {
      type: Number,
      default: 0,
    },
    user: {
      type: Schema.Types.ObjectId,
      ref: "user",
      required: [true, "user is required"],
    },
    storageMode: {
      type: String,
      enum: ["distributed", "cloudinary"],
      default: "distributed",
    },
    algorithm: {
      type: String,
      default: "AES-256-GCM",
    },
    encryptedFileKey: {
      type: String,
      default: null,
    },
    fileKeyIv: {
      type: String,
      default: null,
    },
    fileKeyAuthTag: {
      type: String,
      default: null,
    },
    fileSha256: {
      type: String,
      default: null,
    },
    integrityStatus: {
      type: String,
      enum: ["verified", "tampered", "pending"],
      default: "verified",
    },
    lastVerifiedAt: {
      type: Date,
      default: Date.now,
    },
    chunkSize: {
      type: Number,
      default: 65536,
    },
    totalChunks: {
      type: Number,
      default: 0,
    },
    replicationFactor: {
      type: Number,
      default: 2,
    },
    chunks: {
      type: [chunkSchema],
      default: [],
    },
    accessLevel: {
      type: String,
      enum: ["private", "restricted", "public_link"],
      default: "private",
    },
    shareToken: {
      type: String,
      default: null,
      index: { sparse: true },
    },
    shareExpiresAt: {
      type: Date,
      default: null,
    },
    sharedWith: {
      type: [sharedUserSchema],
      default: [],
    },
    isDeleted: {
      type: Boolean,
      default: false,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
    purgeAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    strict: "throw",
  }
);

fileschema.index({ user: 1, isDeleted: 1, createdAt: -1 });
fileschema.index({ isDeleted: 1, purgeAt: 1 });

export const FileModel = model("file", fileschema);
