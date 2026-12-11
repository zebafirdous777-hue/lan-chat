import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Hash,
  LogOut,
  Send,
  ShieldCheck,
  User as UserIcon,
  Users,
} from 'lucide-react';
import type {
  MessagePriority,
  SystemTelemetrySnapshot,
  TargetType,
  UserProfileRecord,
} from '../types/lan';
import { useLanSocket } from '../hooks/useLanSocket';
import { formatTime, StatusLabel } from '../components/StatusIndicator';

const CHANNELS = [
  { id: 'general-lan', name: '#general-lan', desc: 'Campus & LAN engineering room' },
  { id: 'ops-failover', name: '#ops-failover', desc: 'Coordinator failover & alerts' },
  { id: 'engineering', name: '#engineering', desc: 'ALCRA protocol discussion' },
];

interface ClientPaneProps {
  title: string;
  user: UserProfileRecord | null;
  token: string | null;
  allUsers: UserProfileRecord[];
  onAuthenticated: (user: UserProfileRecord, token: string) => void;
  onLogout: () => void;
}

function ChatClientPane({
  title,
  user,
  token,
  allUsers,
  onAuthenticated,
  onLogout,
}: ClientPaneProps) {
  const [authMode, setAuthMode] = useState<'login' | 'register'>('register');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserProfileRecord['role']>('ENGINEER');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [targetType, setTargetType] = useState<TargetType>('GROUP');
  const [targetId, setTargetId] = useState('general-lan');
  const [priority, setPriority] = useState<MessagePriority>('NORMAL');
  const [draft, setDraft] = useState('');

  const socket = useLanSocket(user, token);

  async function handleAuthSubmit(e: FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const endpoint = authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const body =
        authMode === 'register'
          ? { username, displayName: displayName || username, password, role }
          : { username, password };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'Authentication failed');
        return;
      }
      onAuthenticated(data.user as UserProfileRecord, data.token as string);
      setPassword('');
    } catch {
      setAuthError('Network error reaching coordinator auth API.');
    } finally {
      setAuthBusy(false);
    }
  }

  function handleSend(e: FormEvent) {
    e.preventDefault();
    if (!draft.trim()) return;
    socket.sendMessage({
      targetType,
      targetId,
      priority,
      content: draft,
    });
    setDraft('');
  }

  if (!user || !token) {
    return (
      <div className="p-6 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90 max-w-md mx-auto">
        <div className="mb-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">{title}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Authenticate or register an account stored persistently in Excel User Profiles.
          </p>
        </div>

        <div className="flex gap-1 p-1 mb-4 rounded-md bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              setAuthMode('register');
              setAuthError(null);
            }}
            className={`flex-1 py-1.5 text-xs font-medium rounded transition-colors ${
              authMode === 'register'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            Register User
          </button>
          <button
            type="button"
            onClick={() => {
              setAuthMode('login');
              setAuthError(null);
            }}
            className={`flex-1 py-1.5 text-xs font-medium rounded transition-colors ${
              authMode === 'login'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            Sign In
          </button>
        </div>

        <form onSubmit={(e) => void handleAuthSubmit(e)} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Username
            </label>
            <input
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. alice_net"
              className="w-full px-3 py-2 text-sm rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-sky-500"
            />
          </div>

          {authMode === 'register' && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Display Name
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Alice Morgan"
                  className="w-full px-3 py-2 text-sm rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-sky-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Role
                </label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserProfileRecord['role'])}
                  className="w-full px-3 py-2 text-sm rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-sky-500"
                >
                  <option value="ENGINEER">Network Engineer</option>
                  <option value="OPERATOR">NOC Operator</option>
                  <option value="ADMIN">System Admin</option>
                </select>
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Password
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 4 characters"
              className="w-full px-3 py-2 text-sm rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-sky-500"
            />
          </div>

          {authError && (
            <div className="flex items-center gap-2 p-2.5 text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{authError}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={authBusy}
            className="w-full py-2 px-4 text-sm font-medium rounded-md bg-sky-600 hover:bg-sky-700 text-white disabled:opacity-50 transition-colors"
          >
            {authBusy ? 'Authenticating...' : authMode === 'register' ? 'Create Account & Connect' : 'Connect to LAN Chat'}
          </button>
        </form>
      </div>
    );
  }

  const filteredMessages = socket.messages.filter((m) => {
    if (targetType === 'GROUP') {
      return m.targetType === 'GROUP' && m.targetId === targetId;
    }
    return (
      m.targetType === 'DIRECT' &&
      ((m.senderUsername.toLowerCase() === user.username.toLowerCase() &&
        m.targetId.toLowerCase() === targetId.toLowerCase()) ||
        (m.senderUsername.toLowerCase() === targetId.toLowerCase() &&
          m.targetId.toLowerCase() === user.username.toLowerCase()))
    );
  });

  const peerUsers = allUsers.filter((u) => u.username.toLowerCase() !== user.username.toLowerCase());

  return (
    <div className="rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90 overflow-hidden flex flex-col h-[640px]">
      {/* Client Header */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-900/50">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-md bg-sky-600 text-white flex items-center justify-center text-xs font-bold shrink-0">
            {user.displayName.slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
              <span className="truncate">{user.displayName}</span>
              <span className="text-slate-400">·</span>
              <span className="font-mono text-slate-500 dark:text-slate-400">@{user.username}</span>
            </div>
            <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
              <span>{sessionIdLabel(socket.sessionId)}</span>
              <span>·</span>
              <span>HB: {formatTime(socket.lastHeartbeatAt)}</span>
              {socket.restoredFromMirror && (
                <>
                  <span>·</span>
                  <span className="text-sky-600 dark:text-sky-400">Session Restored</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <StatusLabel status={socket.status} />
          {socket.connectedCoordinator && <StatusLabel status={socket.connectedCoordinator} />}
          <button
            onClick={onLogout}
            className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white"
            title="Disconnect & sign out"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Main Split: Channels/Peers + Message Stream */}
      <div className="flex-1 min-h-0 flex">
        {/* Channel & Direct Users Rail */}
        <div className="w-48 sm:w-52 shrink-0 border-r border-slate-200 dark:border-slate-800 overflow-y-auto p-3 space-y-4">
          <div>
            <p className="px-2 mb-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Users className="w-3 h-3" />
              Group Channels
            </p>
            <div className="space-y-0.5">
              {CHANNELS.map((ch) => {
                const active = targetType === 'GROUP' && targetId === ch.id;
                return (
                  <button
                    key={ch.id}
                    onClick={() => {
                      setTargetType('GROUP');
                      setTargetId(ch.id);
                    }}
                    className={`w-full flex items-center gap-1.5 px-2 py-1.5 text-xs rounded text-left transition-colors ${
                      active
                        ? 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300 font-medium'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <Hash className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{ch.id}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="px-2 mb-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <UserIcon className="w-3 h-3" />
              Direct Peers
            </p>
            {peerUsers.length === 0 ? (
              <p className="px-2 text-[11px] text-slate-400">Register a second user to test 1-to-1 messaging.</p>
            ) : (
              <div className="space-y-0.5">
                {peerUsers.map((peer) => {
                  const isOnline =
                    peer.online ||
                    socket.onlineUsers.some((u) => u.toLowerCase() === peer.username.toLowerCase());
                  const active = targetType === 'DIRECT' && targetId === peer.username;
                  return (
                    <button
                      key={peer.userId}
                      onClick={() => {
                        setTargetType('DIRECT');
                        setTargetId(peer.username);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 text-xs rounded text-left transition-colors ${
                        active
                          ? 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300 font-medium'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <span className="truncate">{peer.username}</span>
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          isOnline ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-slate-600'
                        }`}
                        title={isOnline ? 'Online' : 'Offline'}
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Local BlockingQueue Inspector */}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
            <p className="px-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Local BlockingQueue
            </p>
            <div className="px-1 mt-1 text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300">
              Pending: {socket.pendingQueue.length}
            </div>
            {socket.pendingQueue.length > 0 && (
              <div className="mt-1.5 space-y-1 max-h-24 overflow-y-auto">
                {socket.pendingQueue.map((item) => (
                  <div
                    key={item.messageId}
                    className="p-1.5 text-[10px] font-mono rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-300 truncate"
                  >
                    [{item.priority}] {item.content}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Message List & Composer */}
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="font-medium text-slate-800 dark:text-slate-200">
              {targetType === 'GROUP' ? `#${targetId}` : `Direct: @${targetId}`}
            </span>
            {socket.status === 'RECONNECTING' && (
              <span className="font-mono text-amber-600 dark:text-amber-400">
                Coordinator lost — buffering locally (attempt #{socket.reconnectAttempt})
              </span>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {filteredMessages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-500 dark:text-slate-400">
                <ShieldCheck className="w-6 h-6 text-sky-500 mb-2" />
                <p>No messages in this conversation yet.</p>
                <p className="mt-0.5">Messages use sequence IDs, priority framing, and Excel persistence.</p>
              </div>
            ) : (
              filteredMessages.map((msg) => {
                const mine = msg.senderUsername.toLowerCase() === user.username.toLowerCase();
                return (
                  <div
                    key={msg.messageId}
                    className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-lg px-3.5 py-2.5 border text-sm ${
                        mine
                          ? 'bg-sky-600/10 dark:bg-sky-500/15 border-sky-200 dark:border-sky-800/70 text-slate-900 dark:text-slate-100'
                          : 'bg-slate-50 dark:bg-slate-900/80 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                        <span className="font-semibold text-slate-700 dark:text-slate-200">
                          {msg.senderUsername}
                        </span>
                        <span>·</span>
                        <span className="font-mono tabular-nums">{formatTime(msg.timestamp)}</span>
                        <span>·</span>
                        <span className="font-mono">{msg.priority}</span>
                        <span>·</span>
                        <span className="font-mono tabular-nums">
                          {msg.sequenceNumber < 1_000_000_000 ? `#${msg.sequenceNumber}` : 'local'}
                        </span>
                      </div>
                      <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                      <div className="mt-1.5 flex items-center justify-end gap-2 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                        <span>via {msg.handledByCoordinator}</span>
                        <span>·</span>
                        <span
                          className={
                            msg.deliveryStatus === 'RECONCILED'
                              ? 'text-sky-600 dark:text-sky-400 font-semibold'
                              : msg.deliveryStatus === 'DELIVERED'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-amber-600 dark:text-amber-400'
                          }
                        >
                          {msg.deliveryStatus}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <form
            onSubmit={handleSend}
            className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2 bg-slate-50/70 dark:bg-slate-900/40"
          >
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as MessagePriority)}
              className="px-2.5 py-2 text-xs font-mono rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-sky-500"
              aria-label="Message priority"
            >
              <option value="URGENT">URGENT</option>
              <option value="HIGH">HIGH</option>
              <option value="NORMAL">NORMAL</option>
              <option value="LOW">LOW</option>
            </select>
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={
                socket.status === 'CONNECTED'
                  ? `Message ${targetType === 'GROUP' ? '#' + targetId : '@' + targetId}...`
                  : 'Disconnected — messages buffer in local BlockingQueue...'
              }
              className="flex-1 min-w-0 px-3 py-2 text-sm rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-sky-500"
            />
            <button
              type="submit"
              disabled={!draft.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white transition-colors shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

function sessionIdLabel(sid: string | null): string {
  return sid ? sid : 'No session';
}

interface LiveChatPageProps {
  telemetry: SystemTelemetrySnapshot | null;
  allUsers: UserProfileRecord[];
  primaryUser: UserProfileRecord | null;
  primaryToken: string | null;
  onPrimaryAuth: (user: UserProfileRecord, token: string) => void;
  onPrimaryLogout: () => void;
}

export function LiveChatPage({
  telemetry,
  allUsers,
  primaryUser,
  primaryToken,
  onPrimaryAuth,
  onPrimaryLogout,
}: LiveChatPageProps) {
  const [dualDock, setDualDock] = useState(false);
  const [secondUser, setSecondUser] = useState<UserProfileRecord | null>(null);
  const [secondToken, setSecondToken] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      <div className="p-4 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Adaptive LAN Real-Time Chat &amp; Failover Continuity
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Active Router: <span className="font-mono font-semibold text-sky-600 dark:text-sky-400">{telemetry?.activeCoordinator ?? 'PRIMARY'}</span> · Open a second browser tab or enable Dual Client Dock to test real-time multi-user failover.
          </p>
        </div>
        <button
          onClick={() => setDualDock((v) => !v)}
          className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
            dualDock
              ? 'bg-sky-600 text-white border-sky-600'
              : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
          }`}
        >
          {dualDock ? 'Hide Second Client Dock' : 'Open Second Client Dock'}
        </button>
      </div>

      <div className={`grid gap-4 ${dualDock ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1'}`}>
        <ChatClientPane
          title="Primary Operator Chat Client"
          user={primaryUser}
          token={primaryToken}
          allUsers={allUsers}
          onAuthenticated={onPrimaryAuth}
          onLogout={onPrimaryLogout}
        />

        {dualDock && (
          <ChatClientPane
            title="Secondary Peer Chat Client (Independent Socket)"
            user={secondUser}
            token={secondToken}
            allUsers={allUsers}
            onAuthenticated={(u, t) => {
              setSecondUser(u);
              setSecondToken(t);
            }}
            onLogout={() => {
              setSecondUser(null);
              setSecondToken(null);
            }}
          />
        )}
      </div>
    </div>
  );
}
