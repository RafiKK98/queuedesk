# QueueDesk

QueueDesk is a small asynchronous job processing dashboard. Users submit report-generation jobs, follow their status, and inspect the result when processing completes.

The project is being built milestone by milestone with Bun, Next.js App Router, TypeScript, Tailwind CSS, PostgreSQL, Prisma, RabbitMQ, Docker Compose, and Jenkins. See [QUEUEDESK_PROJECT_PLAN.md](QUEUEDESK_PROJECT_PLAN.md) for the full project plan and [docs/PROGRESS.md](docs/PROGRESS.md) for milestone progress.

## Current status

**M0 — Project foundation**, **M1 — PostgreSQL and job CRUD**, and **M2 — RabbitMQ producer and worker** are complete.

- The Bun workspace, Next.js dashboard, and standalone Bun worker are runnable.
- PostgreSQL and RabbitMQ run in Docker Compose with persistent named volumes and health checks.
- Prisma manages the `Job` model and migrations through a shared client package.
- The API validates job requests, stores jobs in PostgreSQL, and publishes confirmed job messages to RabbitMQ.
- The worker consumes messages manually, generates deterministic sample reports, and updates job state and results in PostgreSQL.
- The dashboard polls job status and displays completed report results and failure messages.

Job messages are versioned and contain only the job ID; PostgreSQL remains the source of truth for job state. Retries, dead-letter handling, reconnection, application containers, and Jenkins are planned for later milestones.

## Repository layout

```text
queuedesk/
├── apps/web/                 Next.js web app, API routes, UI, and tests
├── services/worker/          Standalone Bun worker, processor, report generator, and tests
├── packages/shared/          Shared JobMessage contract, RabbitMQ settings, and Prisma client
├── prisma/                   Prisma schema migrations
├── docs/PROGRESS.md          Milestone log
├── compose.yaml              Local PostgreSQL and RabbitMQ services
├── prisma.config.ts          Prisma 7 configuration
├── .env.example              Local-development environment template
└── package.json              Root Bun workspace and scripts
```

## Prerequisites

- Bun 1.4.5 (pinned in `packageManager`)
- Docker Desktop or Docker Engine with Docker Compose
- Git

## Local setup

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

The Next.js, Vitest, Prisma, and worker configurations load the root `.env` file, so exported shell variables are not required for local development. Docker Compose reads `.env` from the repository root automatically.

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

The initial migration creates the `Job` table and its indexes. Use `bun run db:deploy` to apply existing migrations, or `bun run db:migrate` while developing a new schema change. `bun run db:generate` refreshes the Prisma client generated into `packages/shared/src/generated/prisma` (ignored by Git and regenerated by `postinstall`). The web app and worker both use this shared client.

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

Processing flow:

1. `POST /api/jobs` validates the request and inserts a `PENDING` job in PostgreSQL.
2. The web publisher asserts the durable `report-jobs` queue and publishes the JSON message as a persistent message with publisher confirms using an `amqplib` confirm channel.
3. The API returns the created `PENDING` job without waiting for report generation.
4. The worker consumes with `noAck: false` and prefetch `1`, validates the message contract, and reads the job from PostgreSQL.
5. The worker claims `PENDING` jobs with a conditional update to `PROCESSING`, increments `attempts`, and sets `startedAt`.
6. The worker generates a deterministic sample report from the job name and record count, stores the result, and marks the job `COMPLETED` with `completedAt` before manually acknowledging the message.
7. If report generation fails, the worker marks the job `FAILED` with a safe error message before acknowledging. Malformed JSON or contract violations are nacked without requeue, and missing job records are logged and acknowledged. Unexpected database or processing errors nack with requeue enabled so RabbitMQ redelivers the message.
8. Duplicate deliveries for jobs that are already `COMPLETED`, `FAILED`, or `PROCESSING` are logged and acknowledged without changing the stored state. Completed results are not overwritten.

If RabbitMQ publishing fails after the job row is created, the API marks the job `FAILED` with the safe message `The job could not be queued for processing. Please try again.` and returns `503` with error code `JOB_ENQUEUE_FAILED`. The dashboard also shows the persisted failure.

Known M2 limitations and the database-write/publish crash window:

- If the process stops after the job row is inserted but before publishing, the job can remain `PENDING` without a queued message. If a publish is actually accepted but its confirmation is lost, the job can be marked `FAILED` while a message is still delivered later; the worker skips already-`FAILED` jobs.
- If the worker stops after changing a job to `PROCESSING` but before saving the result, RabbitMQ redelivers the unacknowledged message after restart. M2 treats non-`PENDING` jobs as already handled, so the job can remain `PROCESSING`; M3 adds retry, recovery, and dead-letter handling.
- M2 does not add retries, a dead-letter queue, controlled failure simulation, or automatic RabbitMQ reconnection. A transient processing error is requeued immediately, which can retry without backoff; malformed messages are discarded because there is no DLQ yet.
- Delivery is at-least-once with idempotent completed-job handling, not exactly-once processing.

The worker writes one JSON log object per line for startup, received messages, state transitions, acknowledgements, duplicate skips, malformed messages, errors, and shutdown.

## API

| Method | Path             | Behavior                                                                                                                                                                                 |
| ------ | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/api/jobs`      | Returns `{ jobs }` ordered newest first.                                                                                                                                                 |
| `POST` | `/api/jobs`      | Validates `{ name, options: { recordCount } }`, creates a `PENDING` job, publishes its message, and returns the job with `201`. On publish failure, marks it `FAILED` and returns `503`. |
| `GET`  | `/api/jobs/[id]` | Returns one job by UUID.                                                                                                                                                                 |

Request validation is strict: `name` is trimmed and must be 1–100 characters, and `options.recordCount` must be an integer from 1 to 10,000. Errors use the shape `{ error: { code, message, details? } }`.

## Environment variables

See [.env.example](.env.example) for the variables used across the project:

- `POSTGRES_*` and `DATABASE_URL` configure PostgreSQL and the shared Prisma client.
- `RABBITMQ_USER`, `RABBITMQ_PASSWORD`, `RABBITMQ_PORT`, and `RABBITMQ_MANAGEMENT_PORT` configure the Compose RabbitMQ service and host port bindings.
- `RABBITMQ_URL` and `RABBITMQ_QUEUE` configure the publisher and worker connection. The queue defaults to `report-jobs`.
- `RABBITMQ_RETRY_QUEUE`, `RABBITMQ_DLQ`, and `JOB_MAX_ATTEMPTS` are reserved for M3 failure handling and are not used by M2.
- `NEXT_PUBLIC_APP_NAME` is the public display name.

Variables are documented with local-development placeholder values only. Database and broker credentials must never be exposed through `NEXT_PUBLIC_*` variables. Keep Compose service credentials (`RABBITMQ_USER`/`RABBITMQ_PASSWORD`) aligned with `RABBITMQ_URL` when changing them.
