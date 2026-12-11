import type {
  ChatMessageRecord,
  CoordinatorRole,
  DeliveryStatus,
  MessagePriority,
  QueueItemSnapshot,
} from '../../src/types/lan.js';
import { systemLogBus } from '../logs/SystemLogBus.js';

const PRIORITY_WEIGHTS: Record<MessagePriority, number> = {
  URGENT: 1,
  HIGH: 2,
  NORMAL: 3,
  LOW: 4,
};

export interface EnqueuedMessage {
  message: ChatMessageRecord;
  priorityWeight: number;
  enqueuedAt: string;
  processedAt: string | null;
  attempts: number;
}

/**
 * PriorityBlockingQueue-inspired scheduler:
 * - Orders messages by (priorityWeight ASC, sequenceNumber ASC)
 * - Prevents duplicate processing via processedIds Set
 * - Supports post-failover reconciliation of unacknowledged messages
 */
export class PriorityMessageQueue {
  private heap: EnqueuedMessage[] = [];
  private processedIds = new Set<string>();
  private recentProcessed: QueueItemSnapshot[] = [];
  private sequenceCounter = 0;

  seedSequenceCounter(maxExisting: number): void {
    if (maxExisting > this.sequenceCounter) {
      this.sequenceCounter = maxExisting;
    }
  }

  getCurrentSequence(): number {
    return this.sequenceCounter;
  }

  nextSequence(): number {
    this.sequenceCounter += 1;
    return this.sequenceCounter;
  }

  isDuplicate(messageId: string): boolean {
    if (this.processedIds.has(messageId)) return true;
    return this.heap.some((item) => item.message.messageId === messageId);
  }

  enqueue(message: ChatMessageRecord): { accepted: boolean; reason?: string; item?: EnqueuedMessage } {
    if (this.isDuplicate(message.messageId)) {
      systemLogBus.log('QUEUE', 'WARN', `Duplicate message blocked: ${message.messageId}`);
      return { accepted: false, reason: 'DUPLICATE_MESSAGE_ID' };
    }

    if (!message.sequenceNumber || message.sequenceNumber <= 0) {
      message.sequenceNumber = this.nextSequence();
    } else if (message.sequenceNumber > this.sequenceCounter) {
      this.sequenceCounter = message.sequenceNumber;
    }

    const entry: EnqueuedMessage = {
      message,
      priorityWeight: PRIORITY_WEIGHTS[message.priority] ?? 3,
      enqueuedAt: new Date().toISOString(),
      processedAt: null,
      attempts: 0,
    };

    this.heap.push(entry);
    this.sortHeap();
    return { accepted: true, item: entry };
  }

  dequeue(): EnqueuedMessage | undefined {
    const item = this.heap.shift();
    return item;
  }

  markProcessed(
    entry: EnqueuedMessage,
    finalStatus: DeliveryStatus,
    coordinator: CoordinatorRole
  ): void {
    entry.attempts += 1;
    entry.processedAt = new Date().toISOString();
    entry.message.deliveryStatus = finalStatus;
    entry.message.handledByCoordinator = coordinator;
    this.processedIds.add(entry.message.messageId);

    this.recentProcessed.unshift({
      messageId: entry.message.messageId,
      sequenceNumber: entry.message.sequenceNumber,
      priority: entry.message.priority,
      priorityWeight: entry.priorityWeight,
      senderUsername: entry.message.senderUsername,
      targetId: entry.message.targetId,
      deliveryStatus: finalStatus,
      enqueuedAt: entry.enqueuedAt,
      processedAt: entry.processedAt,
      attempts: entry.attempts,
    });
    if (this.recentProcessed.length > 120) {
      this.recentProcessed.length = 120;
    }
  }

  requeueForFailover(pendingMessages: ChatMessageRecord[]): number {
    let added = 0;
    for (const msg of pendingMessages) {
      if (!this.isDuplicate(msg.messageId)) {
        msg.deliveryStatus = 'QUEUED';
        msg.reconciledAfterFailover = true;
        const res = this.enqueue(msg);
        if (res.accepted) added += 1;
      }
    }
    if (added > 0) {
      systemLogBus.log('QUEUE', 'INFO', `Requeued ${added} pending message(s) into PriorityBlockingQueue for failover reconciliation`);
    }
    return added;
  }

  private sortHeap(): void {
    this.heap.sort((a, b) => {
      if (a.priorityWeight !== b.priorityWeight) {
        return a.priorityWeight - b.priorityWeight;
      }
      return a.message.sequenceNumber - b.message.sequenceNumber;
    });
  }

  getPendingSnapshots(): QueueItemSnapshot[] {
    return this.heap.map((item) => ({
      messageId: item.message.messageId,
      sequenceNumber: item.message.sequenceNumber,
      priority: item.message.priority,
      priorityWeight: item.priorityWeight,
      senderUsername: item.message.senderUsername,
      targetId: item.message.targetId,
      deliveryStatus: item.message.deliveryStatus,
      enqueuedAt: item.enqueuedAt,
      processedAt: item.processedAt,
      attempts: item.attempts,
    }));
  }

  getRecentProcessed(): QueueItemSnapshot[] {
    return [...this.recentProcessed];
  }

  getPendingMessagesRaw(): ChatMessageRecord[] {
    return this.heap.map((item) => item.message);
  }

  getStats() {
    return {
      pendingCount: this.heap.length,
      processedCount: this.recentProcessed.length,
      dedupCacheSize: this.processedIds.size,
      sequenceCounter: this.sequenceCounter,
    };
  }
}

export const priorityMessageQueue = new PriorityMessageQueue();
