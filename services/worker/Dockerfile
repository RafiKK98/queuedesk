# syntax=docker/dockerfile:1

# Bun runtime used by the build and worker runtime stages.
FROM oven/bun:1.4.5-alpine AS base
WORKDIR /app

# Install the full workspace dependency graph and generate Prisma Client.
# Only the generated client is carried into the final worker image.
FROM base AS deps
COPY package.json bun.lock prisma.config.ts ./
COPY apps/web/package.json ./apps/web/package.json
COPY services/worker/package.json ./services/worker/package.json
COPY packages/shared/package.json ./packages/shared/package.json
COPY prisma ./prisma
RUN bun install --frozen-lockfile
RUN bunx --bun prisma generate

# Install only the worker workspace's production dependencies for the runner.
# Lifecycle scripts are skipped because Prisma Client is copied from deps.
FROM base AS prod-deps
COPY package.json bun.lock ./
COPY apps/web/package.json ./apps/web/package.json
COPY services/worker/package.json ./services/worker/package.json
COPY packages/shared/package.json ./packages/shared/package.json
RUN bun install --frozen-lockfile --production --ignore-scripts --filter @queuedesk/worker

# Minimal production runtime: Bun, worker/shared TypeScript, generated Prisma
# Client, and production dependencies. The process runs as non-root `bun`.
FROM base AS runner
ENV NODE_ENV=production
ENV WORKER_HEALTH_FILE=/tmp/worker-healthy

COPY --from=prod-deps --chown=bun:bun /app/node_modules ./node_modules
COPY --from=prod-deps --chown=bun:bun /app/services/worker/node_modules ./services/worker/node_modules
COPY --from=prod-deps --chown=bun:bun /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --chown=bun:bun packages/shared/package.json ./packages/shared/package.json
COPY --chown=bun:bun packages/shared/src ./packages/shared/src
COPY --from=deps --chown=bun:bun /app/packages/shared/src/generated ./packages/shared/src/generated
COPY --chown=bun:bun services/worker/package.json ./services/worker/package.json
COPY --chown=bun:bun services/worker/src ./services/worker/src

WORKDIR /app/services/worker
USER bun
CMD ["bun", "src/index.ts"]
