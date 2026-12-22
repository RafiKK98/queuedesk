# QueueDesk Progress

## M6 — Testing, polish, and resume readiness (completed)

### Completed work

- Added `scripts/smoke-test.ts` and root `bun run smoke`:
  - Submits three jobs through the live HTTP API and polls `GET /api/jobs/[id]` until terminal state.
  - Verifies a normal 12-record job (`COMPLETED`, attempt 1), a transient-failure 8-record job (`COMPLETED`, attempt 2 after the retry TTL), and a permanent-failure 5-record job (`FAILED`, attempt 3, maximum-attempts message, null result, DLQ delivery).
  - Validates report name, record count, currency, summary numeric fields, and result row count for completed jobs.
  - Supports `SMOKE_BASE_URL`, `SMOKE_TIMEOUT_MS`, `SMOKE_POLL_INTERVAL_MS`, and `SMOKE_MAX_ATTEMPTS`; leaves its jobs/DLQ message for inspection because the API intentionally has no delete endpoint.
- Added focused test coverage while preserving the existing suites:
  - API route validation now explicitly rejects an invalid `simulateFailure` value through the HTTP route.
  - Worker processor test verifies a `PENDING` job already at the attempt limit becomes `FAILED` without invoking report generation.
  - Final suite count: 98 tests across 11 files — web 36, shared 16, worker 46.
- Polished dashboard loading, empty, error, and accessibility states:
  - Replaced the outdated M0/M1 empty-state copy with instructions for submitting a job and watching live updates.
  - Added animated loading skeletons with `role="status"`, `sr-only` text, and live-region count status in the job list and detail panel.
  - Added a clear initial-load error heading and preserved retry banners for refresh failures; job detail refresh errors now also include a Retry button.
  - Added selected-row state, `aria-pressed`, and `aria-controls` wiring between job buttons and the detail panel; added `aria-busy`, `required`, and explicit `aria-label` for result JSON; preserved responsive layout.
- Added a Mermaid architecture diagram, dashboard and RabbitMQ management UI screenshots, README smoke-test/Jenkins/testing/known-limitations sections, and updated the README status and repository layout for M5/M6.
- Extended `Jenkinsfile` from 9 to 10 stages with an isolated full-stack smoke stage:
  - Runs a temporary Compose project `queuedesk-ci-smoke` on alternate host ports (`3100`, `5434`, `5673`, `15673`) so it does not collide with the developer stack.
  - Waits for healthy `web` and `worker`, runs `bun run smoke` against `host.docker.internal:3100`, and removes its containers/volumes and local smoke images in an exit trap.
  - Removed the unsafe global `docker system prune -f --filter "until=24h"` from the `post` section; no unrelated Docker resources are deleted.
  - Serialized builds with `disableConcurrentBuilds()` so overlapping Poll SCM detections cannot share a workspace or temporary smoke stack.
- Updated the Jenkins image and repository line-ending policy:
  - `infra/jenkins/Dockerfile` now installs `docker-compose-plugin` alongside the Docker CLI and Buildx plugin, and stage 2 prints `docker compose version`; the first M6 Jenkins run failed because the old image lacked the Compose subcommand.
  - Added `.gitattributes` (`* text=auto eol=lf`, `*.png binary`) so a fresh Windows clone with `core.autocrlf=true` keeps LF endings and passes `bun run format:check`.
- Adjusted Jenkins init/Compose defaults:
  - `01-trigger-build.groovy` now schedules only an initial build when the job has no previous builds; subsequent runs are triggered by Poll SCM on `main`.
  - `infra/jenkins/compose.yaml` defaults `JENKINS_REPO_URL` to `/workspace/queuedesk`, matching `infra/jenkins/.env.example`.
- Captured committed evidence under `docs/screenshots/`:
  - `dashboard.png` shows completed, retried, and failed jobs plus the form, status cards, and detail panel.
  - `rabbitmq-management.png` shows the three durable queues and the permanent-failure DLQ message.

### Commands run

