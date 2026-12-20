# QueueDesk

QueueDesk is a small asynchronous job processing dashboard. Users submit report-generation jobs, follow their status, and inspect the result when processing completes.

The project is being built milestone by milestone with Bun, Next.js App Router, TypeScript, Tailwind CSS, PostgreSQL, Prisma, RabbitMQ, Docker Compose, and Jenkins. See [QUEUEDESK_PROJECT_PLAN.md](QUEUEDESK_PROJECT_PLAN.md) for the full project plan and [docs/PROGRESS.md](docs/PROGRESS.md) for milestone progress.

## Current status

**M0 — Project foundation** is complete. The repository contains a Bun workspace and a runnable Next.js dashboard shell. PostgreSQL, RabbitMQ, the worker, and Docker Compose are planned for later milestones.

## Repository layout

```text
queuedesk/
├── apps/web/            Next.js web application
├── services/worker/     Standalone worker placeholder
├── packages/shared/     Shared TypeScript modules placeholder
├── prisma/              Prisma schema and migrations placeholder
├── infra/               Docker and Jenkins configuration placeholder
├── docs/PROGRESS.md     Milestone log
├── .env.example         Local-development environment placeholders
└── package.json         Root Bun workspace and scripts
```

## Prerequisites

- Bun 1.4.5 (pinned in `packageManager`)
- Git

## Local setup

```bash
bun install --frozen-lockfile
cp .env.example .env
bun run dev
```

On PowerShell, use `Copy-Item .env.example .env` instead of `cp`.

Open [http://localhost:3000](http://localhost:3000) to view the dashboard.

`.env.example` contains local-development placeholder credentials only. Replace them in any shared environment. Local `.env` files are ignored by Git and must never be committed.

## Scripts

Run these from the repository root:

| Command                | Description                                  |
| ---------------------- | -------------------------------------------- |
| `bun run dev`          | Start the Next.js development server         |
| `bun run build`        | Build the web application for production     |
| `bun run start`        | Start the production web build               |
| `bun run lint`         | Lint the web workspace with ESLint           |
| `bun run typecheck`    | Type-check the web workspace with TypeScript |
| `bun run format`       | Format the repository with Prettier          |
| `bun run format:check` | Check formatting without writing changes     |

## Environment variables

See [.env.example](.env.example) for the variables planned across the project. Variables are documented with local-development values only; database and broker credentials must never be exposed through `NEXT_PUBLIC_*` variables.
