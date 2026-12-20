# QueueDesk --- Docker, Jenkins & RabbitMQ Learning Project Plan

> **Purpose:** Build a small-to-medium, resume-worthy full-stack project
> that demonstrates practical use of Docker, Jenkins, RabbitMQ, and
> PostgreSQL. The project is intentionally scoped for learning and
> interview preparation---not production-scale infrastructure.

## 1. Project overview

### Project: QueueDesk --- Asynchronous Job Processing Dashboard

QueueDesk is a small web application where a user can submit background
jobs, monitor their status, and inspect the result when processing is
complete.

**Example use case:** A user submits a request to generate a sample
report. The web application stores the job in PostgreSQL, publishes a
message to RabbitMQ, and a separate worker consumes the message and
processes it. The dashboard displays the job lifecycle.

This is a good fit for the target technologies because RabbitMQ has a
real purpose: the web request should not need to wait for a potentially
slow task to finish.

### Core user flow

1.  A user opens the dashboard.
2.  The user submits a report-generation job with a report name and a
    small set of options.
3.  The Next.js backend validates the request and creates a `PENDING`
    job record in PostgreSQL.
4.  The backend publishes a message containing the job ID to RabbitMQ.
5.  A separate worker consumes the message and changes the job status to
    `PROCESSING`.
6.  The worker generates a deterministic sample report, stores its
    result in PostgreSQL, and marks the job `COMPLETED`.
7.  The dashboard refreshes the job status and shows the result.
8.  If processing fails, the job is marked `FAILED` and the error is
    visible in the UI.

### What this project should demonstrate

-   Building and running a multi-container application with Docker
    Compose.
-   Understanding images, containers, Dockerfiles, volumes, networks,
    environment variables, health checks, and service dependencies.
-   Using RabbitMQ as a message broker with producer/consumer workflows,
    acknowledgements, retries, and dead-letter handling.
-   Using PostgreSQL for persistent application data.
-   Creating a Jenkins pipeline that checks, tests, builds, and packages
    the application.
-   Understanding how the web application and worker can be built and
    deployed as separate services.

## 2. Technology stack

  -----------------------------------------------------------------------
  Area                                Technology
  ----------------------------------- -----------------------------------
  Frontend and application backend    Next.js App Router, React,
                                      TypeScript

  Styling                             Tailwind CSS

  Database                            PostgreSQL

  ORM and migrations                  Prisma

  Message broker                      RabbitMQ

  Background processing               Bun runtime + TypeScript worker

  Containerization                    Docker, Docker Compose

  CI/CD                               Jenkins Pipeline (Jenkinsfile)

  Validation                          Zod

  Testing                             Vitest; React Testing Library where
                                      useful

  Runtime and package manager         Bun

  Runtime                             A pinned Bun version, recorded
                                      consistently in `package.json`'s
                                      `packageManager` field and the
                                      Docker images
  -----------------------------------------------------------------------

Use Bun as the JavaScript runtime and package manager for both the
Next.js application and the worker. Do not use Node.js as the intended
runtime. Use Bun's official Docker image for application containers and
a pinned Bun version in Jenkins. Verify that the chosen Next.js, Prisma,
RabbitMQ client, and test tooling versions work under Bun before
committing to them. If a dependency genuinely requires Node-specific
behavior, explain the incompatibility and ask before introducing a Node
runtime fallback.

Use the Next.js application for the UI and HTTP API. Run the background
worker as a separate Bun process/service, reusing shared TypeScript
modules where sensible. Do not run the worker inside a Next.js route
handler or in the browser.

## 3. Architecture

``` text
                         Browser
                            |
                            | HTTP
                            v
                  +-------------------+
                  | Next.js Web App   |
                  | UI + Route APIs   |
                  +-------------------+
                     |             |
          create/read|             |publish job ID
                     v             v
              +-----------+   +-------------+
              | PostgreSQL|   |  RabbitMQ   |
              |           |   |  Queue      |
              +-----------+   +-------------+
                     ^             |
                     |             | consume message
                     |             v
                     |      +---------------+
                     +------| Worker        |
                      update| Node + TS     |
                            +---------------+

       Docker Compose runs the app, worker, PostgreSQL,
       RabbitMQ, and Jenkins (Jenkins may be run separately
       during early milestones).
```

