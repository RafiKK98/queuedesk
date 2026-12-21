# QueueDesk Progress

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
