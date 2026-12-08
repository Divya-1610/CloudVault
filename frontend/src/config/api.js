const API_ROOT =
  import.meta.env.VITE_API_BASE_URL ||
  (import.meta.env.DEV
    ? 'http://localhost:7777'
    : 'https://cloudvaultbackend-n1x9.onrender.com');

export const API_URLS = {
  LOGIN: `${API_ROOT}/user-api/login`,
  REGISTER: `${API_ROOT}/user-api/user`,
  PROFILE_UPDATE: (userId) => `${API_ROOT}/user-api/update/${userId}`,
  FILE_LIST: (userId) => `${API_ROOT}/file-api/list/${userId}`,
  FILE_UPLOAD: `${API_ROOT}/file-api/upload`,
  FILE_DELETE: (fileId) => `${API_ROOT}/file-api/delete/${fileId}`,
  LOGOUT: `${API_ROOT}/user-api/logout`,

  // Distributed Storage API
  STORAGE_OVERVIEW: (userId) => `${API_ROOT}/storage-api/overview/${userId}`,
  STORAGE_NODE_TOGGLE: (nodeId) => `${API_ROOT}/storage-api/nodes/${nodeId}/toggle`,
  STORAGE_UPLOAD: `${API_ROOT}/storage-api/upload`,
  STORAGE_UPLOAD_STREAM: `${API_ROOT}/storage-api/upload?stream=true`,
  STORAGE_FILES: (userId) => `${API_ROOT}/storage-api/files/${userId}`,
  STORAGE_PREVIEW: (fileId) => `${API_ROOT}/storage-api/preview/${fileId}`,
  STORAGE_DOWNLOAD: (fileId) => `${API_ROOT}/storage-api/download/${fileId}`,
  STORAGE_DISTRIBUTE: (fileId) => `${API_ROOT}/storage-api/distribute/${fileId}`,
  STORAGE_VERIFY: (fileId) => `${API_ROOT}/storage-api/verify/${fileId}`,
  STORAGE_SHARE: (fileId) => `${API_ROOT}/storage-api/share/${fileId}`,
  STORAGE_SHARE_VALIDATE_USER: (fileId) => `${API_ROOT}/storage-api/share/${fileId}/validate-user`,
  STORAGE_TRASH: (fileId) => `${API_ROOT}/storage-api/trash/${fileId}`,
  STORAGE_RESTORE: (fileId) => `${API_ROOT}/storage-api/restore/${fileId}`,
  STORAGE_PURGE: (fileId) => `${API_ROOT}/storage-api/purge/${fileId}`,
  STORAGE_AUDIT_LOGS: (userId, action = 'ALL') =>
    `${API_ROOT}/storage-api/audit-logs/${userId}?action=${encodeURIComponent(action)}`,
};
