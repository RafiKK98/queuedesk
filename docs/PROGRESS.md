# QueueDesk Progress

## M3 — Failure handling and reliability (completed)

### Completed work

- Added migration `prisma/migrations/20261221052305_add_job_processing_lease/migration.sql` with `processingOwner`, `leaseExpiresAt`, and a `[status, leaseExpiresAt]` index on `Job`; regenerated the shared Prisma client.
- Added shared M3 building blocks in `@queuedesk/shared`:
  - `src/job-options.ts` with `JobFailureSimulationMode`, `JobInput`, and a runtime guard for `simulateFailure`.
  - RabbitMQ retry/DLQ defaults, topology constants, `getJobRetryQueueOptions`, `assertJobQueueTopology`, distinct-queue validation, and expanded `RabbitMqSettings` in `src/rabbitmq.ts`.
  - The `./job-options` package export and tests for simulation options, retry queue TTL/dead-letter arguments, DLQ bindings, and invalid duplicate queue names.
- Added controlled failure simulation through optional `input.options.simulateFailure`:
  - `transient` fails retryably on attempt 1 and succeeds on retry.
  - `permanent` fails retryably on every attempt until the configured limit, then becomes `FAILED` and is dead-lettered.
  - Invalid report input remains non-retryable, fails on the first attempt with `The report could not be generated.`, and is dead-lettered immediately.
- Reworked the worker processor with a bounded retry/recovery state machine:
  - Active `PROCESSING` leases defer duplicate deliveries instead of resetting or skipping them.
  - `PROCESSING` rows with null or expired leases are recoverable; claims use a conditional update on status, attempts, and stale/expired lease.
  - Attempts increment on claim, `processingOwner` identifies the worker, and a 10-second lease bounds crashed workers.
  - Retryable failures below the attempt limit return the job to `PENDING`; reaching the limit marks `FAILED` with `The report could not be generated after the maximum number of attempts.`.
  - Completion and failure updates are fenced by status, attempt number, and owner; lost-claim resolution re-reads the current row and defers/skips safely.
- Reworked the worker consumer for reliable ack/dead-letter semantics:
  - Declares the full retry/DLQ topology on the confirm channel.
  - Publishes retry/deferred messages to the retry queue and waits for publisher confirmation before acknowledging the original delivery.
  - Requeues the original delivery with `nack(false, true)` if retry publishing fails.
  - Dead-letters malformed JSON, contract-invalid messages, and terminally `FAILED` jobs with `nack(false, false)` through the main queue DLX.
  - Routes unexpected processor exceptions through the retry queue; missing jobs and terminal duplicates are logged and acknowledged.
  - Drains in-flight handlers on shutdown and requeues deliveries arriving while stopping.
- Reworked the worker runtime with `amqplib` built-in recovery (bounded backoff, unlimited attempts, confirm channel/consumer recreation after reconnect, topology reassertion, lifecycle logging, and graceful close ordering for consumer → channel → connection → Prisma).
- Added worker configuration parsing for `JOB_MAX_ATTEMPTS` (positive integer, default `3`) and retry/DLQ queue settings, plus startup/shutdown log enrichment.
- Updated the web app:
  - Publisher asserts the M3 topology before publishing.
  - Validation accepts optional `simulateFailure: "transient" | "permanent"` and rejects invalid values.
  - Shared `JobInput` is reused by web types/API code.
  - The job form has an optional failure-simulation selector.
  - The detail panel handles failed jobs with no result by showing the failure message.
- Expanded automated tests to 94 passing tests across 10 files:
  - Web: 3 files / 35 tests (added simulation validation and persisted job-input coverage).
  - Shared: 2 files / 16 tests.
  - Worker: 5 files / 43 tests, including rewritten processor/consumer tests and a new `worker.test.ts` reconnect/recovery/close test.
- Updated `README.md` with the M3 topology, retry/lease behavior, failure simulation, crash windows, at-least-once semantics, M2 queue upgrade note, and active environment variables.

### Commands run

