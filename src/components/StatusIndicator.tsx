import type { AlcraStageName, CoordinatorHealth, DeliveryStatus, SystemOverallStatus } from '../types/lan';

interface StatusTextProps {
  status: SystemOverallStatus | CoordinatorHealth | DeliveryStatus | AlcraStageName | string;
}

export function StatusLabel({ status }: StatusTextProps) {
  const s = status.toUpperCase();
  let colorClass = 'text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700';

  if (['ONLINE', 'ACTIVE', 'DELIVERED', 'SUCCESS', 'COMPLETED', 'MONITORING', 'RESYNC_SUCCESS'].includes(s)) {
    colorClass = 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70';
  } else if (['ACTIVE_PROMOTED', 'RECONCILED', 'STANDBY', 'SENT', 'CONNECTED'].includes(s)) {
    colorClass = 'text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/50 border-sky-200 dark:border-sky-800/70';
  } else if (['RECOVERING', 'DEGRADED', 'RUNNING', 'QUEUED', 'PENDING_LOCAL', 'RECONNECTING', 'SYNCING', 'TRANSIENT_INTERRUPTION'].includes(s)) {
    colorClass = 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/70';
  } else if (['OFFLINE', 'ISOLATED', 'FAILED', 'SUSPENDED', 'CONFIRMED_FAILURE', 'MANUAL_ISOLATION'].includes(s)) {
    colorClass = 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/70';
  }

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium font-mono border rounded ${colorClass} whitespace-nowrap shrink-0`}
    >
      {status}
    </span>
  );
}

export function formatDuration(ms: number): string {
  if (!ms || ms < 0) return '0s';
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return iso;
  }
}
