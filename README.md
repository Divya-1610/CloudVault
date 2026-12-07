# DigiVault — Distributed & Encrypted Cloud File Storage

A full-stack distributed file storage application built with **Node.js, Express, MongoDB, React, Vite, Tailwind CSS, and Zustand**. Files uploaded to DigiVault are split into fragments, encrypted with per-file **AES-256-GCM** keys, verified with **SHA-256** checksums, and replicated across fault-tolerant storage nodes.

---

## Key Features

### Distributed Storage & Cryptography
- **4-Stage Upload Pipeline (Live NDJSON Stream):**
  1. **Chunking** — Splits incoming file buffers into chunks for parallel multi-node placement.
  2. **AES-256-GCM Encryption** — Generates a unique 256-bit Data Encryption Key (DEK) per file (envelope-encrypted with the server master key) and encrypts every chunk with a random 12-byte IV and GCM authentication tag.
  3. **SHA-256 Integrity Hashing** — Computes SHA-256 digests for the original file as well as plaintext and encrypted chunks.
  4. **Multi-Node Replication** — Replicates chunks (`2x` replication factor) across online storage nodes (`node-1`..`node-4` under `backend/storage_nodes/`).
- **Fault Tolerance & Replica Failover:**
  - Nodes can be toggled `online` / `offline` live from the dashboard (`Node 3` initializes as `offline` to demonstrate cluster resilience).
  - During download or integrity verification, chunks stored on an offline node automatically fail over to an online replica and verify SHA-256 integrity before reassembly.
- **30-Day Trash & Automated Retention Scheduler:**
  - Soft-deleting a file moves it to Trash with a 30-day `purgeAt` deadline.
  - A background scheduler (`retentionScheduler.js`) runs at startup and hourly to permanently wipe expired encrypted chunks from all storage nodes.
- **Share & Access Control:**
  - Supports `private`, `restricted` (email-based collaborator permissions), and `public_link` (token-based share links at `/shared/:shareToken` with optional expiration).
- **Security & Activity Audit Log:**
  - Tracks `UPLOAD`, `DOWNLOAD`, `SHA256_VERIFY`, `JWT_LOGIN`, `JWT_LOGOUT`, `SOFT_DELETE`, `RESTORE`, `PERMANENT_PURGE`, `AUTO_PURGE`, `SHARE_UPDATE`, `SHARED_ACCESS`, and `NODE_STATUS_CHANGE`.

### Distributed Dashboard UI (`/dashboard` & `/distributed`)
- **Storage & Node Health Overview Cards:** Network used vs. available capacity, live per-node Online/Offline status toggles, and total active/trashed files & AES-256 chunk counts.
- **Drag-and-Drop Upload Zone with Live Pipeline Tracker:** Real-time progress cards across Chunking, AES-256 Encrypting, SHA-256 Hashing, and Distributing to Nodes.
- **File Explorer & Chunk Inspector Table:** Searchable/filterable table with `AES-256 Verified` badges, expandable per-file chunk distribution maps, live reassembly downloads, share controls, and soft delete.
- **Trash & Retention Monitor:** Live 30-day countdown timers with restore and immediate purge actions.
- **Security & Activity Audit Log:** Filterable real-time feed of security and storage activity.

---

## Project Structure

```text
GDrive-Clone/
├── backend/
│   ├── APIs/
│   │   ├── UserAPI.js                  # User registration, CRUD, login/logout
│   │   ├── fileAPi.js                  # Legacy Cloudinary file endpoints
│   │   └── storageAPI.js               # Distributed storage, nodes, share, trash & audit endpoints
│   ├── config/
│   │   └── cloudinary.js               # Cloudinary configuration (legacy mode)
│   ├── models/
│   │   ├── UserModel.js                # User schema
│   │   ├── FileModel.js                # File, AES-256-GCM key envelope, chunks, ACL & retention schema
│   │   ├── StorageNodeModel.js         # Storage node health & capacity schema
│   │   └── AuditLogModel.js            # Security & activity audit log schema
│   ├── services/
│   │   ├── authentication.js           # JWT cookie auth + login/logout audit logging
│   │   ├── auditLogger.js              # Audit log persistence helper
│   │   ├── distributedStorage.js       # Chunking, AES-256-GCM, SHA-256, replication & reassembly
│   │   └── retentionScheduler.js       # 30-day trash auto-purge background scheduler
│   ├── storage_nodes/                  # Physical node chunk directories (gitignored)
│   ├── server.js                       # Express entrypoint, DB init, cluster & scheduler startup
│   └── package.json
└── frontend/
    ├── src/
    │   ├── components/
    │   │   ├── distributed/
    │   │   │   ├── StorageOverviewCards.jsx
    │   │   │   ├── UploadPipelineZone.jsx
    │   │   │   ├── FileExplorerTable.jsx
    │   │   │   ├── ShareAccessModal.jsx
    │   │   │   ├── TrashRetentionMonitor.jsx
    │   │   │   ├── SecurityAuditLog.jsx
    │   │   │   └── formatters.js
    │   │   ├── DistributedDashboard.jsx # Main distributed storage dashboard (/dashboard, /distributed)
    │   │   ├── SharedFileView.jsx       # Public share token download view (/shared/:shareToken)
    │   │   ├── Dashboard.jsx            # Legacy Cloudinary dashboard (/classic)
    │   │   ├── Home.jsx
    │   │   ├── Header.jsx
    │   │   ├── Login.jsx
    │   │   ├── Register.jsx
    │   │   ├── Profile.jsx
    │   │   └── RootLayout.jsx
    │   ├── config/
    │   │   └── api.js                   # Backend API URL definitions
    │   ├── store/
    │   │   └── useAuthStore.js          # Zustand auth state persistence
    │   └── App.jsx                      # React Router routes
    ├── vite.config.js
    └── package.json
```

