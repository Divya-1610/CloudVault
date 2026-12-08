import { useEffect, useState } from 'react';
import { formatBytes, formatCountdown, formatDateTime } from './formatters.js';

export default function TrashRetentionMonitor({
  trashedFiles,
  scheduler,
  busyId,
  onRestore,
  onPurge,
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const totalTrashedBytes = (trashedFiles || []).reduce((acc, f) => acc + (f.size || 0), 0);
  const totalTrashedChunks = (trashedFiles || []).reduce(
    (acc, f) => acc + (f.totalChunks || f.chunks?.length || 0),
    0
  );

  return (
    <div className="bg-white rounded-2xl border border-gray-200/80 shadow-sm overflow-hidden flex flex-col">
      <div className="p-5 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-black text-gray-900">Trash monitor</h2>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
              {trashedFiles.length} Queued • {totalTrashedChunks} Chunks • {formatBytes(totalTrashedBytes)}
            </span>
          </div>
          <p className="text-xs text-gray-400 font-medium">
            30-day countdown before background scheduler purges encrypted chunks from all nodes
          </p>
        </div>

        <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-gray-50 border border-gray-200 text-[11px] font-semibold text-gray-600">
          <span
            className={`w-2 h-2 rounded-full ${
              scheduler?.active ? 'bg-emerald-500 animate-pulse' : 'bg-gray-400'
            }`}
          />
          <span>
            Purge Scheduler: {scheduler?.active ? 'Active' : 'Standby'} (
            {scheduler?.retentionDays || 30}d TTL)
          </span>
        </div>
      </div>

      {trashedFiles.length === 0 ? (
        <div className="py-12 px-4 text-center">
          <p className="text-2xl mb-1.5">🗑️</p>
          <p className="text-sm font-bold text-gray-700">Trash is empty</p>
          <p className="text-xs text-gray-400 mt-1">
            Deleted files stay recoverable here for 30 days before chunks are wiped from storage nodes.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-gray-100 max-h-[380px] overflow-y-auto">
          {trashedFiles.map((file) => {
            const countdown = formatCountdown(file.purgeAt, nowMs);
            const isBusy = busyId === file._id;
            const chunkCount = file.totalChunks || file.chunks?.length || 0;

            return (
              <div key={file._id} className="p-4 hover:bg-gray-50/70 transition-colors">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-bold text-gray-900 truncate max-w-[220px]">
                        {file.filename}
                      </p>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-gray-100 text-gray-600">
                        {formatBytes(file.size)} •{' '}
                        {chunkCount > 0 ? `${chunkCount} chunks` : 'Cloudinary'}
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-400 mt-0.5">
                      Soft-deleted {formatDateTime(file.deletedAt)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onRestore(file)}
                      className="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 cursor-pointer transition-colors"
                    >
                      Restore
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onPurge(file)}
                      className="px-3 py-1.5 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer transition-colors"
                    >
                      Purge Now
                    </button>
                  </div>
                </div>

                {/* 30-day Countdown Bar */}
                <div className="mt-3">
                  <div className="flex items-center justify-between text-[11px] font-bold mb-1">
                    <span className="text-amber-700">
                      ⏳ Auto-purge in:{' '}
                      <span className="font-mono">{countdown.label}</span>
                    </span>
                    <span className="text-gray-400">
                      Scheduled: {formatDateTime(file.purgeAt)}
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-gray-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-amber-500 to-rose-500 rounded-full transition-all duration-1000"
                      style={{ width: `${countdown.pctRemaining}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
