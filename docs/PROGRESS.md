# QueueDesk Progress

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

- Verified Next.js `16.5.3`, React `19.3.1`, Tailwind CSS `4.3.3` with `@tailwindcss/turbopack`, ESLint `10`, TypeScript `5`, and Prettier `3.10.3` under Bun `1.4.5` via lint, typecheck, build, and a live dev-server request.
- Kept the M0 dashboard shell static; no API routes, database, broker, worker, or Docker configuration were added ahead of their milestones.
- Added `QUEUEDESK_PROJECT_PLAN.md` to `.prettierignore` so Prettier does not rewrite the source-of-truth plan.
- Kept `.env.example` tracked while ignoring all other `.env` files.

### Next milestone

M1 — PostgreSQL and job CRUD (not started).