### Services

-   **web:** Next.js app; serves the dashboard and API routes.
-   **worker:** standalone TypeScript process; consumes job messages and
    processes jobs.
-   **db:** PostgreSQL; stores job records and results.
-   **rabbitmq:** message broker; transports job messages.
-   **jenkins:** CI server; may run in its own container or separately
    from the application Compose stack.

### Important design rule

PostgreSQL is the source of truth for job state. RabbitMQ is the
transport mechanism, not the permanent record of a job. The UI reads job
status from PostgreSQL.

## 4. Scope

### Must-have features

-   One simple dashboard showing jobs and their statuses.
-   Submit a report-generation job.
-   List jobs, view one job's details, and view its result.
-   Status lifecycle: `PENDING`, `PROCESSING`, `COMPLETED`, `FAILED`.
-   A separate RabbitMQ consumer/worker.
-   Persistent PostgreSQL storage.
-   Dockerfiles for the web app and worker.
-   Docker Compose for local development.
-   RabbitMQ management UI enabled for learning and inspection.
-   Jenkins pipeline for linting, type-checking, tests, and Docker image
    builds.
-   README with architecture, setup, pipeline explanation, and
    screenshots.

### Explicitly out of scope

Do not add these unless all required milestones are complete:

-   Authentication, roles, teams, or multi-tenancy.
-   Kubernetes, Terraform, cloud deployment, or microservices beyond the
    web/worker split.
-   Redis, Kafka, or a second message broker.
-   WebSockets or complex real-time infrastructure. Polling is enough.
-   A generic workflow engine or user-defined job scripts.
-   Payment, email, file uploads, or external API integrations.
-   Distributed tracing or a large observability stack.

Keep the report generation logic deliberately simple. For example,
generate a JSON summary with a few computed values and a timestamp. The
point is to learn reliable asynchronous processing, not build a
sophisticated reporting product.

## 5. Suggested data model

### `Job`

  -----------------------------------------------------------------------
  Field                   Type                    Notes
  ----------------------- ----------------------- -----------------------
  `id`                    UUID                    Primary key

  `name`                  String                  User-provided report
                                                  name

  `status`                Enum                    PENDING / PROCESSING /
                                                  COMPLETED / FAILED

  `input`                 JSON                    Validated job options

  `result`                JSON, nullable          Generated report output

  `errorMessage`          String, nullable        Safe, user-readable
                                                  failure reason

  `attempts`              Integer                 Number of processing
                                                  attempts

  `createdAt`             DateTime                Creation time

  `startedAt`             DateTime, nullable      Worker start time

  `completedAt`           DateTime, nullable      End time

  `updatedAt`             DateTime                Last update
  -----------------------------------------------------------------------

Do not store secrets in job input, results, or error messages.

## 6. Message contract and processing rules

Keep the message small. It should contain the job ID and a message
version, not the full job payload.

``` ts
type JobMessage = {
  version: 1;
  jobId: string;
};
```

### Producer flow

1.  Validate the incoming request with Zod.
2.  Insert a `PENDING` job in PostgreSQL.
3.  Publish `{ version: 1, jobId }` to a durable RabbitMQ queue using a
    persistent message.
4.  Use publisher confirms so the API can detect a broker publish
    failure.
5.  If publishing fails, do not leave the job silently stuck. Mark it
    `FAILED` with a safe message, or implement a small recovery strategy
    if the milestone calls for it.
6.  Return the created job.

**Learning note:** This simple database-write-then-publish flow has a
crash window between the database commit and message publication.
Document this limitation. Do not claim it provides exactly-once
delivery. A transactional outbox is an optional stretch goal, not a
requirement.

### Consumer/worker flow

1.  Connect to RabbitMQ and consume from the durable queue.
2.  Use manual acknowledgements.
3.  Fetch the job from PostgreSQL by ID.
4.  If the job does not exist, acknowledge the message and log the
    issue.