| Command                                                   | Result                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `bun install --frozen-lockfile`                           | Passed; checked 516 installs across 629 packages with no changes and regenerated the Prisma client.                                                                                                                                                                                                                                                                                                                                        |
| `bun run lint`                                            | Passed with no ESLint errors across web, shared, and worker (same harmless Next.js config warnings for non-Next workspaces).                                                                                                                                                                                                                                                                                                               |
| `bun run typecheck`                                       | Passed for web, shared, and worker with no TypeScript errors.                                                                                                                                                                                                                                                                                                                                                                              |
| `bun run test`                                            | Passed; 11 test files / 98 tests total: web 36, shared 16, worker 46.                                                                                                                                                                                                                                                                                                                                                                      |
| `bun run format` / `bun run format:check`                 | Repository formatted; final formatting check passed.                                                                                                                                                                                                                                                                                                                                                                                       |
| `bun run build`                                           | Passed; Next.js `16.5.3` webpack production build compiled `/`, `/api/jobs`, and `/api/jobs/[id]` under Bun.                                                                                                                                                                                                                                                                                                                               |
| `docker compose up --build -d`                            | Rebuilt web/worker/migrate with the M6 UI changes; `db`, `rabbitmq`, `web`, and `worker` became healthy and `migrate` exited `0`.                                                                                                                                                                                                                                                                                                          |
| `bun run smoke`                                           | Passed against the running Compose stack: `Quarterly sales report` completed in 1 attempt, `Transient retry report` completed in 2 attempts, and `Permanent failure report` failed after 3 attempts.                                                                                                                                                                                                                                       |
| RabbitMQ queue inspection (`rabbitmqctl list_queues ...`) | Confirmed `report-jobs` had 0 messages/1 consumer, `report-jobs-retry` had 0 messages, and `report-jobs-dlq` had exactly 1 persistent message after the smoke run.                                                                                                                                                                                                                                                                         |
| Headless Chrome screenshots                               | Captured `docs/screenshots/dashboard.png` (1440×1200) and authenticated `docs/screenshots/rabbitmq-management.png` (1440×1000) from the live stack.                                                                                                                                                                                                                                                                                        |
| Jenkins rebuild + Poll SCM builds #16/#17                 | Rebuilt the Jenkins image with the Compose plugin; Poll SCM automatically detected commits `76f2d95` and `cce528d`. Both builds passed all 10 stages, including lint, typecheck, 98 tests, web build, both image builds, and the isolated Compose smoke test.                                                                                                                                                                              |
| Clean-checkout static verification                        | Fresh clone of `cce528d` with `.env.example` copied to `.env`; `bun install --frozen-lockfile` installed 510 packages and generated Prisma Client, and `lint`, `typecheck`, `test` (11 files / 98 tests), `format:check`, and `build` all passed.                                                                                                                                                                                          |
| Clean-checkout full-stack smoke                           | In the same clone, `docker compose -p queuedesk-clean-check up --build -d` on alternate ports `3200`/`5435`/`5674`/`15674` brought `web` and `worker` to healthy with `migrate` exiting `0`; `bun run smoke` verified normal (1 attempt), retried (2 attempts), and permanent-failure (3 attempts) jobs. The temporary project, volumes, network, and images were removed afterward; the developer stack and named volumes were untouched. |

### Acceptance criteria status

- All checks pass locally and in Jenkins — **Passed**: local lint/typecheck/test/format/build and clean-checkout checks passed; Poll SCM-triggered Jenkins builds #16 and #17 passed all 10 stages, including the isolated smoke test (see the Jenkins verification row above).
- A reviewer can run the project by following the README — **Passed**: a fresh clone followed the documented `.env.example`, install, checks, and clean Compose smoke flow on alternate ports; the clean stack and its volumes were removed without touching the developer stack (see the clean-checkout rows above). `.gitattributes` keeps Prettier's LF requirement stable on Windows clones.
- The README explains the message lifecycle and failure handling — **Passed**: architecture diagram, processing flow, retry/DLQ/lease behavior, failure simulation, crash windows, environment variables, commands, Jenkins pipeline, troubleshooting, and known limitations are documented.
- Screenshots and architecture diagram are included — **Passed**: Mermaid architecture diagram and both PNG captures are committed under `docs/`.
- The user can demonstrate one successful job and one failed/retried job — **Passed**: `bun run smoke` creates and verifies all three scenarios; the dashboard screenshot shows the resulting `COMPLETED` and `FAILED` jobs, and the RabbitMQ screenshot shows the DLQ message.

### Decisions

