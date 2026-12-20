# QueueDesk

QueueDesk is a small asynchronous job processing dashboard. Users submit report-generation jobs, follow their status, and inspect the result when processing completes.

The project is being built milestone by milestone with Bun, Next.js App Router, TypeScript, Tailwind CSS, PostgreSQL, Prisma, RabbitMQ, Docker Compose, and Jenkins. See [QUEUEDESK_PROJECT_PLAN.md](QUEUEDESK_PROJECT_PLAN.md) for the full project plan and [docs/PROGRESS.md](docs/PROGRESS.md) for milestone progress.

## Current status

**M0 — Project foundation** and **M1 — PostgreSQL and job CRUD** are complete.

- The Bun workspace and Next.js dashboard are runnable under Bun.
- PostgreSQL runs in Docker Compose with persistent storage.
- Prisma manages the `Job` model and migrations.
- The API validates job requests with Zod and stores jobs in PostgreSQL.
- The dashboard can submit jobs and read the stored job list and details.

Jobs stay in `PENDING` after creation. RabbitMQ, the background worker, and Docker Compose application services are planned for later milestones.

## Repository layout

```text
queuedesk/
├── apps/web/                 Next.js web app, API routes, UI, and tests
├── services/worker/          Standalone worker placeholder (M2+)
├── packages/shared/          Shared TypeScript modules placeholder
├── prisma/                   Prisma schema and committed migrations
├── docs/PROGRESS.md          Milestone log
├── compose.yaml              Local PostgreSQL service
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
docker compose up -d db
bun run db:deploy
bun run dev
```

On PowerShell, use `Copy-Item .env.example .env` instead of `cp`.

Wait for the database container to become healthy (`docker compose ps` should show `healthy`) before applying migrations or starting the app. Then open [http://localhost:3000](http://localhost:3000) to view the dashboard.

The example environment publishes PostgreSQL on host port `5433` by default to avoid conflicting with a locally installed PostgreSQL server on `5432`. If `5433` is unavailable, change `POSTGRES_PORT` and the matching port in `DATABASE_URL` in `.env`. Local `.env` files are ignored by Git and must never be committed.

The Next.js, Vitest, and Prisma configurations load the root `.env` file, so exported shell variables are not required for local development. Docker Compose reads `.env` from the repository root automatically.

## Scripts

Run these from the repository root:

| Command                | Description                                                  |
| ---------------------- | ------------------------------------------------------------ |
| `bun run dev`          | Start the Next.js development server under Bun               |
| `bun run build`        | Build the web application for production under Bun           |
| `bun run start`        | Start the production web build under Bun                     |
| `bun run lint`         | Lint the web workspace with ESLint                           |
| `bun run typecheck`    | Type-check the web workspace with TypeScript                 |
| `bun run test`         | Run API and validation tests with Vitest                     |
| `bun run format`       | Format the repository with Prettier                          |
| `bun run format:check` | Check formatting without writing changes                     |
| `bun run db:generate`  | Regenerate the Prisma client                                 |
| `bun run db:migrate`   | Create or apply development migrations with `prisma migrate` |
| `bun run db:deploy`    | Apply committed migrations without creating new ones         |
| `bun run db:studio`    | Open Prisma Studio                                           |

All scripts invoke their tools through Bun. Next.js runs in webpack mode with Tailwind CSS's PostCSS plugin because Turbopack's loader pool spawns Node.js; webpack mode keeps the local dev, build, and start runtime under Bun. The application server, build workers, and tests run on Bun without a Node.js runtime fallback.

## Database

`compose.yaml` defines a PostgreSQL 17 service named `db` with a health check and a named volume (`queuedesk_postgres_data`). Stopping or recreating the container with `docker compose down` and `docker compose up -d db` preserves data. Use `docker compose down -v` only when you intentionally want to delete the database volume.

The initial migration creates the `Job` table and its indexes. Use `bun run db:deploy` to apply existing migrations, or `bun run db:migrate` while developing a new schema change. `bun run db:generate` refreshes the generated Prisma client after schema changes.

API tests run against the local PostgreSQL database and require `.env` plus a healthy `db` service. The tests clean up the rows they create.

## API

| Method | Path             | Behavior                                                                                         |
| ------ | ---------------- | ------------------------------------------------------------------------------------------------ |
| `GET`  | `/api/jobs`      | Returns `{ jobs }` ordered newest first.                                                         |
| `POST` | `/api/jobs`      | Validates `{ name, options: { recordCount } }` and returns the created `PENDING` job with `201`. |
| `GET`  | `/api/jobs/[id]` | Returns one job by UUID.                                                                         |

Request validation is strict: `name` is trimmed and must be 1–100 characters, and `options.recordCount` must be an integer from 1 to 10,000. Errors use the shape `{ error: { code, message, details? } }`.

## Environment variables

See [.env.example](.env.example) for the variables used across the project. M1 uses the `POSTGRES_*` and `DATABASE_URL` variables; RabbitMQ and worker variables are placeholders for M2. Variables are documented with local-development placeholder values only; database and broker credentials must never be exposed through `NEXT_PUBLIC_*` variables.