| Command                                                                                          | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bunx --bun prisma migrate dev --name add_job_processing_lease` and `bunx --bun prisma generate` | Created/applied the M3 lease migration and regenerated the shared Prisma client.                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `bun run typecheck` (also run per workspace during development)                                  | Passed for web, shared, and worker with no TypeScript errors.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `bun run test`                                                                                   | Passed; 10 test files / 94 tests total: web 35, shared 16, worker 43.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `bun run lint`                                                                                   | Passed with no ESLint errors across web, shared, and worker (same harmless Next.js config warnings for non-Next workspaces as M2).                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `bun run format` / `bun run format:check`                                                        | Repository formatted and final check passed; all matched files use Prettier code style.                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `bun run build`                                                                                  | Passed; Next.js `16.5.3` webpack build compiled `/`, `/api/jobs`, and `/api/jobs/[id]`; route build completed successfully.                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Queue upgrade check and live `bun run dev` + `bun run worker:start`                              | Deleted the empty M2 `report-jobs` queue that lacked M3 DLX arguments. Starting the worker recreated durable `report-jobs` (with `x-dead-letter-exchange=queuedesk.jobs.dlx`, `x-dead-letter-routing-key=job.dead`), durable `report-jobs-retry` (`x-message-ttl=5000`, dead-letter routing back to `report-jobs`), durable `report-jobs-dlq`, and direct durable exchange `queuedesk.jobs.dlx`; main queue had one consumer.                                                                                                                               |
| Live transient failure job (`simulateFailure: "transient"`)                                      | `POST /api/jobs` persisted `input.simulateFailure` and returned `PENDING`; worker logged attempt 1 failure, published/confirmed retry to `report-jobs-retry`, and about 5 seconds later processed attempt 2 to `COMPLETED` with `attempts: 2` and a valid report result. Queue messages returned to `0`.                                                                                                                                                                                                                                                    |
| Live permanent failure job (`simulateFailure: "permanent"`)                                      | Worker retried at ~5-second TTL intervals for attempts 1, 2, and 3, then marked `FAILED` with `The report could not be generated after the maximum number of attempts.`, `attempts: 3`, null result; `report-jobs-dlq` received the persistent `{ version: 1, jobId }` message and main/retry queues were empty.                                                                                                                                                                                                                                            |
| Live malformed/contract-invalid message checks                                                   | Published invalid JSON and a contract-invalid payload directly to `report-jobs`; worker logged `Dead-lettering job message with invalid JSON` and `...does not match the contract`; both were nacked without requeue and appeared in `report-jobs-dlq` alongside the terminal failure (DLQ total 3).                                                                                                                                                                                                                                                        |
| Live duplicate and missing-record checks                                                         | Republished a completed job's message: worker logged the duplicate skip/ack; status, attempts, `completedAt`, and report result were unchanged. Published a valid message for a random absent UUID: worker logged `Job record not found; acknowledging message`, main queue emptied, and DLQ unchanged.                                                                                                                                                                                                                                                     |
| Live non-retryable invalid input check                                                           | Inserted a `PENDING` row with invalid `input.recordCount: 0` and published its message; worker failed once with `retryable: false`, marked `FAILED` with `The report could not be generated.` at `attempts: 1`, and dead-lettered it without retrying (DLQ total 2: the persistent terminal failure plus this non-retryable failure).                                                                                                                                                                                                                       |
| Live worker-stop/restart queue-retention check                                                   | Stopped worker: main queue showed `consumers: 0`, `ready: 0`. Submitted a job: API/DB showed `PENDING`/`attempts: 0`; after RabbitMQ stats settled, main queue showed `ready: 1`. Restarted worker: redelivered message completed with `attempts: 1` and result.                                                                                                                                                                                                                                                                                            |
| Live stale active-lease recovery check                                                           | Inserted a `PROCESSING` row with `attempts: 1`, owner `crashed-worker`, and a 4-second lease, then published its message. Worker logged active-lease deferral (`outcome: "deferred"`), scheduled it via the retry queue, and after TTL/lease expiry logged `Recovered stale PROCESSING job` at `attempts: 2` and completed with a result.                                                                                                                                                                                                                   |
| Live unacked-work kill/restart check                                                             | Force-killed the worker process tree after it had claimed a job (`PROCESSING`, `attempts: 1`) and while its delivery was unacknowledged. RabbitMQ requeued the delivery (`consumers: 0`, `ready: 1`, `unacked: 0`) while PostgreSQL still held `PROCESSING`/`attempts: 1`. Restarting the worker logged `Recovered stale PROCESSING job`, completed the job at `attempts: 2` with a result, and acked it.                                                                                                                                                   |
| Live RabbitMQ restart/reconnect check                                                            | Stopped the RabbitMQ container while the worker ran; worker logged connection/channel loss and scheduled reconnect attempts with backoff while RabbitMQ was unavailable. After starting RabbitMQ and waiting for health, the worker logged a second `Worker consumer ready`, recreated its channel/consumer, and processed a new job to `COMPLETED`/`attempts: 1`; main queue returned to one consumer. The persistent terminal-failure message in the durable DLQ survived the restart; directly published non-persistent malformed test messages did not. |
| Live dashboard check                                                                             | Development page returned HTTP `200` and server-rendered HTML contained the `Failure simulation (optional)` selector and options.                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Cleanup                                                                                          | Deleted the 7 live verification rows, purged `report-jobs`, `report-jobs-retry`, and `report-jobs-dlq`, and stopped the temporary web and worker process trees.                                                                                                                                                                                                                                                                                                                                                                                             |

### Acceptance criteria status

- A retryable failure is retried without an infinite hot loop — **Passed**: transient failure was retried once via the 5-second TTL retry queue and completed on attempt 2; permanent failure stopped after 3 attempts. Retry publishing waits for confirmation before acknowledging the original delivery.
- A job exceeding the retry limit becomes `FAILED` — **Passed**: permanent simulation reached `attempts: 3`/`FAILED` with the maximum-attempts message and no result.
- The message is routed to the DLQ after the configured limit — **Passed**: the persistent terminal-failure message appeared in `report-jobs-dlq` after attempt 3; malformed/contract-invalid and non-retryable terminal-failure messages also reached the DLQ.
- A worker restart does not silently lose unacknowledged work — **Passed**: a force-killed worker left the message requeued (`ready: 1`) and the job `PROCESSING`; after restart the worker reclaimed the expired lease, completed the job at attempt 2, and acknowledged the redelivered message. Queue-retention, graceful-shutdown, and reconnect tests also passed in automation/live runs.
- Tests cover success, retry, terminal failure, duplicate delivery, and missing job — **Passed**: automated worker tests cover these plus active/expired leases, reconnection, topology, retry-confirm ordering, and DLQ behavior; 94 tests pass overall.
- Controlled failure simulation works — **Passed**: form/API validation accepts `simulateFailure`, and live transient/permanent jobs produced the intended retry vs terminal-failure behavior.
- Malformed messages and missing job records are handled safely — **Passed**: malformed/contract-invalid messages were dead-lettered without requeue; a missing job UUID was logged and acknowledged without changing DLQ state.
- Database-write/publish crash window and at-least-once semantics are documented — **Passed**: README describes the create/publish window, lost confirmations, duplicate retry/ack crashes, the DLQ-before-nack crash window, stale lease recovery, and why delivery is not exactly-once.

### Decisions

- Used RabbitMQ queue-level TTL dead-lettering (5,000 ms retry queue) instead of process-side sleeps or immediate requeues, keeping retry delay broker-managed and avoiding hot loops.
- Kept PostgreSQL as the source of truth for attempts, job state, results, and processing ownership; RabbitMQ messages still contain only `{ version, jobId }`.
- Used a bounded 10-second processing lease plus conditional `updateMany` fences instead of resetting all `PROCESSING` rows. Duplicate deliveries for an active lease are scheduled to the retry queue rather than acknowledged or allowed to race; expired/null leases are reclaimable.
- Used `amqplib`'s built-in recovery with `initialMaxRetries: 3`, `maxRetries: Infinity`, bounded exponential backoff/jitter, and a `setup` callback that recreates the confirm channel and consumer after reconnect. Closing the old broker resources after a forced broker shutdown can log a warning (`Channel closed`), but the new consumer still starts cleanly.
- Made retryable failures return the job to `PENDING` before retry publication; if retry publish fails, the original message is nacked for redelivery and the next claim increments the attempt again. A process crash between the DB update and retry publish leaves the original unacknowledged for redelivery.
- Made terminal failures use `nack(false, false)` after committing `FAILED`, rather than publishing explicitly to the DLQ, so the main queue's DLX configuration owns dead-letter routing. The small crash window after the DB commit and before nack is documented rather than hidden.
- Kept failure simulation as an optional field in existing `input.options` JSON to avoid adding production-facing columns or endpoints; invalid report input still follows the non-retryable path.
- Kept the 5-second TTL and 10-second lease as code constants for M3 because the plan only requires configuration of the retry limit; `JOB_MAX_ATTEMPTS` is environment-configurable.
- Chose to update the publisher and worker to assert the full topology on every setup/publish; existing M2 queues require a one-time delete/recreate because RabbitMQ will not change queue arguments in place. This is documented in the README upgrade note.

### Known limitations

- Delivery remains at-least-once, not exactly-once. Crash windows documented above can produce duplicate deliveries or a missing DLQ copy if the worker dies between the `FAILED` commit and terminal nack. A job can still remain `PENDING` without a message if the process dies between DB insert and publish.
- Retry TTL (5,000 ms) and processing lease (10,000 ms) are fixed constants and not configurable through the environment; the DLQ has no replay API/UI.
- M3 does not add Dockerfiles, web/worker Compose services, or application health checks (M4) or Jenkins automation (M5).
- Automated broker-boundary tests use mocks; the real RabbitMQ/PostgreSQL workflows were verified live and recorded in the commands table above. API/worker integration tests still require the local `db` service.
- The dashboard change was verified through typechecking, tests, build, and server-rendered HTML; no committed browser end-to-end suite was added in M3.

### Next milestone

M4 — Dockerize the complete application (not started).

## M2 — RabbitMQ producer and worker (completed)

### Completed work

- Added a RabbitMQ `4.4.2-management-alpine` service named `rabbitmq` to `compose.yaml` with a deterministic hostname, health check, management UI, localhost port bindings, and named volume `queuedesk_rabbitmq_data`.
- Extended `.env.example` with local-development `RABBITMQ_USER`, `RABBITMQ_PASSWORD`, `RABBITMQ_PORT`, and `RABBITMQ_MANAGEMENT_PORT` variables aligned with the existing `RABBITMQ_URL`.
- Moved Prisma client generation from `apps/web/src/generated/prisma` to `packages/shared/src/generated/prisma` so the web app and worker share one generated client, one schema, and one `createPrismaClient` helper.
- Implemented the `@queuedesk/shared` package with explicit subpath exports for the versioned `JobMessage` contract, RabbitMQ queue/publish/consumer settings, environment parsing, and Prisma access.
- Added a strict `JobMessage` version `1` Zod contract containing only `{ version, jobId }` and tests for valid, unsupported-version, invalid-UUID, missing-field, and extra-field messages.
- Implemented the web publisher with `amqplib` `2.4.4` using a confirm channel, durable queue assertion, persistent JSON messages, `messageId`, and confirmation callbacks. Added unit tests for confirmation success, broker nack, connection failure, and resource cleanup.
- Updated `POST /api/jobs` to publish after creating the `PENDING` row. The response still returns immediately with the `PENDING` job; on publish failure the route logs the error, marks the row `FAILED` with a safe message and `completedAt`, and returns `503` with `JOB_ENQUEUE_FAILED`.
- Added route tests for publish success, publish failure persistence, and no publish after validation failure.
- Implemented the standalone Bun worker with environment loading, configuration validation, structured JSON logging, a deterministic sample report generator, and PostgreSQL state processing.
- Implemented idempotent state handling: conditional `PENDING` to `PROCESSING` claim with `attempts` increment, conditional result save to `COMPLETED`, safe `FAILED` persistence when report generation fails, and skipping of duplicate or terminal deliveries without overwriting stored state.
- Implemented manual-ack consumer handling with `noAck: false`, prefetch `1`, durable queue assertion, message contract validation, malformed-message rejection without requeue, acknowledgment after processing, requeue on unexpected processing errors, and waiting for in-flight work during graceful shutdown.
- Added worker tests for report determinism and validation, successful processing, duplicate delivery, already-failed jobs, missing jobs, generation failure, message contract handling, acknowledgment ordering, requeue behavior, prefetch/queue settings, and shutdown draining.
- Updated dashboard copy to describe RabbitMQ and background processing, and updated the job form success message and pending result text. Verified completed results render in the existing detail panel.
- Updated `README.md` with RabbitMQ setup, worker commands, the processing flow, message contract, failure handling, crash-window limitations, and environment variable documentation.
- Added root `worker:dev` and `worker:start` scripts and extended root `lint`, `typecheck`, and `test` scripts to cover the web, shared, and worker workspaces.

### Commands run

| Command                                                               | Result                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docker compose up -d db rabbitmq` and `docker compose ps`            | Both `queuedesk-db-1` and `queuedesk-rabbitmq-1` became healthy on `127.0.0.1:5433`, `127.0.0.1:5672`, and `127.0.0.1:15672`; RabbitMQ reported version `4.4.2`.                                                                                                                                                                                                           |
| `bun install` then `bun install --frozen-lockfile`                    | Installed the workspace dependencies and updated `bun.lock`; frozen install checked 516 installs across 629 packages with no changes and regenerated the shared Prisma client.                                                                                                                                                                                             |
| `bunx --bun prisma generate` (via `postinstall`)                      | Generated Prisma Client `7.10.1` to `packages/shared/src/generated/prisma`.                                                                                                                                                                                                                                                                                                |
| `bun run db:deploy`                                                   | Connected to PostgreSQL at `localhost:5433`; 1 migration found, no pending migrations.                                                                                                                                                                                                                                                                                     |
| `bun run test`                                                        | Passed; web: 3 files / 31 tests, shared: 1 file / 10 tests, worker: 4 files / 25 tests; 66 tests total with Vitest `5.1.2` under Bun.                                                                                                                                                                                                                                      |
| `bun run lint`                                                        | Passed with no ESLint errors across web, shared, and worker. The shared/worker runs emitted Next.js config warnings about React/pages detection because they reuse the web Next.js ESLint configuration.                                                                                                                                                                   |
| `bun run typecheck`                                                   | Passed for web, shared, and worker with no TypeScript errors.                                                                                                                                                                                                                                                                                                              |
| `bun run format` and `bun run format:check`                           | Formatted the repository and confirmed all matched files use Prettier style.                                                                                                                                                                                                                                                                                               |
| `bun run build`                                                       | Passed; Next.js `16.5.3` webpack build produced `/`, `/api/jobs`, and `/api/jobs/[id]`.                                                                                                                                                                                                                                                                                    |
| Live normal workflow against `bun run dev` and `bun run worker:start` | `POST /api/jobs` returned `201` with `PENDING`; the job completed with `attempts: 1`, a report result for 5 records, queue messages `0`, durable queue `true`, one consumer, and management UI HTTP `200`.                                                                                                                                                                 |
| Live worker-stop and restart workflow                                 | After stopping the worker, `consumers` became `0`; a new `POST` returned `201` `PENDING`, the queue showed `ready: 1`, and PostgreSQL remained `PENDING` with `attempts: 0`. Restarting the worker consumed the message, marked the job `COMPLETED` with its result, and emptied the queue. Structured logs recorded receive, processing, completion, and acknowledgement. |
| Live publish-failure workflow with RabbitMQ stopped                   | `POST /api/jobs` returned `503` with `JOB_ENQUEUE_FAILED`; the stored row was `FAILED` with `attempts: 0`, no result, `completedAt` set, and the safe enqueue error message.                                                                                                                                                                                               |
| RabbitMQ restart persistence check                                    | After restarting the RabbitMQ container, the durable `report-jobs` queue still existed with `durable: true`, `ready: 0`, and no consumers; RabbitMQ was healthy again.                                                                                                                                                                                                     |
| Live duplicate-delivery check via RabbitMQ management API             | Published a second `{ version: 1, jobId }` message for a completed job. The worker logged the duplicate skip and acknowledgement; the job remained `COMPLETED` with `attempts: 1`, the same `completedAt`, and an unchanged result.                                                                                                                                        |
| Headless Chrome UI check against the live web app                     | The list contained the completed and failed jobs, and clicking "View details" showed the completed report JSON with `reportName`, `recordCount`, `summary`, and `currency`.                                                                                                                                                                                                |
| Cleanup                                                               | Deleted the 3 live verification rows and confirmed the queue had no ready messages or consumers; stopped the temporary web and worker processes.                                                                                                                                                                                                                           |