- Kept the existing extensive M2–M5 test suites and added only edge cases that were not already covered (route-level invalid simulation and exhausted `PENDING` attempts) rather than duplicating lifecycle tests.
- Made the smoke test HTTP-only so it works the same against local `bun run dev` + worker processes and against the full Compose stack, and made Jenkins run it in a disposable Compose project with alternate ports to avoid touching the developer's named volumes.
- Removed the global Docker prune from Jenkins instead of narrowing it with broad filters; the smoke stage cleans only its own explicitly named project resources and images, while CI-built images remain tagged by commit SHA and `latest`.
- Kept the M5 Jenkins local-learning trigger model (Poll SCM against a mounted repository) and documented the GitHub webhook limitation rather than pretending a localhost Jenkins can receive GitHub webhooks without a public endpoint.
- Updated the dashboard incrementally without new runtime dependencies or a visual redesign, keeping the existing installation/validation model.
- Added `docker-compose-plugin` to the Jenkins image and `disableConcurrentBuilds()` to the Pipeline after the first M6 CI attempt exposed a missing Compose subcommand and overlapping SCM-triggered builds; clean-clone formatting also exposed CRLF conversion on Windows, fixed with `.gitattributes`.

### Known limitations

- No committed browser end-to-end or visual-regression test suite; screenshots are static captures from headless Chrome and live behavior is verified by the smoke test plus API/worker tests.
- The Jenkins smoke stage uses fixed alternate host ports (`3100`, `5434`, `5673`, `15673`); a port conflict requires stopping a leftover smoke project or changing the stage variables. Remote GitHub webhook triggering, deployment, registry publishing, and hardened CI isolation are out of scope.
- The smoke test intentionally leaves demo rows and one DLQ message in the target deployment; reset volumes with `docker compose down -v` only when a full data reset is intended.
- Local-development credentials remain documented placeholders; the stack still has no application authentication, TLS, backup automation, or secrets manager.

### Next milestone

None — the project plan is complete through M6.

## M5 — Jenkins CI pipeline (completed)

### Completed work

- Added a separate local Jenkins Compose project under `infra/jenkins/`:
  - `Dockerfile` starts from pinned `jenkins/jenkins:2.580.3-jdk21`, copies the pinned `oven/bun:1.4.5` binary, installs the Docker CLI, Buildx, and Compose plugins (Compose added in M6), and installs only the direct plugins in `plugins.txt` (`git`, `workflow-aggregator`, `credentials-binding`, `github`, `pipeline-stage-view`; transitive dependencies resolved by `jenkins-plugin-cli`).
  - `compose.yaml` uses project name `queuedesk-jenkins`, named volume `queuedesk_jenkins_home`, loopback port `127.0.0.1:8080`, `/var/run/docker.sock` (with `group_add: ["0"]` for socket access), a read-only repository bind mount at `/workspace/queuedesk`, and `host.docker.internal` for the test database.
  - `init.groovy.d/00-queuedesk-init.groovy` creates the local admin security realm, stores `queuedesk-database-url` as a Jenkins string credential, and creates Pipeline job `queuedesk-ci` with lightweight SCM checkout from `main`, `Jenkinsfile`, and Poll SCM every minute.
  - `init.groovy.d/02-git-safe.groovy` and the Dockerfile configure Git safe directories for the mounted checkout; `JAVA_OPTS` enables `ALLOW_LOCAL_CHECKOUT`.
- Added root `Jenkinsfile` with stages for checkout, runtime info, frozen dependency install, lint, typecheck, credentialed tests, application build, Docker image builds, (M6) isolated end-to-end smoke, and post-build summary. Build history is capped at 10 and timeout at 30 minutes.
- Added `.env.example` for Jenkins admin/DB/repo settings; local `infra/jenkins/.env` is ignored by Git. No credentials are stored in `Jenkinsfile` or tracked files.
- Resolved local setup issues during M5: Jenkins XML trigger compatibility (switched to programmatic job creation), unsupported `ansiColor` option, Groovy branch interpolation, credential creation, local Git safe directories/checkout, and `host.docker.internal` database connectivity.
- Documented Jenkins setup, stages, credentials, local socket security caution, triggering, troubleshooting, and limitations in the README (refined in M6).

### Commands run

