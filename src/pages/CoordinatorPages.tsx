import type { SystemTelemetrySnapshot } from '../types/lan';
import { formatDuration, formatTime, StatusLabel } from '../components/StatusIndicator';

interface CoordinatorPageProps {
  telemetry: SystemTelemetrySnapshot | null;
  onSimulateFailure: () => Promise<void>;
  onRestorePrimary: () => Promise<void>;
  controlBusy: boolean;
}

export function PrimaryCoordinatorPage({
  telemetry,
  onSimulateFailure,
  onRestorePrimary,
  controlBusy,
}: CoordinatorPageProps) {
  if (!telemetry) return null;
  const p = telemetry.primary;
  const primarySessions = telemetry.sessions.filter((s) => s.coordinator === 'PRIMARY');

  return (
    <div className="space-y-6">
      <div className="p-5 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Primary Coordinator Node (127.0.0.1:{p.port})
            </h2>
            <StatusLabel status={p.status} />
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Manages client authentication, active sessions, heartbeat broadcasts, sequence numbering, and real-time replication to Backup.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {p.status === 'ONLINE' ? (
            <button
              onClick={() => void onSimulateFailure()}
              disabled={controlBusy}
              className="px-3.5 py-2 text-xs font-medium rounded-md bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white transition-colors"
            >
              Simulate Primary Failure
            </button>
          ) : (
            <button
              onClick={() => void onRestorePrimary()}
              disabled={controlBusy}
              className="px-3.5 py-2 text-xs font-medium rounded-md bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white transition-colors"
            >
              Restore &amp; Resync Primary
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90">
          <div className="text-xs text-slate-500 dark:text-slate-400">Uptime</div>
          <div className="mt-1 text-lg font-mono font-semibold tabular-nums">
            {formatDuration(p.uptimeMs)}
          </div>
          <div className="text-xs font-mono text-slate-500 mt-1">
            Started: {formatTime(p.startedAt)}
          </div>
        </div>
        <div className="p-4 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90">
          <div className="text-xs text-slate-500 dark:text-slate-400">Active Connections</div>
          <div className="mt-1 text-lg font-mono font-semibold tabular-nums">
            {p.activeConnections}
          </div>
          <div className="text-xs font-mono text-slate-500 mt-1">
            Active Router: {p.isActiveRouter ? 'YES' : 'NO'}
          </div>
        </div>
        <div className="p-4 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90">
          <div className="text-xs text-slate-500 dark:text-slate-400">Heartbeats Broadcast</div>
          <div className="mt-1 text-lg font-mono font-semibold tabular-nums">
            {p.heartbeatCount}
          </div>
          <div className="text-xs font-mono text-slate-500 mt-1">
            Last HB: {formatTime(p.lastHeartbeatAt)}
          </div>
        </div>
        <div className="p-4 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90">
          <div className="text-xs text-slate-500 dark:text-slate-400">Replication &amp; Sequence</div>
          <div className="mt-1 text-lg font-mono font-semibold tabular-nums">
            Seq #{p.currentSequenceNumber}
          </div>
          <div className="text-xs font-mono text-slate-500 mt-1">
            Lag: {p.replicationLagMs}ms · Routed: {p.messagesRouted}
          </div>
        </div>
      </div>

      <div className="rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Active Client Sessions on Primary ({primarySessions.length})
          </h3>
          <span className="text-xs font-mono text-slate-500">
            Last Sync: {formatTime(p.lastSyncAt)}
          </span>
        </div>
        {primarySessions.length === 0 ? (
          <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
            No active WebSocket client sessions currently bound to Primary Coordinator. Connect in Live Chat to observe live session tracking.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Session ID</th>
                  <th className="py-2.5 px-4 font-medium">User</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium">Connected At</th>
                  <th className="py-2.5 px-4 font-medium">Last Client Heartbeat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                {primarySessions.map((s) => (
                  <tr key={s.sessionId}>
                    <td className="py-2.5 px-4 font-mono">{s.sessionId}</td>
                    <td className="py-2.5 px-4 font-medium">@{s.username}</td>
                    <td className="py-2.5 px-4">
                      <StatusLabel status={s.status} />
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums">{formatTime(s.connectedAt)}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums">{formatTime(s.lastHeartbeatAt)}</td>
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

export function BackupCoordinatorPage({ telemetry }: { telemetry: SystemTelemetrySnapshot | null }) {
  if (!telemetry) return null;
  const b = telemetry.backup;
  const mirroredOrActiveSessions = telemetry.sessions;

  return (
    <div className="space-y-6">
      <div className="p-5 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Independent Backup Coordinator Node (127.0.0.1:{b.port})
            </h2>
            <StatusLabel status={b.status} />
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Runs as an independent WebSocket/HTTP server receiving continuous session &amp; queue replication from Primary. Automatically takes over routing when promoted by ALCRA.
          </p>
        </div>

        <div className="text-right font-mono text-xs">
          <div className="text-slate-500 dark:text-slate-400">Routing Mode</div>
          <div className="font-semibold text-sky-600 dark:text-sky-400">
            {b.isActiveRouter ? 'ACTIVE ROUTER (PROMOTED)' : 'HOT STANDBY RECEIVER'}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90">
          <div className="text-xs text-slate-500 dark:text-slate-400">Backup Uptime</div>
          <div className="mt-1 text-lg font-mono font-semibold tabular-nums">
            {formatDuration(b.uptimeMs)}
          </div>
          <div className="text-xs font-mono text-slate-500 mt-1">
            Started: {formatTime(b.startedAt)}
          </div>
        </div>
        <div className="p-4 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90">
          <div className="text-xs text-slate-500 dark:text-slate-400">Mirrored / Active Sessions</div>
          <div className="mt-1 text-lg font-mono font-semibold tabular-nums">
            {b.replicatedSessionsCount} / {b.activeConnections}
          </div>
          <div className="text-xs font-mono text-slate-500 mt-1">
            Last Sync: {formatTime(b.lastSyncAt)}
          </div>
        </div>
        <div className="p-4 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90">
          <div className="text-xs text-slate-500 dark:text-slate-400">Messages Routed (Post-Failover)</div>
          <div className="mt-1 text-lg font-mono font-semibold tabular-nums">
            {b.messagesRouted}
          </div>
          <div className="text-xs font-mono text-slate-500 mt-1">
            Mirrored Seq: #{b.currentSequenceNumber}
          </div>
        </div>
        <div className="p-4 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90">
          <div className="text-xs text-slate-500 dark:text-slate-400">Replication Lag</div>
          <div className="mt-1 text-lg font-mono font-semibold tabular-nums">
            {b.replicationLagMs}ms
          </div>
          <div className="text-xs font-mono text-slate-500 mt-1">
            Heartbeats: {b.heartbeatCount}
          </div>
        </div>
      </div>

      <div className="rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Synchronized Session Mirror Table ({mirroredOrActiveSessions.length})
          </h3>
          <span className="text-xs font-mono text-slate-500">
            Real-time WebSocket replication buffer
          </span>
        </div>
        {mirroredOrActiveSessions.length === 0 ? (
          <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
            No active or mirrored sessions currently held. Connect a client in Live Chat to see live session replication into the Backup Coordinator.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Session ID</th>
                  <th className="py-2.5 px-4 font-medium">Username</th>
                  <th className="py-2.5 px-4 font-medium">Coordinator</th>
                  <th className="py-2.5 px-4 font-medium">Mirror State</th>
                  <th className="py-2.5 px-4 font-medium">Connected At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                {mirroredOrActiveSessions.map((s) => (
                  <tr key={s.sessionId}>
                    <td className="py-2.5 px-4 font-mono">{s.sessionId}</td>
                    <td className="py-2.5 px-4 font-medium">@{s.username}</td>
                    <td className="py-2.5 px-4 font-mono">{s.coordinator}</td>
                    <td className="py-2.5 px-4">
                      <StatusLabel status={s.status} />
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums">{formatTime(s.connectedAt)}</td>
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