5.  If the job is already `COMPLETED`, acknowledge it without processing
    again.
6.  Mark the job `PROCESSING` and increment the attempt count.
7.  Process the report.
8.  Save the result and mark the job `COMPLETED`.
9.  Acknowledge the message only after the database update succeeds.
10. On a retryable failure, reject/requeue according to the configured
    retry design. Avoid infinite immediate requeue loops.
11. After the retry limit, route the message to a dead-letter queue and
    mark the job `FAILED`.

### Reliability requirements

-   Configure durable queues and persistent messages.
-   Use manual acknowledgements; do not acknowledge before successful
    processing.
-   Set a reasonable prefetch value (start with `1`).
-   Configure a retry limit and dead-letter queue (DLQ).
-   Make processing idempotent: receiving the same job message more than
    once must not create duplicate results or corrupt state.
-   Handle graceful worker shutdown and reconnects.
-   Log job IDs and processing outcomes, but never log credentials.

A simple retry design is sufficient: use a retry queue with a TTL and
dead-letter routing back to the main queue, with a maximum attempt count
tracked in PostgreSQL. The implementation should be explicit and
documented.

## 7. API outline

Use Next.js Route Handlers. Keep responses and validation consistent.

  Method   Route              Purpose
  -------- ------------------ --------------------------------
  `GET`    `/api/jobs`        List jobs, newest first
  `POST`   `/api/jobs`        Validate and enqueue a new job
  `GET`    `/api/jobs/[id]`   Get job details and result

Suggested request:

``` json
{
  "name": "Monthly sales summary",
  "options": {
    "recordCount": 250
  }
}
```

Suggested response: return the persisted job with its current status.
Use suitable HTTP status codes and a consistent error shape. Validate
UUIDs and request bodies. Do not expose raw stack traces or internal
broker errors to clients.

## 8. UI requirements

Build a clean, practical dashboard---not a large design exercise.

-   Header with QueueDesk name and a short description.
-   Summary counts for pending, processing, completed, and failed jobs.
-   Job submission form with a name and one simple numeric option.
-   Jobs table/list with name, status, created time, and action to view
    details.
-   Job detail panel/page with status, timestamps, attempt count,
    result, and safe error message.
-   Poll the job list or detail endpoint every few seconds while a job
    is pending or processing. Stop polling when it reaches a terminal
    state.
-   Include loading, empty, validation, and error states.
-   Use Tailwind CSS consistently and keep components small.

## 9. Repository structure

Start with a simple Bun workspace repository. Avoid introducing a
monorepo framework.

``` text
queuedesk/
├── apps/
│   └── web/
│       ├── src/
│       │   ├── app/
│       │   ├── components/
│       │   └── lib/
│       ├── Dockerfile
│       └── package.json
├── services/
│   └── worker/
│       ├── src/
│       │   ├── consumer.ts
│       │   ├── processor.ts
│       │   └── index.ts
│       ├── Dockerfile
│       └── package.json
├── packages/
│   └── shared/
│       └── src/
│           ├── job-message.ts
│           └── validation.ts
├── prisma/
│   └── schema.prisma
├── infra/
│   ├── docker/
│   └── jenkins/
├── compose.yaml
├── Jenkinsfile
├── Bun workspaces configured in the root `package.json`
├── .env.example
├── .gitignore
└── README.md
```

This is a suggested layout, not a reason to over-engineer. Keep Prisma
schema and migrations in one clearly documented location. Ensure the web
and worker can import shared code without fragile path hacks.

## 10. Milestone plan

Complete milestones in order. Each milestone must end with working
software, a brief documentation update, and a Git commit. Do not start
the next milestone until the current acceptance criteria pass.

### M0 --- Project foundation

**Goal:** Establish the repository and runnable Next.js application.

Tasks: - Create the repository structure and Bun workspace. - Set up
Next.js App Router, TypeScript, and Tailwind CSS. - Add linting,
formatting, and type-check scripts. - Add a basic QueueDesk dashboard
shell and responsive layout. - Add `.env.example` and ensure secrets are
ignored by Git. - Add a concise README with project purpose and local
setup.

