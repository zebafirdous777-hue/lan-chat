import http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { randomUUID } from 'crypto';
import type {
  ActiveSessionMirror,
  ChatMessageRecord,
  CoordinatorHealth,
  CoordinatorSnapshot,
  MessagePriority,
  TargetType,
} from '../../src/types/lan.js';
import { verifyToken } from '../auth/AuthService.js';
import { excelStorage } from '../persistence/ExcelStorageService.js';
import { priorityMessageQueue } from '../queue/PriorityMessageQueue.js';
import { systemLogBus } from '../logs/SystemLogBus.js';

interface ConnectedClient {
  ws: WebSocket;
  session: ActiveSessionMirror;
}

export class PrimaryCoordinator {
  readonly port: number;
  private backupReplicationUrl: string;
  private httpServer: http.Server | null = null;
  private wss: WebSocketServer | null = null;
  private replicationWs: WebSocket | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private queueWorkerTimer: NodeJS.Timeout | null = null;

  private status: CoordinatorHealth = 'OFFLINE';
  private isActiveRouter = true;
  private startedAt: string | null = null;
  private lastHeartbeatAt: string | null = null;
  private heartbeatCount = 0;
  private messagesRouted = 0;
  private lastSyncAt: string | null = null;
  private replicationLagMs = 0;
  private rttMs = 1.4;
  private simulatedNetworkJitterMs = 0;
  private isolated = false;

  private clients = new Map<string, ConnectedClient>(); // sessionId -> client
  private onStateChange?: () => void;

  constructor(port = 4101, backupPort = 4102) {
    this.port = port;
    this.backupReplicationUrl = `ws://127.0.0.1:${backupPort}/replication`;
  }

  setOnStateChange(cb: () => void): void {
    this.onStateChange = cb;
  }

