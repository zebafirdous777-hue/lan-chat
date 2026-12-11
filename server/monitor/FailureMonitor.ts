import http from 'http';
import { randomUUID } from 'crypto';
import type {
  CoordinatorRole,
  FailureEventRecord,
  MonitorConfig,
} from '../../src/types/lan.js';
import type { PrimaryCoordinator } from '../coordinators/PrimaryCoordinator.js';
import type { BackupCoordinator } from '../coordinators/BackupCoordinator.js';
import type { AlcraEngine } from '../alcra/AlcraEngine.js';
import { systemLogBus } from '../logs/SystemLogBus.js';

export class FailureMonitor {
  readonly port: number;
  private primary: PrimaryCoordinator;
  private backup: BackupCoordinator;
  private alcra: AlcraEngine;

  private httpServer: http.Server | null = null;
  private probeTimer: NodeJS.Timeout | null = null;

  private config: MonitorConfig = {
    heartbeatIntervalMs: 1500,
    baseTimeoutMs: 1200,
    maxMissedHeartbeats: 2,
    adaptiveTimeoutEnabled: true,
    exponentialBackoffBaseMs: 250,
    maxBackoffMs: 4000,
    replicationIntervalMs: 500,
  };

  private probesExecuted = 0;
  private detectedFailures = 0;
  private transientInterruptions = 0;
  private primaryMissedHeartbeats = 0;
  private backupMissedHeartbeats = 0;
  private lastProbeAt: string | null = null;
  private lastPrimaryOkAt = Date.now();
  private lastBackupOkAt = Date.now();
  private primaryRttSamples: number[] = [1.4, 1.5, 1.3];
  private adaptiveTimeoutMs = 1200;
  private primaryFailureHandled = false;

  private failureHistory: FailureEventRecord[] = [];
  private onStateChange?: () => void;

  constructor(
    port: number,
    primary: PrimaryCoordinator,
    backup: BackupCoordinator,
    alcra: AlcraEngine
  ) {
    this.port = port;
    this.primary = primary;
    this.backup = backup;
    this.alcra = alcra;
  }

  setOnStateChange(cb: () => void): void {
    this.onStateChange = cb;
  }

  async start(): Promise<void> {
    if (this.httpServer) return;

    this.httpServer = http.createServer((req, res) => {
      if (req.url === '/status' || req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(this.getSnapshot()));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => {
      this.httpServer!.listen(this.port, '127.0.0.1', () => resolve());
    });

    this.startProbeLoop();
    systemLogBus.log('MONITOR', 'SUCCESS', `Independent Failure Monitor active on 127.0.0.1:${this.port}`);
  }

  private startProbeLoop(): void {
    if (this.probeTimer) clearInterval(this.probeTimer);
    this.probeTimer = setInterval(() => {
      void this.executeProbeCycle();
    }, this.config.heartbeatIntervalMs);
  }

  updateConfig(partial: Partial<MonitorConfig>): MonitorConfig {
    this.config = {
      ...this.config,
      heartbeatIntervalMs: Math.max(400, Math.min(15000, partial.heartbeatIntervalMs ?? this.config.heartbeatIntervalMs)),
      baseTimeoutMs: Math.max(300, Math.min(15000, partial.baseTimeoutMs ?? this.config.baseTimeoutMs)),
      maxMissedHeartbeats: Math.max(1, Math.min(10, partial.maxMissedHeartbeats ?? this.config.maxMissedHeartbeats)),
      adaptiveTimeoutEnabled: partial.adaptiveTimeoutEnabled ?? this.config.adaptiveTimeoutEnabled,
      exponentialBackoffBaseMs: Math.max(50, Math.min(5000, partial.exponentialBackoffBaseMs ?? this.config.exponentialBackoffBaseMs)),
      maxBackoffMs: Math.max(500, Math.min(30000, partial.maxBackoffMs ?? this.config.maxBackoffMs)),
      replicationIntervalMs: Math.max(100, Math.min(10000, partial.replicationIntervalMs ?? this.config.replicationIntervalMs)),
    };
    this.primary.updateHeartbeatInterval(this.config.heartbeatIntervalMs);
    this.backup.updateHeartbeatInterval(this.config.heartbeatIntervalMs);
    this.startProbeLoop();
    systemLogBus.log(
      'MONITOR',
      'INFO',
      `Monitor configuration updated: interval=${this.config.heartbeatIntervalMs}ms, timeout=${this.config.baseTimeoutMs}ms, maxMissed=${this.config.maxMissedHeartbeats}`
    );
    this.onStateChange?.();
    return this.config;
  }

  getConfig(): MonitorConfig {
    return { ...this.config };
  }

  private probeEndpoint(port: number, timeoutMs: number): Promise<{ ok: boolean; rttMs: number }> {
    return new Promise((resolve) => {
      const start = performance.now();
      const req = http.get(`http://127.0.0.1:${port}/heartbeat`, { timeout: timeoutMs }, (res) => {
        res.resume();
        const rttMs = Number((performance.now() - start).toFixed(2));
        resolve({ ok: res.statusCode === 200, rttMs });
      });
      req.on('error', () => {
        resolve({ ok: false, rttMs: Number((performance.now() - start).toFixed(2)) });
      });
      req.on('timeout', () => {
        req.destroy();
        resolve({ ok: false, rttMs: timeoutMs });
      });
    });
  }

  private recalculateAdaptiveTimeout(sampleRtt: number): void {
    this.primaryRttSamples.push(sampleRtt);
    if (this.primaryRttSamples.length > 20) {
      this.primaryRttSamples.shift();
    }
    if (!this.config.adaptiveTimeoutEnabled) {
      this.adaptiveTimeoutMs = this.config.baseTimeoutMs;
      return;
    }
    const mean =
      this.primaryRttSamples.reduce((acc, v) => acc + v, 0) / this.primaryRttSamples.length;
    const variance =
      this.primaryRttSamples.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) /
      this.primaryRttSamples.length;
    const stdDev = Math.sqrt(variance);
    // Adaptive timeout = base + 3*jitter margin, bounded cleanly
    this.adaptiveTimeoutMs = Math.round(
      Math.max(this.config.baseTimeoutMs, Math.min(10000, this.config.baseTimeoutMs + mean + 3 * stdDev))
    );
  }

