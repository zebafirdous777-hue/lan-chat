import { useEffect, useState } from 'react';
import { Download, RefreshCw, Save } from 'lucide-react';
import type { ChatMessageRecord, RecoveryMetadataRow } from '../types/lan';
import { formatTime, StatusLabel } from '../components/StatusIndicator';

interface ExcelSheetsData {
  stats: {
    filePath: string;
    lastSavedAt: string | null;
    userProfilesCount: number;
    chatLogsCount: number;
    recoveryMetadataCount: number;
    fileSizeBytes: number;
  };
  sheets: {
    userProfiles: Array<{
      userId: string;
      username: string;
      displayName: string;
      role: string;
      registeredAt: string;
      accountStatus: string;
    }>;
    chatLogs: ChatMessageRecord[];
    recoveryMetadata: RecoveryMetadataRow[];
  };
}

export function ExcelDataPage() {
  const [data, setData] = useState<ExcelSheetsData | null>(null);
  const [activeSheet, setActiveSheet] = useState<'users' | 'chats' | 'recovery'>('users');
  const [busy, setBusy] = useState(false);

  async function loadSheets() {
    const res = await fetch('/api/excel/sheets');
    if (res.ok) {
      setData((await res.json()) as ExcelSheetsData);
    }
  }

  useEffect(() => {
    void loadSheets();
  }, []);

  async function handleFlush() {
    setBusy(true);
    try {
      await fetch('/api/excel/flush', { method: 'POST' });
      await loadSheets();
    } finally {
      setBusy(false);
    }
  }

  async function handleReload() {
    setBusy(true);
    try {
      const res = await fetch('/api/excel/reload', { method: 'POST' });
      if (res.ok) {
        setData((await res.json()) as ExcelSheetsData);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="p-5 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Persistent Excel (.xlsx) Workbook Storage
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono">
            {data?.stats.filePath ?? 'data/lan-continuity.xlsx'} · Size: {data?.stats.fileSizeBytes ?? 0} bytes · Last Saved: {formatTime(data?.stats.lastSavedAt)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => void handleFlush()}
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Flush to Disk</span>
          </button>
          <button
            onClick={() => void handleReload()}
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Reload &amp; Verify</span>
          </button>
          <a
            href="/api/excel/download"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-sky-600 hover:bg-sky-700 text-white"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download .xlsx</span>
          </a>
        </div>
      </div>

      {/* Sheet Switcher */}
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setActiveSheet('users')}
          className={`px-3.5 py-2 text-xs font-medium rounded-md border transition-colors ${
            activeSheet === 'users'
              ? 'bg-sky-600 text-white border-sky-600'
              : 'bg-white dark:bg-[#0D1322] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
          }`}
        >
          Sheet 1: User Profiles ({data?.stats.userProfilesCount ?? 0})
        </button>
        <button
          onClick={() => setActiveSheet('chats')}
          className={`px-3.5 py-2 text-xs font-medium rounded-md border transition-colors ${
            activeSheet === 'chats'
              ? 'bg-sky-600 text-white border-sky-600'
              : 'bg-white dark:bg-[#0D1322] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
          }`}
        >
          Sheet 2: Chat Logs ({data?.stats.chatLogsCount ?? 0})
        </button>
        <button
          onClick={() => setActiveSheet('recovery')}
          className={`px-3.5 py-2 text-xs font-medium rounded-md border transition-colors ${
            activeSheet === 'recovery'
              ? 'bg-sky-600 text-white border-sky-600'
              : 'bg-white dark:bg-[#0D1322] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
          }`}
        >
          Sheet 3: Recovery Metadata ({data?.stats.recoveryMetadataCount ?? 0})
        </button>
      </div>

      {/* Sheet Table */}
      <div className="rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90 overflow-hidden">
        {!data ? (
          <div className="p-6 text-xs text-slate-500">Reading Excel workbook...</div>
        ) : activeSheet === 'users' ? (
          data.sheets.userProfiles.length === 0 ? (
            <div className="p-6 text-xs text-slate-500">No rows in User Profiles sheet yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">User ID</th>
                    <th className="py-2.5 px-4 font-medium">Username</th>
                    <th className="py-2.5 px-4 font-medium">Display Name</th>
                    <th className="py-2.5 px-4 font-medium">Role</th>
                    <th className="py-2.5 px-4 font-medium">Registered</th>
                    <th className="py-2.5 px-4 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                  {data.sheets.userProfiles.map((u) => (
                    <tr key={u.userId}>
                      <td className="py-2.5 px-4 font-mono">{u.userId}</td>
                      <td className="py-2.5 px-4 font-mono">{u.username}</td>
                      <td className="py-2.5 px-4">{u.displayName}</td>
                      <td className="py-2.5 px-4 font-mono">{u.role}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums">{formatTime(u.registeredAt)}</td>
                      <td className="py-2.5 px-4">
                        <StatusLabel status={u.accountStatus} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : activeSheet === 'chats' ? (
          data.sheets.chatLogs.length === 0 ? (
            <div className="p-6 text-xs text-slate-500">No rows in Chat Logs sheet yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Message ID</th>
                    <th className="py-2.5 px-4 font-medium">Sender</th>
                    <th className="py-2.5 px-4 font-medium">Receiver / Group</th>
                    <th className="py-2.5 px-4 font-medium">Content</th>
                    <th className="py-2.5 px-4 font-medium">Seq #</th>
                    <th className="py-2.5 px-4 font-medium">Status</th>
                    <th className="py-2.5 px-4 font-medium">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                  {data.sheets.chatLogs.map((m) => (
                    <tr key={m.messageId}>
                      <td className="py-2.5 px-4 font-mono">{m.messageId}</td>
                      <td className="py-2.5 px-4 font-mono">{m.senderUsername}</td>
                      <td className="py-2.5 px-4 font-mono">{m.targetId}</td>
                      <td className="py-2.5 px-4 max-w-sm truncate">{m.content}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums">#{m.sequenceNumber}</td>
                      <td className="py-2.5 px-4">
                        <StatusLabel status={m.deliveryStatus} />
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums">{formatTime(m.timestamp)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : data.sheets.recoveryMetadata.length === 0 ? (
          <div className="p-6 text-xs text-slate-500">No rows in Recovery Metadata sheet yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Failure ID</th>
                  <th className="py-2.5 px-4 font-medium">Timestamp</th>
                  <th className="py-2.5 px-4 font-medium">Coordinator</th>
                  <th className="py-2.5 px-4 font-medium">Recovery Stage</th>
                  <th className="py-2.5 px-4 font-medium text-right">Duration</th>
                  <th className="py-2.5 px-4 font-medium">Result</th>
                  <th className="py-2.5 px-4 font-medium">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                {data.sheets.recoveryMetadata.map((r) => (
                  <tr key={r.failureId}>
                    <td className="py-2.5 px-4 font-mono">{r.failureId}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums">{formatTime(r.failureTimestamp)}</td>
                    <td className="py-2.5 px-4 font-mono">{r.failedCoordinator}</td>
                    <td className="py-2.5 px-4">{r.recoveryStage}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-right">{r.recoveryDurationMs}ms</td>
                    <td className="py-2.5 px-4">
                      <StatusLabel status={r.recoveryResult} />
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">{r.triggerReason}</td>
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