| Command                                                                                    | Result                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docker compose -f infra/jenkins/compose.yaml --env-file infra/jenkins/.env up --build -d` | Built the pinned Jenkins image with Bun/Docker CLI/plugins and started Jenkins with its named home volume; init scripts configured admin, credential, and Pipeline job. |
| Jenkins build `#4` (M5 implementation)                                                     | Passed all 9 M5 stages: frozen install, lint, typecheck, 96 tests, Next.js build, and both Docker image builds (`queuedesk-web`, `queuedesk-worker`).                   |

### Acceptance criteria status

- A commit pushed to the repository triggers the Jenkins pipeline — **Passed for the local setup**: Poll SCM polls the mounted `main` repository every minute and automatically triggered M6 builds #16 and #17 (see the M6 Jenkins verification row above). Remote GitHub webhook delivery requires a public Jenkins URL and is documented as a limitation.
- A failing test or lint check makes the pipeline fail — **Implemented**: lint, typecheck, test, build, image-build, and smoke are direct shell steps whose non-zero exits fail their stage and the build; the pipeline was verified on the successful path. (Not separately induced with a throwaway failing commit.)
- A successful run builds both application images — **Passed**: Jenkins build `#4` built `queuedesk-web` and `queuedesk-worker`; M6 builds #16 and #17 also built both.
- The pipeline can be explained stage by stage — **Passed**: README documents each stage and plugin purpose.
- Jenkins credentials, if any, are stored in Jenkins Credentials, not source control — **Passed**: `queuedesk-database-url` is created and stored in Jenkins Credentials; `JENKINS_ADMIN_PASSWORD`/`JENKINS_DATABASE_URL` come from the ignored local env file and are only injected into Jenkins.

### Decisions

- Used a separate Compose project so Jenkins can be started/stopped independently from the application stack while still learning Docker-socket-based CI access.
- Used programmatic Groovy job creation and a credential ID rather than XML job configuration or credentials in the Jenkinsfile.
- Used Poll SCM against a read-only local bind mount because a local Jenkins instance cannot receive GitHub webhooks without a public endpoint; GitHub integration remains documented rather than simulated.
- Used Jenkins Credentials binding only around the test stage so the database URL is not exposed to other stages; smoke stage creates its own isolated Compose database so it does not depend on or modify the developer's application data.

### Known limitations

- Docker socket access grants the Jenkins container host-level Docker privileges; this is a local-learning setup, not a hardened production CI architecture.
- No remote GitHub webhook, multi-agent build, artifact publishing, registry push, vulnerability scan, or deployment stage is configured.
- The pipeline tests never hold the database URL outside the test stage, but the local admin password and database URL are still plain environment values in the ignored `infra/jenkins/.env`.

### Next milestone

M6 — Testing, polish, and resume readiness (completed; see the M6 section above).

## M4 — Dockerization and production-like Compose stack (completed)

### Completed work

- Added production-oriented multi-stage Dockerfiles using pinned `oven/bun:1.4.5-alpine`:
  - `apps/web/Dockerfile`: `base`, `deps`, `builder`, `migrate`, `prod-deps`, and `runner` stages. Builds under Bun with `next build --webpack`, generates Prisma Client in the build stage, installs only `@queuedesk/web` production dependencies for the runner, and starts Next.js under Bun on port `3000`.
  - `services/worker/Dockerfile`: `base`, `deps`, `prod-deps`, and `runner` stages. Installs only `@queuedesk/worker` production dependencies for the runner, copies worker/shared source and the generated Prisma client, and starts `bun src/index.ts`.
  - Both final application images run as the non-root `bun` user (UID/GID `1000`) and contain no `.env` files or Prisma CLI; Prisma Client is generated inside the images instead of copied from the host.
