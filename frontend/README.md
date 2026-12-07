# DigiVault Frontend

React + Vite + Tailwind CSS v4 frontend for DigiVault's distributed encrypted cloud storage.

## Tech Stack
- React 19 & Vite
- Tailwind CSS (`@tailwindcss/vite`)
- React Router (`react-router`, `react-router-dom`)
- Zustand (`zustand` with `persist` middleware)
- Axios & Fetch ReadableStream (NDJSON pipeline streaming)
- React Hook Form

## Structure

```text
frontend/src/
├── assets/
├── config/
│   └── api.js
├── store/
│   └── useAuthStore.js
├── components/
│   ├── distributed/
│   │   ├── FileExplorerTable.jsx
│   │   ├── SecurityAuditLog.jsx
│   │   ├── ShareAccessModal.jsx
│   │   ├── StorageOverviewCards.jsx
│   │   ├── TrashRetentionMonitor.jsx
│   │   ├── UploadPipelineZone.jsx
│   │   └── formatters.js
│   ├── Dashboard.jsx
│   ├── DistributedDashboard.jsx
│   ├── Header.jsx
│   ├── Home.jsx
│   ├── Login.jsx
│   ├── Profile.jsx
│   ├── Register.jsx
│   ├── RootLayout.jsx
│   └── SharedFileView.jsx
└── App.jsx
```

## Scripts
- `npm run dev` — Start Vite development server (`http://localhost:5173`)
- `npm run build` — Build production bundle into `dist/`
- `npm run lint` — Run ESLint
