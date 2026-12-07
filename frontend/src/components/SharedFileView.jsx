import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router';
import axios from 'axios';
import { API_URLS } from '../config/api.js';
import { formatBytes, formatDateTime } from './distributed/formatters.js';
import logo from '../assets/logo.png';

export default function SharedFileView() {
  const { shareToken } = useParams();
  const navigate = useNavigate();
  const [fileMeta, setFileMeta] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    const loadShared = async () => {
      try {
        const res = await axios.get(API_URLS.STORAGE_SHARED_INFO(shareToken));
        setFileMeta(res.data.payload);
      } catch (err) {
        setError(
          err.response?.data?.message?.[0] || 'This shared link is invalid or expired.'
        );
      } finally {
        setLoading(false);
      }
    };
    loadShared();
  }, [shareToken]);

  const handleDownload = async () => {
    try {
      setDownloading(true);
      const response = await fetch(API_URLS.STORAGE_SHARED_DOWNLOAD(shareToken));
      if (!response.ok) {
        throw new Error('Could not reassemble shared file.');
      }
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', fileMeta.filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-gray-200 shadow-lg p-8 max-w-md w-full">
        <div className="flex items-center gap-3 mb-6">
          <img src={logo} alt="DigiVault" className="w-10 h-10 rounded-xl" />
          <div>
            <h1 className="font-black text-lg text-gray-900 uppercase">
              Digi<span className="text-blue-600">Vault</span>
            </h1>
            <p className="text-xs font-semibold text-gray-400">
              Encrypted Distributed Share
            </p>
          </div>
        </div>

        {loading ? (
          <p className="text-sm font-semibold text-gray-500">Verifying share token...</p>
        ) : error ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-bold">
              {error}
            </div>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="w-full py-2.5 rounded-xl bg-gray-900 text-white text-sm font-bold cursor-pointer"
            >
              Return Home
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-gray-50 border border-gray-200">
              <p className="text-base font-black text-gray-900 break-all">
                {fileMeta.filename}
              </p>
              <p className="text-xs text-gray-500 font-semibold mt-1">
                {formatBytes(fileMeta.size)} • {fileMeta.totalChunks} AES-256-GCM chunks • Uploaded{' '}
                {formatDateTime(fileMeta.createdAt)}
              </p>
              <span className="inline-block mt-3 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                SHA-256 Verified ({fileMeta.fileSha256?.slice(0, 14)}…)
              </span>
            </div>

            <button
              type="button"
              disabled={downloading}
              onClick={handleDownload}
              className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 text-white font-bold text-sm cursor-pointer transition-colors"
            >
              {downloading
                ? 'Reassembling & Decrypting Chunks...'
                : 'Reassemble & Download File'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
