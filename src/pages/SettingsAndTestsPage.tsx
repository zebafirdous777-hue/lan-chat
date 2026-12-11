import { useState, type FormEvent } from 'react';
import { CheckCircle2, Play, XCircle } from 'lucide-react';
import type { SystemTelemetrySnapshot, TestScenarioResult } from '../types/lan';

interface SettingsAndTestsProps {
  telemetry: SystemTelemetrySnapshot | null;
  onRefreshUsers: () => Promise<void>;
}

export function SettingsAndTestsPage({ telemetry, onRefreshUsers }: SettingsAndTestsProps) {
  const [backoffBaseMs, setBackoffBaseMs] = useState(
    telemetry?.config.exponentialBackoffBaseMs ?? 250
  );
  const [maxBackoffMs, setMaxBackoffMs] = useState(telemetry?.config.maxBackoffMs ?? 4000);
  const [replicationMs, setReplicationMs] = useState(
    telemetry?.config.replicationIntervalMs ?? 500
  );
  const [configSaved, setConfigSaved] = useState<string | null>(null);

  const [testResults, setTestResults] = useState<TestScenarioResult[] | null>(null);
  const [runningTests, setRunningTests] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);

  async function saveAlcraSettings(e: FormEvent) {
    e.preventDefault();
    setConfigSaved(null);
    const res = await fetch('/api/monitor/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        exponentialBackoffBaseMs: Number(backoffBaseMs),
        maxBackoffMs: Number(maxBackoffMs),
        replicationIntervalMs: Number(replicationMs),
      }),
    });
    if (res.ok) {
      setConfigSaved('ALCRA backoff and replication settings saved.');
    }
  }

  async function runLiveTestSuite() {
    setRunningTests(true);
    setTestError(null);
    try {
      const res = await fetch('/api/tests/run', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setTestError(data.error || 'Test execution failed');
      } else {
        setTestResults(data.results as TestScenarioResult[]);
        await onRefreshUsers();
      }
    } catch {
      setTestError('Failed to execute live test suite.');
    } finally {
      setRunningTests(false);
    }
  }

  const passedCount = testResults ? testResults.filter((r) => r.passed).length : 0;

  return (
    <div className="space-y-6">
      {/* Live Integration Test Suite */}
      <div className="rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Live Engineering Verification &amp; Failover Test Suite (10 Scenarios)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Executes real WebSocket clients, simultaneous messaging, Primary socket termination, ALCRA 7-stage promotion, session restoration, message reconciliation, and Excel reload verification.
            </p>
          </div>
          <button
            onClick={() => void runLiveTestSuite()}
            disabled={runningTests}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white transition-colors shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{runningTests ? 'Executing Live Tests...' : 'Run All 10 Live Tests'}</span>
          </button>
        </div>

        {testError && (
          <div className="m-4 p-3 text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded">
            {testError}
          </div>
        )}

        {!testResults ? (
          <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
            No test run executed in this browser session yet. Click &quot;Run All 10 Live Tests&quot; to measure real coordinator failover and Excel persistence results.
          </div>
        ) : (
          <div>
            <div className="px-5 py-3 bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-200">
                Measured Result: {passedCount} / {testResults.length} Scenarios Passed
              </span>
              <span className="font-mono text-slate-500">
                Executed at {new Date(testResults[0]?.executedAt).toLocaleTimeString()}
              </span>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800/70">
              {testResults.map((t) => (
                <div key={t.id} className="p-4 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {t.passed ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-500 shrink-0" />
                      )}
                      <span className="text-sm font-semibold text-slate-900 dark:text-white">
                        {t.name}
                      </span>
                    </div>
                    <span className="font-mono text-xs text-slate-500 tabular-nums">
                      {t.durationMs}ms · {t.passed ? 'PASS' : 'FAIL'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs pl-6">
                    <div>
                      <span className="font-medium text-slate-500 dark:text-slate-400">Expected: </span>
                      <span className="text-slate-700 dark:text-slate-300">{t.expected}</span>
                    </div>
                    <div>
                      <span className="font-medium text-slate-500 dark:text-slate-400">Measured: </span>
                      <span className="font-mono text-sky-700 dark:text-sky-300">{t.measured}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ALCRA Settings & Runtime Architecture Notes */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-5 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
            ALCRA Backoff &amp; Replication Parameters
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            Tune exponential backoff retry bounds and replication cadence.
          </p>
          <form onSubmit={(e) => void saveAlcraSettings(e)} className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Exponential Backoff Base (ms)
              </label>
              <input
                type="number"
                min={50}
                max={5000}
                value={backoffBaseMs}
                onChange={(e) => setBackoffBaseMs(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Max Backoff Cap (ms)
              </label>
              <input
                type="number"
                min={500}
                max={30000}
                value={maxBackoffMs}
                onChange={(e) => setMaxBackoffMs(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Replication Cadence (ms)
              </label>
              <input
                type="number"
                min={100}
                max={10000}
                value={replicationMs}
                onChange={(e) => setReplicationMs(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              />
            </div>
            {configSaved && <p className="text-xs text-sky-600 dark:text-sky-400">{configSaved}</p>}
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium rounded-md bg-sky-600 hover:bg-sky-700 text-white transition-colors"
            >
              Save ALCRA Parameters
            </button>
          </form>
        </div>

        <div className="p-5 rounded-lg bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/90 space-y-3 text-xs text-slate-600 dark:text-slate-300">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Runtime Architecture &amp; Java Reference Path
          </h3>
          <p>
            This container environment provides Node.js without a JDK/Maven runtime, so the live server executes every distributed component natively in TypeScript across separate internal loopback servers:
          </p>
          <ul className="space-y-1.5 font-mono text-[11px] text-slate-700 dark:text-slate-300">
            <li>• Primary Coordinator: ws/http 127.0.0.1:4101</li>
            <li>• Backup Coordinator: ws/http 127.0.0.1:4102 (replication + active failover)</li>
            <li>• Independent Failure Monitor: http 127.0.0.1:4103</li>
            <li>• Gateway &amp; WebSocket Proxy: 0.0.0.0:3000</li>
            <li>• Excel Persistence (.xlsx): data/lan-continuity.xlsx via exceljs</li>
          </ul>
          <p className="pt-1">
            Equivalent Java/Spring Boot &amp; Apache POI (<span className="font-mono">XSSFWorkbook</span>, <span className="font-mono">ScheduledExecutorService</span>, <span className="font-mono">PriorityBlockingQueue</span>) reference classes are included in <span className="font-mono">/java-reference/</span> for local JVM deployment.
          </p>
        </div>
      </div>
    </div>
  );
}
