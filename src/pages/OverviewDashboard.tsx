import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { SystemTelemetrySnapshot } from '../types/lan';
import { formatDuration, formatTime, StatusLabel } from '../components/StatusIndicator';
import type { PageId } from '../components/Layout';

interface OverviewProps {
  telemetry: SystemTelemetrySnapshot | null;
  onNavigate: (page: PageId) => void;
}

export function OverviewDashboard({ telemetry, onNavigate }: OverviewProps) {
  if (!telemetry) {
    return (
      <div className="p-8 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#0D1322] text-sm text-slate-500 dark:text-slate-400">
        Connecting to LAN-Continuity telemetry stream...
      </div>
    );
  }

  const { primary, backup, monitor, alcra, metrics, timeSeries, failureHistory } = telemetry;

  const failureChartData = [
    { name: 'Detected Failures', count: monitor.detectedFailures },
    { name: 'Successful Recoveries', count: monitor.successfulRecoveries },
    { name: 'Transient Delays', count: monitor.transientInterruptions },
  ];

  const kpiCards = [
    {
      label: 'System Status',
      value: telemetry.systemStatus,
      sub: `Active Router: ${telemetry.activeCoordinator}`,
      isStatus: true,
    },
    {
      label: 'Primary Coordinator',
      value: primary.status,
      sub: `Port :${primary.port} · Uptime ${formatDuration(primary.uptimeMs)}`,
      isStatus: true,
    },
    {
      label: 'Backup Coordinator',
      value: backup.status,
      sub: `Port :${backup.port} · Mirrored ${backup.replicatedSessionsCount} sessions`,
      isStatus: true,
    },
    {
      label: 'Active Users / Sessions',
      value: `${metrics.activeUsers} / ${metrics.activeSessions}`,
      sub: `${metrics.registeredUsers} registered in Excel`,
    },
    {
      label: 'Messages Sent / Delivered',
      value: `${metrics.messagesSent} / ${metrics.messagesReceived}`,
      sub: `Queue Pending: ${metrics.pendingQueueSize}`,
    },
    {
      label: 'Heartbeat & Sync',
      value: `${monitor.adaptiveTimeoutMs}ms`,
      sub: `Last Sync: ${formatTime(metrics.lastSyncAt)}`,
    },
    {
      label: 'Failures / Recoveries',
      value: `${monitor.detectedFailures} / ${monitor.successfulRecoveries}`,
      sub: `Probes: ${monitor.probesExecuted}`,
    },
    {
      label: 'ALCRA Recovery Stage',
      value: alcra.currentStage,
      sub: alcra.isRecovering ? 'Recovery active' : `Runs logged: ${alcra.history.length}`,
      isStatus: true,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Top KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpiCards.map((card) => (
          <div
            key={card.label}
            className="p-4 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90 flex flex-col justify-between gap-2"
          >
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {card.label}
            </div>
            <div className="flex items-center justify-between gap-2">
              {card.isStatus ? (
                <StatusLabel status={card.value} />
              ) : (
                <span className="text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
                  {card.value}
                </span>
              )}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
              {card.sub}
            </div>
          </div>
        ))}
      </div>

      {/* Primary Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Network Availability */}
        <div className="p-5 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Network Availability (%)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Measured coordinator service availability across heartbeat intervals
              </p>
            </div>
            <span className="font-mono text-sm font-semibold text-sky-600 dark:text-sky-400 tabular-nums">
              {metrics.networkAvailabilityPct}%
            </span>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={timeSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} minTickGap={24} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#94a3b8' }} width={34} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#1e293b',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="availabilityPct"
                  name="Availability %"
                  stroke="#0ea5e9"
                  fill="#0ea5e9"
                  fillOpacity={0.18}
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Server Performance (RTT Latency) */}
        <div className="p-5 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Server Performance (Heartbeat RTT ms)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Measured loopback response latency for Primary and Backup coordinators
              </p>
            </div>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              P: {primary.rttMs}ms · B: {backup.rttMs}ms
            </span>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={timeSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} minTickGap={24} />
                <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} width={34} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#1e293b',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="primaryRttMs"
                  name="Primary RTT (ms)"
                  stroke="#38bdf8"
                  strokeWidth={2}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="backupRttMs"
                  name="Backup RTT (ms)"
                  stroke="#10b981"
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Second Charts Row: Message Traffic, Primary vs Backup Activity, Failure & Recovery History */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="p-5 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Message Traffic
            </h2>
            <button
              onClick={() => onNavigate('live-chat')}
              className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline"
            >
              Open Live Chat
            </button>
          </div>
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={timeSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#94a3b8' }} minTickGap={28} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} width={28} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#1e293b',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="messagesPerTick" name="Messages / Tick" fill="#0ea5e9" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="p-5 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Primary vs Backup Activity
            </h2>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Routed {primary.messagesRouted} / {backup.messagesRouted}
            </span>
          </div>
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={timeSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#94a3b8' }} minTickGap={28} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} width={28} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#1e293b',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="primaryActivity"
                  name="Primary Activity"
                  stroke="#0284c7"
                  fill="#0284c7"
                  fillOpacity={0.22}
                />
                <Area
                  type="monotone"
                  dataKey="backupActivity"
                  name="Backup Activity"
                  stroke="#10b981"
                  fill="#10b981"
                  fillOpacity={0.22}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="p-5 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Failure &amp; Recovery Summary
            </h2>
            <button
              onClick={() => onNavigate('alcra')}
              className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline"
            >
              ALCRA Pipeline
            </button>
          </div>
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={failureChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#94a3b8' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} width={28} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#1e293b',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="count" name="Events" fill="#38bdf8" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Recent Failure & Recovery Activity Table */}
      <div className="rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800/90 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Recent Failure &amp; Recovery Events
          </h2>
          <button
            onClick={() => onNavigate('failure-monitor')}
            className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline"
          >
            View Failure Monitor
          </button>
        </div>
        {failureHistory.length === 0 ? (
          <div className="p-6 text-sm text-slate-500 dark:text-slate-400">
            No failure or failover events recorded yet. Use Simulate Primary Failure in the top bar or run the Test Suite to observe live ALCRA recovery.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Event ID</th>
                  <th className="py-2.5 px-4 font-medium">Timestamp</th>
                  <th className="py-2.5 px-4 font-medium">Coordinator</th>
                  <th className="py-2.5 px-4 font-medium">Classification</th>
                  <th className="py-2.5 px-4 font-medium">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                {failureHistory.slice(0, 6).map((ev) => (
                  <tr key={ev.failureId} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                    <td className="py-2.5 px-4 font-mono text-slate-700 dark:text-slate-300">
                      {ev.failureId}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {formatTime(ev.timestamp)}
                    </td>
                    <td className="py-2.5 px-4 font-mono">{ev.coordinator}</td>
                    <td className="py-2.5 px-4">
                      <StatusLabel status={ev.classification} />
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 dark:text-slate-300">{ev.detail}</td>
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