---

## Backend Setup & API

### Dependencies
`express`, `mongoose`, `dotenv`, `bcrypt`, `jsonwebtoken`, `cookie-parser`, `cors`, `multer`, `cloudinary`

### Environment Variables (`backend/.env`)
```env
DB_URL=your_mongodb_atlas_connection_string
PORT=7777
FRONTEND_URL=http://localhost:5173
JWT_SECRET=your_jwt_secret_key
ENCRYPTION_KEY=optional_master_encryption_secret
NODE_ENV=development
CLOUDINARY_CLOUD_NAME=optional_for_legacy_mode
CLOUDINARY_API_KEY=optional_for_legacy_mode
CLOUDINARY_API_SECRET=optional_for_legacy_mode
```
*(If `ENCRYPTION_KEY` is omitted, the master envelope key is derived via SHA-256 from `JWT_SECRET`.)*

### Distributed Storage Endpoints (`/storage-api`)
- `GET /storage-api/overview/:userId` — Cluster node health, used/available storage, file/chunk totals, and retention scheduler status.
- `PATCH /storage-api/nodes/:nodeId/toggle` — Toggle a storage node between `online` and `offline`.
- `POST /storage-api/upload?stream=true` — Upload file and stream NDJSON progress events across all 4 cryptographic stages.
- `GET /storage-api/files/:userId` — List active and trashed distributed files with chunk placement metadata.
- `GET /storage-api/download/:fileId` — Reassemble chunks from online nodes (with replica failover), verify SHA-256, decrypt, and download.
- `POST /storage-api/verify/:fileId` — Run a live AES-256-GCM + SHA-256 integrity audit across all chunks.
- `PATCH /storage-api/share/:fileId` — Update access level (`private`, `restricted`, `public_link`), collaborators, and expiry.
- `GET /storage-api/shared/:shareToken` — Fetch shared file metadata or pass `?download=true` to reassemble and download.
- `DELETE /storage-api/trash/:fileId` — Soft-delete file and start the 30-day retention countdown.
- `POST /storage-api/restore/:fileId` — Restore a soft-deleted file from Trash.
- `DELETE /storage-api/purge/:fileId` — Immediately purge all encrypted chunks from storage nodes and remove the DB record.
- `GET /storage-api/audit-logs/:userId` — Retrieve recent security and storage audit events.

### User Endpoints (`/user-api`)
- `GET /user-api/users`, `POST /user-api/user`, `PUT /user-api/update/:id`, `DELETE /user-api/:id`, `PATCH /user-api/userdelres/:id`, `POST /user-api/login`, `POST /user-api/logout`

---

## Frontend Setup & Routes

### Dependencies
`react`, `react-dom`, `react-router`, `react-router-dom`, `axios`, `react-hook-form`, `zustand`, `tailwindcss`, `@tailwindcss/vite`

### Environment Variables (`frontend/.env`, optional)
```env
VITE_API_BASE_URL=http://localhost:7777
```
*(In development mode, `src/config/api.js` automatically defaults to `http://localhost:7777` if `VITE_API_BASE_URL` is not set.)*

### Routes
- `/` — Landing page
- `/login` & `/register` — Authentication
- `/dashboard` & `/distributed` — Distributed Storage Dashboard
- `/classic` — Legacy Cloudinary view
- `/shared/:shareToken` — Encrypted public share link download page
- `/profile` — User profile management

---

## Running Locally

1. **Start the Backend:**
   ```bash
   cd backend
   npm install
   node server.js
   ```
2. **Start the Frontend:**
   ```bash
   cd frontend
   npm install
   npm run dev
   ```
3. Open `http://localhost:5173`, register/log in, and you will be directed to `/dashboard`.
