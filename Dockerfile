# syntax=docker/dockerfile:1
#
# SyncFocus production image.
#
# Build:  docker build -t syncfocus:<git-sha> .
# Run:    docker run --env-file .env.production -p 3000:3000 -p 3001:3001 syncfocus:<git-sha>
#
# Runtime requirements (fail-fast guard in backend/src/env-guard.ts):
#   NODE_ENV=production (baked below)
#   DATABASE_URL=postgres://...           (required, migrations run on boot under an advisory lock)
#   BETTER_AUTH_SECRET=<32+ random chars, not the dev placeholder>
#   BETTER_AUTH_URL=https://<your-domain>
#   FRONTEND_URL=https://<your-domain>
# Optional: API_PORT (3000), WS_PORT (3001), TRUST_PROXY (true), DB_POOL_MAX (10),
#           DB_MIGRATE_ON_BOOT (true), GUEST_REAPER (true), RATE_LIMIT_*_PER_MIN, SMTP_*, OAuth ids.
#
# The frontend SPA is baked at build time (no runtime VITE_* config) and is placed
# in /app/public for the reverse proxy to serve from the same origin.
#
# The app does not need node_modules at runtime: bun build bundles all JavaScript
# dependencies (including @electric-sql/pglite and pg) into /app/index.js.

FROM oven/bun:1.4.5-slim AS build
WORKDIR /app

COPY package.json bun.lock tsconfig.base.json ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN bun install --frozen-lockfile

COPY shared ./shared
COPY backend ./backend
COPY frontend ./frontend
RUN bun run build

FROM oven/bun:1.4.5-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    API_PORT=3000 \
    WS_PORT=3001 \
    MIGRATIONS_DIR=/app/drizzle

# Backend bundle + SQL migrations
COPY --from=build /app/backend/dist/index.js ./index.js
COPY --from=build /app/backend/drizzle ./drizzle
# Built SPA for the reverse proxy (serve /app/public at /)
COPY --from=build /app/frontend/dist ./public

# Official oven/bun images ship a non-root `bun` user (uid 1000).
USER bun

EXPOSE 3000 3001

HEALTHCHECK --interval=15s --timeout=3s --start-period=15s --retries=3 \
  CMD ["bun", "-e", "const r = await fetch('http://127.0.0.1:' + (process.env.API_PORT ?? 3000) + '/health'); process.exit(r.ok ? 0 : 1)"]

CMD ["bun", "index.js"]
