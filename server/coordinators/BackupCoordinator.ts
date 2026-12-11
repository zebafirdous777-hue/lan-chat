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

export class BackupCoordinator {
  readonly port: number;
  private httpServer: http.Server | null = null;
  private chatWss: WebSocketServer | null = null;
  private replWss: WebSocketServer | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private queueWorkerTimer: NodeJS.Timeout | null = null;

  private status: CoordinatorHealth = 'STANDBY';
  private isActiveRouter = false;
  private startedAt: string | null = null;
  private lastHeartbeatAt: string | null = null;
  private heartbeatCount = 0;
  private messagesRouted = 0;
  private lastSyncAt: string | null = null;
  private replicationLagMs = 0;
  private mirroredSequenceNumber = 0;

  private mirroredSessions = new Map<string, ActiveSessionMirror>();
  private mirroredPendingMessages = new Map<string, ChatMessageRecord>();
  private clients = new Map<string, ConnectedClient>();
  private onStateChange?: () => void;

  constructor(port = 4102) {
    this.port = port;
  }

  setOnStateChange(cb: () => void): void {
    this.onStateChange = cb;
  }

  async start(heartbeatIntervalMs = 1500): Promise<void> {
    if (this.httpServer) return;
    this.startedAt = new Date().toISOString();
    this.status = 'STANDBY';
    this.isActiveRouter = false;

    this.httpServer = http.createServer((req, res) => {
      if (req.url === '/heartbeat' || req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            coordinator: 'BACKUP',
            status: this.status,
            isActiveRouter: this.isActiveRouter,
            timestamp: new Date().toISOString(),
            heartbeatCount: this.heartbeatCount,
            activeConnections: this.clients.size,
            mirroredSessions: this.mirroredSessions.size,
            sequenceNumber: this.mirroredSequenceNumber,
          })
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });

    this.chatWss = new WebSocketServer({ noServer: true });
    this.replWss = new WebSocketServer({ noServer: true });

    this.httpServer.on('upgrade', (request, socket, head) => {
      const pathname = new URL(request.url || '/', `http://127.0.0.1:${this.port}`).pathname;
      if (pathname === '/ws') {
        this.chatWss!.handleUpgrade(request, socket, head, (ws) => {
          this.chatWss!.emit('connection', ws, request);
        });
      } else if (pathname === '/replication') {
        this.replWss!.handleUpgrade(request, socket, head, (ws) => {
          this.replWss!.emit('connection', ws, request);
        });
      } else {
        socket.destroy();
      }
    });

    this.replWss.on('connection', (ws) => this.handleReplicationConnection(ws));
    this.chatWss.on('connection', (ws, req) => this.handleClientConnection(ws, req));

    await new Promise<void>((resolve) => {
      this.httpServer!.listen(this.port, '127.0.0.1', () => resolve());
    });

    this.heartbeatTimer = setInterval(() => {
      this.emitHeartbeat();
    }, heartbeatIntervalMs);

    this.queueWorkerTimer = setInterval(() => {
      if (!this.isActiveRouter) return;
      void this.drainPriorityQueue();
    }, 45);

