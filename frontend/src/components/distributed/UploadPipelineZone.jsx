import { useRef, useState } from 'react';
import { formatBytes } from './formatters.js';

const PIPELINE_STEPS = [
  { key: 'chunking', step: 1, title: '1. Chunking', subtitle: 'Splitting file into shards' },
  { key: 'encrypting', step: 2, title: '2. AES-256 Encrypting', subtitle: '256-bit GCM per chunk' },
  { key: 'hashing', step: 3, title: '3. SHA-256 Hashing', subtitle: 'Digest & integrity seal' },
  { key: 'distributing', step: 4, title: '4. Distributing to Nodes', subtitle: 'Replicating across cluster' },
];

export default function UploadPipelineZone({
  isUploading,
  activeFileName,
  activeFileSize,
  pipelineState,
  onUploadFiles,
}) {
  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef(null);

  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isUploading) setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (isUploading) return;
    const droppedFiles = Array.from(e.dataTransfer.files || []);
    if (droppedFiles.length > 0) {
      onUploadFiles(droppedFiles);
    }
  };

  const handleFileChange = (e) => {
    const selected = Array.from(e.target.files || []);
    if (selected.length > 0) {
      onUploadFiles(selected);
    }
    e.target.value = '';
  };

  return (
    <div className="bg-white rounded-2xl border border-gray-200/80 shadow-sm p-5">
      <div className="flex flex-col lg:flex-row gap-6 items-stretch">
        {/* Drop Zone */}
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => !isUploading && inputRef.current?.click()}
          className={`lg:w-5/12 rounded-2xl border-2 border-dashed p-6 flex flex-col items-center justify-center text-center transition-all select-none ${
            isUploading
              ? 'border-blue-300 bg-blue-50/40 cursor-wait'
              : isDragging
              ? 'border-blue-600 bg-blue-50 scale-[1.01] cursor-copy'
              : 'border-gray-300 hover:border-blue-500 hover:bg-blue-50/30 cursor-pointer'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            multiple
            className="hidden"
            onChange={handleFileChange}
            disabled={isUploading}
          />

          <div
            className={`w-12 h-12 rounded-2xl flex items-center justify-center mb-3 transition-colors ${
              isUploading || isDragging
                ? 'bg-blue-600 text-white'
                : 'bg-blue-50 text-blue-600'
            }`}
          >
            <svg
              className="w-6 h-6"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 16V4m0 0l-4 4m4-4l4 4M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2"
              />
            </svg>
          </div>

          {isUploading ? (
            <>
              <p className="text-sm font-black text-blue-700">
                Securing & Distributing...
              </p>
              <p className="text-xs text-gray-600 font-semibold mt-1 truncate max-w-full px-2">
                {activeFileName} ({formatBytes(activeFileSize)})
              </p>
            </>
          ) : (
            <>
              <p className="text-sm font-black text-gray-800">
                Drag & drop files to distribute across nodes
              </p>
              <p className="text-xs text-gray-500 mt-1">
                or <span className="text-blue-600 font-bold underline">browse files</span>{' '}
                (up to 50 MB each • all file types supported)
              </p>
            </>
          )}
        </div>

        {/* Live 4-Step Pipeline Tracker */}
        <div className="lg:w-7/12 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-sm font-black text-gray-900 uppercase tracking-wide">
                Live Security & Distribution Pipeline
              </h3>
              <p className="text-xs text-gray-400 font-medium">
                Real-time cryptographic telemetry from the storage engine
              </p>
            </div>
            {activeFileName && (
              <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-gray-100 text-gray-700 truncate max-w-[200px]">
                {activeFileName}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            {PIPELINE_STEPS.map((s) => {
              const stageData = pipelineState?.[s.key] || {
                status: 'idle',
                progress: 0,
                detail: s.subtitle,
              };

              const isDone = stageData.status === 'completed';
              const isActive = stageData.status === 'in_progress';
              const isError = stageData.status === 'error';

              return (
                <div
                  key={s.key}
                  className={`rounded-xl border p-3 transition-all flex flex-col justify-between ${
                    isError
                      ? 'border-rose-300 bg-rose-50/70'
                      : isDone
                      ? 'border-emerald-200 bg-emerald-50/50'
                      : isActive
                      ? 'border-blue-400 bg-blue-50/60 shadow-sm'
                      : 'border-gray-200 bg-gray-50/60'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-1.5 mb-1.5">
                      <span
                        className={`text-xs font-extrabold ${
                          isError
                            ? 'text-rose-700'
                            : isDone
                            ? 'text-emerald-700'
                            : isActive
                            ? 'text-blue-700'
                            : 'text-gray-600'
                        }`}
                      >
                        {s.title}
                      </span>

                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black shrink-0 ${
                          isError
                            ? 'bg-rose-600 text-white'
                            : isDone
                            ? 'bg-emerald-600 text-white'
                            : isActive
                            ? 'bg-blue-600 text-white animate-pulse'
                            : 'bg-gray-200 text-gray-500'
                        }`}
                      >
                        {isError ? '!' : isDone ? '✓' : s.step}
                      </span>
                    </div>

                    <p className="text-[11px] text-gray-500 font-medium leading-snug min-h-[2.25rem]">
                      {stageData.detail || s.subtitle}
                    </p>
                  </div>

                  <div className="mt-2.5">
                    <div className="w-full h-1.5 bg-gray-200/80 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          isError
                            ? 'bg-rose-500'
                            : isDone
                            ? 'bg-emerald-500'
                            : isActive
                            ? 'bg-blue-600'
                            : 'bg-transparent'
                        }`}
                        style={{ width: `${stageData.progress || 0}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
