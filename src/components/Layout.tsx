import { useState, type ReactNode } from 'react';
import {
  Activity,
  AlertTriangle,
  Database,
  FileSpreadsheet,
  GitBranch,
  History,
  LayoutDashboard,
  Layers,
  ListOrdered,
  Menu,
  MessageSquare,
  Moon,
  Network,
  RotateCcw,
  Server,
  ServerCrash,
  Settings,
  Sun,
  Users,
  X,
} from 'lucide-react';
import type { SystemTelemetrySnapshot } from '../types/lan';
import { StatusLabel } from './StatusIndicator';

export type PageId =
  | 'overview'
  | 'live-chat'
  | 'users'
  | 'primary'
  | 'backup'
  | 'failure-monitor'
  | 'alcra'
  | 'message-queue'
  | 'network'
  | 'chat-history'
  | 'excel'
  | 'system-logs'
  | 'settings';

export interface NavItem {
  id: PageId;
  label: string;
  section: 'Operations' | 'Infrastructure' | 'Data & Diagnostics';
  icon: typeof LayoutDashboard;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview Dashboard', section: 'Operations', icon: LayoutDashboard },
  { id: 'live-chat', label: 'Live Chat', section: 'Operations', icon: MessageSquare },
  { id: 'users', label: 'User Management', section: 'Operations', icon: Users },
  { id: 'primary', label: 'Primary Coordinator', section: 'Infrastructure', icon: Server },
  { id: 'backup', label: 'Backup Coordinator', section: 'Infrastructure', icon: Layers },
  { id: 'failure-monitor', label: 'Failure Monitoring', section: 'Infrastructure', icon: AlertTriangle },
  { id: 'alcra', label: 'ALCRA Recovery Engine', section: 'Infrastructure', icon: GitBranch },
  { id: 'message-queue', label: 'Message Queue', section: 'Infrastructure', icon: ListOrdered },
  { id: 'network', label: 'Network Monitoring', section: 'Data & Diagnostics', icon: Network },
  { id: 'chat-history', label: 'Chat History', section: 'Data & Diagnostics', icon: History },
  { id: 'excel', label: 'Excel Data Management', section: 'Data & Diagnostics', icon: FileSpreadsheet },
  { id: 'system-logs', label: 'System Logs', section: 'Data & Diagnostics', icon: Activity },
  { id: 'settings', label: 'Settings & Test Lab', section: 'Data & Diagnostics', icon: Settings },
];

interface LayoutProps {
  activePage: PageId;
  onSelectPage: (page: PageId) => void;
  telemetry: SystemTelemetrySnapshot | null;
  wsConnected: boolean;
  darkMode: boolean;
  onToggleTheme: () => void;
  onSimulateFailure: () => Promise<void>;
  onRestorePrimary: () => Promise<void>;
  controlBusy: boolean;
  children: ReactNode;
}

export function Layout({
  activePage,
  onSelectPage,
  telemetry,
  wsConnected,
  darkMode,
  onToggleTheme,
  onSimulateFailure,
  onRestorePrimary,
  controlBusy,
  children,
}: LayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const activeItem = NAV_ITEMS.find((n) => n.id === activePage) || NAV_ITEMS[0];
  const isPrimaryDown = telemetry ? telemetry.primary.status !== 'ONLINE' : false;
  const sections: Array<NavItem['section']> = ['Operations', 'Infrastructure', 'Data & Diagnostics'];

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-[#0A0F1C] border-r border-slate-200 dark:border-slate-800/80">
      <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800/80 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded bg-sky-600 dark:bg-sky-500 flex items-center justify-center text-white shrink-0">
            <Database className="w-4 h-4" />
          </div>
          <span className="font-display font-bold text-[15px] tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
            LAN-Continuity
          </span>
        </div>
        <button
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 rounded text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
          aria-label="Close menu"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {sections.map((section) => (
          <div key={section}>
            <p className="px-3 mb-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {section}
            </p>
            <div className="space-y-0.5">
              {NAV_ITEMS.filter((item) => item.section === section).map((item) => {
                const Icon = item.icon;
                const active = activePage === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      onSelectPage(item.id);
                      setMobileOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium rounded-md transition-colors text-left whitespace-nowrap ${
                      active
                        ? 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-3.5 border-t border-slate-200 dark:border-slate-800/80 text-xs space-y-2 shrink-0">
        <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
          <span>Active Router</span>
          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
            {telemetry?.activeCoordinator ?? 'PRIMARY'}
          </span>
        </div>
        <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
          <span>Telemetry Stream</span>
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
            <span
              className={`w-2 h-2 rounded-full ${
                wsConnected ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
            />
            {wsConnected ? 'Connected' : 'Reconnecting'}
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#070B14] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileOpen(false)} />
          <div className="relative w-64 max-w-[82vw] h-full z-10">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 bg-white/95 dark:bg-[#0A0F1C]/95 backdrop-blur border-b border-slate-200 dark:border-slate-800/80 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-500 dark:text-slate-400 whitespace-nowrap">
                {activeItem.section}
              </span>
              <span className="hidden sm:inline text-slate-400 dark:text-slate-600">/</span>
              <h1 className="font-display font-semibold text-slate-900 dark:text-white truncate">
                {activeItem.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {telemetry && (
              <div className="hidden md:flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 mr-1">
                <span>System</span>
                <StatusLabel status={telemetry.systemStatus} />
              </div>
            )}

            {!isPrimaryDown ? (
              <button
                onClick={() => void onSimulateFailure()}
                disabled={controlBusy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white transition-colors whitespace-nowrap shrink-0"
              >
                <ServerCrash className="w-3.5 h-3.5" />
                <span>Simulate Primary Failure</span>
              </button>
            ) : (
              <button
                onClick={() => void onRestorePrimary()}
                disabled={controlBusy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Restore Primary</span>
              </button>
            )}

            <button
              onClick={onToggleTheme}
              className="p-2 rounded-md border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
