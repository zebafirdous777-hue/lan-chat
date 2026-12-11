import { useCallback, useEffect, useState } from 'react';
import type { UserProfileRecord } from './types/lan';
import { useTelemetryStream } from './hooks/useTelemetryStream';
import { Layout, type PageId } from './components/Layout';
import { OverviewDashboard } from './pages/OverviewDashboard';
import { LiveChatPage } from './pages/LiveChatPage';
import { UserManagementPage } from './pages/UserManagementPage';
import { PrimaryCoordinatorPage, BackupCoordinatorPage } from './pages/CoordinatorPages';
import { FailureMonitoringPage } from './pages/FailureMonitoringPage';
import { AlcraRecoveryPage } from './pages/AlcraRecoveryPage';
import { MessageQueuePage } from './pages/MessageQueuePage';
import { NetworkMonitoringPage } from './pages/NetworkMonitoringPage';
import { ChatHistoryPage } from './pages/ChatHistoryPage';
import { ExcelDataPage } from './pages/ExcelDataPage';
import { SystemLogsPage } from './pages/SystemLogsPage';
import { SettingsAndTestsPage } from './pages/SettingsAndTestsPage';

export default function App() {
  const [activePage, setActivePage] = useState<PageId>('overview');
  const [darkMode, setDarkMode] = useState(true);
  const [controlBusy, setControlBusy] = useState(false);

  const [users, setUsers] = useState<UserProfileRecord[]>([]);
  // Keep auth token strictly in React memory
  const [primaryUser, setPrimaryUser] = useState<UserProfileRecord | null>(null);
  const [primaryToken, setPrimaryToken] = useState<string | null>(null);

  const { snapshot, wsConnected } = useTelemetryStream();

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  const refreshUsers = useCallback(async () => {
    try {
      const res = await fetch('/api/users');
      if (res.ok) {
        const data = await res.json();
        setUsers((data.users ?? []) as UserProfileRecord[]);
      }
    } catch {
      // ignore transient fetch errors
    }
  }, []);

  useEffect(() => {
    void refreshUsers();
  }, [refreshUsers, snapshot?.metrics.registeredUsers, snapshot?.metrics.activeUsers]);

  async function handleSimulateFailure() {
    setControlBusy(true);
    try {
      await fetch('/api/control/simulate-primary-failure', { method: 'POST' });
    } finally {
      setControlBusy(false);
    }
  }

  async function handleRestorePrimary() {
    setControlBusy(true);
    try {
      await fetch('/api/control/restore-primary', { method: 'POST' });
    } finally {
      setControlBusy(false);
    }
  }

  function renderPage() {
    switch (activePage) {
      case 'overview':
        return <OverviewDashboard telemetry={snapshot} onNavigate={setActivePage} />;
      case 'live-chat':
        return (
          <LiveChatPage
            telemetry={snapshot}
            allUsers={users}
            primaryUser={primaryUser}
            primaryToken={primaryToken}
            onPrimaryAuth={(u, t) => {
              setPrimaryUser(u);
              setPrimaryToken(t);
              void refreshUsers();
            }}
            onPrimaryLogout={() => {
              setPrimaryUser(null);
              setPrimaryToken(null);
            }}
          />
        );
      case 'users':
        return <UserManagementPage users={users} onRefreshUsers={refreshUsers} />;
      case 'primary':
        return (
          <PrimaryCoordinatorPage
            telemetry={snapshot}
            onSimulateFailure={handleSimulateFailure}
            onRestorePrimary={handleRestorePrimary}
            controlBusy={controlBusy}
          />
        );
      case 'backup':
        return <BackupCoordinatorPage telemetry={snapshot} />;
      case 'failure-monitor':
        return <FailureMonitoringPage telemetry={snapshot} />;
      case 'alcra':
        return <AlcraRecoveryPage telemetry={snapshot} />;
      case 'message-queue':
        return <MessageQueuePage telemetry={snapshot} />;
      case 'network':
        return <NetworkMonitoringPage telemetry={snapshot} />;
      case 'chat-history':
        return <ChatHistoryPage />;
      case 'excel':
        return <ExcelDataPage />;
      case 'system-logs':
        return <SystemLogsPage telemetry={snapshot} />;
      case 'settings':
        return <SettingsAndTestsPage telemetry={snapshot} onRefreshUsers={refreshUsers} />;
      default:
        return <OverviewDashboard telemetry={snapshot} onNavigate={setActivePage} />;
    }
  }

  return (
    <Layout
      activePage={activePage}
      onSelectPage={setActivePage}
      telemetry={snapshot}
      wsConnected={wsConnected}
      darkMode={darkMode}
      onToggleTheme={() => setDarkMode((d) => !d)}
      onSimulateFailure={handleSimulateFailure}
      onRestorePrimary={handleRestorePrimary}
      controlBusy={controlBusy}
    >
      {renderPage()}
    </Layout>
  );
}
