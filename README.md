# QueueDesk

QueueDesk is a small asynchronous job processing dashboard. Users submit report-generation jobs, follow their status, and inspect the result when processing completes.

The project is being built milestone by milestone with Bun, Next.js App Router, TypeScript, Tailwind CSS, PostgreSQL, Prisma, RabbitMQ, Docker Compose, and Jenkins. See [QUEUEDESK_PROJECT_PLAN.md](QUEUEDESK_PROJECT_PLAN.md) for the full project plan and [docs/PROGRESS.md](docs/PROGRESS.md) for milestone progress.

## Current status

**M0 — Project foundation**, **M1 — PostgreSQL and job CRUD**, **M2 — RabbitMQ producer and worker**, **M3 — Failure handling and reliability**, and **M4 — Dockerization and production-like Compose stack** are complete.

- The Bun workspace, Next.js dashboard, and standalone Bun worker are runnable locally and in production-oriented containers.
- PostgreSQL, RabbitMQ, the web app, the worker, and a one-shot migration service run together in Docker Compose with persistent named volumes, health checks, and dependency ordering.
- Prisma manages the `Job` model and migrations through a shared client package.
- The API validates job requests, stores jobs in PostgreSQL, and publishes confirmed job messages to RabbitMQ.
- The worker consumes messages manually, generates deterministic sample reports, and updates job state and results in PostgreSQL.
- Retryable failures move through a TTL retry queue, exhausted or non-retryable failures become `FAILED` and reach a dead-letter queue, and stale `PROCESSING` work is recovered using bounded processing leases.
- The worker automatically reconnects to RabbitMQ and gracefully drains in-flight work on shutdown.
- The dashboard polls job status, displays completed report results and failure messages, and offers an optional failure-simulation selector for development.

Job messages are versioned and contain only the job ID; PostgreSQL remains the source of truth for job state. Delivery is at-least-once with retry, recovery, and idempotency safeguards, not exactly-once. Jenkins automation is planned for M5.

## Repository layout

```text
queuedesk/
├── apps/web/                 Next.js web app, API routes, UI, Dockerfile, and tests
├── services/worker/          Standalone Bun worker, processor, Dockerfile, and tests
├── packages/shared/          Shared JobMessage contract, RabbitMQ settings, and Prisma client
├── prisma/                   Prisma schema and committed migrations
├── docs/PROGRESS.md          Milestone log
├── compose.yaml              Full web/worker/migrate/PostgreSQL/RabbitMQ stack
├── .dockerignore             Shared Docker build-context exclusions
├── prisma.config.ts          Prisma 7 configuration
├── .env.example              Local-development environment template
└── package.json              Root Bun workspace and scripts
```

## Prerequisites

- Bun 1.4.5 (pinned in `packageManager`)
- Docker Desktop or Docker Engine with Docker Compose v2 (for health-conditioned service dependencies)
- Git

## Local development without app containers

Run these commands from the repository root:

```bash
bun install --frozen-lockfile
cp .env.example .env
docker compose up -d db rabbitmq
bun run db:deploy
bun run dev
```

On PowerShell, use `Copy-Item .env.example .env` instead of `cp`.

Start the worker in a second terminal from the repository root:

```bash
bun run worker:start
```

