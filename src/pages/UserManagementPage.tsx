import { useState, type FormEvent } from 'react';
import { UserPlus } from 'lucide-react';
import type { UserProfileRecord } from '../types/lan';
import { formatTime, StatusLabel } from '../components/StatusIndicator';

interface UserManagementPageProps {
  users: UserProfileRecord[];
  onRefreshUsers: () => Promise<void>;
}

export function UserManagementPage({ users, onRefreshUsers }: UserManagementPageProps) {
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserProfileRecord['role']>('ENGINEER');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, displayName: displayName || username, password, role }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback(data.error || 'Failed to register user');
      } else {
        setUsername('');
        setDisplayName('');
        setPassword('');
        setFeedback(`Registered ${data.user.username} and persisted to Excel User Profiles.`);
        await onRefreshUsers();
      }
    } finally {
      setBusy(false);
    }
  }

  async function toggleStatus(user: UserProfileRecord) {
    const nextStatus = user.accountStatus === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    await fetch(`/api/users/${encodeURIComponent(user.userId)}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountStatus: nextStatus }),
    });
    await onRefreshUsers();
  }

  const filtered = users.filter(
    (u) =>
      u.username.toLowerCase().includes(search.toLowerCase()) ||
      u.displayName.toLowerCase().includes(search.toLowerCase()) ||
      u.userId.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className="lg:col-span-2 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Registered User Directory ({users.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Backed by the User Profiles sheet in lan-continuity.xlsx
            </p>
          </div>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter users..."
            className="px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-sky-500"
          />
        </div>

        {filtered.length === 0 ? (
          <div className="p-6 text-sm text-slate-500 dark:text-slate-400">
            No registered users match your filter. Use the registration panel to add an operator.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-4 font-medium">User ID</th>
                  <th className="py-2.5 px-4 font-medium">Username</th>
                  <th className="py-2.5 px-4 font-medium">Role</th>
                  <th className="py-2.5 px-4 font-medium">Presence</th>
                  <th className="py-2.5 px-4 font-medium">Account</th>
                  <th className="py-2.5 px-4 font-medium">Last Seen</th>
                  <th className="py-2.5 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                {filtered.map((u) => (
                  <tr key={u.userId} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                    <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-300">{u.userId}</td>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900 dark:text-white">{u.displayName}</div>
                      <div className="font-mono text-[11px] text-slate-500">@{u.username}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono">{u.role}</td>
                    <td className="py-2.5 px-4">
                      <StatusLabel status={u.online ? `ONLINE (${u.activeCoordinator || 'LAN'})` : 'OFFLINE'} />
                    </td>
                    <td className="py-2.5 px-4">
                      <StatusLabel status={u.accountStatus} />
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {formatTime(u.lastSeenAt)}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        onClick={() => void toggleStatus(u)}
                        className="px-2.5 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                      >
                        {u.accountStatus === 'ACTIVE' ? 'Suspend' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Registration Card */}
      <div className="p-5 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90 h-fit">
        <div className="flex items-center gap-2 mb-3">
          <UserPlus className="w-4 h-4 text-sky-500" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Register New LAN User
          </h2>
        </div>
        <form onSubmit={(e) => void handleCreateUser(e)} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Username
            </label>
            <input
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. rahul_noc"
              className="w-full px-3 py-2 text-sm rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-sky-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Display Name
            </label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Rahul Verma"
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
              <option value="ENGINEER">Engineer</option>
              <option value="OPERATOR">Operator</option>
              <option value="ADMIN">Admin</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Password
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Min 4 chars"
              className="w-full px-3 py-2 text-sm rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-sky-500"
            />
          </div>
          {feedback && (
            <p className="text-xs text-sky-600 dark:text-sky-400">{feedback}</p>
          )}
          <button
            type="submit"
            disabled={busy}
            className="w-full py-2 px-4 text-xs font-medium rounded-md bg-sky-600 hover:bg-sky-700 text-white disabled:opacity-50 transition-colors"
          >
            {busy ? 'Saving to Excel...' : 'Register & Persist'}
          </button>
        </form>
      </div>
    </div>
  );
}
