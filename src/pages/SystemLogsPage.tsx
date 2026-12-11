import { useState } from 'react';
import type { SystemLogEntry, SystemTelemetrySnapshot } from '../types/lan';
import { formatTime, StatusLabel } from '../components/StatusIndicator';

export function SystemLogsPage({ telemetry }: { telemetry: SystemTelemetrySnapshot | null }) {
  const [moduleFilter, setModuleFilter] = useState<string>('ALL');
  const [levelFilter, setLevelFilter] = useState<string>('ALL');

  if (!telemetry) return null;

  const logs = telemetry.logs.filter((entry: SystemLogEntry) => {
    if (moduleFilter !== 'ALL' && entry.module !== moduleFilter) return false;
    if (levelFilter !== 'ALL' && entry.level !== levelFilter) return false;
    return true;
  });

  return (
    <div className="rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90 overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Live System &amp; Coordinator Event Log ({logs.length})
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Real-time audit stream across Primary, Backup, Failure Monitor, ALCRA, Queue, and Excel modules
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
          >
            <option value="ALL">All Modules</option>
            <option value="PRIMARY">PRIMARY</option>
            <option value="BACKUP">BACKUP</option>
            <option value="MONITOR">MONITOR</option>
            <option value="ALCRA">ALCRA</option>
            <option value="QUEUE">QUEUE</option>
            <option value="EXCEL">EXCEL</option>
            <option value="AUTH">AUTH</option>
            <option value="GATEWAY">GATEWAY</option>
          </select>

          <select
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
          >
            <option value="ALL">All Levels</option>
            <option value="INFO">INFO</option>
            <option value="SUCCESS">SUCCESS</option>
            <option value="WARN">WARN</option>
            <option value="ERROR">ERROR</option>
          </select>
        </div>
      </div>

      <div className="overflow-x-auto max-h-[600px] overflow-y-auto">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 text-slate-500 border-b border-slate-200 dark:border-slate-800">
            <tr>
              <th className="py-2.5 px-4 font-medium">Time</th>
              <th className="py-2.5 px-4 font-medium">Module</th>
              <th className="py-2.5 px-4 font-medium">Level</th>
              <th className="py-2.5 px-4 font-medium">Message</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
            {logs.map((log) => (
              <tr key={log.logId} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                <td className="py-2 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                  {formatTime(log.timestamp)}
                </td>
                <td className="py-2 px-4 font-mono font-medium whitespace-nowrap">{log.module}</td>
                <td className="py-2 px-4 whitespace-nowrap">
                  <StatusLabel status={log.level} />
                </td>
                <td className="py-2 px-4 text-slate-700 dark:text-slate-300 font-mono text-[11px]">
                  {log.message}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
