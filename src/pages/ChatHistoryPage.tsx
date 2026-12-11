import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { ChatMessageRecord } from '../types/lan';
import { formatTime, StatusLabel } from '../components/StatusIndicator';

export function ChatHistoryPage() {
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [query, setQuery] = useState('');
  const [coordinator, setCoordinator] = useState('');
  const [priority, setPriority] = useState('');
  const [loading, setLoading] = useState(true);

  async function fetchHistory() {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (query) params.set('q', query);
      if (coordinator) params.set('coordinator', coordinator);
      if (priority) params.set('priority', priority);
      const res = await fetch(`/api/messages?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setMessages((data.messages ?? []) as ChatMessageRecord[]);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void fetchHistory();
  }, [coordinator, priority]);

  return (
    <div className="rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90 overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Persistent Chat History ({messages.length})
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Queried directly from the persistent Chat Logs workbook store
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void fetchHistory();
            }}
            placeholder="Search text, sender, ID..."
            className="px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
          />
          <select
            value={coordinator}
            onChange={(e) => setCoordinator(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
          >
            <option value="">All Coordinators</option>
            <option value="PRIMARY">Primary</option>
            <option value="BACKUP">Backup</option>
          </select>
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
          >
            <option value="">All Priorities</option>
            <option value="URGENT">URGENT</option>
            <option value="HIGH">HIGH</option>
            <option value="NORMAL">NORMAL</option>
            <option value="LOW">LOW</option>
          </select>
          <button
            onClick={() => void fetchHistory()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-sky-600 hover:bg-sky-700 text-white"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Search</span>
          </button>
        </div>
      </div>

      {loading ? (
        <div className="p-6 text-xs text-slate-500 dark:text-slate-400">Loading chat history...</div>
      ) : messages.length === 0 ? (
        <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
          No chat messages recorded yet matching these filters. Send messages in Live Chat or run the Test Suite.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2.5 px-4 font-medium">Seq #</th>
                <th className="py-2.5 px-4 font-medium">Timestamp</th>
                <th className="py-2.5 px-4 font-medium">Sender</th>
                <th className="py-2.5 px-4 font-medium">Target</th>
                <th className="py-2.5 px-4 font-medium">Priority</th>
                <th className="py-2.5 px-4 font-medium">Content</th>
                <th className="py-2.5 px-4 font-medium">Coordinator</th>
                <th className="py-2.5 px-4 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
              {messages.map((m) => (
                <tr key={m.messageId} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                  <td className="py-2.5 px-4 font-mono tabular-nums">#{m.sequenceNumber}</td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500">{formatTime(m.timestamp)}</td>
                  <td className="py-2.5 px-4 font-medium">@{m.senderUsername}</td>
                  <td className="py-2.5 px-4 font-mono">
                    {m.targetType === 'GROUP' ? `#${m.targetId}` : `@${m.targetId}`}
                  </td>
                  <td className="py-2.5 px-4 font-mono">{m.priority}</td>
                  <td className="py-2.5 px-4 max-w-md truncate">{m.content}</td>
                  <td className="py-2.5 px-4 font-mono">{m.handledByCoordinator}</td>
                  <td className="py-2.5 px-4">
                    <StatusLabel status={m.deliveryStatus} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
