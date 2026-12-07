import { useMemo, useState } from 'react';
import { formatBytes, formatDateTime, getFileCategory } from './formatters.js';

export default function FileExplorerTable({
  files,
  nodes,
  downloadingId,
  verifyingId,
  onDownload,
  onVerify,
  onOpenShare,
  onSoftDelete,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [expandedFileId, setExpandedFileId] = useState(null);

  const nodeStatusMap = useMemo(() => {
    const map = new Map();
    (nodes || []).forEach((n) => map.set(n.nodeId, n.status));
    return map;
  }, [nodes]);

  const filteredFiles = useMemo(() => {
    return (files || []).filter((file) => {
      const matchesCat =
        category === 'all' || getFileCategory(file.filetype) === category;
      const matchesQuery =
        !searchQuery.trim() ||
        file.filename?.toLowerCase().includes(searchQuery.trim().toLowerCase());
      return matchesCat && matchesQuery;
    });
  }, [files, category, searchQuery]);

  const toggleExpand = (fileId) => {
    setExpandedFileId((prev) => (prev === fileId ? null : fileId));
  };

  return (
    <div className="bg-white rounded-2xl border border-gray-200/80 shadow-sm overflow-hidden">
      {/* Header & Filters */}
      <div className="p-5 border-b border-gray-100 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-black text-gray-900">
            File Explorer & Chunk Inspector
          </h2>
          <p className="text-xs text-gray-400 font-medium">
            Click any file row to inspect encrypted fragments and node distribution
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search encrypted files..."
              className="text-xs font-semibold border border-gray-200 rounded-xl pl-3 pr-8 py-2 outline-none focus:border-blue-500 w-48 sm:w-56"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-gray-400 hover:text-gray-700 cursor-pointer"
              >
                ✕
              </button>
            )}
          </div>

          <div className="flex bg-gray-100 p-1 rounded-xl gap-1">
            {[
              { id: 'all', label: 'All' },
              { id: 'images', label: 'Images' },
              { id: 'documents', label: 'Docs' },
              { id: 'archives', label: 'Code/Zip' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategory(tab.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  category === tab.id
                    ? 'bg-white text-blue-600 shadow-xs'
                    : 'text-gray-500 hover:text-gray-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Table */}
      {filteredFiles.length === 0 ? (
        <div className="py-16 px-4 text-center">
          <p className="text-3xl mb-2">🛡️</p>
          <p className="text-sm font-bold text-gray-700">
            {files.length === 0
              ? 'No distributed files uploaded yet'
              : 'No files match your current filter'}
          </p>
          <p className="text-xs text-gray-400 mt-1">
            Drag & drop a file above to split, encrypt, hash, and replicate it across online nodes.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-gray-50/80 border-b border-gray-100 text-[11px] font-bold uppercase tracking-wider text-gray-400">
                <th className="py-3 px-5">File</th>
                <th className="py-3 px-4">Size</th>
                <th className="py-3 px-4">Upload Date</th>
                <th className="py-3 px-4">Encryption / Integrity</th>
                <th className="py-3 px-5 text-right">Quick Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filteredFiles.map((file) => {
                const isExpanded = expandedFileId === file._id;
                const isDownloading = downloadingId === file._id;
                const isVerifying = verifyingId === file._id;
                const chunkCount = file.totalChunks || file.chunks?.length || 0;
                const isShared =
                  file.accessLevel === 'public_link' ||
                  (file.sharedWith && file.sharedWith.length > 0);

                return (
                  <FragmentRow
                    key={file._id}
                    file={file}
                    isExpanded={isExpanded}
                    isDownloading={isDownloading}
                    isVerifying={isVerifying}
                    chunkCount={chunkCount}
                    isShared={isShared}
                    nodeStatusMap={nodeStatusMap}
                    onToggle={() => toggleExpand(file._id)}
                    onDownload={() => onDownload(file)}
                    onVerify={() => onVerify(file)}
                    onOpenShare={() => onOpenShare(file)}
                    onSoftDelete={() => onSoftDelete(file)}
                  />
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function FragmentRow({
  file,
  isExpanded,
  isDownloading,
  isVerifying,
  chunkCount,
  isShared,
  nodeStatusMap,
  onToggle,
  onDownload,
  onVerify,
  onOpenShare,
  onSoftDelete,
}) {
  return (
    <>
      <tr
        onClick={onToggle}
        className={`cursor-pointer transition-colors ${
          isExpanded ? 'bg-blue-50/40' : 'hover:bg-gray-50/80'
        }`}
      >
        <td className="py-3.5 px-5">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className={`text-xs transition-transform duration-200 text-gray-400 ${
                isExpanded ? 'rotate-90 text-blue-600' : ''
              }`}
            >
              ▶
            </span>
            <span className="w-9 h-9 rounded-xl bg-blue-50 text-blue-700 border border-blue-100 font-black text-[10px] uppercase flex items-center justify-center shrink-0">
              {(file.filetype || 'BIN').slice(0, 4)}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="text-sm font-bold text-gray-900 truncate max-w-[220px] sm:max-w-[300px]">
                  {file.filename}
                </p>
                {isShared && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-100">
                    Shared
                  </span>
                )}
              </div>
              <p className="text-[11px] text-gray-400 font-semibold">
                {chunkCount} encrypted chunk{chunkCount !== 1 ? 's' : ''} •{' '}
                {file.replicationFactor || 2}x replicated
              </p>
            </div>
          </div>
        </td>

        <td className="py-3.5 px-4 text-xs font-bold text-gray-700 whitespace-nowrap">
          {formatBytes(file.size)}
        </td>

        <td className="py-3.5 px-4 text-xs font-medium text-gray-500 whitespace-nowrap">
          {formatDateTime(file.createdAt)}
        </td>

        <td className="py-3.5 px-4 whitespace-nowrap">
          <button
            type="button"
            disabled={isVerifying}
            onClick={(e) => {
              e.stopPropagation();
              onVerify();
            }}
            title="Click to run live SHA-256 & AES-256-GCM integrity verification"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer transition-all ${
              file.integrityStatus === 'tampered'
                ? 'bg-rose-50 text-rose-700 border-rose-200'
                : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                file.integrityStatus === 'tampered' ? 'bg-rose-500' : 'bg-emerald-500'
              }`}
            />
            {isVerifying
              ? 'Verifying SHA-256...'
              : file.integrityStatus === 'tampered'
              ? 'Integrity Alert'
              : 'AES-256 Verified'}
          </button>
        </td>

        <td
          className="py-3.5 px-5 text-right whitespace-nowrap"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggle}
              className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-gray-100 hover:bg-gray-200 text-gray-700 cursor-pointer transition-colors"
              title="Inspect chunk distribution"
            >
              {isExpanded ? 'Hide Chunks' : 'Inspect'}
            </button>

            <button
              type="button"
              disabled={isDownloading}
              onClick={onDownload}
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 text-white cursor-pointer transition-colors"
              title="Trigger live reassembly from online nodes"
            >
              {isDownloading ? 'Reassembling...' : 'Download'}
            </button>

            <button
              type="button"
              onClick={onOpenShare}
              className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-100 cursor-pointer transition-colors"
              title="Share & Access Control"
            >
              Share
            </button>

            <button
              type="button"
              onClick={onSoftDelete}
              className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-100 cursor-pointer transition-colors"
              title="Move to Trash (30-day retention)"
            >
              Delete
            </button>
          </div>
        </td>
      </tr>

      {isExpanded && (
        <tr className="bg-slate-50/80">
          <td colSpan={5} className="px-6 py-4 border-t border-blue-100">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3 pb-3 border-b border-gray-200/80">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="font-black text-gray-800">
                  Chunk Distribution Map ({chunkCount} Fragments)
                </span>
                <span className="px-2 py-0.5 rounded-md bg-white border border-gray-200 font-semibold text-gray-600">
                  Chunk Size: {formatBytes(file.chunkSize)}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-white border border-gray-200 font-semibold text-gray-600">
                  Cipher: {file.algorithm || 'AES-256-GCM'}
                </span>
              </div>

              {file.fileSha256 && (
                <div className="text-[11px] font-mono bg-white border border-gray-200 px-2.5 py-1 rounded-lg text-gray-600">
                  SHA-256: {file.fileSha256.slice(0, 20)}…{file.fileSha256.slice(-8)}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {(file.chunks || []).map((chunk) => {
                const onlineReplicas = (chunk.replicas || []).filter(
                  (r) => nodeStatusMap.get(r.nodeId) === 'online'
                );
                const hasAvailableReplica = onlineReplicas.length > 0;

                return (
                  <div
                    key={chunk.chunkId}
                    className={`rounded-xl border p-3 bg-white ${
                      hasAvailableReplica ? 'border-gray-200' : 'border-rose-300 bg-rose-50/30'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs font-black text-gray-800">
                        Chunk #{chunk.chunkIndex + 1}
                      </span>
                      <span className="text-[10px] font-bold text-gray-400">
                        {formatBytes(chunk.encryptedSize)}
                      </span>
                    </div>

                    <p className="text-[10px] font-mono text-gray-400 truncate mb-2">
                      SHA: {chunk.encryptedSha256?.slice(0, 14)}…
                    </p>

                    <div className="flex flex-wrap gap-1.5">
                      {(chunk.replicas || []).map((replica, idx) => {
                        const isOnline = nodeStatusMap.get(replica.nodeId) === 'online';
                        return (
                          <span
                            key={`${chunk.chunkId}-${replica.nodeId}-${idx}`}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                              isOnline
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-rose-50 text-rose-700 border-rose-200'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                isOnline ? 'bg-emerald-500' : 'bg-rose-500'
                              }`}
                            />
                            {replica.nodeName} ({replica.role})
                          </span>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