    systemLogBus.log('BACKUP', 'SUCCESS', `Independent Backup Coordinator started on 127.0.0.1:${this.port} (STANDBY)`);
    this.onStateChange?.();
  }

  updateHeartbeatInterval(ms: number): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = setInterval(() => {
        this.emitHeartbeat();
      }, Math.max(400, ms));
    }
  }

  private emitHeartbeat(): void {
    this.heartbeatCount += 1;
    this.lastHeartbeatAt = new Date().toISOString();
    if (this.isActiveRouter) {
      const hbFrame = JSON.stringify({
        type: 'HEARTBEAT',
        coordinator: 'BACKUP',
        timestamp: this.lastHeartbeatAt,
        heartbeatCount: this.heartbeatCount,
        sequenceNumber: priorityMessageQueue.getCurrentSequence(),
      });
      for (const { ws } of this.clients.values()) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(hbFrame);
        }
      }
    }
  }

  private handleReplicationConnection(ws: WebSocket): void {
    systemLogBus.log('BACKUP', 'INFO', 'Accepted replication stream from Primary Coordinator');
    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        const now = Date.now();
        if (typeof msg.sentAt === 'number') {
          this.replicationLagMs = Math.max(0.4, now - msg.sentAt);
        }
        if (typeof msg.sequenceNumber === 'number' && msg.sequenceNumber > this.mirroredSequenceNumber) {
          this.mirroredSequenceNumber = msg.sequenceNumber;
        }
        this.lastSyncAt = new Date().toISOString();

        switch (msg.type) {
          case 'FULL_SYNC': {
            const sessions = (msg.payload?.sessions ?? []) as ActiveSessionMirror[];
            this.mirroredSessions.clear();
            for (const s of sessions) {
              this.mirroredSessions.set(s.sessionId, s);
            }
            const pending = (msg.payload?.pendingQueue ?? []) as ChatMessageRecord[];
            for (const p of pending) {
              this.mirroredPendingMessages.set(p.messageId, p);
            }
            break;
          }
          case 'SESSION_UPSERT': {
            const s = msg.payload as ActiveSessionMirror;
            if (s?.sessionId) {
              this.mirroredSessions.set(s.sessionId, s);
            }
            break;
          }
          case 'SESSION_REMOVE': {
            const sid = msg.payload?.sessionId;
            if (sid) this.mirroredSessions.delete(sid);
            break;
          }
          case 'QUEUE_ENQUEUE': {
            const rec = msg.payload as ChatMessageRecord;
            if (rec?.messageId) {
              this.mirroredPendingMessages.set(rec.messageId, rec);
            }
            break;
          }
          case 'MESSAGE_DELIVERED': {
            const rec = msg.payload as ChatMessageRecord;
            if (rec?.messageId) {
              this.mirroredPendingMessages.delete(rec.messageId);
            }
            break;
          }
          case 'PRIMARY_HEARTBEAT': {
            break;
          }
        }

        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'REPL_ACK', sentAt: msg.sentAt, receivedAt: now }));
        }
        this.onStateChange?.();
      } catch {
        // ignore invalid replication payload
      }
    });
  }

  /**
   * Called by ALCRA Stage 4 (Recover) & Stage 5 (Synchronize) to promote Backup to Active Coordinator.
   */
  promoteToActive(): { restoredSessions: number; pendingMessagesToReconcile: ChatMessageRecord[] } {
    this.isActiveRouter = true;
    this.status = 'ACTIVE_PROMOTED';
    priorityMessageQueue.seedSequenceCounter(this.mirroredSequenceNumber);

    for (const session of this.mirroredSessions.values()) {
      session.status = 'RESTORED';
      session.coordinator = 'BACKUP';
    }

    const pendingToReconcile = Array.from(this.mirroredPendingMessages.values());
    const requeued = priorityMessageQueue.requeueForFailover(pendingToReconcile);
    this.mirroredPendingMessages.clear();

    systemLogBus.log(
      'BACKUP',
      'SUCCESS',
      `Backup Coordinator PROMOTED to Active Router (${this.mirroredSessions.size} mirrored sessions, ${requeued} pending messages queued for reconciliation)`
    );
    this.onStateChange?.();

    return {
      restoredSessions: this.mirroredSessions.size,
      pendingMessagesToReconcile: pendingToReconcile,
    };
  }

  /**
   * Called when Primary Coordinator recovers and synchronizes back.
   */
  async demoteToStandbyAndSync(): Promise<{ sequenceNumber: number }> {
    const seq = priorityMessageQueue.getCurrentSequence();
    this.mirroredSequenceNumber = seq;
    this.isActiveRouter = false;
    this.status = 'STANDBY';

    for (const { ws, session } of this.clients.values()) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'COORDINATOR_SWITCH',
            targetCoordinator: 'PRIMARY',
            reason: 'Primary Coordinator restored and resynchronized',
          })
        );
        ws.close(1000, 'Switching back to restored Primary Coordinator');
      }
      excelStorage.setUserOnlineState(session.userId, false, null);
    }
    this.clients.clear();

    systemLogBus.log('BACKUP', 'INFO', `Backup Coordinator demoted cleanly back to STANDBY (seq=${seq})`);
    this.onStateChange?.();
    return { sequenceNumber: seq };
  }

  private handleClientConnection(ws: WebSocket, req: http.IncomingMessage): void {
    if (!this.isActiveRouter) {
      ws.close(1013, 'Backup coordinator is in STANDBY mode');
      return;
    }

    const url = new URL(req.url || '/ws', `http://127.0.0.1:${this.port}`);
    const token = url.searchParams.get('token') || '';
    const auth = verifyToken(token);
    if (!auth) {
      ws.close(4001, 'Unauthorized: valid Bearer token required');
      return;
    }

    // Check if user had a mirrored session from Primary
    const existingMirror = Array.from(this.mirroredSessions.values()).find(
      (s) => s.userId === auth.userId
    );
    const sessionId = existingMirror?.sessionId || `SES-BK-${randomUUID().slice(0, 8).toUpperCase()}`;
    const now = new Date().toISOString();

    const session: ActiveSessionMirror = {
      sessionId,
      userId: auth.userId,
      username: auth.username,
      connectedAt: existingMirror?.connectedAt || now,
      lastHeartbeatAt: now,
      coordinator: 'BACKUP',
      status: existingMirror ? 'RESTORED' : 'ACTIVE',
    };

    this.mirroredSessions.set(sessionId, session);
    this.clients.set(sessionId, { ws, session });
    excelStorage.setUserOnlineState(auth.userId, true, 'BACKUP');
    this.broadcastPresence();

    ws.send(
      JSON.stringify({
        type: 'CONNECTED',
        coordinator: 'BACKUP',
        port: this.port,
        sessionId,
        restoredFromMirror: Boolean(existingMirror),
        user: { userId: auth.userId, username: auth.username, role: auth.role },
        history: excelStorage.getChatLogs().slice(-100),
        sequenceNumber: priorityMessageQueue.getCurrentSequence(),
      })
    );

    systemLogBus.log(
      'BACKUP',
      'INFO',
      `Client ${auth.username} connected to Promoted Backup (${sessionId}${existingMirror ? ', session restored' : ''})`
    );
    this.onStateChange?.();

    ws.on('message', (raw) => {
      this.handleClientFrame(sessionId, raw.toString());
    });

    ws.on('close', () => {
      const removed = this.clients.delete(sessionId);
      if (removed) {
        this.mirroredSessions.delete(sessionId);
        const stillConnected = Array.from(this.clients.values()).some((c) => c.session.userId === auth.userId);
        if (!stillConnected) {
          excelStorage.setUserOnlineState(auth.userId, false, null);
        }
        this.broadcastPresence();
        this.onStateChange?.();
      }
    });
  }

  private handleClientFrame(sessionId: string, raw: string): void {
    const client = this.clients.get(sessionId);
    if (!client || !this.isActiveRouter) return;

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
          handledByCoordinator: 'BACKUP',
          reconciledAfterFailover: Boolean(frame.requeuedFromClient),
        };

        const enq = priorityMessageQueue.enqueue(record);
        if (!enq.accepted) {
          client.ws.send(
            JSON.stringify({
              type: 'MESSAGE_ACK',
              messageId,
              sequenceNumber: record.sequenceNumber,
              status: 'DELIVERED',
              duplicatePrevented: true,
              coordinator: 'BACKUP',
            })
          );
          return;
        }

        client.ws.send(
          JSON.stringify({
            type: 'MESSAGE_ACK',
            messageId: record.messageId,
            sequenceNumber: record.sequenceNumber,
            status: frame.requeuedFromClient ? 'RECONCILED' : 'SENT',
            coordinator: 'BACKUP',
          })
        );
      }
    } catch {
      // ignore
    }
  }

  private async drainPriorityQueue(): Promise<void> {
    const next = priorityMessageQueue.dequeue();
    if (!next) return;

    const msg = next.message;
    const finalStatus = msg.reconciledAfterFailover ? 'RECONCILED' : 'DELIVERED';
    msg.deliveryStatus = finalStatus;
    msg.handledByCoordinator = 'BACKUP';
    priorityMessageQueue.markProcessed(next, finalStatus, 'BACKUP');
    this.messagesRouted += 1;
    this.mirroredSequenceNumber = Math.max(this.mirroredSequenceNumber, msg.sequenceNumber);

    this.routeMessageToConnectedClients(msg);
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
      coordinator: 'BACKUP',
      onlineUsers,
    });
    for (const { ws } of this.clients.values()) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(frame);
      }
    }
  }

  getActiveAndMirroredSessions(): ActiveSessionMirror[] {
    if (this.isActiveRouter) {
      const merged = new Map<string, ActiveSessionMirror>();
      for (const s of this.mirroredSessions.values()) merged.set(s.sessionId, s);
      for (const c of this.clients.values()) merged.set(c.session.sessionId, c.session);
      return Array.from(merged.values());
    }
    return Array.from(this.mirroredSessions.values());
  }

  getSnapshot(): CoordinatorSnapshot {
    const uptimeMs = this.startedAt ? Math.max(0, Date.now() - Date.parse(this.startedAt)) : 0;
    return {
      id: 'BACKUP',
      port: this.port,
      status: this.status,
      isActiveRouter: this.isActiveRouter,
      uptimeMs,
      startedAt: this.startedAt,
      activeConnections: this.clients.size,
      messagesRouted: this.messagesRouted,
      lastHeartbeatAt: this.lastHeartbeatAt,
      heartbeatCount: this.heartbeatCount,
      currentSequenceNumber: Math.max(
        this.mirroredSequenceNumber,
        priorityMessageQueue.getCurrentSequence()
      ),
      lastSyncAt: this.lastSyncAt,
      replicationLagMs: this.replicationLagMs,
      replicatedSessionsCount: this.mirroredSessions.size,
      rttMs: 1.1,
      simulatedNetworkJitterMs: 0,
    };
  }
}
