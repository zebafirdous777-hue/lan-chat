import express from 'express';
import http from 'http';
import path from 'path';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import type {
  CoordinatorRole,
  SystemOverallStatus,
  SystemTelemetrySnapshot,
  TelemetryPoint,
} from './src/types/lan.js';
import { excelStorage } from './server/persistence/ExcelStorageService.js';
import { authService, verifyToken } from './server/auth/AuthService.js';
import { priorityMessageQueue } from './server/queue/PriorityMessageQueue.js';
import { PrimaryCoordinator } from './server/coordinators/PrimaryCoordinator.js';
import { BackupCoordinator } from './server/coordinators/BackupCoordinator.js';
import { AlcraEngine } from './server/alcra/AlcraEngine.js';
import { FailureMonitor } from './server/monitor/FailureMonitor.js';
import { systemLogBus } from './server/logs/SystemLogBus.js';
import { IntegrationTestRunner } from './server/tests/IntegrationTestRunner.js';

const PORT = 3000;
const PRIMARY_PORT = 4101;
const BACKUP_PORT = 4102;
const MONITOR_PORT = 4103;

async function bootstrap() {
  await excelStorage.init();
  priorityMessageQueue.seedSequenceCounter(excelStorage.getMaxSequenceNumber());

  const backup = new BackupCoordinator(BACKUP_PORT);
  const primary = new PrimaryCoordinator(PRIMARY_PORT, BACKUP_PORT);
  const alcra = new AlcraEngine(primary, backup);
  const monitor = new FailureMonitor(MONITOR_PORT, primary, backup, alcra);
  const testRunner = new IntegrationTestRunner(primary, backup, monitor, alcra);

  const timeSeries: TelemetryPoint[] = [];
  let prevMessagesCount = excelStorage.getChatLogs().length;

  function buildTelemetrySnapshot(): SystemTelemetrySnapshot {
    const pSnap = primary.getSnapshot();
    const bSnap = backup.getSnapshot();
    const mSnap = monitor.getSnapshot();
    const alcraState = alcra.getState();
    const activeCoordinator = alcra.getActiveCoordinator();

    let systemStatus: SystemOverallStatus = 'ONLINE';
    if (alcraState.isRecovering) {
      systemStatus = 'RECOVERING';
    } else if (activeCoordinator === 'PRIMARY' && pSnap.status !== 'ONLINE') {
      systemStatus = bSnap.isActiveRouter ? 'DEGRADED' : 'OFFLINE';
    } else if (activeCoordinator === 'BACKUP' && !bSnap.isActiveRouter) {
      systemStatus = 'OFFLINE';
    }

    const sessions =
      activeCoordinator === 'PRIMARY'
        ? primary.getActiveSessions()
        : backup.getActiveAndMirroredSessions();

    const users = excelStorage.getPublicUsers();
    const activeUsersCount = users.filter((u) => u.online).length;
    const chatLogs = excelStorage.getChatLogs();
    const qStats = priorityMessageQueue.getStats();
    const excelStats = excelStorage.getStats();

    const availabilityPct =
      systemStatus === 'ONLINE'
        ? 100
        : systemStatus === 'RECOVERING'
          ? 85
          : systemStatus === 'DEGRADED'
            ? 92
            : 0;

    return {
      systemStatus,
      activeCoordinator,
      primary: pSnap,
      backup: bSnap,
      monitor: mSnap,
      alcra: alcraState,
      metrics: {
        activeUsers: activeUsersCount,
        registeredUsers: users.length,
        activeSessions: sessions.length,
        messagesSent: chatLogs.length,
        messagesReceived: chatLogs.filter((m) => m.deliveryStatus === 'DELIVERED' || m.deliveryStatus === 'RECONCILED').length,
        pendingQueueSize: qStats.pendingCount,
        processedQueueSize: qStats.processedCount,
        dedupCacheSize: qStats.dedupCacheSize,
        lastSyncAt: bSnap.lastSyncAt || pSnap.lastSyncAt,
        networkAvailabilityPct: availabilityPct,
      },
      sessions,
      queue: {
        pending: priorityMessageQueue.getPendingSnapshots(),
        recentProcessed: priorityMessageQueue.getRecentProcessed(),
      },
      failureHistory: monitor.getFailureHistory(),
      timeSeries: [...timeSeries],
      logs: systemLogBus.getLogs(180),
      config: monitor.getConfig(),
      excel: excelStats,
    };
  }

  const telemetryClients = new Set<WebSocket>();
  let broadcastTimer: NodeJS.Timeout | null = null;

  function broadcastTelemetryNow(): void {
    if (telemetryClients.size === 0) return;
    const payload = JSON.stringify({
      type: 'TELEMETRY_SNAPSHOT',
      snapshot: buildTelemetrySnapshot(),
    });
    for (const ws of telemetryClients) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(payload);
      }
    }
  }

  function scheduleTelemetryBroadcast(): void {
    if (broadcastTimer) return;
    broadcastTimer = setTimeout(() => {
      broadcastTimer = null;
      broadcastTelemetryNow();
    }, 60);
  }

  backup.setOnStateChange(scheduleTelemetryBroadcast);
  primary.setOnStateChange(scheduleTelemetryBroadcast);
  monitor.setOnStateChange(scheduleTelemetryBroadcast);
  alcra.setCallbacks(scheduleTelemetryBroadcast, (newCoord: CoordinatorRole) => {
    const notice = JSON.stringify({
      type: 'ACTIVE_COORDINATOR_CHANGED',
      activeCoordinator: newCoord,
    });
    for (const ws of telemetryClients) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(notice);
      }
    }
    scheduleTelemetryBroadcast();
  });

  // Start independent backend services in order: Backup -> Primary -> Failure Monitor
  await backup.start(monitor.getConfig().heartbeatIntervalMs);
  await primary.start(monitor.getConfig().heartbeatIntervalMs);
  await monitor.start();

  // Sample real time-series telemetry every 2 seconds
  setInterval(() => {
    const snap = buildTelemetrySnapshot();
    const totalMsgs = snap.metrics.messagesSent;
    const deltaMsgs = Math.max(0, totalMsgs - prevMessagesCount);
    prevMessagesCount = totalMsgs;

    const now = new Date();
    const label = now.toTimeString().slice(0, 8);
    timeSeries.push({
      timestamp: now.toISOString(),
      label,
      availabilityPct: snap.metrics.networkAvailabilityPct,
      primaryRttMs: snap.primary.rttMs,
      backupRttMs: snap.backup.rttMs,
      messagesPerTick: deltaMsgs,
      primaryActivity: snap.primary.isActiveRouter && snap.primary.status === 'ONLINE' ? snap.primary.activeConnections + deltaMsgs : 0,
      backupActivity: snap.backup.isActiveRouter ? snap.backup.activeConnections + deltaMsgs : snap.backup.replicatedSessionsCount > 0 ? 1 : 0,
      activeUsers: snap.metrics.activeUsers,
    });
    if (timeSeries.length > 40) {
      timeSeries.shift();
    }
    broadcastTelemetryNow();
  }, 2000);

  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Auth routes
  app.post('/api/auth/register', async (req, res) => {
    try {
      const { username, displayName, password, role } = req.body ?? {};
      const result = await authService.registerUser({ username, displayName, password, role });
      scheduleTelemetryBroadcast();
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Registration failed' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const { username, password } = req.body ?? {};
      const result = await authService.loginUser(username, password);
      scheduleTelemetryBroadcast();
      res.json(result);
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Authentication failed' });
    }
  });

  app.get('/api/auth/me', (req, res) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    const payload = verifyToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const user = excelStorage.findUserById(payload.userId);
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const { passwordHash: _ph, ...publicUser } = user;
    res.json({ user: publicUser });
  });

  // Telemetry & State
  app.get('/api/telemetry', (_req, res) => {
    res.json(buildTelemetrySnapshot());
  });

  app.get('/api/users', (_req, res) => {
    res.json({ users: excelStorage.getPublicUsers() });
  });

  app.post('/api/users/:userId/status', async (req, res) => {
    try {
      const { accountStatus } = req.body ?? {};
      if (accountStatus !== 'ACTIVE' && accountStatus !== 'SUSPENDED') {
        res.status(400).json({ error: 'accountStatus must be ACTIVE or SUSPENDED' });
        return;
      }
      const updated = await authService.updateAccountStatus(req.params.userId, accountStatus);
      scheduleTelemetryBroadcast();
      res.json({ user: updated });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Update failed' });
    }
  });

  app.get('/api/messages', (req, res) => {
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const coordinator = String(req.query.coordinator ?? '').trim().toUpperCase();
    const priority = String(req.query.priority ?? '').trim().toUpperCase();
    let msgs = excelStorage.getChatLogs();
    if (q) {
      msgs = msgs.filter(
        (m) =>
          m.content.toLowerCase().includes(q) ||
          m.senderUsername.toLowerCase().includes(q) ||
          m.targetId.toLowerCase().includes(q) ||
          m.messageId.toLowerCase().includes(q)
      );
    }
    if (coordinator === 'PRIMARY' || coordinator === 'BACKUP') {
      msgs = msgs.filter((m) => m.handledByCoordinator === coordinator);
    }
    if (['URGENT', 'HIGH', 'NORMAL', 'LOW'].includes(priority)) {
      msgs = msgs.filter((m) => m.priority === priority);
    }
    res.json({ messages: msgs.slice(-300).reverse() });
  });

  // Coordinator Failover & Monitor Controls
  app.post('/api/control/simulate-primary-failure', async (_req, res) => {
    try {
      await monitor.triggerControlledPrimaryFailure('Operator triggered Simulate Primary Failure');
      res.json({ ok: true, snapshot: buildTelemetrySnapshot() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failover failed' });
    }
  });

  app.post('/api/control/restore-primary', async (_req, res) => {
    try {
      await monitor.restorePrimary();
      res.json({ ok: true, snapshot: buildTelemetrySnapshot() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Restore failed' });
    }
  });

  app.post('/api/control/jitter', (req, res) => {
    const jitterMs = Number(req.body?.jitterMs ?? 0);
    primary.setSimulatedJitter(Number.isFinite(jitterMs) ? jitterMs : 0);
    res.json({ ok: true, jitterMs: primary.getSnapshot().simulatedNetworkJitterMs });
  });

  app.post('/api/monitor/config', (req, res) => {
    const updated = monitor.updateConfig(req.body ?? {});
    res.json({ config: updated });
  });

  // Excel Persistence Routes
  app.get('/api/excel/sheets', (_req, res) => {
    res.json({
      stats: excelStorage.getStats(),
      sheets: excelStorage.getSheetPreview(),
    });
  });

  app.post('/api/excel/flush', async (_req, res) => {
    await excelStorage.flushToDisk();
    systemLogBus.log('EXCEL', 'SUCCESS', 'Manual flush to lan-continuity.xlsx completed');
    scheduleTelemetryBroadcast();
    res.json({ stats: excelStorage.getStats() });
  });

  app.post('/api/excel/reload', async (_req, res) => {
    await excelStorage.loadFromDisk();
    systemLogBus.log('EXCEL', 'INFO', 'Reloaded workbook from disk and verified sheet integrity');
    scheduleTelemetryBroadcast();
    res.json({ stats: excelStorage.getStats(), sheets: excelStorage.getSheetPreview() });
  });

  app.get('/api/excel/download', async (_req, res) => {
    await excelStorage.flushToDisk();
    res.download(excelStorage.getWorkbookPath(), 'lan-continuity.xlsx');
  });

  // Automated Integration Tests
  app.post('/api/tests/run', async (_req, res) => {
    try {
      const results = await testRunner.runAll();
      scheduleTelemetryBroadcast();
      res.json({ results });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Test execution failed' });
    }
  });

  // Vite / Static Frontend
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  const telemetryWss = new WebSocketServer({ noServer: true });
  const chatGatewayWss = new WebSocketServer({ noServer: true });

  telemetryWss.on('connection', (ws) => {
    telemetryClients.add(ws);
    ws.send(
      JSON.stringify({
        type: 'TELEMETRY_SNAPSHOT',
        snapshot: buildTelemetrySnapshot(),
      })
    );
    ws.on('close', () => telemetryClients.delete(ws));
  });

  // Gateway bridges browser WS cleanly through Port 3000 to the actual active Coordinator (:4101 or :4102)
  chatGatewayWss.on('connection', (clientWs, req) => {
    const reqUrl = new URL(req.url || '/ws/chat', `http://127.0.0.1:${PORT}`);
    const token = reqUrl.searchParams.get('token') || '';
    const requestedCoord = reqUrl.searchParams.get('coordinator');
    const targetCoord: CoordinatorRole =
      requestedCoord === 'PRIMARY' || requestedCoord === 'BACKUP'
        ? requestedCoord
        : alcra.getActiveCoordinator();

    const targetPort = targetCoord === 'PRIMARY' ? PRIMARY_PORT : BACKUP_PORT;
    const upstream = new WebSocket(
      `ws://127.0.0.1:${targetPort}/ws?token=${encodeURIComponent(token)}`
    );

    const bufferedFromClient: string[] = [];

    upstream.on('open', () => {
      while (bufferedFromClient.length > 0) {
        const msg = bufferedFromClient.shift();
        if (msg) upstream.send(msg);
      }
    });

    upstream.on('message', (data) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(data.toString());
      }
    });

    upstream.on('close', (code, reason) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.close(code === 1005 ? 1000 : code, reason.toString());
      }
    });

    upstream.on('error', () => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.close(1013, `Target coordinator ${targetCoord} unreachable`);
      }
    });

    clientWs.on('message', (data) => {
      const str = data.toString();
      if (upstream.readyState === WebSocket.OPEN) {
        upstream.send(str);
      } else if (upstream.readyState === WebSocket.CONNECTING) {
        bufferedFromClient.push(str);
      }
    });

    clientWs.on('close', () => {
      if (upstream.readyState === WebSocket.OPEN || upstream.readyState === WebSocket.CONNECTING) {
        upstream.close();
      }
    });
  });

  httpServer.on('upgrade', (request, socket, head) => {
    const pathname = new URL(request.url || '/', `http://127.0.0.1:${PORT}`).pathname;
    if (pathname === '/ws/telemetry') {
      telemetryWss.handleUpgrade(request, socket, head, (ws) => {
        telemetryWss.emit('connection', ws, request);
      });
    } else if (pathname === '/ws/chat') {
      chatGatewayWss.handleUpgrade(request, socket, head, (ws) => {
        chatGatewayWss.emit('connection', ws, request);
      });
    } else {
      // Allow Vite HMR or reject unknown WS upgrades cleanly
      socket.destroy();
    }
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    systemLogBus.log(
      'GATEWAY',
      'SUCCESS',
      `LAN-Continuity Gateway listening on port ${PORT} (Primary :${PRIMARY_PORT}, Backup :${BACKUP_PORT}, Monitor :${MONITOR_PORT})`
    );
  });
}

bootstrap().catch((err) => {
  console.error('Failed to bootstrap LAN-Continuity:', err);
  process.exit(1);
});
