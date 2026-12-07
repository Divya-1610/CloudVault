import { FileModel } from "../models/FileModel.js";
import { purgeFileChunksAndRecord } from "./distributedStorage.js";
import { recordAuditLog } from "./auditLogger.js";

export const RETENTION_DAYS = 30;
const SWEEP_INTERVAL_MS = 60 * 60 * 1000; // Hourly sweep

const schedulerState = {
  active: false,
  retentionDays: RETENTION_DAYS,
  intervalMinutes: 60,
  lastSweepAt: null,
  nextSweepAt: null,
  totalAutoPurged: 0,
};

let timerHandle = null;

export function getSchedulerStatus() {
  return { ...schedulerState };
}

export async function runRetentionSweep() {
  const now = new Date();
  schedulerState.lastSweepAt = now;
  schedulerState.nextSweepAt = new Date(now.getTime() + SWEEP_INTERVAL_MS);

  try {
    const expiredFiles = await FileModel.find({
      isDeleted: true,
      purgeAt: { $lte: now },
    });

    for (const file of expiredFiles) {
      const chunkCount = file.totalChunks || file.chunks?.length || 0;
      const filename = file.filename;
      const userId = file.user;

      await purgeFileChunksAndRecord(file);
      schedulerState.totalAutoPurged += 1;

      await recordAuditLog({
        user: userId,
        userEmail: "retention-scheduler",
        action: "AUTO_PURGE",
        status: "WARNING",
        filename,
        details: `30-day retention expired: permanently purged ${filename} (${chunkCount} chunks wiped from nodes)`,
        metadata: { chunkCount, retentionDays: RETENTION_DAYS },
      });
    }
  } catch (err) {
    console.error("Retention scheduler sweep error:", err.message);
  }
}

export function startRetentionScheduler() {
  if (timerHandle) return;
  schedulerState.active = true;
  runRetentionSweep();
  timerHandle = setInterval(runRetentionSweep, SWEEP_INTERVAL_MS);
}