Acceptance criteria: - `bun install --frozen-lockfile` succeeds from the
repository root. - The web app starts locally. - Lint and type-check
scripts pass. - No secrets or local environment files are committed.

### M1 --- PostgreSQL and job CRUD

**Goal:** Persist jobs and expose the basic API before adding RabbitMQ.

Tasks: - Add PostgreSQL to Docker Compose. - Add Prisma and configure
the database connection. - Create the `Job` model and initial
migration. - Implement `GET /api/jobs`, `POST /api/jobs`, and
`GET /api/jobs/[id]`. - Add Zod request validation and safe error
handling. - Build the submission form, job list, and detail view. - For
this milestone only, allow a newly created job to remain `PENDING`; no
worker is needed yet.

Acceptance criteria: - PostgreSQL data persists across container
restarts using a named volume. - Migrations can be applied using
documented commands. - API validation rejects invalid input. - Jobs can
be created and read from the UI. - Basic API tests pass.

### M2 --- RabbitMQ producer and worker

**Goal:** Make job processing asynchronous.

Tasks: - Add RabbitMQ to Compose and enable the management UI. - Add a
shared, versioned `JobMessage` contract. - Implement a RabbitMQ
publisher in the web backend. - Use durable queue settings, persistent
messages, and publisher confirms. - Create the standalone TypeScript
worker service. - Implement message consumption, manual
acknowledgements, and prefetch. - Implement the sample report
processor. - Update job state and result in PostgreSQL. - Add worker
startup/shutdown handling and useful structured logs.

Acceptance criteria: - Submitting a job returns without waiting for
report processing. - The worker processes jobs independently from the
web app. - The dashboard eventually shows `COMPLETED` and displays the
result. - Stopping the worker leaves queued jobs available for later
processing. - Restarting the worker allows pending messages to be
processed. - Duplicate delivery does not corrupt completed jobs.

### M3 --- Failure handling and reliability

**Goal:** Understand what happens when asynchronous processing fails.

Tasks: - Add controlled failure simulation for development/testing. -
Implement retry handling with a finite retry limit. - Configure a
dead-letter queue. - Ensure messages are acknowledged only after
successful persistence. - Handle malformed messages and missing job
records safely. - Add idempotency checks and tests for duplicate
delivery. - Add graceful shutdown and reconnect behavior. - Document the
database-write/publish crash window and why delivery is not exactly
once.

Acceptance criteria: - A retryable failure is retried without an
infinite hot loop. - A job exceeding the retry limit becomes `FAILED`. -
The message is routed to the DLQ after the configured limit. - A worker
restart does not silently lose unacknowledged work. - Tests cover
success, retry, terminal failure, duplicate delivery, and missing job.

### M4 --- Dockerize the complete application

**Goal:** Run the project as a multi-container system.

Tasks: - Create production-oriented multi-stage Dockerfiles for web and
worker. - Use a non-root user in application containers. - Add
`.dockerignore` files. - Add Compose services for web, worker,
PostgreSQL, and RabbitMQ. - Configure named volumes for PostgreSQL and
RabbitMQ where appropriate. - Add health checks for infrastructure and
application services. - Configure service dependencies using health
conditions where supported. - Keep internal service communication on the
Compose network. - Ensure the browser accesses the web app through a
published host port; do not expose the database or broker publicly by
default. - Add a documented migration strategy. Do not rely on an unsafe
development-only schema push in the final workflow.

Acceptance criteria: - A clean checkout can be started using documented
Compose commands. - Web and worker run in separate containers. - Jobs
process successfully end-to-end. - Restarting containers does not erase
PostgreSQL data. - `docker compose ps` shows expected service health. -
Application containers run as non-root.

### M5 --- Jenkins CI pipeline

**Goal:** Learn how Jenkins automates validation and image building.

