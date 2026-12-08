import { useRef, useState } from 'react';
import { formatBytes } from './formatters.js';

const STAGES = [
  ['chunking', 'Split'],
  ['encrypting', 'Encrypt'],
  ['hashing', 'Check'],
  ['distributing', 'Store on nodes'],
];

export default function UploadPipelineZone({
  isUploading,
  activeFileName,
  activeFileSize,
  pipelineState,
  onUploadFiles,
}) {
  const inputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);

  const acceptFiles = (files) => {
    const selected = Array.from(files || []);
    if (selected.length) onUploadFiles(selected);
  };

  return (
    <section
      onDragOver={(event) => { event.preventDefault(); if (!isUploading) setIsDragging(true); }}
      onDragLeave={(event) => { event.preventDefault(); setIsDragging(false); }}
      onDrop={(event) => { event.preventDefault(); setIsDragging(false); if (!isUploading) acceptFiles(event.dataTransfer.files); }}
      onClick={() => !isUploading && inputRef.current?.click()}
      className={`rounded-2xl border-2 border-dashed p-6 sm:p-8 text-center transition-colors ${
        isUploading ? 'cursor-wait border-blue-200 bg-blue-50/50' :
        isDragging ? 'cursor-copy border-blue-500 bg-blue-50' :
        'cursor-pointer border-gray-300 bg-white hover:border-blue-400 hover:bg-blue-50/30'
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        multiple
        className="hidden"
        disabled={isUploading}
        onChange={(event) => { acceptFiles(event.target.files); event.target.value = ''; }}
      />
      <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-blue-600 text-white text-2xl">↑</div>
      <h2 className="mt-3 text-base font-bold text-gray-900">
        {isUploading ? 'Adding files to your vault' : 'Drop files here to upload'}
      </h2>
      <p className="mt-1 text-xs text-gray-500">
        {isUploading
          ? `${activeFileName} · ${formatBytes(activeFileSize)}`
          : 'or click to browse · files are split, encrypted, and stored across nodes · up to 50 MB each'}
      </p>

      {isUploading && (
        <div className="mx-auto mt-5 grid max-w-3xl grid-cols-2 gap-2 sm:grid-cols-4">
          {STAGES.map(([key, label]) => {
            const status = pipelineState?.[key]?.status || 'idle';
            const done = status === 'completed';
            const current = status === 'in_progress';
            return (
              <div key={key} className={`rounded-lg px-3 py-2 text-xs font-semibold ${
                done ? 'bg-emerald-100 text-emerald-800' : current ? 'bg-blue-100 text-blue-800' : 'bg-gray-100 text-gray-500'
              }`}>
                {done ? '✓ ' : current ? '• ' : ''}{label}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
