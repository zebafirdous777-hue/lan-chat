import { useState, type FormEvent } from 'react';
import type { SystemTelemetrySnapshot } from '../types/lan';
import { formatTime, StatusLabel } from '../components/StatusIndicator';

interface FailureMonitoringPageProps {
  telemetry: SystemTelemetrySnapshot | null;
}

export function FailureMonitoringPage({ telemetry }: FailureMonitoringPageProps) {
  const [heartbeatIntervalMs, setHeartbeatIntervalMs] = useState(
    telemetry?.config.heartbeatIntervalMs ?? 1500
  );
  const [baseTimeoutMs, setBaseTimeoutMs] = useState(telemetry?.config.baseTimeoutMs ?? 1200);
  const [maxMissedHeartbeats, setMaxMissedHeartbeats] = useState(
    telemetry?.config.maxMissedHeartbeats ?? 2
  );
  const [adaptiveEnabled, setAdaptiveEnabled] = useState(
    telemetry?.config.adaptiveTimeoutEnabled ?? true
  );
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  if (!telemetry) return null;
  const m = telemetry.monitor;

  async function saveMonitorThresholds(e: FormEvent) {
    e.preventDefault();
    setSavedMsg(null);
    const res = await fetch('/api/monitor/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        heartbeatIntervalMs: Number(heartbeatIntervalMs),
        baseTimeoutMs: Number(baseTimeoutMs),
        maxMissedHeartbeats: Number(maxMissedHeartbeats),
        adaptiveTimeoutEnabled: adaptiveEnabled,
      }),
    });
    if (res.ok) {
      setSavedMsg('Monitor thresholds updated live.');
    }
  }

  return (
    <div className="space-y-6">
      {/* Monitor Summary Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90">
          <div className="text-xs text-slate-500 dark:text-slate-400">Independent Monitor (:4103)</div>
          <div className="mt-1.5">
            <StatusLabel status={m.status} />
          </div>
          <div className="text-xs font-mono text-slate-500 mt-2">
            Probes Executed: {m.probesExecuted}
          </div>
        </div>
        <div className="p-4 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90">
          <div className="text-xs text-slate-500 dark:text-slate-400">Adaptive Timeout</div>
          <div className="mt-1 text-lg font-mono font-semibold tabular-nums">
            {m.adaptiveTimeoutMs}ms
          </div>
          <div className="text-xs font-mono text-slate-500 mt-1">
            Last Probe: {formatTime(m.lastProbeAt)}
          </div>
        </div>
        <div className="p-4 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90">
          <div className="text-xs text-slate-500 dark:text-slate-400">Missed Heartbeats (P / B)</div>
          <div className="mt-1 text-lg font-mono font-semibold tabular-nums">
            {m.primaryMissedHeartbeats} / {m.backupMissedHeartbeats}
          </div>
          <div className="text-xs font-mono text-slate-500 mt-1">
            Threshold: {telemetry.config.maxMissedHeartbeats} consecutive
          </div>
        </div>
        <div className="p-4 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90">
          <div className="text-xs text-slate-500 dark:text-slate-400">Confirmed vs Transient</div>
          <div className="mt-1 text-lg font-mono font-semibold tabular-nums">
            {m.detectedFailures} / {m.transientInterruptions}
          </div>
          <div className="text-xs font-mono text-slate-500 mt-1">
            Recoveries: {m.successfulRecoveries}
          </div>
        </div>
      </div>

      {/* Config + History Split */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="p-5 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90 h-fit">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
            Heartbeat &amp; Timeout Thresholds
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            Configure Independent Failure Monitor probe cadence and failure confirmation criteria.
          </p>
          <form onSubmit={(e) => void saveMonitorThresholds(e)} className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Heartbeat Interval (ms)
              </label>
              <input
                type="number"
                min={400}
                max={15000}
                value={heartbeatIntervalMs}
                onChange={(e) => setHeartbeatIntervalMs(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Base Timeout Threshold (ms)
              </label>
              <input
                type="number"
                min={300}
                max={15000}
                value={baseTimeoutMs}
                onChange={(e) => setBaseTimeoutMs(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Max Missed Heartbeats Before Failover
              </label>
              <input
                type="number"
                min={1}
                max={10}
                value={maxMissedHeartbeats}
                onChange={(e) => setMaxMissedHeartbeats(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 pt-1">
              <input
                type="checkbox"
                checked={adaptiveEnabled}
                onChange={(e) => setAdaptiveEnabled(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700"
              />
              Enable Adaptive RTT Timeout Adjustment
            </label>
            {savedMsg && <p className="text-xs text-sky-600 dark:text-sky-400">{savedMsg}</p>}
            <button
              type="submit"
              className="w-full py-2 px-4 text-xs font-medium rounded-md bg-sky-600 hover:bg-sky-700 text-white transition-colors"
            >
              Apply Monitor Settings
            </button>
          </form>
        </div>

        <div className="lg:col-span-2 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Failure Detection &amp; Interruption History
            </h2>
            <span className="text-xs font-mono text-slate-500">
              {telemetry.failureHistory.length} event(s)
            </span>
          </div>
          {telemetry.failureHistory.length === 0 ? (
            <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
              All coordinator heartbeats are healthy. Trigger Simulate Primary Failure or inject transient network jitter in Network Monitoring to observe detection events.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">ID</th>
                    <th className="py-2.5 px-4 font-medium">Time</th>
                    <th className="py-2.5 px-4 font-medium">Classification</th>
                    <th className="py-2.5 px-4 font-medium text-right">Missed</th>
                    <th className="py-2.5 px-4 font-medium">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                  {telemetry.failureHistory.map((ev) => (
                    <tr key={ev.failureId}>
                      <td className="py-2.5 px-4 font-mono">{ev.failureId}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums">{formatTime(ev.timestamp)}</td>
                      <td className="py-2.5 px-4">
                        <StatusLabel status={ev.classification} />
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right">
                        {ev.missedHeartbeats}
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
    </div>
  );
}
