export function formatBytes(bytes = 0) {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, idx);
  return `${value >= 10 || idx === 0 ? value.toFixed(1) : value.toFixed(2)} ${units[idx]}`;
}

export function formatDateTime(dateInput) {
  if (!dateInput) return '—';
  const d = new Date(dateInput);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatCountdown(purgeAt, nowMs = Date.now()) {
  if (!purgeAt) return { label: '30d 00h 00m 00s', pctRemaining: 100, expired: false };
  const targetMs = new Date(purgeAt).getTime();
  const diffMs = Math.max(0, targetMs - nowMs);
  const totalWindowMs = 30 * 24 * 60 * 60 * 1000;
  const pctRemaining = Math.min(100, Math.max(0, (diffMs / totalWindowMs) * 100));

  if (diffMs === 0) {
    return { label: 'Purge pending on next sweep', pctRemaining: 0, expired: true };
  }

  const days = Math.floor(diffMs / (24 * 60 * 60 * 1000));
  const hours = Math.floor((diffMs % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
  const mins = Math.floor((diffMs % (60 * 60 * 1000)) / (60 * 1000));
  const secs = Math.floor((diffMs % (60 * 1000)) / 1000);

  const pad = (n) => String(n).padStart(2, '0');
  return {
    label: `${days}d ${pad(hours)}h ${pad(mins)}m ${pad(secs)}s`,
    pctRemaining,
    expired: false,
  };
}

const IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'];
const DOC_EXTS = ['pdf', 'doc', 'docx', 'txt', 'md', 'pages', 'csv', 'xlsx'];
const ARCHIVE_CODE_EXTS = ['zip', 'rar', 'tar', 'gz', 'js', 'jsx', 'ts', 'tsx', 'json', 'py'];

export function getFileCategory(filetype = '') {
  const ext = filetype.toLowerCase();
  if (IMAGE_EXTS.includes(ext)) return 'images';
  if (DOC_EXTS.includes(ext)) return 'documents';
  if (ARCHIVE_CODE_EXTS.includes(ext)) return 'archives';
  return 'others';
}
