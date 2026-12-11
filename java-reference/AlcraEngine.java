package com.lancontinuity.alcra;

import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;

public class AlcraEngine {
    public enum Stage { DETECT, ANALYSE, DECIDE, RECOVER, SYNCHRONIZE, VERIFY, RESUME }

    private final ScheduledExecutorService scheduler = Executors.newScheduledThreadPool(2);
    private volatile Stage currentStage = Stage.DETECT;
    private volatile boolean recovering = false;

    public synchronized void executeFailover(
            String failureId,
            Runnable promoteBackupAction,
            SupplierWithCount syncSessionsAction,
            BooleanSupplier verifyBackupHealth,
            long baseBackoffMs,
            long maxBackoffMs) {
        if (recovering) return;
        recovering = true;
        long t0 = System.currentTimeMillis();
        try {
            currentStage = Stage.DETECT;
            currentStage = Stage.ANALYSE;
            currentStage = Stage.DECIDE;
            currentStage = Stage.RECOVER;
            promoteBackupAction.run();
            currentStage = Stage.SYNCHRONIZE;
            int restored = syncSessionsAction.getCount();
            currentStage = Stage.VERIFY;
            boolean ok = false;
            for (int attempt = 0; attempt < 3 && !ok; attempt++) {
                ok = verifyBackupHealth.getAsBoolean();
                if (!ok) {
                    long delay = Math.min(maxBackoffMs, baseBackoffMs * (1L << attempt));
                    Thread.sleep(delay);
                }
            }
            if (!ok) throw new IllegalStateException("Backup verification failed");
            currentStage = Stage.RESUME;
            long duration = System.currentTimeMillis() - t0;
            System.out.printf("[%s] ALCRA completed in %dms, restored=%d%n", Instant.now(), duration, restored);
        } catch (InterruptedException ie) {
            Thread.currentThread().interrupt();
        } finally {
            recovering = false;
        }
    }

    @FunctionalInterface public interface SupplierWithCount { int getCount(); }
    @FunctionalInterface public interface BooleanSupplier { boolean getAsBoolean(); }
}