Tasks: - Run Jenkins using the official Jenkins LTS image and documented
setup. - Install only the required Jenkins plugins; explain why each is
needed. - Configure a Pipeline job connected to the Git repository. -
Add a `Jenkinsfile` with stages: 1. Checkout 2. Install dependencies 3.
Lint 4. Type check 5. Unit/integration tests 6. Build web and worker 7.
Build Docker images - Use a reproducible dependency install
(`bun install --frozen-lockfile`). - Use the same pinned Bun version in
Jenkins and the application Docker images. - Configure Docker access for
Jenkins using a clear, documented local-learning setup. - Do not put
credentials in the Jenkinsfile or repository. - Add build status
visibility and make failed stages fail the pipeline.

Acceptance criteria: - A commit pushed to the repository triggers the
Jenkins pipeline. - A failing test or lint check makes the pipeline
fail. - A successful run builds both application images. - The pipeline
can be explained stage by stage. - Jenkins credentials, if any, are
stored in Jenkins Credentials, not source control.

**Learning caution:** Giving a Jenkins container access to the host
Docker socket is convenient for local learning but grants powerful
host-level access. Document the risk and use this only in a disposable
local environment. Do not present it as a hardened production setup.

### M6 --- Testing, polish, and resume readiness

**Goal:** Make the project demonstrable and explainable.

Tasks: - Add tests for API validation and job lifecycle. - Add worker
tests for successful processing, retry, DLQ, and idempotency. - Add a
small end-to-end smoke test for submitting and completing a job. -
Improve dashboard loading, empty, and error states. - Add a simple
architecture diagram. - Document setup, environment variables,
migrations, commands, troubleshooting, and known limitations. - Add
screenshots of the dashboard and RabbitMQ management UI. - Add a short
section explaining the Jenkins pipeline and Docker services. - Verify
the full project from a clean checkout.

Acceptance criteria: - All checks pass locally and in Jenkins. - A
reviewer can run the project by following the README. - The README
explains the message lifecycle and failure handling. - Screenshots and
architecture diagram are included. - The user can demonstrate one
successful job and one failed/retried job.

## 11. Environment variables

Create `.env.example` with placeholder values only. At minimum:

``` dotenv
DATABASE_URL=postgresql://queuedesk:queuedesk_dev_password@localhost:5432/queuedesk
RABBITMQ_URL=amqp://queuedesk:queuedesk_dev_password@localhost:5672
RABBITMQ_QUEUE=report-jobs
RABBITMQ_RETRY_QUEUE=report-jobs-retry
RABBITMQ_DLQ=report-jobs-dlq
JOB_MAX_ATTEMPTS=3
NEXT_PUBLIC_APP_NAME=QueueDesk
```

Adjust hostnames for container networking. Inside Compose, the web and
worker should connect to service names such as `db` and `rabbitmq`, not
`localhost`. The browser-facing app URL and server-side database/broker
URLs are different concerns. Never expose database or RabbitMQ
credentials through `NEXT_PUBLIC_*` variables.

Use local-only development credentials in the example and document that
they must be changed for any shared environment.

## 12. Essential commands to document

The exact scripts may evolve, but the README should provide clear
equivalents for. Run package scripts with `bun run`; use `bunx` for
one-off CLI tools where appropriate:

``` bash
# Install
bun install --frozen-lockfile

# Development
bun run dev

# Quality checks
bun run lint
bun run typecheck
bun run test

# Database
bun run db:migrate
bun run db:studio

# Containers
docker compose up --build -d
docker compose ps
docker compose logs -f web worker rabbitmq
docker compose down
docker compose down -v  # destructive: removes named volumes/data
```

Do not invent scripts that do not exist. Keep root scripts aligned with
the actual workspace.

## 13. Interview preparation checklist

The project is complete only when you can explain the following in your
own words and demonstrate the relevant behavior.

### Docker

-   What is the difference between an image and a container?
-   Why use a multi-stage Docker build?
-   What are layers and build cache?
-   What is the purpose of `.dockerignore`?
-   What is the difference between a bind mount and a named volume?
-   How do containers communicate on a Compose network?
-   Why does `localhost` inside a container refer to that container?
-   What do health checks and `depends_on` do---and what do they not
    guarantee?
-   Why run an app as a non-root user?
-   How do you inspect logs, status, and container configuration?

### RabbitMQ

