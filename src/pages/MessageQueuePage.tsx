import type { SystemTelemetrySnapshot } from '../types/lan';
import { formatTime, StatusLabel } from '../components/StatusIndicator';

export function MessageQueuePage({ telemetry }: { telemetry: SystemTelemetrySnapshot | null }) {
  if (!telemetry) return null;
  const { queue, metrics } = telemetry;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90">
          <div className="text-xs text-slate-500 dark:text-slate-400">Pending in PriorityQueue</div>
          <div className="mt-1 text-xl font-mono font-semibold tabular-nums">
            {metrics.pendingQueueSize}
          </div>
        </div>
        <div className="p-4 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90">
          <div className="text-xs text-slate-500 dark:text-slate-400">Processed &amp; Acknowledged</div>
          <div className="mt-1 text-xl font-mono font-semibold tabular-nums">
            {metrics.processedQueueSize}
          </div>
        </div>
        <div className="p-4 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90">
          <div className="text-xs text-slate-500 dark:text-slate-400">Deduplication Cache Keys</div>
          <div className="mt-1 text-xl font-mono font-semibold tabular-nums">
            {metrics.dedupCacheSize}
          </div>
        </div>
        <div className="p-4 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90">
          <div className="text-xs text-slate-500 dark:text-slate-400">Current Monotonic Sequence</div>
          <div className="mt-1 text-xl font-mono font-semibold tabular-nums">
            #{telemetry.primary.currentSequenceNumber}
          </div>
        </div>
      </div>

      {/* Pending Queue Table */}
      <div className="rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Active Priority Queue Buffer ({queue.pending.length})
          </h2>
          <span className="text-xs font-mono text-slate-500">
            Ordered by Priority Weight (1=URGENT..4=LOW) then Sequence #
          </span>
        </div>
        {queue.pending.length === 0 ? (
          <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
            Queue is currently drained — all framed messages have been scheduled, acknowledged, and persisted to Excel.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Seq #</th>
                  <th className="py-2.5 px-4 font-medium">Message ID</th>
                  <th className="py-2.5 px-4 font-medium">Priority</th>
                  <th className="py-2.5 px-4 font-medium">Sender</th>
                  <th className="py-2.5 px-4 font-medium">Target</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium">Enqueued</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                {queue.pending.map((item) => (
                  <tr key={item.messageId}>
                    <td className="py-2.5 px-4 font-mono tabular-nums">#{item.sequenceNumber}</td>
                    <td className="py-2.5 px-4 font-mono">{item.messageId}</td>
                    <td className="py-2.5 px-4 font-mono">{item.priority}</td>
                    <td className="py-2.5 px-4">@{item.senderUsername}</td>
                    <td className="py-2.5 px-4 font-mono">{item.targetId}</td>
                    <td className="py-2.5 px-4">
                      <StatusLabel status={item.deliveryStatus} />
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums">{formatTime(item.enqueuedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Processed Queue Audit */}
      <div className="rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Recently Scheduled &amp; Acknowledged Messages ({queue.recentProcessed.length})
          </h2>
        </div>
        {queue.recentProcessed.length === 0 ? (
          <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
            No messages scheduled in this session yet. Send a message in Live Chat or run the Test Suite.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Seq #</th>
                  <th className="py-2.5 px-4 font-medium">Message ID</th>
                  <th className="py-2.5 px-4 font-medium">Priority</th>
                  <th className="py-2.5 px-4 font-medium">Sender</th>
                  <th className="py-2.5 px-4 font-medium">Target</th>
                  <th className="py-2.5 px-4 font-medium">ACK Status</th>
                  <th className="py-2.5 px-4 font-medium">Processed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                {queue.recentProcessed.slice(0, 40).map((item) => (
                  <tr key={item.messageId}>
                    <td className="py-2.5 px-4 font-mono tabular-nums">#{item.sequenceNumber}</td>
                    <td className="py-2.5 px-4 font-mono">{item.messageId}</td>
                    <td className="py-2.5 px-4 font-mono">{item.priority}</td>
                    <td className="py-2.5 px-4">@{item.senderUsername}</td>
                    <td className="py-2.5 px-4 font-mono">{item.targetId}</td>
                    <td className="py-2.5 px-4">
                      <StatusLabel status={item.deliveryStatus} />
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums">{formatTime(item.processedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