  async executeProbeCycle(): Promise<void> {
    this.probesExecuted += 1;
    this.lastProbeAt = new Date().toISOString();

    const [primaryProbe, backupProbe] = await Promise.all([
      this.probeEndpoint(this.primary.port, this.adaptiveTimeoutMs),
      this.probeEndpoint(this.backup.port, this.adaptiveTimeoutMs),
    ]);

    if (backupProbe.ok) {
      this.backupMissedHeartbeats = 0;
      this.lastBackupOkAt = Date.now();
    } else {
      this.backupMissedHeartbeats += 1;
    }

    if (primaryProbe.ok) {
      // If we previously missed 1 probe, classify as transient interruption!
      if (this.primaryMissedHeartbeats > 0 && this.primaryMissedHeartbeats < this.config.maxMissedHeartbeats) {
        this.transientInterruptions += 1;
        this.recordFailureEvent({
          coordinator: 'PRIMARY',
          classification: 'TRANSIENT_INTERRUPTION',
          missedHeartbeats: this.primaryMissedHeartbeats,
          lastHeartbeatAgeMs: Date.now() - this.lastPrimaryOkAt,
          detail: `Transient heartbeat delay resolved (RTT=${primaryProbe.rttMs}ms). Avoided false failover.`,
        });
      }
      this.primaryMissedHeartbeats = 0;
      this.lastPrimaryOkAt = Date.now();
      this.primaryFailureHandled = false;
      this.recalculateAdaptiveTimeout(primaryProbe.rttMs);
    } else {
      this.primaryMissedHeartbeats += 1;
      const ageMs = Date.now() - this.lastPrimaryOkAt;
      if (
        this.primaryMissedHeartbeats >= this.config.maxMissedHeartbeats &&
        !this.primaryFailureHandled &&
        this.alcra.getActiveCoordinator() === 'PRIMARY' &&
        !this.alcra.isRecoveryInProgress()
      ) {
        this.primaryFailureHandled = true;
        this.detectedFailures += 1;
        const failureId = `FAIL-${randomUUID().slice(0, 8).toUpperCase()}`;
        const run = await this.alcra.executeFailoverRecovery({
          failureId,
          triggerReason: `Primary Coordinator missed ${this.primaryMissedHeartbeats} consecutive heartbeats`,
          missedHeartbeats: this.primaryMissedHeartbeats,
          lastHeartbeatAgeMs: ageMs,
          adaptiveTimeoutMs: this.adaptiveTimeoutMs,
          config: this.config,
        });
        this.recordFailureEvent({
          failureId,
          coordinator: 'PRIMARY',
          classification: 'CONFIRMED_FAILURE',
          missedHeartbeats: this.primaryMissedHeartbeats,
          lastHeartbeatAgeMs: ageMs,
          detail: `Primary heartbeat timeout confirmed. ALCRA (${run.runId}) promoted Backup in ${run.totalDurationMs ?? 0}ms.`,
          alcraRunId: run.runId,
        });
      }
    }

    this.onStateChange?.();
  }