  async start(heartbeatIntervalMs = 1500): Promise<void> {
    if (this.httpServer) return;

    this.isolated = false;
    this.startedAt = new Date().toISOString();
    this.status = 'ONLINE';

    this.httpServer = http.createServer((req, res) => {
      if (this.isolated) {
        req.socket.destroy();
        return;
      }
      if (req.url === '/heartbeat' || req.url === '/health') {
        const delay = this.simulatedNetworkJitterMs;
        setTimeout(() => {
          if (this.isolated || !this.httpServer) {
            req.socket.destroy();
            return;
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              coordinator: 'PRIMARY',
              status: this.status,
              isActiveRouter: this.isActiveRouter,
              timestamp: new Date().toISOString(),
              heartbeatCount: this.heartbeatCount,
              activeConnections: this.clients.size,
              sequenceNumber: priorityMessageQueue.getCurrentSequence(),
            })
          );
        }, delay);
        return;
      }
      res.writeHead(404);
      res.end();
    });

    this.wss = new WebSocketServer({ server: this.httpServer, path: '/ws' });
    this.wss.on('connection', (ws, req) => this.handleClientConnection(ws, req));

    await new Promise<void>((resolve) => {
      this.httpServer!.listen(this.port, '127.0.0.1', () => resolve());
    });

    this.connectReplicationChannel();

    this.heartbeatTimer = setInterval(() => {
      if (this.isolated || this.status === 'OFFLINE') return;
      this.emitHeartbeat();
    }, heartbeatIntervalMs);

    this.queueWorkerTimer = setInterval(() => {
      if (this.isolated || !this.isActiveRouter) return;
      void this.drainPriorityQueue();
    }, 45);

    systemLogBus.log('PRIMARY', 'SUCCESS', `Primary Coordinator started on 127.0.0.1:${this.port}`);
    this.onStateChange?.();
  }

  updateHeartbeatInterval(ms: number): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = setInterval(() => {
        if (this.isolated || this.status === 'OFFLINE') return;
        this.emitHeartbeat();
      }, Math.max(400, ms));
    }
  }

  setSimulatedJitter(jitterMs: number): void {
    this.simulatedNetworkJitterMs = Math.max(0, Math.min(10000, jitterMs));
    systemLogBus.log('PRIMARY', 'WARN', `Primary simulated network jitter set to ${this.simulatedNetworkJitterMs}ms`);
    this.onStateChange?.();
  }

  private connectReplicationChannel(): void {
    if (this.isolated) return;
    try {
      const ws = new WebSocket(this.backupReplicationUrl);
      ws.on('open', () => {
        this.replicationWs = ws;
        this.pushFullSyncToBackup();
        systemLogBus.log('PRIMARY', 'INFO', `Replication stream linked to Backup Coordinator (${this.backupReplicationUrl})`);
      });
      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (msg.type === 'REPL_ACK' && msg.sentAt) {
            this.replicationLagMs = Math.max(0.5, Date.now() - Number(msg.sentAt));
            this.lastSyncAt = new Date().toISOString();
          }
        } catch {
          // ignore malformed ack
        }
      });
      ws.on('close', () => {
        this.replicationWs = null;
        if (!this.isolated && this.httpServer) {
          setTimeout(() => this.connectReplicationChannel(), 1500);
        }
      });
      ws.on('error', () => {
        // handled by close
      });
    } catch {
      // retry on next tick
    }
  }

  private pushReplication(eventType: string, payload: unknown): void {
    if (this.replicationWs && this.replicationWs.readyState === WebSocket.OPEN) {
      this.replicationWs.send(
        JSON.stringify({
          type: eventType,
          sentAt: Date.now(),
          sequenceNumber: priorityMessageQueue.getCurrentSequence(),
          payload,
        })
      );
      this.lastSyncAt = new Date().toISOString();
    }
  }

  private pushFullSyncToBackup(): void {
    const sessions = Array.from(this.clients.values()).map((c) => c.session);
    this.pushReplication('FULL_SYNC', {
      sessions,
      pendingQueue: priorityMessageQueue.getPendingMessagesRaw(),
      sequenceNumber: priorityMessageQueue.getCurrentSequence(),
    });
  }

  private emitHeartbeat(): void {
    this.heartbeatCount += 1;
    this.lastHeartbeatAt = new Date().toISOString();
    const hbFrame = JSON.stringify({
      type: 'HEARTBEAT',
      coordinator: 'PRIMARY',
      timestamp: this.lastHeartbeatAt,
      heartbeatCount: this.heartbeatCount,
      sequenceNumber: priorityMessageQueue.getCurrentSequence(),
    });
    for (const { ws } of this.clients.values()) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(hbFrame);
      }
    }
    this.pushReplication('PRIMARY_HEARTBEAT', {
      timestamp: this.lastHeartbeatAt,
      heartbeatCount: this.heartbeatCount,
    });
  }

  private handleClientConnection(ws: WebSocket, req: http.IncomingMessage): void {
    if (this.isolated || !this.isActiveRouter) {
      ws.close(1013, 'Primary coordinator unavailable or inactive');
      return;
    }

    const url = new URL(req.url || '/ws', `http://127.0.0.1:${this.port}`);
    const token = url.searchParams.get('token') || '';
    const auth = verifyToken(token);
    if (!auth) {
      ws.close(4001, 'Unauthorized: valid Bearer token required');
      return;
    }

    const sessionId = `SES-${randomUUID().slice(0, 8).toUpperCase()}`;
    const now = new Date().toISOString();
    const session: ActiveSessionMirror = {
      sessionId,
      userId: auth.userId,
      username: auth.username,
      connectedAt: now,
      lastHeartbeatAt: now,
      coordinator: 'PRIMARY',
      status: 'ACTIVE',
    };

    this.clients.set(sessionId, { ws, session });
    excelStorage.setUserOnlineState(auth.userId, true, 'PRIMARY');
    this.pushReplication('SESSION_UPSERT', session);
    this.broadcastPresence();

    ws.send(
      JSON.stringify({
        type: 'CONNECTED',
        coordinator: 'PRIMARY',
        port: this.port,
        sessionId,
        user: { userId: auth.userId, username: auth.username, role: auth.role },
        history: excelStorage.getChatLogs().slice(-100),
        sequenceNumber: priorityMessageQueue.getCurrentSequence(),
      })
    );

    systemLogBus.log('PRIMARY', 'INFO', `Client ${auth.username} connected to Primary (${sessionId})`);
    this.onStateChange?.();

    ws.on('message', (raw) => {
      this.handleClientFrame(sessionId, raw.toString());
    });

    ws.on('close', () => {
      const removed = this.clients.delete(sessionId);
      if (removed) {
        const stillConnected = Array.from(this.clients.values()).some((c) => c.session.userId === auth.userId);
        if (!stillConnected) {
          excelStorage.setUserOnlineState(auth.userId, false, null);
        }
        this.pushReplication('SESSION_REMOVE', { sessionId, userId: auth.userId });
        this.broadcastPresence();
        this.onStateChange?.();
      }
    });
  }

  private handleClientFrame(sessionId: string, raw: string): void {
    const client = this.clients.get(sessionId);
    if (!client || this.isolated || !this.isActiveRouter) return;

    try {
      const frame = JSON.parse(raw);
      if (frame.type === 'CLIENT_HEARTBEAT') {
        client.session.lastHeartbeatAt = new Date().toISOString();
        return;
      }
      if (frame.type === 'CHAT_MESSAGE') {
        const content = typeof frame.content === 'string' ? frame.content.trim().slice(0, 2000) : '';
        if (!content) return;
        const targetType: TargetType = frame.targetType === 'DIRECT' ? 'DIRECT' : 'GROUP';
        const targetId = typeof frame.targetId === 'string' && frame.targetId.trim()
          ? frame.targetId.trim().slice(0, 64)
          : 'general-lan';
        const priority: MessagePriority = ['URGENT', 'HIGH', 'NORMAL', 'LOW'].includes(frame.priority)
          ? frame.priority
          : 'NORMAL';
        const messageId =
          typeof frame.messageId === 'string' && frame.messageId.trim()
            ? frame.messageId.trim()
            : `MSG-${randomUUID().slice(0, 10).toUpperCase()}`;

        const record: ChatMessageRecord = {
          messageId,
          sequenceNumber: priorityMessageQueue.nextSequence(),
          clientSeq: typeof frame.clientSeq === 'number' ? frame.clientSeq : undefined,
          senderId: client.session.userId,
          senderUsername: client.session.username,
          targetType,
          targetId,
          priority,
          content,
          timestamp: new Date().toISOString(),
          deliveryStatus: 'QUEUED',
          handledByCoordinator: 'PRIMARY',
        };

        const enq = priorityMessageQueue.enqueue(record);
        if (!enq.accepted) {
          // Duplicate message — send idempotent ACK back
          client.ws.send(
            JSON.stringify({
              type: 'MESSAGE_ACK',
              messageId,
              sequenceNumber: record.sequenceNumber,
              status: 'DELIVERED',
              duplicatePrevented: true,
              coordinator: 'PRIMARY',
            })
          );
          return;
        }

        // Replicate queued message immediately before delivery so Backup can recover if Primary dies mid-flight
        this.pushReplication('QUEUE_ENQUEUE', record);

        // Immediately acknowledge QUEUED receipt
        client.ws.send(
          JSON.stringify({
            type: 'MESSAGE_ACK',
            messageId: record.messageId,
            sequenceNumber: record.sequenceNumber,
            status: 'SENT',
            coordinator: 'PRIMARY',
          })
        );
      }
    } catch {
      // ignore invalid frames
    }
  }

  private async drainPriorityQueue(): Promise<void> {
    const next = priorityMessageQueue.dequeue();
    if (!next) return;

    const msg = next.message;
    msg.deliveryStatus = 'DELIVERED';
    msg.handledByCoordinator = 'PRIMARY';
    priorityMessageQueue.markProcessed(next, 'DELIVERED', 'PRIMARY');
    this.messagesRouted += 1;

    this.routeMessageToConnectedClients(msg);
    this.pushReplication('MESSAGE_DELIVERED', msg);
    await excelStorage.appendChatMessage(msg);
    this.onStateChange?.();
  }

  private routeMessageToConnectedClients(msg: ChatMessageRecord): void {
    const payload = JSON.stringify({ type: 'CHAT_DELIVER', message: msg });
    for (const { ws, session } of this.clients.values()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      if (msg.targetType === 'GROUP') {
        ws.send(payload);
      } else {
        if (
          session.username.toLowerCase() === msg.targetId.toLowerCase() ||
          session.username.toLowerCase() === msg.senderUsername.toLowerCase()
        ) {
          ws.send(payload);
        }
      }
    }
  }

  private broadcastPresence(): void {
    const onlineUsers = Array.from(
      new Set(Array.from(this.clients.values()).map((c) => c.session.username))
    );
    const frame = JSON.stringify({
      type: 'PRESENCE_UPDATE',
      coordinator: 'PRIMARY',
      onlineUsers,
    });
    for (const { ws } of this.clients.values()) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(frame);
      }
    }
  }

  /**
   * Simulate hard Primary Coordinator failure / server crash.
   * Genuinely closes all client sockets, stops heartbeat broadcasts, and shuts down listener.
   */
  async simulateFailure(reason = 'Simulated Primary Coordinator Failure'): Promise<void> {
    if (this.isolated) return;
    this.isolated = true;
    this.status = 'OFFLINE';
    this.isActiveRouter = false;

    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.queueWorkerTimer) {
      clearInterval(this.queueWorkerTimer);
      this.queueWorkerTimer = null;
    }

    for (const { ws, session } of this.clients.values()) {
      try {
        ws.terminate();
      } catch {
        // ignore
      }
      excelStorage.setUserOnlineState(session.userId, false, null);
    }
    this.clients.clear();

    if (this.replicationWs) {
      try {
        this.replicationWs.terminate();
      } catch {
        // ignore
      }
      this.replicationWs = null;
    }

    if (this.wss) {
      await new Promise<void>((resolve) => {
        this.wss!.close(() => resolve());
      });
      this.wss = null;
    }
    if (this.httpServer) {
      await new Promise<void>((resolve) => {
        this.httpServer!.close(() => resolve());
      });
      this.httpServer = null;
    }

    systemLogBus.log('PRIMARY', 'ERROR', `Primary Coordinator terminated: ${reason}`);
    this.onStateChange?.();
  }

  /**
   * Restore Primary Coordinator after recovery and resynchronize with active Backup.
   */
  async restoreAndActivate(
    heartbeatIntervalMs: number,
    restoredSequenceNumber: number
  ): Promise<void> {
    priorityMessageQueue.seedSequenceCounter(restoredSequenceNumber);
    this.isActiveRouter = true;
    await this.start(heartbeatIntervalMs);
    this.status = 'ONLINE';
    this.onStateChange?.();
    systemLogBus.log('PRIMARY', 'SUCCESS', `Primary Coordinator restored and resumed active routing (seq=${priorityMessageQueue.getCurrentSequence()})`);
  }

  setStandbyStatus(status: CoordinatorHealth, activeRouter: boolean): void {
    this.status = status;
    this.isActiveRouter = activeRouter;
    this.onStateChange?.();
  }

  getActiveSessions(): ActiveSessionMirror[] {
    return Array.from(this.clients.values()).map((c) => c.session);
  }

  isRunning(): boolean {
    return !this.isolated && this.httpServer !== null;
  }

  getSnapshot(): CoordinatorSnapshot {
    const uptimeMs =
      !this.isolated && this.startedAt ? Math.max(0, Date.now() - Date.parse(this.startedAt)) : 0;
    return {
      id: 'PRIMARY',
      port: this.port,
      status: this.status,
      isActiveRouter: this.isActiveRouter,
      uptimeMs,
      startedAt: this.startedAt,
      activeConnections: this.clients.size,
      messagesRouted: this.messagesRouted,
      lastHeartbeatAt: this.lastHeartbeatAt,
      heartbeatCount: this.heartbeatCount,
      currentSequenceNumber: priorityMessageQueue.getCurrentSequence(),
      lastSyncAt: this.lastSyncAt,
      replicationLagMs: this.replicationLagMs,
      replicatedSessionsCount: this.clients.size,
      rttMs: this.isolated ? 0 : Number((1.2 + this.simulatedNetworkJitterMs).toFixed(2)),
      simulatedNetworkJitterMs: this.simulatedNetworkJitterMs,
    };
  }
}
