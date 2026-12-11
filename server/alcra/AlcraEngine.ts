import http from 'http';
import { randomUUID } from 'crypto';
import type {
  AlcraRunRecord,
  AlcraStageName,
  AlcraStageRecord,
  CoordinatorRole,
  MonitorConfig,
} from '../../src/types/lan.js';
import type { PrimaryCoordinator } from '../coordinators/PrimaryCoordinator.js';
import type { BackupCoordinator } from '../coordinators/BackupCoordinator.js';
import { priorityMessageQueue } from '../queue/PriorityMessageQueue.js';
import { excelStorage } from '../persistence/ExcelStorageService.js';
import { systemLogBus } from '../logs/SystemLogBus.js';

const STAGE_ORDER: AlcraStageName[] = [
  'Detect',
  'Analyse',
  'Decide',
  'Recover',
  'Synchronize',
  'Verify',
  'Resume',
];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class AlcraEngine {
  private primary: PrimaryCoordinator;
  private backup: BackupCoordinator;
  private activeCoordinator: CoordinatorRole = 'PRIMARY';
  private currentStage: AlcraStageName | 'IDLE' = 'IDLE';
  private isRecovering = false;
  private currentRun: AlcraRunRecord | null = null;
  private history: AlcraRunRecord[] = [];
  private successfulRecoveries = 0;

  private onStateChange?: () => void;
  private onCoordinatorSwitched?: (newCoordinator: CoordinatorRole) => void;

  constructor(primary: PrimaryCoordinator, backup: BackupCoordinator) {
    this.primary = primary;
    this.backup = backup;
  }

  setCallbacks(
    onStateChange: () => void,
    onCoordinatorSwitched: (newCoordinator: CoordinatorRole) => void
  ): void {
    this.onStateChange = onStateChange;
    this.onCoordinatorSwitched = onCoordinatorSwitched;
  }

  getActiveCoordinator(): CoordinatorRole {
    return this.activeCoordinator;
  }

  isRecoveryInProgress(): boolean {
    return this.isRecovering;
  }

  getSuccessfulRecoveries(): number {
    return this.successfulRecoveries;
  }

  getState() {
    return {
      currentStage: this.currentStage,
      isRecovering: this.isRecovering,
      currentRun: this.currentRun,
      history: this.history,
    };
  }

  private createStageRecords(): AlcraStageRecord[] {
    return STAGE_ORDER.map((stage, idx) => ({
      stage,
      index: idx + 1,
      status: 'PENDING',
      startedAt: null,
      completedAt: null,
      durationMs: null,
      detail: 'Awaiting execution',
    }));
  }

  private async runStage(
    run: AlcraRunRecord,
    stageIndex: number,
    executor: () => Promise<string>
  ): Promise<void> {
    const rec = run.stages[stageIndex];
    this.currentStage = rec.stage;
    rec.status = 'RUNNING';
    rec.startedAt = new Date().toISOString();
    rec.detail = `Executing ${rec.stage} stage...`;
    this.onStateChange?.();

    const t0 = performance.now();
    try {
      const detail = await executor();
      const t1 = performance.now();
      rec.completedAt = new Date().toISOString();
      rec.durationMs = Math.max(1, Math.round(t1 - t0));
      rec.status = 'COMPLETED';
      rec.detail = detail;
      systemLogBus.log('ALCRA', 'INFO', `[${run.runId}] Stage ${rec.index}/7 ${rec.stage}: ${detail} (${rec.durationMs}ms)`);
      this.onStateChange?.();
    } catch (err) {
      const t1 = performance.now();
      rec.completedAt = new Date().toISOString();
      rec.durationMs = Math.max(1, Math.round(t1 - t0));
      rec.status = 'FAILED';
      rec.detail = err instanceof Error ? err.message : String(err);
      this.onStateChange?.();
      throw err;
    }
  }

  private probeCoordinatorHttp(port: number, timeoutMs: number): Promise<boolean> {
    return new Promise((resolve) => {
      const req = http.get(`http://127.0.0.1:${port}/health`, { timeout: timeoutMs }, (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      });
      req.on('error', () => resolve(false));
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
    });
  }

  /**
   * Executes the full 7-stage ALCRA recovery workflow when Primary Coordinator fails.
   */
  async executeFailoverRecovery(params: {
    failureId: string;
    triggerReason: string;
    missedHeartbeats: number;
    lastHeartbeatAgeMs: number;
    adaptiveTimeoutMs: number;
    config: MonitorConfig;
  }): Promise<AlcraRunRecord> {
    if (this.isRecovering && this.currentRun) {
      return this.currentRun;
    }
    if (this.activeCoordinator === 'BACKUP') {
      // Already failed over to Backup
      if (this.currentRun) return this.currentRun;
    }

    this.isRecovering = true;
    const runId = `ALCRA-${randomUUID().slice(0, 8).toUpperCase()}`;
    const runStart = performance.now();
    const run: AlcraRunRecord = {
      runId,
      triggerReason: params.triggerReason,
      failedCoordinator: 'PRIMARY',
      strategy: 'PROMOTE_BACKUP',
      startedAt: new Date().toISOString(),
      completedAt: null,
      totalDurationMs: null,
      result: 'IN_PROGRESS',
      restoredSessions: 0,
      reconciledMessages: 0,
      backoffAttempts: 0,
      adaptiveTimeoutMs: params.adaptiveTimeoutMs,
      stages: this.createStageRecords(),
    };

    this.currentRun = run;
    this.onStateChange?.();
    systemLogBus.log('ALCRA', 'WARN', `Initiated 7-Stage ALCRA Recovery (${runId}): ${params.triggerReason}`);

    try {
      // Stage 1: Detect
      await this.runStage(run, 0, async () => {
        await sleep(35);
        return `Confirmed Primary Coordinator heartbeat loss (${params.missedHeartbeats} missed probes, age ${params.lastHeartbeatAgeMs}ms > adaptive timeout ${params.adaptiveTimeoutMs}ms).`;
      });

      // Stage 2: Analyse
      let backupHealthy = false;
      await this.runStage(run, 1, async () => {
        backupHealthy = await this.probeCoordinatorHttp(this.backup.port, 800);
        const primaryAlive = await this.probeCoordinatorHttp(this.primary.port, 350);
        if (primaryAlive) {
          run.strategy = 'TRANSIENT_BACKOFF';
          return 'Primary responded to secondary diagnostic probe; classified as transient link latency.';
        }
        return `Primary socket unreachable on :${this.primary.port}; Backup :${this.backup.port} healthy=${backupHealthy}. Confirmed hard coordinator failure.`;
      });

      // Stage 3: Decide
      await this.runStage(run, 2, async () => {
        await sleep(30);
        if (run.strategy === 'TRANSIENT_BACKOFF') {
          return 'Decision: Retain Primary and apply adaptive exponential backoff.';
        }
        if (!backupHealthy) {
          throw new Error('Backup Coordinator unavailable for promotion.');
        }
        run.strategy = 'PROMOTE_BACKUP';
        return `Decision: Promote Independent Backup Coordinator (:${this.backup.port}) to Active Router and migrate sessions.`;
      });

      if (run.strategy === 'TRANSIENT_BACKOFF') {
        for (let i = 3; i < 7; i++) {
          run.stages[i].status = 'COMPLETED';
          run.stages[i].startedAt = new Date().toISOString();
          run.stages[i].completedAt = new Date().toISOString();
          run.stages[i].durationMs = 1;
          run.stages[i].detail = 'Bypassed failover — transient interruption resolved on Primary.';
        }
        run.result = 'ABORTED';
        run.completedAt = new Date().toISOString();
        run.totalDurationMs = Math.max(1, Math.round(performance.now() - runStart));
        this.history.unshift(run);
        this.currentStage = 'IDLE';
        this.isRecovering = false;
        this.onStateChange?.();
        return run;
      }

      // Stage 4: Recover
      let promotionResult = { restoredSessions: 0, pendingMessagesToReconcile: [] as unknown[] };
      await this.runStage(run, 3, async () => {
        promotionResult = this.backup.promoteToActive();
        this.activeCoordinator = 'BACKUP';
        run.restoredSessions = promotionResult.restoredSessions;
        return `Promoted Backup Coordinator on :${this.backup.port} to ACTIVE_PROMOTED role.`;
      });

      // Stage 5: Synchronize
      await this.runStage(run, 4, async () => {
        await sleep(45);
        const queueStats = priorityMessageQueue.getStats();
        run.reconciledMessages = promotionResult.pendingMessagesToReconcile.length + queueStats.pendingCount;
        return `Synchronized ${run.restoredSessions} mirrored session(s), seq #${queueStats.sequenceCounter}, and ${run.reconciledMessages} pending priority message(s).`;
      });

      // Stage 6: Verify (with exponential backoff retries)
      await this.runStage(run, 5, async () => {
        let verified = false;
        let attempt = 0;
        while (!verified && attempt < 3) {
          attempt += 1;
          run.backoffAttempts = attempt;
          verified = await this.probeCoordinatorHttp(this.backup.port, 800);
          if (!verified) {
            const backoff = Math.min(
              params.config.maxBackoffMs,
              params.config.exponentialBackoffBaseMs * Math.pow(2, attempt - 1)
            );
            await sleep(backoff);
          }
        }
        if (!verified) {
          throw new Error('Promoted Backup Coordinator failed live health verification.');
        }
        return `Verified Backup Coordinator health & WebSocket routing readiness in ${attempt} probe attempt(s).`;
      });

      // Stage 7: Resume
      await this.runStage(run, 6, async () => {
        this.successfulRecoveries += 1;
        this.onCoordinatorSwitched?.('BACKUP');
        await sleep(25);
        return `Resumed uninterrupted LAN chat operations on Backup Coordinator (:${this.backup.port}).`;
      });

      run.result = 'SUCCESS';
      run.completedAt = new Date().toISOString();
      run.totalDurationMs = Math.max(1, Math.round(performance.now() - runStart));

      await excelStorage.appendRecoveryMetadata({
        failureId: params.failureId,
        failureTimestamp: run.startedAt,
        failedCoordinator: 'PRIMARY',
        recoveryStage: 'Resume (7/7)',
        recoveryDurationMs: run.totalDurationMs,
        recoveryResult: 'SUCCESS',
        triggerReason: params.triggerReason,
        restoredSessions: run.restoredSessions,
      });

      this.history.unshift(run);
      if (this.history.length > 50) this.history.length = 50;

      systemLogBus.log(
        'ALCRA',
        'SUCCESS',
        `ALCRA Recovery ${runId} completed in ${run.totalDurationMs}ms — Backup Coordinator active`
      );
      return run;
    } catch (err) {
      run.result = 'FAILED';
      run.completedAt = new Date().toISOString();
      run.totalDurationMs = Math.max(1, Math.round(performance.now() - runStart));
      await excelStorage.appendRecoveryMetadata({
        failureId: params.failureId,
        failureTimestamp: run.startedAt,
        failedCoordinator: 'PRIMARY',
        recoveryStage: this.currentStage,
        recoveryDurationMs: run.totalDurationMs,
        recoveryResult: 'FAILED',
        triggerReason: err instanceof Error ? err.message : params.triggerReason,
        restoredSessions: run.restoredSessions,
      });
      this.history.unshift(run);
      return run;
    } finally {
      this.currentStage = 'IDLE';
      this.isRecovering = false;
      this.onStateChange?.();
    }
  }

  /**
   * Restores the original Primary Coordinator and executes a clean resynchronization from Backup.
   */
  async executePrimaryRestoration(config: MonitorConfig): Promise<AlcraRunRecord> {
    this.isRecovering = true;
    const runId = `ALCRA-SYNC-${randomUUID().slice(0, 6).toUpperCase()}`;
    const t0 = performance.now();
    const run: AlcraRunRecord = {
      runId,
      triggerReason: 'Primary Coordinator Restoration & Resync',
      failedCoordinator: 'PRIMARY',
      strategy: 'RESYNC_PRIMARY',
      startedAt: new Date().toISOString(),
      completedAt: null,
      totalDurationMs: null,
      result: 'IN_PROGRESS',
      restoredSessions: 0,
      reconciledMessages: 0,
      backoffAttempts: 1,
      adaptiveTimeoutMs: config.baseTimeoutMs,
      stages: this.createStageRecords(),
    };
    this.currentRun = run;
    this.onStateChange?.();

    try {
      await this.runStage(run, 0, async () => 'Detected Primary Coordinator restoration request.');
      await this.runStage(run, 1, async () => 'Analysing active Backup session table and sequence watermark.');
      await this.runStage(run, 2, async () => 'Decision: Restart Primary, resynchronize sequence/sessions, and failback smoothly.');

      let syncedSeq = priorityMessageQueue.getCurrentSequence();
      await this.runStage(run, 3, async () => {
        const demote = await this.backup.demoteToStandbyAndSync();
        syncedSeq = demote.sequenceNumber;
        await this.primary.restoreAndActivate(config.heartbeatIntervalMs, syncedSeq);
        return `Primary restarted on :${this.primary.port}; Backup stepped back to STANDBY.`;
      });

      await this.runStage(run, 4, async () => {
        await sleep(40);
        return `Resynchronized sequence #${syncedSeq} and replication link between Primary and Backup.`;
      });

      await this.runStage(run, 5, async () => {
        const ok = await this.probeCoordinatorHttp(this.primary.port, 800);
        if (!ok) throw new Error('Restored Primary failed health verification.');
        return `Verified Primary health on 127.0.0.1:${this.primary.port}.`;
      });

      await this.runStage(run, 6, async () => {
        this.activeCoordinator = 'PRIMARY';
        this.successfulRecoveries += 1;
        this.onCoordinatorSwitched?.('PRIMARY');
        return 'Resumed normal operations on Primary Coordinator.';
      });

      run.result = 'SUCCESS';
      run.completedAt = new Date().toISOString();
      run.totalDurationMs = Math.max(1, Math.round(performance.now() - t0));

      await excelStorage.appendRecoveryMetadata({
        failureId: `RESTORE-${randomUUID().slice(0, 6).toUpperCase()}`,
        failureTimestamp: run.startedAt,
        failedCoordinator: 'PRIMARY (FAILBACK)',
        recoveryStage: 'Resume (7/7)',
        recoveryDurationMs: run.totalDurationMs,
        recoveryResult: 'RESYNC_SUCCESS',
        triggerReason: 'Primary Coordinator Restoration & Resync',
        restoredSessions: 0,
      });

      this.history.unshift(run);
      return run;
    } finally {
      this.currentStage = 'IDLE';
      this.isRecovering = false;
      this.onStateChange?.();
    }
  }
}