### Acceptance criteria status

- Submitting a job returns without waiting for report processing — **Passed**: `POST /api/jobs` returned `201` with `PENDING`; processing happened independently in the worker.
- The worker processes jobs independently from the web app — **Passed**: the worker ran as a separate Bun process, consumed from RabbitMQ, and updated PostgreSQL and the result.
- The dashboard eventually shows `COMPLETED` and displays the result — **Passed**: polling and headless Chrome verification showed completed status and report JSON in the detail panel.
- Stopping the worker leaves queued jobs available for later processing — **Passed**: the queued message remained in the durable queue and the job remained `PENDING` while the worker was stopped.
- Restarting the worker allows pending messages to be processed — **Passed**: the restarted worker consumed the waiting message and completed the job.
- Duplicate delivery does not corrupt completed jobs — **Passed**: automated worker tests and a live duplicate publish left the completed job and result unchanged.

### Decisions

- Pinned `rabbitmq:4.4.2-management-alpine` and `amqplib` `2.4.4`. `amqplib` includes its own TypeScript declarations in this version, so the deprecated `@types/amqplib` stub was not kept.
- Bound RabbitMQ and PostgreSQL ports to `127.0.0.1` and kept credentials in local-development `.env`/Compose defaults; no broker or database credentials use `NEXT_PUBLIC_*`.
- Kept the message payload minimal (`version` + `jobId`) so PostgreSQL remains the source of truth and the worker reads current job input from the database.
- The publisher opens and closes a confirm channel and connection per publish for simplicity in M2 instead of maintaining a long-lived connection pool.
- Publish errors are handled explicitly by marking the job `FAILED` and returning `503 JOB_ENQUEUE_FAILED`; the remaining create/publish crash window and the lost-confirm ambiguity are documented in the README rather than presented as exactly-once delivery.
- Moved the Prisma generated client into `@queuedesk/shared` instead of importing generated files across workspace boundaries; Next.js transpiles the shared package with `transpilePackages`.
- Used conditional `updateMany` state transitions and terminal-status skips as M2 idempotency checks. Non-`PENDING` jobs are not reprocessed; recovery for interrupted `PROCESSING` jobs is deferred to M3.
- Report generation is deterministic and derived only from the job name and `recordCount`; generation errors store the safe message `The report could not be generated.` and are acknowledged only after the `FAILED` update succeeds.
- Malformed messages are nacked without requeue in M2 because no dead-letter queue exists yet. Missing job records are logged and acknowledged; unexpected processing/database exceptions are requeued.
- Added structured JSON-line logging and graceful SIGINT/SIGTERM handling in the worker; automatic reconnect and retry policy remain M3 work.
- Reused the web ESLint configuration for shared/worker linting instead of introducing a second lint stack; this produces harmless Next.js-specific warnings for non-Next workspaces.

