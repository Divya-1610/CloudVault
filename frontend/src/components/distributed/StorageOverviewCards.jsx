import { formatBytes } from './formatters.js';

export default function StorageOverviewCards({ overview, togglingNodeId, onToggleNode }) {
  const nodes = overview?.nodes || [];
  const network = overview?.networkStats || {};
  const available = network.totalAvailableBytes || 0;
  const capacity = network.totalCapacityBytes || 0;
  const used = network.totalUsedBytes || 0;
  const usagePercent = capacity > 0 ? Math.min(100, (used / capacity) * 100) : 0;
  const onlineNodes = network.onlineNodes || 0;

  return (
    <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
        <p className="text-xs font-bold uppercase tracking-wide text-gray-500">Available storage</p>
        <div className="mt-2 flex items-baseline gap-2">
          <strong className="text-3xl font-black text-gray-900">{formatBytes(available)}</strong>
          <span className="text-sm text-gray-500">free</span>
        </div>
        <p className="mt-1 text-xs text-gray-500">{formatBytes(used)} used of {formatBytes(capacity)}</p>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-gray-100" aria-label={`${usagePercent.toFixed(0)} percent used`}>
          <div className="h-full rounded-full bg-blue-600 transition-all" style={{ width: `${usagePercent}%` }} />
        </div>
        <div className="mt-2 flex justify-between text-[11px] text-gray-500">
          <span>{usagePercent.toFixed(0)}% used</span>
          <span>{formatBytes(overview?.userStats?.totalOriginalBytes || 0)} in your active files</span>
        </div>
      </div>

      <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-gray-500">Active storage nodes</p>
            <p className="mt-2 text-sm font-bold text-gray-900">
              {onlineNodes} of {network.totalNodes || nodes.length} online
            </p>
          </div>
          <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
            onlineNodes >= 2 ? 'bg-emerald-50 text-emerald-700' : onlineNodes === 1 ? 'bg-amber-50 text-amber-700' : 'bg-rose-50 text-rose-700'
          }`}>
            {onlineNodes >= 2 ? 'Ready' : onlineNodes === 1 ? 'Limited' : 'Offline'}
          </span>
        </div>
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
          {nodes.map((node) => {
            const isOnline = node.status === 'online';
            const isBusy = togglingNodeId === node.nodeId;
            return (
              <div key={node.nodeId} className="flex items-center justify-between gap-3 rounded-xl border border-gray-100 bg-gray-50 px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-gray-800">{node.name}</p>
                  <p className="text-[11px] text-gray-500">{formatBytes(node.usedBytes || 0)} used · {node.chunkCount || 0} fragments</p>
                </div>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onToggleNode(node.nodeId)}
                  className={`shrink-0 rounded-lg border px-2 py-1 text-[10px] font-bold cursor-pointer disabled:opacity-50 ${
                    isOnline ? 'border-emerald-200 bg-white text-emerald-700' : 'border-gray-200 bg-white text-gray-600'
                  }`}
                  title={`Set ${node.name} ${isOnline ? 'offline' : 'online'}`}
                >
                  {isBusy ? '…' : isOnline ? 'Online' : 'Offline'}
                </button>
              </div>
            );
          })}
          {nodes.length === 0 && <p className="text-xs text-gray-500">No storage nodes found.</p>}
        </div>
      </div>
    </section>
  );
}
