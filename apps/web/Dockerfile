# syntax=docker/dockerfile:1

# Bun runtime used by the build, migration, and web runtime stages.
FROM oven/bun:1.4.5-alpine AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# Install the full workspace dependency graph and generate Prisma Client.
# This stage is shared by the Next.js builder and the one-shot migration image.
FROM base AS deps
COPY package.json bun.lock prisma.config.ts ./
COPY apps/web/package.json ./apps/web/package.json
COPY services/worker/package.json ./services/worker/package.json
COPY packages/shared/package.json ./packages/shared/package.json
COPY prisma ./prisma
RUN bun install --frozen-lockfile
RUN bunx --bun prisma generate

# Build the Next.js application under Bun in webpack mode.
FROM deps AS builder
COPY . .
RUN bunx --bun prisma generate
RUN bun run --cwd apps/web build

# One-shot migration target. It runs committed Prisma migrations with
# `prisma migrate deploy`; application services wait for this to exit 0.
FROM deps AS migrate
ENV NODE_ENV=production
USER bun
CMD ["bun", "run", "db:deploy"]

# Install only the web workspace's production dependencies for the runner.
# Lifecycle scripts are skipped because Prisma Client is copied from builder.
FROM base AS prod-deps
COPY package.json bun.lock ./
COPY apps/web/package.json ./apps/web/package.json
COPY services/worker/package.json ./services/worker/package.json
COPY packages/shared/package.json ./packages/shared/package.json
RUN bun install --frozen-lockfile --production --ignore-scripts --filter @queuedesk/web

# Minimal production runtime: Bun, built Next.js output, shared source, and
# production dependencies. The process runs as the non-root `bun` user.
FROM base AS runner
ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
ENV PORT=3000

COPY --from=prod-deps --chown=bun:bun /app/node_modules ./node_modules
COPY --from=prod-deps --chown=bun:bun /app/apps/web/node_modules ./apps/web/node_modules
COPY --from=prod-deps --chown=bun:bun /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --from=builder --chown=bun:bun /app/apps/web/.next ./apps/web/.next
COPY --from=builder --chown=bun:bun /app/apps/web/package.json ./apps/web/package.json
COPY --from=builder --chown=bun:bun /app/apps/web/next.config.ts ./apps/web/next.config.ts
COPY --from=builder --chown=bun:bun /app/apps/web/postcss.config.mjs ./apps/web/postcss.config.mjs
COPY --from=builder --chown=bun:bun /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder --chown=bun:bun /app/packages/shared/src ./packages/shared/src

WORKDIR /app/apps/web
USER bun
EXPOSE 3000
CMD ["bun", "node_modules/next/dist/bin/next", "start"]
