import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ChatMessageRecord,
  CoordinatorRole,
  MessagePriority,
  TargetType,
  UserProfileRecord,
} from '../types/lan';
import { ClientBlockingQueue, type OutgoingChatFrame } from '../lib/ClientBlockingQueue';

export type ClientSocketStatus = 'DISCONNECTED' | 'CONNECTING' | 'CONNECTED' | 'RECONNECTING';

export function useLanSocket(user: UserProfileRecord | null, token: string | null) {
  const [status, setStatus] = useState<ClientSocketStatus>('DISCONNECTED');
  const [connectedCoordinator, setConnectedCoordinator] = useState<CoordinatorRole | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [restoredFromMirror, setRestoredFromMirror] = useState(false);
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [onlineUsers, setOnlineUsers] = useState<string[]>([]);
  const [lastHeartbeatAt, setLastHeartbeatAt] = useState<string | null>(null);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const [pendingQueue, setPendingQueue] = useState<OutgoingChatFrame[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const queueRef = useRef(new ClientBlockingQueue());
  const clientSeqRef = useRef(0);
  const reconnectAttemptRef = useRef(0);

  useEffect(() => {
    return queueRef.current.subscribe(setPendingQueue);
  }, []);

  const upsertMessage = useCallback((incoming: ChatMessageRecord) => {
    setMessages((prev) => {
      const idx = prev.findIndex((m) => m.messageId === incoming.messageId);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = incoming;
        return next;
      }
      const next = [...prev, incoming];
      next.sort((a, b) => a.sequenceNumber - b.sequenceNumber);
      return next.slice(-250);
    });
  }, []);

  useEffect(() => {
    if (!user || !token) {
      wsRef.current?.close();
      wsRef.current = null;
      setStatus('DISCONNECTED');
      setConnectedCoordinator(null);
      setSessionId(null);
      return;
    }

    let cancelled = false;
    let reconnectTimer: number | null = null;
    let clientHeartbeatTimer: number | null = null;

    function connect() {
      if (cancelled || !token) return;
      setStatus(reconnectAttemptRef.current > 0 ? 'RECONNECTING' : 'CONNECTING');
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/chat?token=${encodeURIComponent(token)}`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) return;
        reconnectAttemptRef.current = 0;
        setReconnectAttempt(0);
        // Flush any buffered local BlockingQueue messages upon reconnection
        queueRef.current.drainToSender((frame) => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: 'CHAT_MESSAGE',
                messageId: frame.messageId,
                clientSeq: frame.clientSeq,
                targetType: frame.targetType,
                targetId: frame.targetId,
                priority: frame.priority,
                content: frame.content,
                requeuedFromClient: frame.requeuedFromClient,
              })
            );
            return true;
          }
          return false;
        });

        clientHeartbeatTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'CLIENT_HEARTBEAT', timestamp: new Date().toISOString() }));
          }
        }, 2000);
      };

      ws.onmessage = (event) => {
        try {
          const frame = JSON.parse(event.data as string);
          if (frame.type === 'CONNECTED') {
            setStatus('CONNECTED');
            setConnectedCoordinator(frame.coordinator as CoordinatorRole);
            setSessionId(frame.sessionId as string);
            setRestoredFromMirror(Boolean(frame.restoredFromMirror));
            if (Array.isArray(frame.history)) {
              setMessages((prev) => {
                const map = new Map<string, ChatMessageRecord>();
                for (const m of frame.history as ChatMessageRecord[]) map.set(m.messageId, m);
                for (const m of prev) map.set(m.messageId, m);
                return Array.from(map.values())
                  .sort((a, b) => a.sequenceNumber - b.sequenceNumber)
                  .slice(-250);
              });
            }
          } else if (frame.type === 'HEARTBEAT') {
            setLastHeartbeatAt(frame.timestamp as string);
          } else if (frame.type === 'PRESENCE_UPDATE') {
            if (Array.isArray(frame.onlineUsers)) {
              setOnlineUsers(frame.onlineUsers as string[]);
            }
          } else if (frame.type === 'MESSAGE_ACK') {
            const msgId = frame.messageId as string;
            queueRef.current.removeById(msgId);
            setMessages((prev) =>
              prev.map((m) =>
                m.messageId === msgId
                  ? {
                      ...m,
                      deliveryStatus: frame.status,
                      sequenceNumber: frame.sequenceNumber ?? m.sequenceNumber,
                      handledByCoordinator: frame.coordinator ?? m.handledByCoordinator,
                    }
                  : m
              )
            );
          } else if (frame.type === 'CHAT_DELIVER' && frame.message) {
            const delivered = frame.message as ChatMessageRecord;
            queueRef.current.removeById(delivered.messageId);
            upsertMessage(delivered);
          } else if (frame.type === 'COORDINATOR_SWITCH') {
            queueRef.current.markAllForRequeue();
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        if (clientHeartbeatTimer) {
          window.clearInterval(clientHeartbeatTimer);
          clientHeartbeatTimer = null;
        }
        if (cancelled) return;
        wsRef.current = null;
        setConnectedCoordinator(null);
        queueRef.current.markAllForRequeue();
        reconnectAttemptRef.current += 1;
        setReconnectAttempt(reconnectAttemptRef.current);
        setStatus('RECONNECTING');
        // Exponential backoff on client reconnect
        const delay = Math.min(3500, 350 * Math.pow(1.6, Math.min(5, reconnectAttemptRef.current - 1)));
        reconnectTimer = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws.close();
      };
    }

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (clientHeartbeatTimer) window.clearInterval(clientHeartbeatTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [user, token, upsertMessage]);

  const sendMessage = useCallback(
    (params: { targetType: TargetType; targetId: string; priority: MessagePriority; content: string }) => {
      if (!user) return;
      const trimmed = params.content.trim();
      if (!trimmed) return;

      clientSeqRef.current += 1;
      const clientSeq = clientSeqRef.current;
      const messageId = `MSG-${Date.now().toString(36).toUpperCase()}-${clientSeq}-${Math.random()
        .toString(36)
        .slice(2, 6)
        .toUpperCase()}`;

      const frame: OutgoingChatFrame = {
        messageId,
        clientSeq,
        senderId: user.userId,
        senderUsername: user.username,
        targetType: params.targetType,
        targetId: params.targetId,
        priority: params.priority,
        content: trimmed,
        createdAt: new Date().toISOString(),
        requeuedFromClient: wsRef.current?.readyState !== WebSocket.OPEN,
        attempts: 0,
      };

      // Optimistic local display with PENDING_LOCAL status
      upsertMessage({
        messageId,
        sequenceNumber: Number.MAX_SAFE_INTEGER - 1000 + clientSeq,
        clientSeq,
        senderId: user.userId,
        senderUsername: user.username,
        targetType: params.targetType,
        targetId: params.targetId,
        priority: params.priority,
        content: trimmed,
        timestamp: frame.createdAt,
        deliveryStatus: 'PENDING_LOCAL',
        handledByCoordinator: connectedCoordinator || 'PRIMARY',
      });

      queueRef.current.enqueue(frame);
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        queueRef.current.drainToSender((item) => {
          if (wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(
              JSON.stringify({
                type: 'CHAT_MESSAGE',
                messageId: item.messageId,
                clientSeq: item.clientSeq,
                targetType: item.targetType,
                targetId: item.targetId,
                priority: item.priority,
                content: item.content,
                requeuedFromClient: item.requeuedFromClient,
              })
            );
            return true;
          }
          return false;
        });
      }
    },
    [user, connectedCoordinator, upsertMessage]
  );

  return {
    status,
    connectedCoordinator,
    sessionId,
    restoredFromMirror,
    messages,
    onlineUsers,
    lastHeartbeatAt,
    reconnectAttempt,
    pendingQueue,
    sendMessage,
  };
}