Wait for both infrastructure containers to become healthy (`docker compose ps` should show `healthy` for `db` and `rabbitmq`) before applying migrations or starting the app and worker. Then open [http://localhost:3000](http://localhost:3000) to view the dashboard.

RabbitMQ's management UI is available at [http://localhost:15672](http://localhost:15672). The local-development defaults are username `queuedesk` and password `queuedesk_dev_password`; both come from `.env.example` and must be changed for any shared environment.

The example environment publishes PostgreSQL on host port `5433` by default to avoid conflicting with a locally installed PostgreSQL server on `5432`, RabbitMQ AMQP on `5672`, and the management UI on `15672`. If a port is unavailable, change the matching Compose port variable and the related `DATABASE_URL` or `RABBITMQ_URL` in `.env`. Local `.env` files are ignored by Git and must never be committed.

The Next.js, Vitest, Prisma, and worker configurations load the root `.env` file, so exported shell variables are not required for local development. Docker Compose reads `.env` from the repository root automatically. If the full Docker Compose stack is running, stop it first with `docker compose down` because both web processes use host port `3000`; named volumes retain data.

## Docker Compose full stack

The M4 stack runs the complete application and infrastructure. Both application images start from the pinned `oven/bun:1.4.5-alpine` image, build from the repository root, use multi-stage builds, and run their application processes as the non-root `bun` user (UID/GID `1000`). The shared root `.dockerignore` excludes Git metadata, environment files, `node_modules`, Next.js build output, the generated Prisma client, tests, docs, infra, and local logs from the build context.

Start from a clean checkout with documented Compose commands:

```bash
docker compose up --build -d
docker compose ps
```

Wait until `db`, `rabbitmq`, `web`, and `worker` show `healthy`; `migrate` should show `Exited (0)`. Then open [http://127.0.0.1:3000](http://127.0.0.1:3000) or check the API:

```bash
curl http://127.0.0.1:3000/api/jobs
```

Stop the stack without deleting data:

```bash
docker compose down
```

`docker compose down -v` also deletes the named volumes and is only for intentionally resetting the database and broker.

### Services and responsibilities

| Service    | Responsibility                                                        | Build / image                      | Host access                                                                                   | Persistent data           |
| ---------- | --------------------------------------------------------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------- |
| `web`      | Next.js UI, API routes, validation, and confirmed job publishing      | `apps/web/Dockerfile` (`runner`)   | `127.0.0.1:${WEB_PORT:-3000}:3000`                                                            | None                      |
| `worker`   | RabbitMQ consumer, job processing, retries/recovery, and DLQ handling | `services/worker/Dockerfile`       | None                                                                                          | None                      |
| `migrate`  | One-shot `prisma migrate deploy` before application services start    | `apps/web/Dockerfile` (`migrate`)  | None                                                                                          | None                      |
| `db`       | PostgreSQL 17 database                                                | `postgres:17-alpine`               | `127.0.0.1:${POSTGRES_PORT:-5433}:5432`                                                       | `queuedesk_postgres_data` |
| `rabbitmq` | RabbitMQ 4.4.2 broker and management UI                               | `rabbitmq:4.4.2-management-alpine` | `127.0.0.1:${RABBITMQ_PORT:-5672}:5672`, `127.0.0.1:${RABBITMQ_MANAGEMENT_PORT:-15672}:15672` | `queuedesk_rabbitmq_data` |

Only the web app is published for browser access. Worker and migration containers publish no ports. PostgreSQL and RabbitMQ bind to loopback on the host for local inspection and tooling; they are not exposed publicly by default. All services attach to the explicit `queuedesk` bridge network, and containers communicate by service name (`db:5432`, `rabbitmq:5672`, and `web:3000`). Compose constructs the containers' `DATABASE_URL` and `RABBITMQ_URL` from `POSTGRES_*` and `RABBITMQ_*` using those internal service names; host-oriented URLs in the root `.env` are not injected into the app containers.

The web and worker images are intentionally separate: `web` serves HTTP, runs the dashboard/API, and publishes messages, while `worker` owns consumption and background processing. They can restart, scale, and report health independently, and the worker has no public HTTP surface. The one-shot `migrate` service is separate again so schema deployment runs exactly once with `prisma migrate deploy` before either application starts.

### Dockerfiles and image contents

- `apps/web/Dockerfile` uses `base`, `deps`, `builder`, `migrate`, `prod-deps`, and `runner` stages. `deps` runs `bun install --frozen-lockfile` and `bunx --bun prisma generate`; `builder` runs `next build --webpack` under Bun; `migrate` invokes `bun run db:deploy`; `prod-deps` installs only `@queuedesk/web` production dependencies with lifecycle scripts skipped; `runner` copies only the built `.next` output, runtime configs, shared runtime files and generated Prisma client, and production dependencies. It runs `bun node_modules/next/dist/bin/next start` as `USER bun` on port `3000`.
- `services/worker/Dockerfile` uses `base`, `deps`, `prod-deps`, and `runner` stages. It installs the full workspace in `deps` to generate the Prisma client, then installs only `@queuedesk/worker` production dependencies in `prod-deps` and copies only worker/shared TypeScript, the generated client, and production dependencies into `runner`. It runs `bun src/index.ts` as `USER bun` and has no exposed ports. The Prisma CLI is present only in build/migration stages, not in the final web or worker runtime images.
- Neither image contains `.env` files or embeds credentials. Application paths stay under `/app` in the workspace layout so Bun workspace links such as `@queuedesk/shared` resolve correctly. Both application images use Bun for build and runtime; no Node.js runtime fallback is installed.

### Health checks, startup order, and migrations

- `db` checks `pg_isready`; `rabbitmq` checks `rabbitmq-diagnostics -q ping`; `web` checks `GET /api/jobs` with `bun -e fetch(...)`; `worker` checks that its heartbeat file (`WORKER_HEALTH_FILE`, default `/tmp/worker-healthy`) was updated within the last 15 seconds. The worker writes that file immediately after its consumer is ready and refreshes it every 5 seconds; it removes the file on graceful shutdown.
- `migrate` depends on `db` being healthy. `web` and `worker` depend on `db` and `rabbitmq` being healthy and on `migrate` completing successfully (`service_completed_successfully`). If migration fails, application services are not started. Compose runs `migrate` again on each `docker compose up`; an already-migrated database reports no pending migrations and exits `0`.
- Migrations are applied from committed files under `prisma/migrations/` with `bun run db:deploy` (`prisma migrate deploy`). The Compose migration flow never uses `prisma db push`, and only one migration container runs in the normal startup path, avoiding concurrent migration attempts. Use `bun run db:migrate` only while developing a new migration locally; commit the generated migration and let `migrate` deploy it in Docker. To run migrations manually against a running stack, use `docker compose run --rm migrate`.

### Data persistence and verification

The named volumes `queuedesk_postgres_data` and `queuedesk_rabbitmq_data` are mounted at PostgreSQL's and RabbitMQ's data directories. `docker compose down` and `docker compose up -d` recreate containers and the network but preserve jobs, the M3 queue topology, and durable DLQ messages. `docker compose restart rabbitmq` preserves durable queues and messages, and the worker reconnect logic recreates its consumer. Use `docker compose down -v` only when you intentionally want to erase both stores. M4 verification results, including full-stack restart, worker stop/start, broker restart, fresh-database migration, and non-root checks, are recorded in [docs/PROGRESS.md](docs/PROGRESS.md).

### Docker troubleshooting

- **Port already in use:** adjust `WEB_PORT`, `POSTGRES_PORT`, `RABBITMQ_PORT`, or `RABBITMQ_MANAGEMENT_PORT` in `.env`. If you change the host PostgreSQL port, update the host-side `DATABASE_URL` used by local Bun tools as well; container URLs use `db:5432` and are derived separately.
- **Startup or health failures:** inspect `docker compose ps` and `docker compose logs migrate web worker db rabbitmq`. A failed `migrate` service blocks web/worker startup by design; fix the database connection or migration error and rerun `docker compose up -d` (or `docker compose up --build -d` after code/image changes).
- **Stale image after dependency changes:** run `docker compose build --no-cache web worker migrate`, then `docker compose up -d`. The lockfile is copied before `bun install --frozen-lockfile`, so dependency changes require an image rebuild.
- **Queue declaration error from an old broker:** an M2-only `report-jobs` queue lacks the M3 dead-letter arguments and RabbitMQ rejects redeclaring it with different arguments. If that queue is empty and safe to discard, delete it once or recreate the broker volume; never delete queued work you need to preserve. See the M3 upgrade note below.
- **Local tests versus Compose:** Vitest integration tests still use the host `.env` and the Compose `db` service mapped to `127.0.0.1:5433`; they do not run inside the application containers. Stop the web container if you want to run a host development server on port `3000` simultaneously.

## Scripts

Run these from the repository root:

| Command                | Description                                                       |
| ---------------------- | ----------------------------------------------------------------- |
| `bun run dev`          | Start the Next.js development server under Bun                    |
| `bun run worker:dev`   | Start the worker in watch mode under Bun                          |
| `bun run worker:start` | Start the standalone worker once under Bun                        |
| `bun run build`        | Build the web application for production under Bun                |
| `bun run start`        | Start the production web build under Bun                          |
| `bun run lint`         | Lint the web, shared, and worker workspaces with ESLint           |
| `bun run typecheck`    | Type-check the web, shared, and worker workspaces with TypeScript |
| `bun run test`         | Run all Vitest suites for the web, shared, and worker workspaces  |
| `bun run format`       | Format the repository with Prettier                               |
| `bun run format:check` | Check formatting without writing changes                          |
| `bun run db:generate`  | Regenerate the shared Prisma client                               |
| `bun run db:migrate`   | Create or apply development migrations with `prisma migrate`      |
| `bun run db:deploy`    | Apply committed migrations without creating new ones              |
| `bun run db:studio`    | Open Prisma Studio                                                |

All scripts invoke their tools through Bun. Next.js runs in webpack mode with Tailwind CSS's PostCSS plugin because Turbopack's loader pool spawns Node.js; webpack mode keeps the local dev, build, start, and tests under Bun. The web server, worker, and build tooling run on Bun without a Node.js runtime fallback.

The worker loads the root `.env` explicitly before connecting to PostgreSQL and RabbitMQ. Send `SIGINT` or `SIGTERM` (for example, `Ctrl+C`) to stop it gracefully: the consumer stops accepting deliveries, waits for in-flight work to finish, closes its RabbitMQ channel and connection, and disconnects Prisma.

## Database

`compose.yaml` defines a PostgreSQL 17 service named `db` with a health check and the named volume (`queuedesk_postgres_data`). Stopping or recreating the container with `docker compose down` and `docker compose up -d db` preserves data. Use `docker compose down -v` only when you intentionally want to delete the database and broker volumes.

The committed migrations create the `Job` table, its indexes, and the M3 `processingOwner`/`leaseExpiresAt` recovery fields and lease index. Use `bun run db:deploy` to apply existing migrations, or `bun run db:migrate` while developing a new schema change; in containers, the one-shot `migrate` service runs `bun run db:deploy` before `web` and `worker` start. `bun run db:generate` refreshes the Prisma client generated into `packages/shared/src/generated/prisma` (ignored by Git and regenerated by `postinstall`). The web app and worker both use this shared client; Docker images generate it during their build stages because the generated directory is not committed or copied from the host.

API and worker tests run against the local PostgreSQL database and require `.env` plus a healthy `db` service. The tests clean up the rows they create. Automated tests use mocks for the RabbitMQ boundary; the real broker workflow is verified manually and recorded in `docs/PROGRESS.md`.

## RabbitMQ and job processing

`compose.yaml` also defines a RabbitMQ `4.4.2-management-alpine` service named `rabbitmq` with a health check, the management UI, and the named volume (`queuedesk_rabbitmq_data`). Both `db` and `rabbitmq` bind to `127.0.0.1` on the host.

The shared contract in `packages/shared/src/job-message.ts` is a strict versioned message:

```json
{
  "version": 1,
  "jobId": "6f9619ff-8b86-4d01-b42d-00cf4fc964ff"
}
```

RabbitMQ topology and settings:

- The main queue (`RABBITMQ_QUEUE`, default `report-jobs`), retry queue (`RABBITMQ_RETRY_QUEUE`, default `report-jobs-retry`), dead-letter queue (`RABBITMQ_DLQ`, default `report-jobs-dlq`), and direct durable dead-letter exchange `queuedesk.jobs.dlx` are all durable.
- The main queue declares `x-dead-letter-exchange=queuedesk.jobs.dlx` and `x-dead-letter-routing-key=job.dead`. The DLQ is bound to that exchange with routing key `job.dead`.
- The retry queue declares a 5,000 ms message TTL and dead-letters expired messages back to the main queue through the default exchange. Retry messages therefore wait about 5 seconds before the next attempt instead of forming an immediate hot loop.
- `JOB_MAX_ATTEMPTS` (default `3`) limits processing attempts. Processing leases last 10,000 ms. Both are documented constants/defaults; only the attempt limit is configurable through the environment.
- Both the publisher and worker assert the topology before publishing or consuming. Duplicate, retry, and DLQ queue names are validated so they cannot collapse into one queue.

Processing flow:

1. `POST /api/jobs` validates the request and inserts a `PENDING` job in PostgreSQL.
2. The web publisher asserts the full durable topology on an `amqplib` confirm channel and publishes the JSON message as a persistent message with publisher confirmation.
3. The API returns the created `PENDING` job without waiting for report generation.
4. The worker consumes with `noAck: false`, prefetch `1`, and a confirm channel. It parses and validates the message contract; invalid JSON or contract-invalid messages are logged and nacked without requeue so the main queue routes them to the DLQ. Valid messages for missing jobs are logged and acknowledged.
5. The worker reads the job and skips duplicate messages for terminal jobs (`COMPLETED` or `FAILED`) without changing stored state.
6. For `PENDING` jobs, or `PROCESSING` jobs whose 10-second lease is null or expired, the worker claims the job with a conditional update: `PROCESSING`, `attempts + 1`, `startedAt`, `processingOwner`, and a new `leaseExpiresAt`. If another worker holds an active lease, the duplicate is deferred to the retry queue without changing the job.
7. The worker generates a deterministic sample report. A retryable failure with attempts remaining updates the job back to `PENDING` and returns a retrying outcome; reaching `JOB_MAX_ATTEMPTS` marks it `FAILED` with `The report could not be generated after the maximum number of attempts.` and a terminal-failure outcome. Non-retryable report input/generation failures mark the job `FAILED` immediately with `The report could not be generated.` and a terminal-failure outcome.
8. For a retrying or deferred outcome, the consumer publishes the message to the retry queue on the confirm channel and waits for publish confirmation before acknowledging the original delivery. If that publish fails, the original delivery is nacked with requeue enabled. After the TTL, RabbitMQ dead-letters the retry message back to the main queue for the next attempt.
9. For a terminal-failure outcome, the job row is already `FAILED`; the consumer nacks the original delivery without requeue so the main queue routes it to the DLQ. For success or skipped/missing messages, it acknowledges only after the corresponding PostgreSQL work is complete. Successful completion is a fenced conditional update keyed by job ID, status, attempt number, and processing owner, so a worker that lost its claim cannot overwrite the result.
10. Unexpected processor/database exceptions are logged and scheduled through the retry queue instead of immediately requeuing. Active leases make duplicate deliveries wait for the retry queue, and stale leases are reclaimed on a later delivery or after the original worker dies.

Failure simulation is optional and stored inside `input.options` for development and tests:

- `simulateFailure: "transient"` fails retryably on attempt 1 only; attempt 2 succeeds.
- `simulateFailure: "permanent"` fails retryably on every attempt until `JOB_MAX_ATTEMPTS` is reached, then the job becomes `FAILED` and the message is routed to the DLQ.
- Omitting `simulateFailure` processes the job normally. Invalid report input remains non-retryable and goes directly to `FAILED`/DLQ.

If RabbitMQ publishing fails after the job row is created, the API marks the job `FAILED` with the safe message `The job could not be queued for processing. Please try again.` and returns `503` with error code `JOB_ENQUEUE_FAILED`. The dashboard also shows the persisted failure.

The worker uses `amqplib` recovery with unlimited reconnection attempts, bounded exponential backoff, and a `setup` callback that recreates the confirm channel and consumer (and reasserts topology) after every reconnect. On `SIGINT`/`SIGTERM`, it stops accepting deliveries, waits for in-flight work, closes the consumer/channel/connection, and disconnects Prisma.

### Upgrading an existing M2 broker

M3 adds queue arguments to `report-jobs` (`x-dead-letter-exchange` and `x-dead-letter-routing-key`) and creates the retry queue, DLQ, and `queuedesk.jobs.dlx` exchange. RabbitMQ rejects redeclaring an existing queue with different arguments (`PRECONDITION_FAILED`). For a local M2-only broker whose `report-jobs` queue is empty or can be discarded, delete that queue once before starting M3 (for example with the management UI or `DELETE /api/queues/%2F/report-jobs`), then start the web app/worker so the M3 topology is declared; alternatively recreate the local RabbitMQ volume. Do not delete queues containing work you need to preserve—drain or migrate them first.

Crash windows and delivery semantics:

- Delivery is at-least-once with idempotency and recovery safeguards, not exactly-once. A crash can duplicate a delivery, but conditional claims/fences, terminal-state skips, and active-lease deferral prevent duplicate result writes.
- If the process stops after inserting a job but before publishing, the job can remain `PENDING` without a queued message. If a publish is accepted but its confirmation is lost, the API can mark the job `FAILED` while a message is still delivered later; the worker skips already-`FAILED` jobs.
- If the worker dies after claiming `PROCESSING` but before saving a result or acking, RabbitMQ redelivers the unacknowledged message after the connection closes. The job lease expires after 10 seconds (or is already expired), and the redelivered message reclaims the stale `PROCESSING` job with a new attempt.
- If the worker dies after publishing a retry message but before acking the original, both copies may be delivered; one completes/skips and the other is deferred or skipped without corrupting state.
- If the worker dies after committing `FAILED` but before its terminal `nack`, the redelivered message is skipped and acknowledged by the terminal-state check, so that crash window can omit a DLQ copy even though the database state is correct. The DLQ is not a transactional outbox.
- The retry delay and processing lease are fixed constants (5,000 ms and 10,000 ms). The DLQ has no replay API/UI in M3; inspect or republish messages through RabbitMQ tooling.

The worker writes one JSON log object per line for startup, received messages, state transitions, retries, recovery, dead-lettering, acknowledgements, duplicate skips, malformed messages, reconnects, errors, and shutdown. Info logs go to stdout; warnings and errors go to stderr.

## API

| Method | Path             | Behavior                                                                                                                                                                                                   |
| ------ | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/api/jobs`      | Returns `{ jobs }` ordered newest first.                                                                                                                                                                   |
| `POST` | `/api/jobs`      | Validates `{ name, options: { recordCount, simulateFailure? } }`, creates a `PENDING` job, publishes its message, and returns the job with `201`. On publish failure, marks it `FAILED` and returns `503`. |
| `GET`  | `/api/jobs/[id]` | Returns one job by UUID.                                                                                                                                                                                   |

Request validation is strict: `name` is trimmed and must be 1–100 characters; `options.recordCount` must be an integer from 1 to 10,000; and optional `options.simulateFailure` must be `"transient"` or `"permanent"`. Errors use the shape `{ error: { code, message, details? } }`.

## Environment variables

See [.env.example](.env.example) for the variables used across the project:

- `POSTGRES_*`, `POSTGRES_PORT`, and `DATABASE_URL` configure PostgreSQL, its host port binding, and the shared Prisma client for local tools.
- `WEB_PORT` sets the host loopback port published to the Compose `web` container (default `3000`).
- `RABBITMQ_USER`, `RABBITMQ_PASSWORD`, `RABBITMQ_PORT`, and `RABBITMQ_MANAGEMENT_PORT` configure the Compose RabbitMQ service and host port bindings.
- `RABBITMQ_URL` and `RABBITMQ_QUEUE` configure the publisher and worker connection for host runs. The queue defaults to `report-jobs`. Inside Compose, application containers instead receive a service-name URL derived from `RABBITMQ_USER`, `RABBITMQ_PASSWORD`, and the queue variables.
- `RABBITMQ_RETRY_QUEUE` and `RABBITMQ_DLQ` configure the M3 retry and dead-letter queues. They default to `report-jobs-retry` and `report-jobs-dlq` and must be distinct from each other and from `RABBITMQ_QUEUE`.
- `JOB_MAX_ATTEMPTS` sets the positive integer attempt limit (default `3`) before a retryable failure becomes terminal and is routed to the DLQ.
- `NEXT_PUBLIC_APP_NAME` is the public display name.
- `WORKER_HEALTH_FILE` is the optional heartbeat file path used by the worker health check; the worker Dockerfile defaults it to `/tmp/worker-healthy`.

Variables are documented with local-development placeholder values only. Database and broker credentials must never be exposed through `NEXT_PUBLIC_*` variables. Keep Compose service credentials (`RABBITMQ_USER`/`RABBITMQ_PASSWORD`) and PostgreSQL credentials aligned with the URLs derived inside Compose and with local `DATABASE_URL`/`RABBITMQ_URL` when changing them. Dockerfile builds do not copy `.env` files; provide secrets at runtime through the environment or a secrets mechanism.
