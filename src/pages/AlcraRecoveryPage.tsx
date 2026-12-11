import { CheckCircle2, Circle, Clock, Loader2, XCircle } from 'lucide-react';
import type { AlcraStageName, SystemTelemetrySnapshot } from '../types/lan';
import { formatTime, StatusLabel } from '../components/StatusIndicator';

const DEFAULT_STAGES: Array<{ stage: AlcraStageName; desc: string }> = [
  { stage: 'Detect', desc: 'Identify heartbeat loss or coordinator socket timeout' },
  { stage: 'Analyse', desc: 'Distinguish transient network delay vs hard server crash' },
  { stage: 'Decide', desc: 'Select optimal recovery strategy (Backup Promotion or Resync)' },
  { stage: 'Recover', desc: 'Promote Independent Backup Coordinator to active router' },
  { stage: 'Synchronize', desc: 'Restore mirrored sessions and reconcile pending priority queue' },
  { stage: 'Verify', desc: 'Probe promoted coordinator health with exponential backoff' },
  { stage: 'Resume', desc: 'Switch active routing and resume uninterrupted chat operations' },
];

export function AlcraRecoveryPage({ telemetry }: { telemetry: SystemTelemetrySnapshot | null }) {
  if (!telemetry) return null;
  const { alcra } = telemetry;
  const activeRun = alcra.currentRun || alcra.history[0] || null;

  return (
    <div className="space-y-6">
      <div className="p-5 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            ALCRA (Adaptive LAN Continuity &amp; Recovery Algorithm)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            7-stage automated failover pipeline with adaptive heartbeat timeouts, exponential backoff verification, and session/queue synchronization.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-xs text-slate-500 dark:text-slate-400">Current Stage</div>
          <StatusLabel status={alcra.currentStage} />
        </div>
      </div>

      {/* 7-Stage Pipeline Visualizer */}
      <div className="p-5 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            {activeRun ? `Latest Execution: ${activeRun.runId}` : '7-Stage Recovery Pipeline (Standby)'}
          </h3>
          {activeRun && (
            <div className="flex items-center gap-3 text-xs font-mono text-slate-500 dark:text-slate-400">
              <span>Strategy: {activeRun.strategy}</span>
              <span>·</span>
              <span>Duration: {activeRun.totalDurationMs ?? 0}ms</span>
              <span>·</span>
              <StatusLabel status={activeRun.result} />
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-7 gap-3">
          {DEFAULT_STAGES.map((def, idx) => {
            const stageRec = activeRun?.stages[idx];
            const status = stageRec?.status ?? 'IDLE';
            return (
              <div
                key={def.stage}
                className={`p-3.5 rounded-md border flex flex-col justify-between gap-2 ${
                  status === 'COMPLETED'
                    ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/70'
                    : status === 'RUNNING'
                      ? 'bg-sky-50/70 dark:bg-sky-950/30 border-sky-400 dark:border-sky-600'
                      : status === 'FAILED'
                        ? 'bg-rose-50/60 dark:bg-rose-950/30 border-rose-300 dark:border-rose-800'
                        : 'bg-slate-50/60 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Stage {idx + 1}
                  </span>
                  {status === 'COMPLETED' && <CheckCircle2 className="w-4 h-4 text-emerald-500" />}
                  {status === 'RUNNING' && <Loader2 className="w-4 h-4 text-sky-500 animate-spin" />}
                  {status === 'FAILED' && <XCircle className="w-4 h-4 text-rose-500" />}
                  {(status === 'IDLE' || status === 'PENDING') && (
                    <Circle className="w-3.5 h-3.5 text-slate-400" />
                  )}
                </div>

                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">{def.stage}</div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 leading-snug">
                    {stageRec?.detail || def.desc}
                  </p>
                </div>

                <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800/80 flex items-center justify-between text-[10px] font-mono text-slate-500 tabular-nums">
                  <span>{formatTime(stageRec?.completedAt)}</span>
                  <span>{stageRec?.durationMs != null ? `${stageRec.durationMs}ms` : '—'}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Recovery Run History Table */}
      <div className="rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            ALCRA Execution History ({alcra.history.length})
          </h3>
          <span className="text-xs font-mono text-slate-500 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5" />
            Adaptive Timeout: {telemetry.monitor.adaptiveTimeoutMs}ms
          </span>
        </div>

        {alcra.history.length === 0 ? (
          <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
            No ALCRA runs recorded yet. Click Simulate Primary Failure in the top bar to execute the 7-stage algorithm live.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Run ID</th>
                  <th className="py-2.5 px-4 font-medium">Started</th>
                  <th className="py-2.5 px-4 font-medium">Trigger Reason</th>
                  <th className="py-2.5 px-4 font-medium">Strategy</th>
                  <th className="py-2.5 px-4 font-medium text-right">Sessions</th>
                  <th className="py-2.5 px-4 font-medium text-right">Reconciled</th>
                  <th className="py-2.5 px-4 font-medium text-right">Duration</th>
                  <th className="py-2.5 px-4 font-medium">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                {alcra.history.map((run) => (
                  <tr key={run.runId}>
                    <td className="py-2.5 px-4 font-mono">{run.runId}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums">{formatTime(run.startedAt)}</td>
                    <td className="py-2.5 px-4 text-slate-700 dark:text-slate-300">{run.triggerReason}</td>
                    <td className="py-2.5 px-4 font-mono">{run.strategy}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-right">{run.restoredSessions}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-right">{run.reconciledMessages}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-right">
                      {run.totalDurationMs ?? 0}ms
                    </td>
                    <td className="py-2.5 px-4">
                      <StatusLabel status={run.result} />
                    </td>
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
