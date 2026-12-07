import { useState } from 'react';

export default function ShareAccessModal({ file, onClose, onSaveShare }) {
  const [accessLevel, setAccessLevel] = useState(file.accessLevel || 'private');
  const [expiresInDays, setExpiresInDays] = useState('7');
  const [collaborators, setCollaborators] = useState(file.sharedWith || []);
  const [newEmail, setNewEmail] = useState('');
  const [newPermission, setNewPermission] = useState('download');
  const [isSaving, setIsSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  const shareUrl = file.shareToken
    ? `${window.location.origin}/shared/${file.shareToken}`
    : '';

  const handleAddCollaborator = () => {
    const clean = newEmail.trim().toLowerCase();
    if (!clean || collaborators.some((c) => c.email === clean)) return;
    setCollaborators((prev) => [
      ...prev,
      { email: clean, permission: newPermission, addedAt: new Date().toISOString() },
    ]);
    setNewEmail('');
    if (accessLevel === 'private') {
      setAccessLevel('restricted');
    }
  };

  const handleRemoveCollaborator = (email) => {
    setCollaborators((prev) => prev.filter((c) => c.email !== email));
  };

  const handleCopy = async () => {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSave = async (regenerateToken = false) => {
    setIsSaving(true);
    try {
      await onSaveShare(file._id, {
        accessLevel,
        sharedWith: collaborators,
        expiresInDays: expiresInDays === 'never' ? null : Number(expiresInDays),
        regenerateToken,
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-gray-200 w-full max-w-lg overflow-hidden">
        <div className="p-5 border-b border-gray-100 flex items-center justify-between">
          <div>
            <h3 className="text-lg font-black text-gray-900">
              Share & Access Control
            </h3>
            <p className="text-xs text-gray-500 font-semibold truncate max-w-xs">
              {file.filename}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-600 font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Access Level */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-gray-400 mb-2">
              Access Policy
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'private', label: 'Private', desc: 'Owner only' },
                { id: 'restricted', label: 'Restricted', desc: 'Listed emails' },
                { id: 'public_link', label: 'Public Link', desc: 'Anyone with token' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setAccessLevel(opt.id)}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    accessLevel === opt.id
                      ? 'border-blue-600 bg-blue-50/60 text-blue-700'
                      : 'border-gray-200 hover:border-gray-300 text-gray-700'
                  }`}
                >
                  <p className="text-xs font-black">{opt.label}</p>
                  <p className="text-[10px] text-gray-500">{opt.desc}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Public Link Box */}
          {accessLevel === 'public_link' && (
            <div className="bg-blue-50/50 border border-blue-100 rounded-xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-blue-800">
                  Encrypted Share Link
                </span>
                <select
                  value={expiresInDays}
                  onChange={(e) => setExpiresInDays(e.target.value)}
                  className="text-xs font-semibold border border-blue-200 bg-white rounded-lg px-2 py-1 outline-none"
                >
                  <option value="1">Expires in 1 day</option>
                  <option value="7">Expires in 7 days</option>
                  <option value="30">Expires in 30 days</option>
                  <option value="never">No expiration</option>
                </select>
              </div>

              {shareUrl ? (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={shareUrl}
                    className="flex-1 text-xs font-mono bg-white border border-blue-200 rounded-lg px-2.5 py-2 text-gray-700"
                  />
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="px-3 py-2 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
                  >
                    {copied ? 'Copied!' : 'Copy'}
                  </button>
                </div>
              ) : (
                <p className="text-xs text-blue-700">
                  Click &ldquo;Save Access Policy&rdquo; to generate a secure share link.
                </p>
              )}
            </div>
          )}

          {/* Collaborators */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-gray-400 mb-2">
              Authorized Users ({collaborators.length})
            </label>
            <div className="flex gap-2 mb-2.5">
              <input
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="collaborator@gmail.com"
                className="flex-1 text-xs font-semibold border border-gray-200 rounded-xl px-3 py-2 outline-none focus:border-blue-500"
              />
              <select
                value={newPermission}
                onChange={(e) => setNewPermission(e.target.value)}
                className="text-xs font-semibold border border-gray-200 rounded-xl px-2 py-2 outline-none"
              >
                <option value="download">Download</option>
                <option value="view">View</option>
              </select>
              <button
                type="button"
                onClick={handleAddCollaborator}
                className="px-3 py-2 rounded-xl text-xs font-bold bg-gray-900 hover:bg-black text-white cursor-pointer"
              >
                Add
              </button>
            </div>

            {collaborators.length > 0 && (
              <div className="max-h-32 overflow-y-auto space-y-1.5">
                {collaborators.map((c) => (
                  <div
                    key={c.email}
                    className="flex items-center justify-between bg-gray-50 border border-gray-200 rounded-lg px-3 py-1.5 text-xs"
                  >
                    <span className="font-semibold text-gray-800">{c.email}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-bold uppercase text-blue-600">
                        {c.permission}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveCollaborator(c.email)}
                        className="text-rose-500 hover:text-rose-700 font-bold cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="p-4 bg-gray-50 border-t border-gray-100 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-white border border-gray-200 text-gray-600 hover:bg-gray-100 cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={() => handleSave(false)}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 text-white cursor-pointer"
          >
            {isSaving ? 'Saving...' : 'Save Access Policy'}
          </button>
        </div>
      </div>
    </div>
  );
}
