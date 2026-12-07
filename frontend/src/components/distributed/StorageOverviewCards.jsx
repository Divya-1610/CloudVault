import { formatBytes } from './formatters.js';

export default function StorageOverviewCards({
  overview,
  togglingNodeId,
  onToggleNode,
}) {
  const nodes = overview?.nodes || [];
  const net = overview?.networkStats || {
    totalCapacityBytes: 0,
    totalUsedBytes: 0,
    totalAvailableBytes: 0,
    onlineNodes: 0,
    offlineNodes: 0,
    totalNodes: 0,
  };
  const stats = overview?.userStats || {
    totalFiles: 0,
    trashedFiles: 0,
    totalChunks: 0,
    totalOriginalBytes: 0,
    totalEncryptedBytes: 0,
  };

  const usagePercent =
    net.totalCapacityBytes > 0
      ? Math.min(100, (net.totalUsedBytes / net.totalCapacityBytes) * 100)
      : 0;

  const faultTolerant = net.onlineNodes >= 2;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
      {/* Card 1: Total Storage Used vs. Available */}
      <div className="bg-white rounded-2xl border border-gray-200/80 shadow-sm p-5 flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold uppercase tracking-wider text-gray-400">
              Distributed Network Storage
            </span>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-50 text-blue-700 border border-blue-100">
              2x Replication
            </span>
          </div>

          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-black text-gray-900">
              {formatBytes(net.totalUsedBytes)}
            </span>
            <span className="text-sm font-semibold text-gray-400">
              / {formatBytes(net.totalCapacityBytes)}
            </span>
          </div>

          <p className="text-xs text-gray-500 mt-1">
            <span className="font-bold text-emerald-600">
              {formatBytes(net.totalAvailableBytes)}
            </span>{' '}
            available across {net.totalNodes} storage nodes
          </p>
        </div>

        <div className="mt-5">
          <div className="flex justify-between text-xs font-semibold text-gray-500 mb-1.5">
            <span>Cluster Utilization</span>
            <span>{usagePercent.toFixed(2)}%</span>
          </div>
          <div className="w-full h-2.5 bg-gray-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-blue-600 to-indigo-500 rounded-full transition-all duration-500"
              style={{ width: `${Math.max(usagePercent, net.totalUsedBytes > 0 ? 3 : 0)}%` }}
            />
          </div>
          <div className="flex justify-between text-[11px] text-gray-400 font-medium mt-2">
            <span>Raw payload: {formatBytes(stats.totalOriginalBytes)}</span>
            <span>Encrypted shards: {formatBytes(stats.totalEncryptedBytes)}</span>
          </div>
        </div>
      </div>

      {/* Card 2: Active Storage Nodes Status */}
      <div className="bg-white rounded-2xl border border-gray-200/80 shadow-sm p-5 flex flex-col justify-between">
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-bold uppercase tracking-wider text-gray-400">
            Active Storage Nodes
          </span>
          <span
            className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${
              faultTolerant
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : net.onlineNodes === 1
                ? 'bg-amber-50 text-amber-700 border-amber-200'
                : 'bg-red-50 text-red-700 border-red-200'
            }`}
          >
            {faultTolerant
              ? 'Fault Tolerance Active'
              : net.onlineNodes === 1
              ? 'Degraded (Single Node)'
              : 'Cluster Offline'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {nodes.map((node) => {
            const isOnline = node.status === 'online';
            const isToggling = togglingNodeId === node.nodeId;
            return (
              <div
                key={node.nodeId}
                className={`rounded-xl border p-2.5 transition-all ${
                  isOnline
                    ? 'bg-emerald-50/40 border-emerald-200/80'
                    : 'bg-rose-50/50 border-rose-200/80'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        isOnline ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'
                      }`}
                    />
                    <span className="text-xs font-extrabold text-gray-800 truncate">
                      {node.name}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={isToggling}
                    onClick={() => onToggleNode(node.nodeId)}
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-md border cursor-pointer transition-colors ${
                      isOnline
                        ? 'bg-white text-emerald-700 border-emerald-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200'
                        : 'bg-white text-rose-700 border-rose-200 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-200'
                    }`}
                    title={
                      isOnline
                        ? 'Simulate outage (take node offline)'
                        : 'Restore node online'
                    }
                  >
                    {isToggling ? '...' : isOnline ? 'Online' : 'Offline'}
                  </button>
                </div>
                <div className="flex items-center justify-between mt-1.5 text-[11px] text-gray-500 font-medium">
                  <span>{node.chunkCount || 0} chunks</span>
                  <span>{formatBytes(node.usedBytes || 0)}</span>
                </div>
              </div>
            );
          })}
        </div>

        <p className="text-[11px] text-gray-400 font-medium mt-3">
          {net.onlineNodes} Online, {net.offlineNodes} Offline — click any node badge to test replica failover.
        </p>
      </div>

      {/* Card 3: Total Files & Encrypted Chunks Count */}
      <div className="bg-white rounded-2xl border border-gray-200/80 shadow-sm p-5 flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold uppercase tracking-wider text-gray-400">
              Encrypted Vault Inventory
            </span>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-100">
              AES-256-GCM
            </span>
          </div>

          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="text-3xl font-black text-gray-900">
              {stats.totalFiles} {stats.totalFiles === 1 ? 'File' : 'Files'}
            </span>
            <span className="text-sm font-bold text-indigo-600">
              split into {stats.totalChunks} AES-256 chunks
            </span>
          </div>

          <p className="text-xs text-gray-500 mt-1.5">
            Every fragment is encrypted with a per-file 256-bit key and sealed with SHA-256 checksums.
          </p>
        </div>

        <div className="mt-5 grid grid-cols-3 gap-2 text-center">
          <div className="bg-gray-50 rounded-xl p-2 border border-gray-100">
            <p className="text-base font-black text-gray-900">{stats.totalFiles}</p>
            <p className="text-[10px] font-bold uppercase text-gray-400">Active</p>
          </div>
          <div className="bg-gray-50 rounded-xl p-2 border border-gray-100">
            <p className="text-base font-black text-amber-600">{stats.trashedFiles}</p>
            <p className="text-[10px] font-bold uppercase text-gray-400">In Trash</p>
          </div>
          <div className="bg-gray-50 rounded-xl p-2 border border-gray-100">
            <p className="text-base font-black text-emerald-600">{stats.totalChunks}</p>
            <p className="text-[10px] font-bold uppercase text-gray-400">Chunks</p>
          </div>
        </div>
      </div>
    </div>
  );
}
