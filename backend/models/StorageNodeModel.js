import { Schema, model } from "mongoose";

const storageNodeSchema = new Schema(
  {
    nodeId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    name: {
      type: String,
      required: true,
    },
    region: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: ["online", "offline"],
      default: "online",
    },
    capacityBytes: {
      type: Number,
      default: 250 * 1024 * 1024, // 250 MB per virtual storage node
    },
    usedBytes: {
      type: Number,
      default: 0,
    },
    chunkCount: {
      type: Number,
      default: 0,
    },
    storagePath: {
      type: String,
      required: true,
    },
    lastHeartbeat: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
    strict: "throw",
  }
);

export const StorageNodeModel = model("storageNode", storageNodeSchema);
