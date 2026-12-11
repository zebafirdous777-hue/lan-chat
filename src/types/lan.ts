export type CoordinatorRole = 'PRIMARY' | 'BACKUP';
export type CoordinatorHealth = 'ONLINE' | 'OFFLINE' | 'ISOLATED' | 'DEGRADED' | 'SYNCING' | 'STANDBY' | 'ACTIVE_PROMOTED';
export type SystemOverallStatus = 'ONLINE' | 'OFFLINE' | 'RECOVERING' | 'DEGRADED';

export type MessagePriority = 'URGENT' | 'HIGH' | 'NORMAL' | 'LOW';
export type DeliveryStatus = 'PENDING_LOCAL' | 'QUEUED' | 'SENT' | 'DELIVERED' | 'RECONCILED' | 'FAILED';
export type TargetType = 'GROUP' | 'DIRECT';

export type AlcraStageName =
  | 'Detect'
  | 'Analyse'
  | 'Decide'
  | 'Recover'
  | 'Synchronize'
  | 'Verify'
  | 'Resume';

export type AlcraStageStatus = 'IDLE' | 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED';

export interface AlcraStageRecord {
  stage: AlcraStageName;
  index: number;
  status: AlcraStageStatus;
  startedAt: string | null;
  completedAt: string | null;
  durationMs: number | null;
  detail: string;
}

export interface AlcraRunRecord {
  runId: string;
  triggerReason: string;
  failedCoordinator: CoordinatorRole;
  strategy: 'PROMOTE_BACKUP' | 'RESYNC_PRIMARY' | 'TRANSIENT_BACKOFF' | 'NONE';
  startedAt: string;
  completedAt: string | null;
  totalDurationMs: number | null;
  result: 'IN_PROGRESS' | 'SUCCESS' | 'FAILED' | 'ABORTED';
  restoredSessions: number;
  reconciledMessages: number;
  backoffAttempts: number;
  adaptiveTimeoutMs: number;
  stages: AlcraStageRecord[];
}

export interface UserProfileRecord {
  userId: string;
  username: string;
  displayName: string;
  role: 'ADMIN' | 'ENGINEER' | 'OPERATOR';
  registeredAt: string;
  accountStatus: 'ACTIVE' | 'SUSPENDED';
  online: boolean;
  lastSeenAt: string;
  activeCoordinator?: CoordinatorRole | null;
}

export interface ChatMessageRecord {
  messageId: string;
  sequenceNumber: number;
  clientSeq?: number;
  senderId: string;
  senderUsername: string;
  targetType: TargetType;
  targetId: string; // channel id (e.g. 'general-lan') or target username
  priority: MessagePriority;
  content: string;
  timestamp: string;
  deliveryStatus: DeliveryStatus;
  handledByCoordinator: CoordinatorRole;
  reconciledAfterFailover?: boolean;
}

export interface ActiveSessionMirror {
  sessionId: string;
  userId: string;
  username: string;
  connectedAt: string;
  lastHeartbeatAt: string;
  coordinator: CoordinatorRole;
  status: 'ACTIVE' | 'RESTORED' | 'DISCONNECTED';
}

export interface FailureEventRecord {
  failureId: string;
  timestamp: string;
  coordinator: CoordinatorRole;
  classification: 'CONFIRMED_FAILURE' | 'TRANSIENT_INTERRUPTION' | 'MANUAL_ISOLATION' | 'RESTORED';
  missedHeartbeats: number;
  lastHeartbeatAgeMs: number;
  detail: string;
  alcraRunId?: string;
}

export interface RecoveryMetadataRow {
  failureId: string;
  failureTimestamp: string;
  failedCoordinator: string;
  recoveryStage: string;
  recoveryDurationMs: number;
  recoveryResult: string;
  triggerReason: string;
  restoredSessions: number;
}

export interface CoordinatorSnapshot {
  id: CoordinatorRole;
  port: number;
  status: CoordinatorHealth;
  isActiveRouter: boolean;
  uptimeMs: number;
  startedAt: string | null;
  activeConnections: number;
  messagesRouted: number;
  lastHeartbeatAt: string | null;
  heartbeatCount: number;
  currentSequenceNumber: number;
  lastSyncAt: string | null;
  replicationLagMs: number;
  replicatedSessionsCount: number;
  rttMs: number;
  simulatedNetworkJitterMs: number;
}

export interface QueueItemSnapshot {
  messageId: string;
  sequenceNumber: number;
  priority: MessagePriority;
  priorityWeight: number;
  senderUsername: string;
  targetId: string;
  deliveryStatus: DeliveryStatus;
  enqueuedAt: string;
  processedAt: string | null;
  attempts: number;
}

export interface TelemetryPoint {
  timestamp: string;
  label: string;
  availabilityPct: number;
  primaryRttMs: number;
  backupRttMs: number;
  messagesPerTick: number;
  primaryActivity: number;
  backupActivity: number;
  activeUsers: number;
}

export interface SystemLogEntry {
  logId: string;
  timestamp: string;
  module: 'PRIMARY' | 'BACKUP' | 'MONITOR' | 'ALCRA' | 'QUEUE' | 'EXCEL' | 'AUTH' | 'GATEWAY';
  level: 'INFO' | 'WARN' | 'ERROR' | 'SUCCESS';
  message: string;
}

export interface MonitorConfig {
  heartbeatIntervalMs: number;
  baseTimeoutMs: number;
  maxMissedHeartbeats: number;
  adaptiveTimeoutEnabled: boolean;
  exponentialBackoffBaseMs: number;
  maxBackoffMs: number;
  replicationIntervalMs: number;
}

export interface SystemTelemetrySnapshot {
  systemStatus: SystemOverallStatus;
  activeCoordinator: CoordinatorRole;
  primary: CoordinatorSnapshot;
  backup: CoordinatorSnapshot;
  monitor: {
    port: number;
    status: 'MONITORING' | 'PAUSED';
    probesExecuted: number;
    detectedFailures: number;
    transientInterruptions: number;
    successfulRecoveries: number;
    adaptiveTimeoutMs: number;
    primaryMissedHeartbeats: number;
    backupMissedHeartbeats: number;
    lastProbeAt: string | null;
  };
  alcra: {
    currentStage: AlcraStageName | 'IDLE';
    isRecovering: boolean;
    currentRun: AlcraRunRecord | null;
    history: AlcraRunRecord[];
  };
  metrics: {
    activeUsers: number;
    registeredUsers: number;
    activeSessions: number;
    messagesSent: number;
    messagesReceived: number;
    pendingQueueSize: number;
    processedQueueSize: number;
    dedupCacheSize: number;
    lastSyncAt: string | null;
    networkAvailabilityPct: number;
  };
  sessions: ActiveSessionMirror[];
  queue: {
    pending: QueueItemSnapshot[];
    recentProcessed: QueueItemSnapshot[];
  };
  failureHistory: FailureEventRecord[];
  timeSeries: TelemetryPoint[];
  logs: SystemLogEntry[];
  config: MonitorConfig;
  excel: {
    filePath: string;
    lastSavedAt: string | null;
    userProfilesCount: number;
    chatLogsCount: number;
    recoveryMetadataCount: number;
    fileSizeBytes: number;
  };
}

export interface TestScenarioResult {
  id: string;
  name: string;
  description: string;
  expected: string;
  measured: string;
  passed: boolean;
  durationMs: number;
  executedAt: string;
  details: string[];
}
