import { useMemo, useState } from 'react';
import { formatDateTime } from './formatters.js';

const ACTION_BADGES = {
  UPLOAD: { label: 'UPLOAD', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  DOWNLOAD: { label: 'DOWNLOAD', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  SHA256_VERIFY: { label: 'SHA-256', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  JWT_LOGIN: { label: 'JWT LOGIN', cls: 'bg-violet-50 text-violet-700 border-violet-200' },
  JWT_LOGOUT: { label: 'JWT LOGOUT', cls: 'bg-gray-100 text-gray-700 border-gray-200' },
  SOFT_DELETE: { label: 'TRASH', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  RESTORE: { label: 'RESTORE', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  PERMANENT_PURGE: { label: 'PURGED', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  AUTO_PURGE: { label: 'AUTO PURGE', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  SHARE_UPDATE: { label: 'ACL SHARE', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
  SHARED_ACCESS: { label: 'SHARED DL', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
  NODE_STATUS_CHANGE: { label: 'NODE', cls: 'bg-orange-50 text-orange-700 border-orange-200' },
};

const FILTER_GROUPS = [
  { id: 'ALL', label: 'All Events' },
  { id: 'UPLOAD', label: 'Uploads' },
  { id: 'DOWNLOAD', label: 'Downloads' },
  { id: 'SHA256_VERIFY', label: 'SHA-256 Checks' },
  { id: 'JWT', label: 'JWT Sessions' },
];

export default function SecurityAuditLog({ logs, onRefresh }) {
  const [filter, setFilter] = useState('ALL');

  const filteredLogs = useMemo(() => {
    if (filter === 'ALL') return logs || [];
    if (filter === 'JWT') {
      return (logs || []).filter(
        (l) => l.action === 'JWT_LOGIN' || l.action === 'JWT_LOGOUT'
      );
    }
    return (logs || []).filter((l) => l.action === filter);
  }, [logs, filter]);

  return (
    <div className="bg-white rounded-2xl border border-gray-200/80 shadow-sm overflow-hidden flex flex-col">
      <div className="p-5 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-gray-900">
            Security & Activity Audit Log
          </h2>
          <p className="text-xs text-gray-400 font-medium">
            Immutable feed of uploads, reassemblies, SHA-256 checks & JWT sessions
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {FILTER_GROUPS.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => setFilter(g.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                filter === g.id
                  ? 'bg-gray-900 text-white'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              {g.label}
            </button>
          ))}
          <button
            type="button"
            onClick={onRefresh}
            className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-blue-50 text-blue-700 hover:bg-blue-100 cursor-pointer"
            title="Refresh audit feed"
          >
            ↻ Sync
          </button>
        </div>
      </div>

      {filteredLogs.length === 0 ? (
        <div className="py-12 px-4 text-center">
          <p className="text-2xl mb-1.5">🔐</p>
          <p className="text-sm font-bold text-gray-700">No audit events recorded yet</p>
          <p className="text-xs text-gray-400 mt-1">
            Security events appear automatically on uploads, downloads, integrity checks, and logins.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-gray-100 max-h-[380px] overflow-y-auto">
          {filteredLogs.map((log) => {
            const badge = ACTION_BADGES[log.action] || {
              label: log.action,
              cls: 'bg-gray-100 text-gray-700 border-gray-200',
            };

            return (
              <div
                key={log._id}
                className="px-5 py-3 flex items-start justify-between gap-3 hover:bg-gray-50/70 transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span
                    className={`mt-0.5 px-2 py-0.5 rounded-md text-[10px] font-black border shrink-0 ${badge.cls}`}
                  >
                    {badge.label}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-gray-800 leading-relaxed">
                      {log.details}
                    </p>
                    <p className="text-[11px] text-gray-400 font-medium mt-0.5">
                      Actor: <span className="text-gray-600">{log.userEmail || 'system'}</span>
                      {log.metadata?.sha256Prefix && (
                        <> • SHA-256: <span className="font-mono">{log.metadata.sha256Prefix}…</span></>
                      )}
                    </p>
                  </div>
                </div>

                <span className="text-[11px] font-medium text-gray-400 whitespace-nowrap shrink-0">
                  {formatDateTime(log.createdAt)}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
