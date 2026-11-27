# syntax=docker/dockerfile:1
# Production image for Optimus (Coolify, or any Docker host).
# Build:  docker build --build-arg NEXT_PUBLIC_SITE_URL=https://optimus.example.com -t optimus .
# Run:    docker run -p 3000:3000 --env-file .env.production optimus

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# NEXT_PUBLIC_* values are inlined into the browser bundle, so they must be
# present at build time (in Coolify: tick "Build Variable"). Nothing else is
# needed to build; the database is not touched.
ARG NEXT_PUBLIC_SITE_URL
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_OUTPUT=standalone \
    NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ARG SOURCE_COMMIT
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    SOURCE_COMMIT=$SOURCE_COMMIT

RUN addgroup -S -g 1001 nodejs && adduser -S -u 1001 -G nodejs nextjs

# The self-contained server and its traced dependencies, plus the static
# files it serves itself.
COPY --from=build --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=build --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=build --chown=nextjs:nodejs /app/public ./public

# Migrations run at start-up. They take an advisory lock and are
# checksum-protected, so overlapping containers during a deploy are safe.
COPY --from=build --chown=nextjs:nodejs /app/database.sql ./database.sql
COPY --from=build --chown=nextjs:nodejs /app/migrations ./migrations
COPY --from=build --chown=nextjs:nodejs /app/scripts/migrate.mjs /app/scripts/migration-checksum.mjs ./scripts/
COPY --from=build --chown=nextjs:nodejs /app/src/lib/databaseUrl.js ./src/lib/databaseUrl.js

USER nextjs
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health/live >/dev/null || exit 1

# `exec` makes the server PID 1 so it receives SIGTERM, finishes in-flight
# requests and after() callbacks, and stops cleanly when Coolify redeploys.
CMD ["sh", "-c", "node scripts/migrate.mjs && exec node server.js"]
