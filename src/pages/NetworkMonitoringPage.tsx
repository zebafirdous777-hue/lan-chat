import { useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { SystemTelemetrySnapshot } from '../types/lan';

export function NetworkMonitoringPage({ telemetry }: { telemetry: SystemTelemetrySnapshot | null }) {
  const [jitterInput, setJitterInput] = useState(telemetry?.primary.simulatedNetworkJitterMs ?? 0);
  const [applying, setApplying] = useState(false);

  if (!telemetry) return null;

  async function applyJitter(ms: number) {
    setApplying(true);
    setJitterInput(ms);
    try {
      await fetch('/api/control/jitter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jitterMs: ms }),
      });
    } finally {
      setApplying(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="p-5 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            LAN Link Latency &amp; Transient Jitter Simulation
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Inject artificial response delay on Primary (:4101) to test Adaptive Timeout adjustment and transient vs hard-failure classification.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {[0, 350, 900, 2200].map((val) => (
            <button
              key={val}
              disabled={applying}
              onClick={() => void applyJitter(val)}
              className={`px-3 py-1.5 text-xs font-mono rounded-md border transition-colors ${
                jitterInput === val
                  ? 'bg-sky-600 text-white border-sky-600'
                  : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
              }`}
            >
              {val === 0 ? 'Normal (0ms)' : `+${val}ms Jitter`}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90">
          <div className="text-xs text-slate-500 dark:text-slate-400">Primary Link RTT</div>
          <div className="mt-1 text-xl font-mono font-semibold tabular-nums">
            {telemetry.primary.rttMs}ms
          </div>
        </div>
        <div className="p-4 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90">
          <div className="text-xs text-slate-500 dark:text-slate-400">Backup Replication Lag</div>
          <div className="mt-1 text-xl font-mono font-semibold tabular-nums">
            {telemetry.backup.replicationLagMs}ms
          </div>
        </div>
        <div className="p-4 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90">
          <div className="text-xs text-slate-500 dark:text-slate-400">Adaptive Timeout Window</div>
          <div className="mt-1 text-xl font-mono font-semibold tabular-nums">
            {telemetry.monitor.adaptiveTimeoutMs}ms
          </div>
        </div>
      </div>

      <div className="p-5 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-4">
          Live Coordinator RTT &amp; Availability Telemetry
        </h3>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={telemetry.timeSeries}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} minTickGap={20} />
              <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} width={40} />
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
              <Line
                type="monotone"
                dataKey="availabilityPct"
                name="Availability (%)"
                stroke="#818cf8"
                strokeWidth={1.5}
                dot={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