- Added a root `.dockerignore` shared by both builds to exclude Git metadata, environment files, `node_modules`, Next.js build output, generated Prisma output, tests, docs, infra, local logs, and the Compose file from the build context.
- Extended `compose.yaml` into the full stack:
  - Added `web`, `worker`, and one-shot `migrate` services alongside `db` and `rabbitmq`.
  - Added an explicit `queuedesk` bridge network; containers use service names `db:5432` and `rabbitmq:5672`. Compose derives container `DATABASE_URL` and `RABBITMQ_URL` from `POSTGRES_*` and `RABBITMQ_*`; host-oriented `.env` URLs are not injected into containers.
  - Kept the existing named volumes `queuedesk_postgres_data` and `queuedesk_rabbitmq_data`.
  - Published only `web` for browser access on `127.0.0.1:${WEB_PORT:-3000}:3000`; kept PostgreSQL and RabbitMQ host ports bound to `127.0.0.1` for local tooling, and published no ports for `worker` or `migrate`.
  - Added health checks for `db`, `rabbitmq`, `web` (`GET /api/jobs`), and `worker` (heartbeat freshness); added `depends_on` health conditions and `service_completed_successfully` for `migrate`. `web` and `worker` run with `init: true`; `worker` has a 30-second stop grace period.
- Added the one-shot `migrate` Compose target using `bun run db:deploy` (`prisma migrate deploy`) against committed migrations. It depends only on a healthy `db`, receives only `DATABASE_URL`, and exits `0` when no migrations are pending; application containers wait for it before starting. No `prisma db push` workflow is used in Docker.
- Added worker heartbeat support in `services/worker/src/health.ts` and wired it into `services/worker/src/index.ts`:
  - Writes an ISO timestamp to `WORKER_HEALTH_FILE` immediately after consumer startup and every 5 seconds; the worker Dockerfile defaults the path to `/tmp/worker-healthy`.
  - Removes the heartbeat file on graceful shutdown. Added `services/worker/src/health.test.ts` tests for disabled and enabled heartbeat behavior.
- Updated `.env.example` with `WEB_PORT=3000` and updated `README.md` with Docker architecture, service responsibilities, Dockerfile stages, networking, volumes, health checks, migration strategy, commands, troubleshooting, environment variables, and separation rationale.
- Expanded automated tests to 96 passing tests across 11 files (2 new worker heartbeat tests).

### Commands run

