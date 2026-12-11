import type { MessagePriority, TargetType } from '../types/lan';

export interface OutgoingChatFrame {
  messageId: string;
  clientSeq: number;
  senderId: string;
  senderUsername: string;
  targetType: TargetType;
  targetId: string;
  priority: MessagePriority;
  content: string;
  createdAt: string;
  requeuedFromClient: boolean;
  attempts: number;
}

const WEIGHT: Record<MessagePriority, number> = {
  URGENT: 1,
  HIGH: 2,
  NORMAL: 3,
  LOW: 4,
};

/**
 * Concurrency-safe local BlockingQueue equivalent for preserving and prioritizing
 * outgoing messages during temporary coordinator disconnection / ALCRA failover.
 */
export class ClientBlockingQueue {
  private queue: OutgoingChatFrame[] = [];
  private listeners = new Set<(items: OutgoingChatFrame[]) => void>();
  private flushing = false;

  enqueue(frame: OutgoingChatFrame): void {
    if (this.queue.some((q) => q.messageId === frame.messageId)) {
      return;
    }
    this.queue.push(frame);
    this.queue.sort((a, b) => {
      const wa = WEIGHT[a.priority] ?? 3;
      const wb = WEIGHT[b.priority] ?? 3;
      if (wa !== wb) return wa - wb;
      return a.clientSeq - b.clientSeq;
    });
    this.notify();
  }

  markAllForRequeue(): void {
    for (const item of this.queue) {
      item.requeuedFromClient = true;
    }
    this.notify();
  }

  removeById(messageId: string): void {
    const before = this.queue.length;
    this.queue = this.queue.filter((q) => q.messageId !== messageId);
    if (this.queue.length !== before) {
      this.notify();
    }
  }

  drainToSender(sendFn: (frame: OutgoingChatFrame) => boolean): number {
    if (this.flushing || this.queue.length === 0) return 0;
    this.flushing = true;
    let sent = 0;
    try {
      const remaining: OutgoingChatFrame[] = [];
      for (const frame of this.queue) {
        frame.attempts += 1;
        const ok = sendFn(frame);
        if (ok) {
          sent += 1;
        } else {
          frame.requeuedFromClient = true;
          remaining.push(frame);
        }
      }
      this.queue = remaining;
      this.notify();
    } finally {
      this.flushing = false;
    }
    return sent;
  }

  snapshot(): OutgoingChatFrame[] {
    return [...this.queue];
  }

  subscribe(cb: (items: OutgoingChatFrame[]) => void): () => void {
    this.listeners.add(cb);
    cb(this.snapshot());
    return () => {
      this.listeners.delete(cb);
    };
  }

  private notify(): void {
    const snap = this.snapshot();
    for (const cb of this.listeners) {
      cb(snap);
    }
  }
}