### Known limitations

- No retries, finite attempt limit, dead-letter queue, or controlled failure simulation yet; those are M3 tasks. A transient processing exception is requeued immediately without backoff, and malformed messages are discarded.
- No automatic RabbitMQ reconnect yet; if the connection or channel closes unexpectedly, the worker logs the event and requires a restart.
- Crash windows remain: a job can stay `PENDING` if the process stops between insert and publish; a worker crash after setting `PROCESSING` can leave the job there because redelivered non-`PENDING` messages are skipped; a lost publisher confirmation can leave a queued message for a job already marked `FAILED`.
- Automated RabbitMQ-boundary tests use mocks; the real broker was exercised in the live verification recorded above. API and worker integration tests still require the local PostgreSQL service.
- M2 does not add Dockerfiles or web/worker Compose services (M4) or Jenkins configuration (M5).

### Next milestone

M3 — Failure handling and reliability (not started).

## M1 — PostgreSQL and job CRUD (completed)

### Completed work

- Added a PostgreSQL 17 service (`db`) to `compose.yaml` with a health check and the named volume `queuedesk_postgres_data`.
- Added Prisma `7.10.1` with a root `prisma.config.ts`, `prisma/schema.prisma`, and the committed initial migration `prisma/migrations/20261220155536_init/migration.sql`.
- Defined the `Job` model with a UUID primary key, `JobStatus` enum (`PENDING`, `PROCESSING`, `COMPLETED`, `FAILED`), input/result JSON fields, error message, attempt count, timestamps, and indexes on `createdAt` and `status`.
- Added a lazy Prisma singleton using `@prisma/adapter-pg` and `pg`, with generated client output in `apps/web/src/generated/prisma` (ignored by Git).
- Added strict Zod schemas for job creation and UUID validation, plus a shared API error helper with the response shape `{ error: { code, message, details? } }`.
- Implemented `GET /api/jobs`, `POST /api/jobs`, and `GET /api/jobs/[id]` with safe error handling and dynamic route rendering.
- Added the PostgreSQL-backed dashboard: status overview, job submission form, recent-job list, and polling job-detail panel with loading, empty, validation, and error states.
- Added Vitest API and validation tests covering creation, persistence, ordering, serialization, invalid JSON, validation failures, not-found handling, and cleanup.
- Added `test` and database scripts, configured root `.env` loading for Next.js, Vitest, and Prisma, and updated the README with setup, database, API, and script documentation.
- Configured the web scripts to invoke Next.js directly under Bun in webpack mode with `@tailwindcss/postcss`, keeping dev, build, start, tests, and tooling under Bun.