| Command                                             | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docker compose config`                             | Valid Compose configuration; explicit `queuedesk_queuedesk` bridge network, named volumes, service-name URLs, health conditions, and no published worker/migrate ports.                                                                                                                                                                                                                                                                                                                      |
| `docker compose build web worker migrate`           | Built all three images from the root context with `bun install --frozen-lockfile`, Prisma Client generation, webpack-only Next.js production build, and filtered production installs; image sizes: web 1.21 GB, worker 619 MB, migrate 1.36 GB.                                                                                                                                                                                                                                              |
| `docker compose up -d` and `docker compose ps`      | Recreated infrastructure onto the explicit network while retaining the named volumes; `migrate` exited `0` (`No pending migrations to apply`); `db`, `rabbitmq`, `web`, and `worker` became healthy.                                                                                                                                                                                                                                                                                         |
| `docker compose up --build -d`                      | Documented clean-start command rebuilt images successfully (cache hits for unchanged layers), recreated/re-ran `migrate` (`Exited (0)`), and left `web`/`worker` running and healthy.                                                                                                                                                                                                                                                                                                        |
| `docker compose run --rm migrate`                   | Manual migration command ran with only `DATABASE_URL`, found 2 migrations and no pending migrations, and exited `0`.                                                                                                                                                                                                                                                                                                                                                                         |
| Fresh-database migration check                      | Created temporary database `queuedesk_m4_migration_test`, ran the `migrate` service against it, and confirmed both committed migrations applied (`20261220155536_init`, `20261221052305_add_job_processing_lease`), `Job` and `_prisma_migrations` exist, and both rows are finished; dropped the temporary database afterward.                                                                                                                                                              |
| Live browser/API and normal job                     | `GET /` returned HTTP `200` (13,608 bytes); `GET /api/jobs` returned `200`. Submitted `M4 Docker normal job` (25 records): `POST` returned `PENDING`, worker completed it with `attempts: 1` and a valid 25-record report, and queues returned to empty.                                                                                                                                                                                                                                     |
| Live transient retry job                            | Submitted `M4 Docker transient retry job` (12 records, `simulateFailure: "transient"`): completed with `attempts: 2` and a valid 12-record report after the 5-second retry queue delay.                                                                                                                                                                                                                                                                                                      |
| Live permanent failure job                          | Submitted `M4 Docker permanent failure job` (8 records, `simulateFailure: "permanent"`): final status `FAILED`, `attempts: 3`, error `The report could not be generated after the maximum number of attempts.`; `report-jobs-dlq` had 1 message with the persistent job message, and main/retry queues had 0 messages.                                                                                                                                                                       |
| Live worker-stop/start queue retention              | `docker compose stop worker` logged `SIGTERM`, consumer stopped, and graceful shutdown complete. Submitted `M4 Docker queued while worker stopped`: job stayed `PENDING` with `attempts: 0`; queue showed `report-jobs` messages `1` / consumers `0`. After `docker compose start worker`, the job completed with `attempts: 1` and 5 records; main queue returned to 0 messages / 1 consumer.                                                                                               |
| Live RabbitMQ restart/reconnect and DLQ persistence | Restarted `rabbitmq`; it returned healthy with `report-jobs` DLX/TTL arguments and DLQ count `1` preserved. Worker logged `CONNECTION_FORCED`, reconnect attempts with backoff, then new `Worker consumer ready`; submitted `M4 Docker after broker restart` (7 records), which completed with `attempts: 1` and 7 records.                                                                                                                                                                  |
| Live full-stack restart/data persistence            | Ran `docker compose down` (volumes remained: `queuedesk_postgres_data`, `queuedesk_rabbitmq_data`), then `docker compose up -d`. `web` and `worker` became healthy; all five test jobs retained their statuses/attempts (normal `COMPLETED`/1, transient `COMPLETED`/2, permanent `FAILED`/3, queued-while-stopped `COMPLETED`/1, after-broker-restart `COMPLETED`/1); DLQ still held 1 message and main queue had 0 messages / 1 consumer; `migrate` exited `0` with no pending migrations. |
| Non-root, port, and network checks                  | `docker compose exec web id` and `exec worker id` both returned `uid=1000(bun) gid=1000(bun)`; `docker top` showed UID `1000` for both Bun processes; image configs reported `User=bun`. Published ports were `127.0.0.1:3000` (`web`), `127.0.0.1:5433` (`db`), and `127.0.0.1:5672`/`15672` (`rabbitmq`); no ports exist for `worker`/`migrate`. Both apps were attached to `queuedesk_queuedesk`.                                                                                         |
| `bun run typecheck`                                 | Passed for web, shared, and worker with no TypeScript errors.                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `bun run lint`                                      | Passed with no ESLint errors across web, shared, and worker (same harmless Next.js config warnings for non-Next workspaces as M2/M3).                                                                                                                                                                                                                                                                                                                                                        |
| `bun run test`                                      | Passed; 11 test files / 96 tests total: web 35, shared 16, worker 45 (including 2 new heartbeat tests).                                                                                                                                                                                                                                                                                                                                                                                      |
| `bun run format` / `bun run format:check`           | Repository formatted; final formatting check passed.                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `bun run build`                                     | Passed; Next.js `16.5.3` webpack production build completed `/`, `/api/jobs`, and `/api/jobs/[id]` under Bun.                                                                                                                                                                                                                                                                                                                                                                                |
| Cleanup                                             | Deleted the 5 M4 live-verification jobs and purged the DLQ; `GET /api/jobs` returned 0 jobs, all queues had 0 messages, and `web`/`worker`/`db`/`rabbitmq` remained healthy in the running Compose stack.                                                                                                                                                                                                                                                                                    |

### Acceptance criteria status

- A developer can start the full stack from a clean checkout using documented Compose commands — **Passed**: `docker compose up --build -d` built from the root context (excluding host dependencies, env files, and generated files) and started the stack; the one-shot `migrate` applied both migrations to a fresh temporary database before app services started.
- Multi-stage Dockerfiles exist for web and worker — **Passed**: web uses `base`/`deps`/`builder`/`migrate`/`prod-deps`/`runner`; worker uses `base`/`deps`/`prod-deps`/`runner`; both install with `--frozen-lockfile` and generate Prisma Client during the build.
- Application containers run as non-root users — **Passed**: both processes run as UID/GID `1000` (`bun`), image configs specify `USER bun`, and no privileged capabilities are requested.
- Compose runs web, worker, PostgreSQL, and RabbitMQ with persistent named volumes — **Passed**: all five services are defined; PostgreSQL and RabbitMQ use the existing `queuedesk_postgres_data` and `queuedesk_rabbitmq_data` volumes, and data survived a full `down`/`up` cycle.
- Services are connected through an internal Compose network without public database/broker exposure by default — **Passed**: all containers join the explicit `queuedesk` bridge network; only web is published for browser use; PostgreSQL/RabbitMQ ports bind to `127.0.0.1` for local tooling; worker and migrate publish nothing.
- Services have health checks and healthy dependency conditions — **Passed**: db, RabbitMQ, web, and worker health checks and `depends_on` conditions are configured; `web` and `worker` waited for healthy db/RabbitMQ and successful migration completion.
- Migrations are applied intentionally with a documented safe workflow — **Passed**: the one-shot `migrate` service runs `prisma migrate deploy` against committed migrations; no `db push` flow exists in Compose; a fresh temporary database received both migrations in order.
- The web app is reachable from the host and can submit a job that the worker processes end to end — **Passed**: host HTTP returned `200`; a submitted job moved from `PENDING` to `COMPLETED` with a generated report in the worker container, with all state persisted in the PostgreSQL container.
- RabbitMQ retries, DLQ routing, worker recovery, and persistence still work under containers — **Passed**: transient failure completed on attempt 2; permanent failure became `FAILED` after 3 attempts and reached the durable DLQ; queues remained while the worker was stopped and completed after restart; worker reconnected after a RabbitMQ restart while the DLQ message persisted.
- Stopping/restarting workers preserves unprocessed jobs and allows recovery — **Passed**: job submitted with worker stopped stayed `PENDING` with one queued message and completed after the worker restarted.

### Decisions

- Used one root build context and one `.dockerignore` for both application images so workspace manifests, `bun.lock`, and Prisma schema are available without copying host dependencies, env files, build outputs, or generated files.
- Used two-stage production dependency installations with `--production --ignore-scripts --filter <workspace>`: full workspace installs are used in build stages for Prisma generation/tooling, while final images contain only the relevant production dependencies and copy the generated Prisma Client from the build stage. This avoids shipping Next.js in the worker and avoids Prisma CLI/dev tooling in either runtime.
- Made migrations a dedicated one-shot Compose service built from the web Dockerfile's `migrate` target rather than running migrations in both web and worker entrypoints. This gives one migration runner, uses only `DATABASE_URL`, and uses `service_completed_successfully` to block app startup on failure.
- Kept PostgreSQL and RabbitMQ host port bindings on `127.0.0.1` for local inspection and developer tooling, while ensuring the worker/migrate services have no host ports and containers communicate only through the Compose network. This satisfies local usability without exposing infrastructure publicly by default.
- Added a small worker heartbeat file and Compose health check because the worker has no HTTP port; the heartbeat is written only after consumer setup and removed on graceful shutdown, giving a meaningful liveness signal without adding an HTTP management server.
- Derived container `DATABASE_URL` and `RABBITMQ_URL` from the existing compose credentials and service names instead of reusing host `.env` URLs, so the same `.env` supports local host tools and containerized services on the fixed Docker network.
- Preserved the existing named volume names and infrastructure service definitions so M1–M3 data and M3 queue topology survive the M4 transition.

### Known limitations

- The application images are relatively large (web ~1.21 GB, worker ~619 MB) because they include the Bun Alpine runtime, production dependencies, and generated Prisma client/runtime files; multi-stage builds keep dev dependencies and build tooling out of the final images, but no aggressive pruning/slimming pass was added.
- Compose is a local/production-like stack, not a hardened production deployment: credentials have documented local-development defaults, TLS/secrets management, backups, resource limits, and orchestrator-specific policies are not included.
- The worker heartbeat detects liveness, not full processing health; a worker that can write the file but cannot process jobs would still appear healthy. Health checks do not drain traffic or implement readiness gating for the web app.
- M4 does not add Jenkins pipelines (M5), CI container builds, image vulnerability scanning, or registry publishing.
- Local Vitest suites still run on the host against the Compose `db` service and use mocks for RabbitMQ boundaries; container behavior was verified live through HTTP, Docker, RabbitMQ, and PostgreSQL commands.

### Next milestone

M5 — Jenkins CI pipeline (completed; see the M5 section above).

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

M4 — Dockerize the complete application (completed; see the M4 section above).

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
