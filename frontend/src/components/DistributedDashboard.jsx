import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router';
import useAuthStore from '../store/useAuthStore.js';
import { API_URLS } from '../config/api.js';
import logo from '../assets/logo.png';
import StorageOverviewCards from './distributed/StorageOverviewCards.jsx';
import UploadPipelineZone from './distributed/UploadPipelineZone.jsx';
import FileExplorerTable from './distributed/FileExplorerTable.jsx';
import TrashRetentionMonitor from './distributed/TrashRetentionMonitor.jsx';
import SecurityAuditLog from './distributed/SecurityAuditLog.jsx';
import ShareAccessModal from './distributed/ShareAccessModal.jsx';

const INITIAL_PIPELINE = {
  chunking: { status: 'idle', progress: 0, detail: 'Splitting file into shards' },
  encrypting: { status: 'idle', progress: 0, detail: '256-bit GCM per chunk' },
  hashing: { status: 'idle', progress: 0, detail: 'Digest & integrity seal' },
  distributing: { status: 'idle', progress: 0, detail: 'Replicating across cluster' },
};

export default function DistributedDashboard() {
  const navigate = useNavigate();
  const { user, logoutUser } = useAuthStore();
  const userId = user?._id;

  const firstName = user?.firstName || 'User';
  const lastName = user?.lastName || '';
  const email = user?.email || '';
  const initial = firstName.charAt(0).toUpperCase();

  const [overview, setOverview] = useState(null);
  const [activeFiles, setActiveFiles] = useState([]);
  const [sharedFiles, setSharedFiles] = useState([]);
  const [trashedFiles, setTrashedFiles] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [loading, setLoading] = useState(() => Boolean(userId));

  const [isUploading, setIsUploading] = useState(false);
  const [activeUploadName, setActiveUploadName] = useState('');
  const [activeUploadSize, setActiveUploadSize] = useState(0);
  const [pipelineState, setPipelineState] = useState(INITIAL_PIPELINE);

  const [togglingNodeId, setTogglingNodeId] = useState(null);
  const [downloadingId, setDownloadingId] = useState(null);
  const [verifyingId, setVerifyingId] = useState(null);
  const [distributingId, setDistributingId] = useState(null);
  const [trashBusyId, setTrashBusyId] = useState(null);
  const [shareModalFile, setShareModalFile] = useState(null);

  const [banner, setBanner] = useState(null); // { type: 'success' | 'error' | 'info', text }

  const showBanner = (type, text) => {
    setBanner({ type, text });
  };

  const fetchAllData = useCallback(async ({ quiet = false } = {}) => {
    if (!userId) return;

    try {
      const [overviewRes, filesRes, logsRes] = await Promise.all([
        axios.get(API_URLS.STORAGE_OVERVIEW(userId), { withCredentials: true }),
        axios.get(API_URLS.STORAGE_FILES(userId), { withCredentials: true }),
        axios.get(API_URLS.STORAGE_AUDIT_LOGS(userId), { withCredentials: true }),
      ]);

      setOverview(overviewRes.data.payload);
      setActiveFiles(filesRes.data.payload?.activeFiles || []);
      setSharedFiles(filesRes.data.payload?.sharedFiles || []);
      setTrashedFiles(filesRes.data.payload?.trashedFiles || []);
      setAuditLogs(logsRes.data.payload || []);
    } catch (err) {
      console.error(err);
      if (!quiet) showBanner('error', 'Failed to sync distributed storage cluster.');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    fetchAllData();
  }, [fetchAllData]);

  useEffect(() => {
    if (!userId) return undefined;
    const intervalId = window.setInterval(() => fetchAllData({ quiet: true }), 15000);
    return () => window.clearInterval(intervalId);
  }, [fetchAllData, userId]);

  const handleLogout = async () => {
    try {
      await axios.post(API_URLS.LOGOUT, {}, { withCredentials: true });
    } catch {
      // Ignore network errors during logout
    }
    logoutUser();
    navigate('/login');
  };

  const handleToggleNode = async (nodeId) => {
    try {
      setTogglingNodeId(nodeId);
      const res = await axios.patch(
        API_URLS.STORAGE_NODE_TOGGLE(nodeId),
        { userId },
        { withCredentials: true }
      );
      showBanner('info', res.data.message || `${nodeId} status updated`);
      await fetchAllData();
    } catch (err) {
      showBanner(
        'error',
        err.response?.data?.message?.[0] || 'Could not toggle node status.'
      );
    } finally {
      setTogglingNodeId(null);
    }
  };

  const uploadSingleWithPipeline = async (file) => {
    setActiveUploadName(file.name);
    setActiveUploadSize(file.size);
    setPipelineState({
      chunking: { status: 'in_progress', progress: 10, detail: 'Uploading payload to cluster...' },
      encrypting: { status: 'idle', progress: 0, detail: 'Waiting for chunking' },
      hashing: { status: 'idle', progress: 0, detail: 'Waiting for encryption' },
      distributing: { status: 'idle', progress: 0, detail: 'Waiting for SHA-256 seal' },
    });

    const formData = new FormData();
    formData.append('file', file);
    formData.append('userId', userId);

    const response = await fetch(API_URLS.STORAGE_UPLOAD_STREAM, {
      method: 'POST',
      credentials: 'include',
      body: formData,
    });

    if (!response.ok) {
      let errMessage = 'Distributed upload failed.';
      try {
        const errJson = await response.json();
        errMessage = Array.isArray(errJson.message)
          ? errJson.message.join(', ')
          : errJson.message || errMessage;
      } catch {
        // fallback message
      }
      throw new Error(errMessage);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (!line.trim()) continue;
        const evt = JSON.parse(line);
        if (evt.type === 'progress' && evt.stage) {
          setPipelineState((prev) => ({
            ...prev,
            [evt.stage]: {
              status: evt.status,
              progress: evt.progress,
              detail: evt.detail,
            },
          }));
        } else if (evt.type === 'error') {
          throw new Error(evt.message || 'Pipeline error');
        }
      }
    }
  };

  const handleUploadFiles = async (fileList) => {
    if (!userId) {
      showBanner('error', 'User session missing. Please log in again.');
      return;
    }

    setIsUploading(true);
    setBanner(null);

    try {
      for (const file of fileList) {
        await uploadSingleWithPipeline(file);
      }
      showBanner(
        'success',
        fileList.length === 1
          ? `${fileList[0].name} encrypted, hashed, and distributed across nodes!`
          : `${fileList.length} files encrypted, hashed, and distributed across nodes!`
      );
      await fetchAllData();
    } catch (err) {
      console.error(err);
      showBanner('error', err.message || 'Upload pipeline failed.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleDownload = async (file) => {
    try {
      setDownloadingId(file._id);
      setBanner(null);

      const response = await fetch(API_URLS.STORAGE_DOWNLOAD(file._id), {
        credentials: 'include',
      });

      if (!response.ok) {
        let msg = 'Reassembly failed.';
        try {
          const j = await response.json();
          msg = Array.isArray(j.message) ? j.message.join(', ') : j.message || msg;
        } catch {
          // ignore
        }
        throw new Error(msg);
      }

      const failoverUsed = response.headers.get('X-Failover-Used') === 'true';
      const nodesUsed = response.headers.get('X-Nodes-Used') || 'cluster nodes';

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', file.filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);

      showBanner(
        failoverUsed ? 'info' : 'success',
        failoverUsed
          ? `Reassembled ${file.filename} via replica failover from ${nodesUsed} (SHA-256 verified)!`
          : `Reassembled & verified ${file.filename} from ${nodesUsed}!`
      );
      await fetchAllData();
    } catch (err) {
      showBanner('error', err.message || 'Failed to reassemble file.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleVerifyIntegrity = async (file) => {
    try {
      setVerifyingId(file._id);
      const res = await axios.post(
        API_URLS.STORAGE_VERIFY(file._id),
        {},
        { withCredentials: true }
      );
      const report = res.data.payload;
      showBanner(
        'success',
        report.chunksVerified > 0
          ? `SHA-256 Verified: ${report.chunksVerified} chunks checked on ${report.nodesUsed.join(', ')}${
              report.failoverUsed ? ' (replica failover active)' : ''
            }`
          : res.data.message || 'File verified.'
      );
      await fetchAllData();
    } catch (err) {
      showBanner(
        'error',
        err.response?.data?.message?.[0] || 'Integrity check failed.'
      );
    } finally {
      setVerifyingId(null);
    }
  };

  const handleDistributeClassic = async (file) => {
    try {
      setDistributingId(file._id);
      setBanner(null);
      const res = await axios.post(
        API_URLS.STORAGE_DISTRIBUTE(file._id),
        {},
        { withCredentials: true }
      );
      showBanner('success', res.data.message || 'File encrypted and distributed to nodes!');
      await fetchAllData();
    } catch (err) {
      showBanner(
        'error',
        err.response?.data?.message?.[0] || 'Failed to encrypt and distribute file.'
      );
    } finally {
      setDistributingId(null);
    }
  };

  const handleSaveShare = async (fileId, sharePayload) => {
    try {
      const res = await axios.patch(API_URLS.STORAGE_SHARE(fileId), sharePayload, {
        withCredentials: true,
      });
      setShareModalFile(null);
      showBanner('success', res.data.message || 'Sharing settings saved.');
      await fetchAllData();
    } catch (err) {
      showBanner('error', err.response?.data?.message?.[0] || 'Could not save sharing settings.');
      throw err;
    }
  };

  const handleValidateShareUser = useCallback(async (fileId, emailAddress) => {
    const res = await axios.post(
      API_URLS.STORAGE_SHARE_VALIDATE_USER(fileId),
      { email: emailAddress },
      { withCredentials: true }
    );
    return res.data.payload;
  }, []);

  const handleSoftDelete = async (file) => {
    try {
      const res = await axios.delete(API_URLS.STORAGE_TRASH(file._id), {
        withCredentials: true,
      });
      showBanner('info', res.data.message);
      await fetchAllData();
    } catch (err) {
      showBanner(
        'error',
        err.response?.data?.message?.[0] || 'Failed to move file to Trash.'
      );
    }
  };

  const handleRestore = async (file) => {
    try {
      setTrashBusyId(file._id);
      const res = await axios.post(
        API_URLS.STORAGE_RESTORE(file._id),
        {},
        { withCredentials: true }
      );
      showBanner('success', res.data.message);
      await fetchAllData();
    } catch (err) {
      showBanner(
        'error',
        err.response?.data?.message?.[0] || 'Failed to restore file.'
      );
    } finally {
      setTrashBusyId(null);
    }
  };

  const handlePurge = async (file) => {
    if (
      !window.confirm(
        `Permanently purge "${file.filename}" and wipe all encrypted chunks from storage nodes?`
      )
    ) {
      return;
    }

    try {
      setTrashBusyId(file._id);
      const res = await axios.delete(API_URLS.STORAGE_PURGE(file._id), {
        withCredentials: true,
      });
      showBanner('info', res.data.message);
      await fetchAllData();
    } catch (err) {
      showBanner(
        'error',
        err.response?.data?.message?.[0] || 'Failed to purge file.'
      );
    } finally {
      setTrashBusyId(null);
    }
  };

  if (!userId) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-lg border border-gray-200 p-8 max-w-md w-full text-center">
          <img src={logo} alt="CloudVault" className="w-12 h-12 rounded-xl mx-auto mb-4" />
          <h1 className="text-2xl font-black text-gray-900">Session Required</h1>
          <p className="text-sm text-gray-500 mt-2 mb-6">
            Sign in with your CloudVault account to access your distributed AES-256 storage cluster.
          </p>
          <button
            type="button"
            onClick={() => navigate('/login')}
            className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm cursor-pointer transition-colors"
          >
            Go to Login
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Top Navbar */}
      <nav className="w-full bg-white border-b border-gray-200/80 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img src={logo} alt="logo" className="w-9 h-9 rounded-xl shadow-xs" />
            <div className="leading-tight">
              <div className="flex items-center gap-2">
                <h1 className="font-black text-lg tracking-tight text-gray-900 uppercase">
                  Cloud<span className="text-blue-600">Vault</span>
                </h1>
                <span className="hidden sm:inline-block text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-100">
                  Distributed Vault
                </span>
              </div>
              <p className="hidden sm:block text-[11px] font-semibold text-gray-400">
                Files, storage, and activity
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => navigate('/classic')}
              className="hidden md:inline-flex px-3 py-1.5 rounded-xl text-xs font-bold text-gray-600 hover:text-gray-900 bg-gray-100 hover:bg-gray-200 transition-colors cursor-pointer"
            >
              Classic View
            </button>

            <div className="hidden sm:flex flex-col text-right mr-1">
              <span className="text-xs font-bold text-gray-800 capitalize">
                {firstName} {lastName}
              </span>
              <span className="text-[11px] text-gray-400 font-medium truncate max-w-[170px]">
                {email}
              </span>
            </div>

            <button
              type="button"
              onClick={() => navigate('/profile')}
              className="w-9 h-9 rounded-xl bg-blue-50 hover:bg-blue-600 text-blue-600 hover:text-white font-black text-sm flex items-center justify-center border border-blue-100 cursor-pointer transition-all uppercase"
              title="Account Profile"
            >
              {initial}
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="bg-gray-50 hover:bg-red-50 text-gray-600 hover:text-red-600 font-bold text-xs py-2 px-3 rounded-xl border border-gray-200 hover:border-red-100 transition-all cursor-pointer"
            >
              Logout
            </button>
          </div>
        </div>
      </nav>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Alert Banner */}
        {banner && (
          <div
            className={`px-4 py-3 rounded-xl border text-xs font-bold flex items-center justify-between gap-4 ${
              banner.type === 'error'
                ? 'bg-rose-50 text-rose-700 border-rose-200'
                : banner.type === 'info'
                ? 'bg-blue-50 text-blue-700 border-blue-200'
                : 'bg-emerald-50 text-emerald-700 border-emerald-200'
            }`}
          >
            <span>{banner.text}</span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="opacity-60 hover:opacity-100 cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}

        {loading ? (
          <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center text-sm font-bold text-gray-500">
            Connecting to distributed storage nodes...
          </div>
        ) : (
          <>
            <StorageOverviewCards
              overview={overview}
              togglingNodeId={togglingNodeId}
              onToggleNode={handleToggleNode}
            />

            <UploadPipelineZone
              isUploading={isUploading}
              activeFileName={activeUploadName}
              activeFileSize={activeUploadSize}
              pipelineState={pipelineState}
              onUploadFiles={handleUploadFiles}
            />

            <FileExplorerTable
              files={activeFiles}
              sharedFiles={sharedFiles}
              nodes={overview?.nodes || []}
              downloadingId={downloadingId}
              verifyingId={verifyingId}
              distributingId={distributingId}
              onDownload={handleDownload}
              onVerify={handleVerifyIntegrity}
              onDistribute={handleDistributeClassic}
              onOpenShare={(file) => setShareModalFile(file)}
              onSoftDelete={handleSoftDelete}
              onRefresh={() => fetchAllData()}
            />

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
              <TrashRetentionMonitor
                trashedFiles={trashedFiles}
                scheduler={overview?.scheduler}
                busyId={trashBusyId}
                onRestore={handleRestore}
                onPurge={handlePurge}
              />

              <SecurityAuditLog
                logs={auditLogs}
                onRefresh={fetchAllData}
              />
            </div>
          </>
        )}
      </main>

      {shareModalFile && (
        <ShareAccessModal
          file={shareModalFile}
          onClose={() => setShareModalFile(null)}
          onSaveShare={handleSaveShare}
          onValidateUser={handleValidateShareUser}
        />
      )}

    </div>
  );
}
