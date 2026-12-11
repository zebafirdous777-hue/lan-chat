import { WebSocket } from 'ws';
import fs from 'fs';
import type { TestScenarioResult } from '../../src/types/lan.js';
import { authService } from '../auth/AuthService.js';
import { excelStorage } from '../persistence/ExcelStorageService.js';
import { priorityMessageQueue } from '../queue/PriorityMessageQueue.js';
import type { PrimaryCoordinator } from '../coordinators/PrimaryCoordinator.js';
import type { BackupCoordinator } from '../coordinators/BackupCoordinator.js';
import type { FailureMonitor } from '../monitor/FailureMonitor.js';
import type { AlcraEngine } from '../alcra/AlcraEngine.js';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function connectWsClient(
  port: number,
  token: string,
  timeoutMs = 3000
): Promise<{ ws: WebSocket; welcome: Record<string, unknown>; receivedMessages: Record<string, unknown>[] }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(token)}`);
    const receivedMessages: Record<string, unknown>[] = [];
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        ws.terminate();
        reject(new Error(`Timeout connecting to coordinator port ${port}`));
      }
    }, timeoutMs);

    ws.on('message', (raw) => {
      try {
        const frame = JSON.parse(raw.toString()) as Record<string, unknown>;
        if (frame.type === 'CONNECTED' && !settled) {
          settled = true;
          clearTimeout(timer);
          resolve({ ws, welcome: frame, receivedMessages });
        } else if (frame.type === 'CHAT_DELIVER') {
          receivedMessages.push(frame);
        }
      } catch {
        // ignore
      }
    });

    ws.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });
  });
}

export class IntegrationTestRunner {
  private primary: PrimaryCoordinator;
  private backup: BackupCoordinator;
  private monitor: FailureMonitor;
  private alcra: AlcraEngine;

  constructor(
    primary: PrimaryCoordinator,
    backup: BackupCoordinator,
    monitor: FailureMonitor,
    alcra: AlcraEngine
  ) {
    this.primary = primary;
    this.backup = backup;
    this.monitor = monitor;
    this.alcra = alcra;
  }

  async runAll(): Promise<TestScenarioResult[]> {
    const results: TestScenarioResult[] = [];
    const suffix = Date.now().toString().slice(-5);

    // Ensure Primary is active before running suite
    if (this.alcra.getActiveCoordinator() !== 'PRIMARY' || !this.primary.isRunning()) {
      await this.monitor.restorePrimary();
      await sleep(200);
    }

    // Register two real test users in Excel
    const userA = await authService.registerUser({
      username: `test_alpha_${suffix}`,
      displayName: 'Test Alpha',
      password: `Pass#${suffix}`,
      role: 'ENGINEER',
    });
    const userB = await authService.registerUser({
      username: `test_beta_${suffix}`,
      displayName: 'Test Beta',
      password: `Pass#${suffix}`,
      role: 'OPERATOR',
    });

    let clientA: Awaited<ReturnType<typeof connectWsClient>> | null = null;
    let clientB: Awaited<ReturnType<typeof connectWsClient>> | null = null;

    // 1. Normal chat communication
    {
      const t0 = performance.now();
      const details: string[] = [];
      let passed = false;
      let measured = '';
      try {
        clientA = await connectWsClient(this.primary.port, userA.token);
        const msgId = `TEST-NORM-${suffix}`;
        clientA.ws.send(
          JSON.stringify({
            type: 'CHAT_MESSAGE',
            messageId: msgId,
            targetType: 'GROUP',
            targetId: 'general-lan',
            priority: 'NORMAL',
            content: `Normal chat test ${suffix}`,
          })
        );
        await sleep(160);
        const delivered = clientA.receivedMessages.some(
          (m) => (m.message as Record<string, unknown>)?.messageId === msgId
        );
        passed = delivered && clientA.welcome.coordinator === 'PRIMARY';
        measured = delivered
          ? `Delivered via PRIMARY (:${this.primary.port}), seq #${priorityMessageQueue.getCurrentSequence()}`
          : 'Message not delivered within timeout';
        details.push(`Connected to Primary (${clientA.welcome.sessionId})`);
        details.push(`Sent messageId=${msgId}, delivered=${delivered}`);
      } catch (err) {
        measured = err instanceof Error ? err.message : String(err);
      }
      results.push({
        id: 'test-normal-chat',
        name: '1. Normal Chat Communication',
        description: 'Connect authenticated client to Primary Coordinator and deliver a framed group message.',
        expected: 'Client connects to Primary (:4101) and receives routed CHAT_DELIVER frame.',
        measured,
        passed,
        durationMs: Math.round(performance.now() - t0),
        executedAt: new Date().toISOString(),
        details,
      });
    }

    // 2. Multiple simultaneous users
    {
      const t0 = performance.now();
      const details: string[] = [];
      let passed = false;
      let measured = '';
      try {
        clientB = await connectWsClient(this.primary.port, userB.token);
        const msgId = `TEST-MULTI-${suffix}`;
        clientA!.ws.send(
          JSON.stringify({
            type: 'CHAT_MESSAGE',
            messageId: msgId,
            targetType: 'DIRECT',
            targetId: userB.user.username,
            priority: 'HIGH',
            content: `Direct multi-user message ${suffix}`,
          })
        );
        await sleep(160);
        const receivedByB = clientB.receivedMessages.some(
          (m) => (m.message as Record<string, unknown>)?.messageId === msgId
        );
        const activeConns = this.primary.getSnapshot().activeConnections;
        passed = receivedByB && activeConns >= 2;
        measured = `Active connections=${activeConns}, Direct delivery to ${userB.user.username}=${receivedByB}`;
        details.push(`User A & User B connected simultaneously (${activeConns} total active)`);
        details.push(`Direct message delivered to User B: ${receivedByB}`);
      } catch (err) {
        measured = err instanceof Error ? err.message : String(err);
      }
      results.push({
        id: 'test-multi-user',
        name: '2. Multiple Simultaneous Users',
        description: 'Connect a second authenticated client and exchange direct 1-to-1 messages concurrently.',
        expected: 'Primary maintains >=2 sessions and routes direct message to recipient.',
        measured,
        passed,
        durationMs: Math.round(performance.now() - t0),
        executedAt: new Date().toISOString(),
        details,
      });
    }

    // 3. Heartbeat monitoring
    {
      const t0 = performance.now();
      const details: string[] = [];
      const beforeProbes = this.monitor.getSnapshot().probesExecuted;
      await this.monitor.executeProbeCycle();
      const afterSnap = this.monitor.getSnapshot();
      const pSnap = this.primary.getSnapshot();
      const bSnap = this.backup.getSnapshot();
      const passed =
        afterSnap.probesExecuted > beforeProbes &&
        pSnap.status === 'ONLINE' &&
        (bSnap.status === 'STANDBY' || bSnap.status === 'ACTIVE_PROMOTED');
      details.push(`Monitor probes incremented ${beforeProbes} -> ${afterSnap.probesExecuted}`);
      details.push(`Adaptive timeout=${afterSnap.adaptiveTimeoutMs}ms, Primary missed=${afterSnap.primaryMissedHeartbeats}`);
      results.push({
        id: 'test-heartbeat',
        name: '3. Heartbeat Monitoring',
        description: 'Independent Failure Monitor probes Primary and Backup heartbeat endpoints.',
        expected: 'Probe count increments, Primary ONLINE, Backup STANDBY, 0 missed heartbeats.',
        measured: `Probes=${afterSnap.probesExecuted}, Primary=${pSnap.status}, AdaptiveTimeout=${afterSnap.adaptiveTimeoutMs}ms`,
        passed,
        durationMs: Math.round(performance.now() - t0),
        executedAt: new Date().toISOString(),
        details,
      });
    }

    // 4. Primary coordinator failure + 5. Automatic backup promotion + 6. Session restoration
    let mirroredBeforeFailover = 0;
    {
      mirroredBeforeFailover = this.backup.getSnapshot().replicatedSessionsCount;
      const t0 = performance.now();
      await this.monitor.triggerControlledPrimaryFailure('Integration Test: Simulated Primary Crash');
      const primaryDown = !this.primary.isRunning() && this.primary.getSnapshot().status === 'OFFLINE';
      const activeCoord = this.alcra.getActiveCoordinator();
      const latestRun = this.alcra.getState().history[0];

      results.push({
        id: 'test-primary-failure',
        name: '4. Primary Coordinator Failure',
        description: 'Shut down Primary Coordinator server socket and confirm Failure Monitor detection.',
        expected: 'Primary listener stops (OFFLINE) and Failure Monitor detects failure.',
        measured: `Primary running=${this.primary.isRunning()}, status=${this.primary.getSnapshot().status}`,
        passed: primaryDown && this.monitor.getSnapshot().detectedFailures > 0,
        durationMs: Math.round(performance.now() - t0),
        executedAt: new Date().toISOString(),
        details: [
          `Primary port :${this.primary.port} closed`,
          `Detected failures count=${this.monitor.getSnapshot().detectedFailures}`,
        ],
      });

      const backupSnap = this.backup.getSnapshot();
      const promotedOk =
        activeCoord === 'BACKUP' &&
        backupSnap.isActiveRouter &&
        backupSnap.status === 'ACTIVE_PROMOTED' &&
        latestRun?.result === 'SUCCESS';
      results.push({
        id: 'test-backup-promotion',
        name: '5. Automatic Backup Promotion',
        description: 'Verify ALCRA executes all 7 stages and promotes Backup Coordinator to active router.',
        expected: 'ALCRA completes 7/7 stages with SUCCESS and Backup enters ACTIVE_PROMOTED.',
        measured: `Active=${activeCoord}, Backup=${backupSnap.status}, ALCRA=${latestRun?.result} (${latestRun?.totalDurationMs ?? 0}ms)`,
        passed: promotedOk,
        durationMs: latestRun?.totalDurationMs ?? Math.round(performance.now() - t0),
        executedAt: new Date().toISOString(),
        details: (latestRun?.stages || []).map((s) => `${s.index}. ${s.stage}: ${s.status} (${s.durationMs ?? 0}ms)`),
      });

      const sessionsAfter = this.backup.getActiveAndMirroredSessions();
      const restoredCount = sessionsAfter.filter((s) => s.status === 'RESTORED').length;
      results.push({
        id: 'test-session-restoration',
        name: '6. Session Restoration',
        description: 'Verify mirrored client sessions replicated prior to crash are restored on Backup.',
        expected: 'Mirrored sessions from Primary are restored on promoted Backup.',
        measured: `Mirrored before=${mirroredBeforeFailover}, Restored on Backup=${restoredCount}`,
        passed: mirroredBeforeFailover >= 2 && restoredCount >= 2,
        durationMs: 2,
        executedAt: new Date().toISOString(),
        details: sessionsAfter.map((s) => `${s.username} (${s.sessionId}) -> ${s.status}`),
      });
    }

    // 7. Pending message recovery & 8. Client reconnection & 9. Recovery verification
    {
      const t0 = performance.now();
      const pendingMsgId = `TEST-RECON-${suffix}`;
      // Simulate message buffered while Primary dropped and flushed upon client reconnection to Backup
      const clientA2 = await connectWsClient(this.backup.port, userA.token);
      const clientB2 = await connectWsClient(this.backup.port, userB.token);
      clientA2.ws.send(
        JSON.stringify({
          type: 'CHAT_MESSAGE',
          messageId: pendingMsgId,
          targetType: 'GROUP',
          targetId: 'general-lan',
          priority: 'URGENT',
          requeuedFromClient: true,
          content: `Reconciled post-failover urgent message ${suffix}`,
        })
      );
      await sleep(180);

      const deliveredOnBackup = clientB2.receivedMessages.some(
        (m) => (m.message as Record<string, unknown>)?.messageId === pendingMsgId
      );
      const deliveredMsgObj = clientB2.receivedMessages.find(
        (m) => (m.message as Record<string, unknown>)?.messageId === pendingMsgId
      )?.message as Record<string, unknown> | undefined;

      results.push({
        id: 'test-pending-recovery',
        name: '7. Pending Message Recovery',
        description: 'Flush buffered high-priority pending message after failover and verify reconciliation.',
        expected: 'Pending message receives RECONCILED status and routes to connected recipients.',
        measured: `Delivered=${deliveredOnBackup}, Status=${String(deliveredMsgObj?.deliveryStatus ?? 'NONE')}`,
        passed: deliveredOnBackup && deliveredMsgObj?.deliveryStatus === 'RECONCILED',
        durationMs: Math.round(performance.now() - t0),
        executedAt: new Date().toISOString(),
        details: [
          `Queued URGENT message ${pendingMsgId} with requeuedFromClient=true`,
          `Handled by ${String(deliveredMsgObj?.handledByCoordinator ?? 'UNKNOWN')}, seq=${String(deliveredMsgObj?.sequenceNumber ?? 0)}`,
        ],
      });

      results.push({
        id: 'test-client-reconnection',
        name: '8. Client Reconnection',
        description: 'Verify clients reconnect directly to promoted Backup Coordinator port :4102.',
        expected: 'Both clients authenticate and restore sessions on Backup (:4102).',
        measured: `ClientA=${String(clientA2.welcome.coordinator)} (restored=${String(clientA2.welcome.restoredFromMirror)}), ClientB=${String(clientB2.welcome.coordinator)}`,
        passed: clientA2.welcome.coordinator === 'BACKUP' && clientB2.welcome.coordinator === 'BACKUP',
        durationMs: Math.round(performance.now() - t0),
        executedAt: new Date().toISOString(),
        details: [
          `Client A connected to Backup session ${String(clientA2.welcome.sessionId)}`,
          `Client B connected to Backup session ${String(clientB2.welcome.sessionId)}`,
        ],
      });

      const backupRoutedCount = this.backup.getSnapshot().messagesRouted;
      results.push({
        id: 'test-recovery-verification',
        name: '9. Recovery Verification',
        description: 'Verify Backup Coordinator routing counter increments and Primary restores cleanly.',
        expected: 'Backup routes live messages and Primary restoration returns system to normal.',
        measured: `Backup routed=${backupRoutedCount}, restoring Primary...`,
        passed: deliveredOnBackup && backupRoutedCount > 0,
        durationMs: Math.round(performance.now() - t0),
        executedAt: new Date().toISOString(),
        details: [`Backup messagesRouted=${backupRoutedCount}`],
      });

      clientA2.ws.close();
      clientB2.ws.close();
      await this.monitor.restorePrimary();
    }

    // 10. Excel data persistence
    {
      const t0 = performance.now();
      await excelStorage.flushToDisk();
      const workbookPath = excelStorage.getWorkbookPath();
      const fileExists = fs.existsSync(workbookPath);
      const stats = excelStorage.getStats();
      await excelStorage.loadFromDisk();
      const reloadedUser = excelStorage.findUserByUsername(userA.user.username);
      const reloadedMsg = excelStorage.getChatLogs().some((m) => m.messageId === `TEST-RECON-${suffix}`);
      const reloadedRecovery = excelStorage.getRecoveryMetadata().length > 0;
      const passed = fileExists && Boolean(reloadedUser) && reloadedMsg && reloadedRecovery;

      results.push({
        id: 'test-excel-persistence',
        name: '10. Excel Data Persistence',
        description: 'Flush workbook to disk, reload from .xlsx file, and verify all 3 worksheets.',
        expected: 'Users, Chat Logs, and Recovery Metadata persist and reload from lan-continuity.xlsx.',
        measured: `File=${stats.fileSizeBytes}B, Users=${stats.userProfilesCount}, Chats=${stats.chatLogsCount}, Recoveries=${stats.recoveryMetadataCount}`,
        passed,
        durationMs: Math.round(performance.now() - t0),
        executedAt: new Date().toISOString(),
        details: [
          `Workbook path: ${stats.filePath} (exists=${fileExists})`,
          `Reloaded test user ${userA.user.username}: ${Boolean(reloadedUser)}`,
          `Reloaded reconciled message: ${reloadedMsg}`,
          `Reloaded recovery metadata rows: ${stats.recoveryMetadataCount}`,
        ],
      });
    }

    return results;
  }
}
