# QueueDesk Progress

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