  /**
   * Immediate controlled trigger used by "Simulate Primary Failure" button / test harness
   */
  async triggerControlledPrimaryFailure(reason = 'Manual Simulate Primary Failure'): Promise<void> {
    await this.primary.simulateFailure(reason);
    this.primaryMissedHeartbeats = this.config.maxMissedHeartbeats;
    this.primaryFailureHandled = true;
    this.detectedFailures += 1;
    const failureId = `FAIL-${randomUUID().slice(0, 8).toUpperCase()}`;
    const ageMs = Date.now() - this.lastPrimaryOkAt;
    const run = await this.alcra.executeFailoverRecovery({
      failureId,
      triggerReason: reason,
      missedHeartbeats: this.primaryMissedHeartbeats,
      lastHeartbeatAgeMs: ageMs,
      adaptiveTimeoutMs: this.adaptiveTimeoutMs,
      config: this.config,
    });
    this.recordFailureEvent({
      failureId,
      coordinator: 'PRIMARY',
      classification: 'MANUAL_ISOLATION',
      missedHeartbeats: this.primaryMissedHeartbeats,
      lastHeartbeatAgeMs: ageMs,
      detail: `${reason}. ALCRA (${run.runId}) promoted Backup in ${run.totalDurationMs ?? 0}ms.`,
      alcraRunId: run.runId,
    });
    this.onStateChange?.();
  }

  async restorePrimary(): Promise<void> {
    const run = await this.alcra.executePrimaryRestoration(this.config);
    this.primaryMissedHeartbeats = 0;
    this.lastPrimaryOkAt = Date.now();
    this.primaryFailureHandled = false;
    this.recordFailureEvent({
      coordinator: 'PRIMARY',
      classification: 'RESTORED',
      missedHeartbeats: 0,
      lastHeartbeatAgeMs: 0,
      detail: `Primary Coordinator restored and resynchronized via ${run.runId} (${run.totalDurationMs ?? 0}ms).`,
      alcraRunId: run.runId,
    });
    this.onStateChange?.();
  }

  private recordFailureEvent(
    ev: Omit<FailureEventRecord, 'failureId' | 'timestamp'> & { failureId?: string }
  ): void {
    const record: FailureEventRecord = {
      failureId: ev.failureId || `EVT-${randomUUID().slice(0, 8).toUpperCase()}`,
      timestamp: new Date().toISOString(),
      coordinator: ev.coordinator as CoordinatorRole,
      classification: ev.classification,
      missedHeartbeats: ev.missedHeartbeats,
      lastHeartbeatAgeMs: ev.lastHeartbeatAgeMs,
      detail: ev.detail,
      alcraRunId: ev.alcraRunId,
    };
    this.failureHistory.unshift(record);
    if (this.failureHistory.length > 100) {
      this.failureHistory.length = 100;
    }
    systemLogBus.log('MONITOR', ev.classification === 'RESTORED' ? 'SUCCESS' : 'WARN', record.detail);
  }

  getFailureHistory(): FailureEventRecord[] {
    return [...this.failureHistory];
  }

  getSnapshot() {
    return {
      port: this.port,
      status: 'MONITORING' as const,
      probesExecuted: this.probesExecuted,
      detectedFailures: this.detectedFailures,
      transientInterruptions: this.transientInterruptions,
      successfulRecoveries: this.alcra.getSuccessfulRecoveries(),
      adaptiveTimeoutMs: this.adaptiveTimeoutMs,
      primaryMissedHeartbeats: this.primaryMissedHeartbeats,
      backupMissedHeartbeats: this.backupMissedHeartbeats,
      lastProbeAt: this.lastProbeAt,
    };
  }
}
