import { useEffect, useState } from 'react';

const GMAIL_PATTERN = /^[a-z0-9.]+@gmail\.com$/;
const PREVIEWABLE_EXTENSIONS = [
  'pdf', 'png', 'jpg', 'jpeg', 'bmp', 'gif', 'webp', 'svg', 'avif',
  'txt', 'md', 'csv', 'json', 'mp3', 'wav', 'ogg', 'mp4', 'webm', 'mov',
];

function supportsPreview(file) {
  const extension = file.filetype?.toLowerCase();
  const mimeType = file.mimeType || '';
  return PREVIEWABLE_EXTENSIONS.includes(extension) ||
    mimeType.startsWith('image/') || mimeType.startsWith('audio/') ||
    mimeType.startsWith('video/') || mimeType === 'application/pdf' ||
    mimeType.startsWith('text/plain') || mimeType.startsWith('text/csv') ||
    mimeType.startsWith('application/json');
}

export default function ShareAccessModal({ file, onClose, onSaveShare, onValidateUser }) {
  const [collaborators, setCollaborators] = useState(() =>
    (file.sharingEnabled ? file.sharedWith || [] : []).map((person) => ({
      ...person,
      permission: person.permission === 'download' ? 'download' : 'view',
    }))
  );
  const [newEmail, setNewEmail] = useState('');
  const [newPermission, setNewPermission] = useState('download');
  const [userCheck, setUserCheck] = useState({ email: '', status: 'idle' });
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const normalizedEmail = newEmail.trim().toLowerCase();
  const alreadyAdded = collaborators.some((person) => person.email.toLowerCase() === normalizedEmail);
  const canPreviewFile = supportsPreview(file);

  useEffect(() => {
    if (!normalizedEmail) {
      setUserCheck({ email: '', status: 'idle' });
      return undefined;
    }
    if (alreadyAdded) {
      setUserCheck({ email: normalizedEmail, status: 'duplicate' });
      return undefined;
    }
    if (!GMAIL_PATTERN.test(normalizedEmail)) {
      setUserCheck({ email: normalizedEmail, status: 'invalid' });
      return undefined;
    }

    let cancelled = false;
    setUserCheck({ email: normalizedEmail, status: 'checking' });
    const timer = window.setTimeout(async () => {
      try {
        const result = await onValidateUser(file._id, normalizedEmail);
        if (!cancelled) {
          setUserCheck({
            email: normalizedEmail,
            registeredEmail: result?.email || normalizedEmail,
            status: result?.self ? 'self' : result?.exists ? 'found' : 'missing',
          });
        }
      } catch {
        if (!cancelled) setUserCheck({ email: normalizedEmail, status: 'error' });
      }
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [alreadyAdded, file._id, normalizedEmail, onValidateUser]);

  const addCollaborator = () => {
    if (userCheck.email !== normalizedEmail || userCheck.status !== 'found' || alreadyAdded) return;
    setCollaborators((current) => [
      ...current,
      { email: normalizedEmail, permission: newPermission, addedAt: new Date().toISOString() },
    ]);
    setNewEmail('');
    setSaveError('');
  };

  const handleSave = async () => {
    setIsSaving(true);
    setSaveError('');
    try {
      await onSaveShare(file._id, { sharedWith: collaborators });
    } catch (error) {
      const message = error.response?.data?.message;
      setSaveError(Array.isArray(message) ? message[0] : message || 'Could not save sharing settings.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-gray-200 w-full max-w-lg overflow-hidden">
        <div className="p-5 border-b border-gray-100 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-lg font-black text-gray-900">Share with users</h3>
            <p className="text-xs text-gray-500 font-semibold truncate">{file.filename}</p>
          </div>
          <button type="button" onClick={onClose} className="w-8 h-8 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-600 font-bold cursor-pointer">✕</button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs text-gray-600">Only active registered Gmail accounts can be added. Choose preview-only or download access for each person.</p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="email"
              value={newEmail}
              onChange={(event) => setNewEmail(event.target.value.toLowerCase())}
              onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addCollaborator(); } }}
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              placeholder="Registered user Gmail"
              className="min-w-0 flex-1 text-sm border border-gray-200 rounded-xl px-3 py-2 outline-none focus:border-blue-500"
            />
            <select value={newPermission} onChange={(event) => setNewPermission(event.target.value)} className="text-sm border border-gray-200 rounded-xl px-3 py-2 outline-none">
              <option value="download">Can download</option>
              <option value="view" disabled={!canPreviewFile}>Can preview only</option>
            </select>
            <button
              type="button"
              onClick={addCollaborator}
              disabled={userCheck.email !== normalizedEmail || userCheck.status !== 'found' || alreadyAdded}
              className="px-4 py-2 rounded-xl text-sm font-bold bg-gray-900 hover:bg-black disabled:bg-gray-300 disabled:cursor-not-allowed text-white cursor-pointer"
            >Add</button>
          </div>

          <p className={`text-[11px] ${['missing', 'invalid', 'error', 'self'].includes(userCheck.status) ? 'text-rose-600' : 'text-gray-500'}`}>
            {userCheck.status === 'checking' && 'Checking registered account…'}
            {userCheck.status === 'found' && `Account confirmed: ${userCheck.registeredEmail || normalizedEmail}`}
            {userCheck.status === 'missing' && 'No active registered account uses this Gmail.'}
            {userCheck.status === 'self' && 'That is your account. Enter another user’s Gmail.'}
            {userCheck.status === 'invalid' && 'Enter a valid Gmail address.'}
            {userCheck.status === 'duplicate' && 'This user already has access.'}
            {userCheck.status === 'error' && 'Could not check this account. Try again.'}
            {userCheck.status === 'idle' && 'The Add button becomes available when an account is confirmed.'}
          </p>
          {saveError && <p className="text-xs text-rose-600 font-semibold">{saveError}</p>}

          <div className="max-h-64 overflow-y-auto space-y-2">
            {collaborators.length === 0 ? (
              <p className="rounded-xl bg-gray-50 border border-gray-100 p-4 text-xs text-gray-500">No one has access yet.</p>
            ) : collaborators.map((person) => (
              <div key={person.email} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2">
                <span className="min-w-0 truncate text-sm font-semibold text-gray-800">{person.email}</span>
                <div className="flex items-center gap-2">
                  <select
                    value={person.permission === 'download' ? 'download' : 'view'}
                    onChange={(event) => setCollaborators((current) => current.map((item) => item.email === person.email ? { ...item, permission: event.target.value } : item))}
                    className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 bg-white"
                  >
                    <option value="download">Can download</option>
                    <option value="view" disabled={!canPreviewFile}>Can preview only</option>
                  </select>
                  <button type="button" onClick={() => setCollaborators((current) => current.filter((item) => item.email !== person.email))} className="text-xs font-bold text-rose-600 hover:text-rose-800 cursor-pointer">Remove</button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="p-4 bg-gray-50 border-t border-gray-100 flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-sm font-bold bg-white border border-gray-200 text-gray-600 hover:bg-gray-100 cursor-pointer">Cancel</button>
          <button type="button" disabled={isSaving} onClick={handleSave} className="px-4 py-2 rounded-xl text-sm font-bold bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 text-white cursor-pointer">
            {isSaving ? 'Saving…' : 'Save sharing'}
          </button>
        </div>
      </div>
    </div>
  );
}