-   What problem does a message broker solve?
-   What are producer, consumer, queue, exchange, routing key, and
    binding?
-   What is the difference between direct, topic, fanout, and default
    exchanges?
-   What do durable queues and persistent messages mean?
-   What is an acknowledgement, and when should a consumer acknowledge?
-   What is prefetch, and why start with a low value?
-   What are publisher confirms?
-   What is a dead-letter exchange/queue?
-   Why can a message be delivered more than once?
-   What does idempotent processing mean?
-   Why is exactly-once processing difficult?
-   What happens to queued and unacknowledged messages when a worker
    stops?

### Jenkins

-   What is Jenkins, and what does a CI pipeline do?
-   What is a Jenkins agent/executor?
-   What is a Pipeline as Code / Jenkinsfile?
-   What are stages, steps, and post actions?
-   How does Jenkins access source code?
-   How should credentials be stored?
-   How does a pipeline fail when tests fail?
-   How can Jenkins build Docker images?
-   Why is mounting the Docker socket into Jenkins sensitive?
-   What is the difference between CI and CD?

### PostgreSQL and application design

-   Why is PostgreSQL the source of truth for job state?
-   What is a database migration?
-   What is a transaction?
-   What happens if the database insert succeeds but message publishing
    fails?
-   What is the transactional outbox pattern, and how would it improve
    this design?
-   How do you avoid exposing internal errors to API clients?
-   Why should the worker be a separate process?

**Study rule:** Do not just memorize definitions. For each concept,
point to the exact file, configuration, or runtime behavior in QueueDesk
that demonstrates it.

## 14. Optional stretch goals

Only attempt these after M0--M6 are complete:

1.  **Transactional outbox:** Store an outbox event in the same
    PostgreSQL transaction as the job, then publish it from a small
    dispatcher process.
2.  **RabbitMQ exchange routing:** Introduce a topic exchange and route
    different job types to separate queues.
3.  **Worker concurrency:** Increase prefetch and run multiple worker
    replicas; explain how competing consumers distribute messages.
4.  **Metrics:** Expose basic counts and processing duration without
    introducing a large monitoring stack.
5.  **Image publishing:** Push versioned images to a registry from
    Jenkins after successful builds, using Jenkins Credentials.
6.  **Deployment:** Deploy the app and worker to a suitable host only if
    it supports persistent services and RabbitMQ networking.

## 15. Instructions for the coding agent

Treat this file as the project source of truth.

1.  Work on exactly one milestone at a time.
2.  Before starting a milestone, read this entire plan and inspect the
    existing repository.
3.  At the end of a milestone, run the relevant checks and verify every
    acceptance criterion.
4.  Do not claim a test, command, container, or pipeline works unless
    you actually ran it and observed success.
5.  Do not silently skip acceptance criteria. If something is blocked,
    explain the blocker and stop before moving on.
6.  Do not add technologies or features outside the scope without asking
    first.
7.  Prefer straightforward, maintainable code over abstractions
    introduced only for hypothetical future scale.
8.  Keep dependencies current and compatible, but pin the
    runtime/package-manager versions and commit lockfiles.
9.  Never commit secrets, real credentials, `.env` files, or generated
    local database data.
10. Update `README.md` and a `docs/PROGRESS.md` file after each
    milestone. In `PROGRESS.md`, record completed work, commands run,
    test results, decisions, and the next milestone.
11. Create a Git commit at the end of each completed milestone, using a
    clear message such as `feat: complete M2 RabbitMQ worker`.
12. At the end of each milestone, provide:
    -   What was implemented.
    -   Important files created/changed.
    -   Commands actually run and their results.
    -   Acceptance criteria status.
    -   Any known limitations.
    -   The next milestone (do not implement it yet).
13. If the plan has an ambiguity that affects architecture or data
    integrity, ask one focused question rather than making a risky
    assumption.
14. Do not rewrite this plan unless explicitly asked. If a necessary
    plan change is proposed, explain why and wait for approval.

### First instruction

Start with **M0 only**. Inspect the repository, report any existing
files or decisions that affect M0, then implement M0. Do not implement
M1 or any later milestone in the same pass.