### Commands run

| Command                                                                    | Result                                                                                                                                                         |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docker compose up -d db` and `docker compose ps`                          | Container `queuedesk-db-1` became healthy on `127.0.0.1:5433->5432`.                                                                                           |
| `bunx --bun prisma validate`                                               | Passed; Prisma schema is valid.                                                                                                                                |
| `bunx --bun prisma generate`                                               | Generated Prisma Client `7.10.1` to `apps/web/src/generated/prisma`.                                                                                           |
| `bunx --bun prisma migrate dev --name init`                                | Applied migration `20261220155536_init` successfully.                                                                                                          |
| `bun install --frozen-lockfile`                                            | Passed; checked 514 installs across 628 packages with no changes.                                                                                              |
| `bun run db:deploy`                                                        | Connected to PostgreSQL at `localhost:5433`; 1 migration found, no pending migrations.                                                                         |
| `bun run test`                                                             | Passed; 2 test files and 27 tests passed with Vitest `5.1.2` under Bun.                                                                                        |
| `bun run lint`                                                             | Passed with no ESLint errors.                                                                                                                                  |
| `bun run typecheck`                                                        | Passed with no TypeScript errors.                                                                                                                              |
| `bun run format:check`                                                     | Passed; all matched files use Prettier code style.                                                                                                             |
| `bun run build`                                                            | Passed; Next.js `16.5.3` webpack build completed with `/` static and `/api/jobs`, `/api/jobs/[id]` dynamic; Tailwind CSS was generated.                        |
| `bun run dev` plus HTTP requests                                           | Page and CSS returned HTTP 200; API create/list/detail/invalid/not-found requests returned 201/200/200/400/404. Process tree contained only `bun.exe`.         |
| `bun run start` plus HTTP requests                                         | Production server returned HTTP 200 for page and API under Bun. Process tree contained only `bun.exe`.                                                         |
| `docker compose down`, `docker compose up -d db`, then production API read | A previously created job was still readable after container recreation, proving named-volume persistence. Test rows were removed afterward.                    |
| Headless Chrome UI check against `bun run start`                           | Submitted a job through the dashboard form, saw the success message, list row, and detail panel; reloaded the page and opened the persisted job. Data cleaned. |

### Acceptance criteria status

- PostgreSQL data persists across container restarts using a named volume — **Passed**: verified with `docker compose down`, `docker compose up -d db`, and an API read of the previously created job.
- Migrations can be applied using documented commands — **Passed**: `bun run db:deploy` verified and README documents `db:deploy`, `db:migrate`, and `db:generate`.
- API validation rejects invalid input — **Passed**: Vitest validation tests and live HTTP requests return structured `400` errors.
- Jobs can be created and read from the UI — **Passed**: verified in headless Chrome, including form submission, list/detail rendering, and persistence after reload.
- Basic API tests pass — **Passed**: 27 Vitest tests pass against the local PostgreSQL database.

### Decisions

- Published PostgreSQL on host port `5433` via `POSTGRES_PORT` instead of the plan's `5432` because a local PostgreSQL 18 service already uses `5432` on this machine. `.env.example` now defaults to `5433`; override `POSTGRES_PORT` and `DATABASE_URL` together if needed.
- Pinned Prisma `7.10.1` rather than the then-current `8.0.0-rc` tag to use a stable release. Prisma 7 configuration lives in root `prisma.config.ts`; generated client output is ignored and regenerated by `postinstall`.
- Kept Prisma access lazy (`getPrisma()`) so build-time imports do not require a live database and runtime handlers connect only when called. `DATABASE_URL` is loaded quietly from the root `.env` in Prisma, Next.js, and Vitest configuration.
- Jobs always start as `PENDING` with `input` storing `{ recordCount }`; no RabbitMQ publish or worker processing exists in M1.
- The API uses consistent safe errors and does not expose internal database errors. Validation is strict about extra fields and trims the report name.
- Corrected M0's runtime assumption: invoking Next's `.bin` shim through Bun on Windows still launched Node.js. Workspace scripts now invoke Next's CLI entry directly with Bun, and lint/typecheck/test/format tools are also invoked through Bun.
- Switched Tailwind integration from `@tailwindcss/turbopack` to `@tailwindcss/postcss` and run Next in webpack mode (`next dev --webpack`, `next build --webpack`). Turbopack's loader pool spawned a Node.js process for its webpack loader; webpack plus PostCSS keeps the observed dev, build, and start process trees entirely under Bun.
- Root `.env` is loaded with `dotenv` in configs instead of using Bun's `--env-file` flag for Next.js, because the flag was propagated into `NODE_OPTIONS` and rejected by the Turbopack loader's Node process. This avoids relying on Node runtime behavior.
- API tests are integration tests against the real local PostgreSQL database (no database mocks). They run with file parallelism disabled and delete their created rows after each test.

### Known limitations

- Jobs remain `PENDING`; RabbitMQ publishing and the worker are not implemented until M2. The dashboard polls every 3 seconds while jobs are `PENDING` or `PROCESSING`.
- Next.js runs in webpack mode instead of Turbopack to stay within the Bun runtime constraint; builds are slower than the M0 Turbopack build. Revisit only if Turbopack supports a Bun loader pool.
- Running the tests requires Docker Compose `db` to be healthy and a local `.env` file; tests share the local development database rather than an isolated test database.
- There is no UI end-to-end test suite committed; the browser behavior was verified with a local headless Chrome check. API routes intentionally omit job deletion in M1.
- M1 does not add web/worker containers, RabbitMQ, or Jenkins; those belong to later milestones.

### Next milestone

M2 — RabbitMQ and background worker (not started).

## M0 — Project foundation (completed)

### Completed work

- Created the Bun workspace repository with root workspaces for `apps/*`, `services/*`, and `packages/*`.
- Pinned Bun `1.4.5` in the root and web `package.json` `packageManager` fields and committed `bun.lock`.
- Added placeholder workspace manifests for `@queuedesk/worker` and `@queuedesk/shared`, plus placeholder directories for `prisma/` and `infra/`.
- Scaffolded the Next.js App Router application in `apps/web/` with TypeScript, Tailwind CSS, and ESLint.
- Added root scripts for `dev`, `build`, `start`, `lint`, `typecheck`, `format`, and `format:check`.
- Built a responsive QueueDesk dashboard shell with a header, status summary cards, and an empty jobs panel.
- Added `.env.example` with local-development placeholders and a root `.gitignore` that excludes `.env` files and other local artifacts.
- Added Prettier configuration and documented setup in `README.md`.

### Commands run

| Command                                       | Result                                                                 |
| --------------------------------------------- | ---------------------------------------------------------------------- |
| `bun install`                                 | Installed dependencies and generated `bun.lock`.                       |
| `bun install --frozen-lockfile`               | Passed: checked installs across 437 packages, no changes.              |
| `bun run format`                              | Formatted repository files with Prettier.                              |
| `bun run format:check`                        | Passed: all matched files use Prettier code style.                     |
| `bun run lint`                                | Passed with no ESLint errors.                                          |
| `bun run typecheck`                           | Passed with no TypeScript errors.                                      |
| `bun run build`                               | Passed: Next.js 16.5.3 compiled and prerendered `/` and `/_not-found`. |
| `bun run dev` and `GET http://localhost:3000` | Passed: server started and returned HTTP 200 with the QueueDesk shell. |

### Decisions

- Verified Next.js `16.5.3`, React `19.3.1`, Tailwind CSS `4.3.3` with `@tailwindcss/turbopack`, ESLint `10`, TypeScript `5`, and Prettier `3.10.3` via lint, typecheck, build, and a live dev-server request. Later M1 work corrected the runtime verification and switched the Tailwind integration to webpack/PostCSS as documented above.
- Kept the M0 dashboard shell static; no API routes, database, broker, worker, or Docker configuration were added ahead of their milestones.
- Added `QUEUEDESK_PROJECT_PLAN.md` to `.prettierignore` so Prettier does not rewrite the source-of-truth plan.
- Kept `.env.example` tracked while ignoring all other `.env` files.

### Next milestone

M1 — PostgreSQL and job CRUD (completed; see the M1 section above).
