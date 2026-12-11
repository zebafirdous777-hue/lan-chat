# Java / Spring Boot Reference Architecture (LAN-Continuity)

## Environment Note
This live AI Studio runtime container executes Node.js (`v22`) without a JDK or Maven installation, so the live running platform on port 3000 executes the full multi-server architecture (Primary `:4101`, Backup `:4102`, Independent Failure Monitor `:4103`, 7-Stage ALCRA Engine, `PriorityMessageQueue`, WebSocket framing, and `exceljs` `.xlsx` workbook persistence) natively in TypeScript/Node.js.

For local academic Java deployment using JDK 17+, Spring Boot 3, `ExecutorService`, `PriorityBlockingQueue`, TCP `ServerSocket`, and Apache POI (`XSSFWorkbook`), this directory provides the corresponding Java reference classes:
- `AlcraEngine.java` — 7-stage ALCRA pipeline (`Detect -> Analyse -> Decide -> Recover -> Synchronize -> Verify -> Resume`) with `ScheduledExecutorService` and exponential backoff.
- `PrimaryCoordinator.java` — TCP `ServerSocket` coordinator using `ExecutorService`, `PriorityBlockingQueue`, heartbeat broadcaster, and replication stream.
- `BackupCoordinator.java` — Independent TCP `ServerSocket` server receiving session mirrors and promoting on failure.
- `ExcelPersistenceService.java` — Apache POI `XSSFWorkbook` persistence for `User Profiles`, `Chat Logs`, and `Recovery Metadata`.
