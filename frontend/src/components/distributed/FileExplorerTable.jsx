import { useEffect, useMemo, useState } from 'react';
import { API_URLS } from '../../config/api.js';
import { formatBytes, formatDateTime } from './formatters.js';

const IMAGE_TYPES = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'avif'];
const TEXT_TYPES = ['txt', 'md', 'json', 'csv', 'log'];
const ACTION_BUTTON = 'px-3 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-bold text-gray-700 cursor-pointer disabled:opacity-50 disabled:cursor-wait';
const ACTION_BUTTON_PRIMARY = 'px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs font-bold text-white cursor-pointer disabled:opacity-50 disabled:cursor-wait';
const ACTION_BUTTON_DANGER = 'px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-xs font-bold text-rose-700 cursor-pointer';

export default function FileExplorerTable({
  files = [],
  sharedFiles = [],
  nodes = [],
  downloadingId,
  verifyingId,
  distributingId,
  onDownload,
  onVerify,
  onDistribute,
  onOpenShare,
  onSoftDelete,
  onRefresh,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeView, setActiveView] = useState('mine');
  const [inspectedFileId, setInspectedFileId] = useState(null);
  const [previewFile, setPreviewFile] = useState(null);
  const [brokenPreviews, setBrokenPreviews] = useState({});

  const nodeStatusMap = useMemo(
    () => new Map(nodes.map((node) => [node.nodeId, node.status])),
    [nodes]
  );
  useEffect(() => {
    if (files.length === 0 && sharedFiles.length > 0) setActiveView('shared');
  }, [files.length, sharedFiles.length]);

  const currentFiles = activeView === 'shared' ? sharedFiles : files;
  const visibleFiles = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return currentFiles.filter((file) => !query || file.filename?.toLowerCase().includes(query));
  }, [currentFiles, searchQuery]);

  return (
    <section className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
      <div className="p-5 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-gray-900">
            {activeView === 'shared' ? 'Shared with me' : 'Your files'}
          </h2>
          <p className="text-xs text-gray-500 mt-1">
            {currentFiles.length} {currentFiles.length === 1 ? 'file' : 'files'}
            {activeView === 'mine' ? ' · Classic View changes sync here automatically' : ' · Shared by registered users'}
          </p>
          <div className="flex gap-1 mt-3">
            <button type="button" onClick={() => setActiveView('mine')} className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${activeView === 'mine' ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
              My files ({files.length})
            </button>
            <button type="button" onClick={() => setActiveView('shared')} className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${activeView === 'shared' ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
              Shared with me ({sharedFiles.length})
            </button>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Search files"
            aria-label="Search files"
            className="w-full sm:w-52 px-3 py-2 rounded-xl border border-gray-200 text-sm outline-none focus:border-blue-500"
          />
          <button
            type="button"
            onClick={onRefresh}
            className="shrink-0 px-3 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-sm font-bold text-gray-700 cursor-pointer"
            title="Sync files and activity"
          >
            ↻ Sync
          </button>
        </div>
      </div>

      {visibleFiles.length === 0 ? (
        <div className="py-14 px-5 text-center">
          <p className="text-3xl mb-2">📁</p>
          <p className="text-sm font-bold text-gray-800">
            {currentFiles.length === 0
              ? activeView === 'shared' ? 'No files have been shared with you yet' : 'No files yet'
              : 'No files match your search'}
          </p>
          <p className="text-xs text-gray-500 mt-1">
            {activeView === 'shared' ? 'Files shared with your registered account will appear here.' : 'Drop files above or upload them from Classic View.'}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-gray-100">
          {visibleFiles.map((file) => {
            const chunkCount = file.totalChunks || file.chunks?.length || 0;
            const isDistributed = file.storageMode === 'distributed' || chunkCount > 0;
            const previewUrl = API_URLS.STORAGE_PREVIEW(file._id);
            const extension = file.filetype?.toLowerCase() || 'file';
            const isImage = IMAGE_TYPES.includes(extension) || file.mimeType?.startsWith('image/');
            const isInspecting = inspectedFileId === file._id;
            const isSharedWithMe = Boolean(file.isSharedWithMe);
            const canDownload = !isSharedWithMe || file.sharePermission === 'download';
            const isShared = isSharedWithMe || file.sharedWith?.length > 0;

            return (
              <article key={file._id} className="p-4 sm:p-5">
                <div className="flex flex-col lg:flex-row lg:items-center gap-4">
                  <button
                    type="button"
                    onClick={() => setPreviewFile(file)}
                    className="w-full lg:w-28 h-24 shrink-0 rounded-xl overflow-hidden border border-gray-200 bg-gray-50 flex items-center justify-center text-blue-700 cursor-pointer"
                    title={`Preview ${file.filename}`}
                  >
                    {isImage && !brokenPreviews[file._id] ? (
                      <img
                        src={previewUrl}
                        alt={file.filename}
                        loading="lazy"
                        onError={() => setBrokenPreviews((prev) => ({ ...prev, [file._id]: true }))}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="flex flex-col items-center gap-1">
                        <span className="text-2xl">{extension === 'pdf' ? '📄' : '📁'}</span>
                        <span className="text-[10px] font-bold uppercase">{extension}</span>
                      </span>
                    )}
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-bold text-gray-900 truncate max-w-full">{file.filename}</h3>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        isDistributed ? 'bg-emerald-50 text-emerald-700' : 'bg-sky-50 text-sky-700'
                      }`}>
                        {isDistributed ? 'Distributed' : 'Classic upload'}
                      </span>
                      {isShared && <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700">{isSharedWithMe ? 'Shared with you' : 'Shared'}</span>}
                    </div>
                    <p className="text-xs text-gray-500 mt-1">
                      {formatBytes(file.size)} · {formatDateTime(file.createdAt)}
                    </p>
                    <p className="text-xs text-gray-500 mt-1">
                      {isSharedWithMe
                        ? `Shared by ${file.sharedBy || 'a registered user'} · ${canDownload ? 'Can download' : 'Preview only'}`
                        : isDistributed
                        ? `${chunkCount} ${chunkCount === 1 ? 'fragment' : 'fragments'} · ${file.replicationFactor || 1}× copies`
                        : 'Stored from Classic View · ready to encrypt and distribute'}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2 lg:justify-end">
                    <button type="button" onClick={() => setPreviewFile(file)} className={ACTION_BUTTON}>
                      Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => setInspectedFileId(isInspecting ? null : file._id)}
                      className={ACTION_BUTTON}
                    >
                      {isInspecting ? 'Close details' : 'Inspect'}
                    </button>
                    {canDownload && (
                      <button
                        type="button"
                        disabled={downloadingId === file._id}
                        onClick={() => onDownload(file)}
                        className={ACTION_BUTTON_PRIMARY}
                      >
                        {downloadingId === file._id ? 'Preparing…' : 'Download'}
                      </button>
                    )}
                  </div>
                </div>

                {isInspecting && (
                  <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50 p-4">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
                      <div>
                        <h4 className="text-sm font-bold text-gray-900">File details</h4>
                        <p className="text-xs text-gray-500 mt-1">
                          Original size {formatBytes(file.size)}
                          {isDistributed && ` · encrypted storage ${formatBytes(file.encryptedSize)}`}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {isSharedWithMe ? (
                          <span className="px-3 py-2 rounded-xl bg-indigo-50 text-xs font-bold text-indigo-700">
                            {canDownload ? 'Download access' : 'Preview-only access'}
                          </span>
                        ) : isDistributed ? (
                          <button
                            type="button"
                            disabled={verifyingId === file._id}
                            onClick={() => onVerify(file)}
                            className={ACTION_BUTTON}
                          >
                            {verifyingId === file._id ? 'Checking…' : 'Check integrity'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={distributingId === file._id}
                            onClick={() => onDistribute(file)}
                            className={ACTION_BUTTON_PRIMARY}
                          >
                            {distributingId === file._id ? 'Encrypting…' : 'Encrypt & distribute'}
                          </button>
                        )}
                        {!isSharedWithMe && (
                          <>
                            <button type="button" onClick={() => onOpenShare(file)} className={ACTION_BUTTON}>Share</button>
                            <button type="button" onClick={() => onSoftDelete(file)} className={ACTION_BUTTON_DANGER}>Move to Trash</button>
                          </>
                        )}
                      </div>
                    </div>

                    {isDistributed ? (
                      <>
                        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-gray-600 mb-3">
                          <span><strong className="text-gray-900">{chunkCount}</strong> fragments</span>
                          <span>Fragment target: <strong className="text-gray-900">{formatBytes(file.chunkSize)}</strong></span>
                          <span>Copies per fragment: <strong className="text-gray-900">{file.replicationFactor || 1}</strong></span>
                        </div>
                        {file.chunks?.length ? (
                          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                            {file.chunks.map((chunk) => (
                              <div key={chunk.chunkId} className="rounded-lg border border-gray-200 bg-white p-3">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-bold text-gray-800">Fragment {(chunk.chunkIndex ?? 0) + 1}</span>
                                  <span className="text-xs font-semibold text-gray-600">{formatBytes(chunk.encryptedSize)}</span>
                                </div>
                                <div className="flex flex-wrap gap-1.5 mt-2">
                                  {(chunk.replicas || []).map((replica, index) => {
                                    const status = nodeStatusMap.get(replica.nodeId);
                                    const online = status === 'online';
                                    return (
                                      <span
                                        key={`${chunk.chunkId}-${replica.nodeId}-${index}`}
                                        className={`px-2 py-1 rounded-md text-[10px] font-semibold border ${
                                          online ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-gray-100 text-gray-600 border-gray-200'
                                        }`}
                                      >
                                        {replica.nodeName} · {replica.role}{status ? ` · ${online ? 'online' : 'offline'}` : ''}
                                      </span>
                                    );
                                  })}
                                  {(!chunk.replicas || chunk.replicas.length === 0) && (
                                    <span className="text-[10px] text-gray-500">No node copies listed</span>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-gray-500">Fragment placement details are unavailable for this file.</p>
                        )}
                      </>
                    ) : (
                      <p className="text-xs text-gray-600">
                        {isSharedWithMe
                          ? 'This shared file is stored from Classic View and has no node fragment map yet.'
                          : 'This file was added in Classic View. Encrypt and distribute it to create fragments across storage nodes.'}
                      </p>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {previewFile && (
        <PreviewDialog file={previewFile} onClose={() => setPreviewFile(null)} />
      )}
    </section>
  );
}

function PreviewDialog({ file, onClose }) {
  const extension = file.filetype?.toLowerCase() || '';
  const previewUrl = API_URLS.STORAGE_PREVIEW(file._id);
  const mimeType = file.mimeType || '';
  const isImage = IMAGE_TYPES.includes(extension) || mimeType.startsWith('image/');
  const isVideo = mimeType.startsWith('video/') || ['mp4', 'webm', 'mov'].includes(extension);
  const isAudio = mimeType.startsWith('audio/') || ['mp3', 'wav', 'ogg'].includes(extension);
  const canDownload = !file.isSharedWithMe || file.sharePermission === 'download';
  const inlinePreviewUrl = !canDownload && extension === 'pdf'
    ? `${previewUrl}#toolbar=0&navpanes=0`
    : previewUrl;
  return (
    <div
      role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
      className="fixed inset-0 z-50 bg-gray-950/70 flex items-center justify-center p-4"
    >
      <div role="dialog" aria-modal="true" aria-label={`Preview ${file.filename}`} className="w-full max-w-5xl max-h-[90vh] bg-white rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-gray-900 truncate">{file.filename}</h3>
            <p className="text-xs text-gray-500">{formatBytes(file.size)}</p>
          </div>
          <button type="button" onClick={onClose} className={ACTION_BUTTON}>Close</button>
        </div>
        <div className="min-h-[280px] flex-1 bg-gray-50 flex items-center justify-center p-3 overflow-auto">
          {isImage ? (
            <img src={previewUrl} alt={file.filename} className="max-w-full max-h-[75vh] object-contain" />
          ) : isVideo ? (
            <video src={previewUrl} controls controlsList={canDownload ? undefined : 'nodownload'} className="max-w-full max-h-[75vh]" />
          ) : isAudio ? (
            <audio src={previewUrl} controls controlsList={canDownload ? undefined : 'nodownload'} />
          ) : extension === 'pdf' || TEXT_TYPES.includes(extension) ? (
            <iframe src={inlinePreviewUrl} title={`Preview ${file.filename}`} className="w-full h-[72vh] border border-gray-200 bg-white rounded-lg" />
          ) : (
            <div className="text-center p-8">
              <span className="text-4xl">📄</span>
              <p className="mt-3 text-sm font-bold text-gray-800">Preview isn’t available for this file type</p>
              <p className="text-xs text-gray-500 mt-1">You can still download the file.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
