# Cafey — Operations Runbook

Audience: whoever is on call for the production instance. Pairs with
`PRODUCTION.md` (plan + checklists). Production runs on **Cloudflare Workers**
with static assets, Durable Objects for live room fan-out, Hyperdrive for
Postgres, and a Cron Trigger for guest cleanup.

## 1. Topology at a glance

```
Internet
   │
   ▼
Cloudflare edge (TLS, WAF/rate limiting, cache)
   │
   ├─ /, /assets/* ───────────────▶ Worker static assets (frontend/dist, SPA fallback)
   │
   └─ Worker `cafey` (backend/src/worker.ts)
         /api/auth/*, /api/*       ▶ BetterAuth
         /trpc*                    ▶ tRPC HTTP + SSE subscriptions
         /health, /ready           ▶ liveness / readiness (DB ping)
         /metrics                  ▶ Prometheus snapshot (disabled unless METRICS_TOKEN is set)
         Durable Object ROOM_HUB   ▶ one RoomHubDO per room, fans out SSE events across isolates
         Hyperdrive HYPERDRIVE ────▶ Managed Postgres
         Cron Trigger (hourly)     ▶ advisory-locked guest purge
```

- The SPA and API share **one public origin**, so cookies are same-origin and no
  CORS proxy is needed. `BETTER_AUTH_URL` and `FRONTEND_URL` must both be that
  origin.
- Live rooms stream over SSE through the Worker `/trpc` endpoint:
  `httpSubscriptionLink`; each room's Durable Object keeps subscriber streams
  alive with a comment ping every 20 seconds. Multiple Worker isolates are
  supported because all room fan-out goes through the room's Durable Object.
- Worker requests create a short-lived Postgres pool per request and close it
  when the response body finishes; do not cache a `pg` pool across requests.
- Health endpoints: `GET /health` (liveness, no DB), `GET /ready` (DB ping,
  200/503), `GET /metrics` (per-isolate Prometheus snapshot; returns 404 in
  production unless `METRICS_TOKEN` is set — then requires
  `Authorization: Bearer <token>` or `?token=<token>`).
- Migrations are **not** run by the Worker (`DB_MIGRATE_ON_BOOT` is forced off).
  Run `bun run --cwd backend db:migrate` as a release/migration job before
  deploying or changing schema.
- Local development still runs the Bun server (`bun run dev`), using embedded
  PGlite when `DATABASE_URL` is empty. Local production-style testing can use
  `bun run --cwd backend start` with Postgres.

## 2. Required production configuration

Production config is checked on the first Worker request by
`assertProductionConfig()` (`backend/src/env-guard.ts`). It fails closed if any
of these are missing or unsafe:

| Setting | Where | Requirement |
| --- | --- | --- |
| `NODE_ENV` | `backend/wrangler.toml` vars | `production` |
| `BETTER_AUTH_SECRET` | Wrangler secret | ≥32 chars, not the dev placeholder (`openssl rand -base64 32`) |
| `BETTER_AUTH_URL` | `backend/wrangler.toml` vars | public `https://` origin, not localhost/`.local` |
| `FRONTEND_URL` | `backend/wrangler.toml` vars | same public `https://` origin |
| `HYPERDRIVE` | `backend/wrangler.toml` binding | Cloudflare Hyperdrive config pointing at managed Postgres; the Worker turns its connection string into `DATABASE_URL`. A `DATABASE_URL` secret can be set instead for local/temporary use only. |

Other Worker bindings/config:

- `ROOM_HUB` — Durable Object namespace (`RoomHubDO`, SQLite-backed migration
  `v1` in `backend/wrangler.toml`).
- `ASSETS` — static asset binding for `../frontend/dist`; SPA fallback enabled.
- `METRICS_TOKEN` — optional Wrangler secret. Without it, `/metrics` is hidden
  in production. Set it only if you scrape `/metrics`.
- `GOOGLE_*` / `GITHUB_*`, `SMTP_*` — optional Wrangler secrets for OAuth and
  email verification.
- `RATE_LIMIT_{AUTH,CHAT,LOOKUP,WRITE}_PER_MIN` — optional vars/secrets;
  Cloudflare's app-level limiters are per-isolate, so also configure
  Cloudflare Rate Limiting / WAF rules for edge enforcement.

Local-only variables (`API_PORT`, `WEB_PORT`, `TRUST_PROXY`, `DB_POOL_MAX`,
`DB_MIGRATE_ON_BOOT`, `GUEST_REAPER`) are described in `.env.example`.

## 3. Secrets

- Store all secrets in Cloudflare Worker secrets (`wrangler secret put`), never
  in `wrangler.toml`, `.dev.vars` committed to git, or the frontend bundle.
- **Rotate `BETTER_AUTH_SECRET`:** generate a new secret, update the Wrangler
  secret, and deploy a new Worker version. Rotation invalidates **every
  session** — all users are logged out. Schedule and announce it.
- **Rotate database credentials:** create a new DB role/password, update the
  Hyperdrive configuration or `HYPERDRIVE` connection string, test `/ready`,
  then revoke the old credentials.
- **Rotate SMTP / OAuth / `METRICS_TOKEN` secrets:** update the secret, deploy if
  needed, and verify the affected flow.
- `wrangler secret put NAME --cwd backend` creates a new Worker version; promote
  it with `wrangler versions deploy` or `wrangler deploy`.

## 4. Deploy (build pinned by SHA)

1. CI on the commit must be green (`.github/workflows/ci.yml`).
2. Build from the **commit SHA** (never deploy an unversioned checkout):
   ```bash
   git checkout <git-sha>
   bun install --frozen-lockfile
   bun run typecheck
   bun run test
   bun run --cwd frontend build
   ```
   `frontend/dist/` is uploaded as the Worker's static assets; the Worker bundle
   is built by Wrangler from `backend/src/worker.ts`.
3. Configure `backend/wrangler.toml` for the target environment:
   - `FRONTEND_URL` / `BETTER_AUTH_URL` = public HTTPS origin.
   - `[[hyperdrive]] id` = your Hyperdrive config id. Create one once with:
     ```bash
     bunx wrangler hyperdrive create cafey-db \
       --connection-string="$DATABASE_URL"
     ```
   - `BETTER_AUTH_SECRET` (and optional secrets) already set with
     `wrangler secret put ... --cwd backend`.
4. **Back up Postgres before deploying** (especially when new migrations ship):
   ```bash
   pg_dump "$DATABASE_URL" --format=custom --file "backup-$(date +%Y%m%d-%H%M%S).dump"
   ```
5. Apply forward migrations from a trusted machine/CI job (never from the
   Worker):
   ```bash
   DATABASE_URL="$DATABASE_URL" bun run --cwd backend db:migrate
   ```
6. Deploy:
   ```bash
   bun run deploy
   # equivalent: bun run --cwd frontend build && bun run --cwd backend deploy
   ```
7. Smoke test:
   ```bash
   curl -fsS https://<origin>/health
   curl -fsS https://<origin>/ready
   # optional, if METRICS_TOKEN is configured:
   curl -fsS -H "Authorization: Bearer $METRICS_TOKEN" https://<origin>/metrics
   ```
   Then load the SPA, sign in, create/join a room, start a timer, send chat,
   and check SSE subscriptions update both clients.
8. Record the deployed SHA + timestamp in `PRODUCTION.md` (Baseline records).
   `wrangler deployments list` / `wrangler versions list` show live versions.

## 5. Restart / rollback

- Workers are stateless; there is no process to restart. To pick up new secrets
  or code, deploy a new version (`bun run deploy`). For local Worker dev,
  restart `bun run worker:dev`.
- **Rollback** a bad deploy with `wrangler rollback` (or redeploy the previous
  SHA via the §4 build steps). Durable Object class/migration changes are
  versioned separately in `wrangler.toml`; do not roll back past a DO migration
  unless you have verified the older class name/schema is compatible.
- In-flight SSE subscriptions reconnect automatically after a version change or
  Durable Object restart; clients re-fetch room state on reconnect.
- **Schema check first.** Migrations are forward-only. If a release
  renamed/dropped/constrained data, fix forward or restore from backup rather
  than rolling back code against an incompatible schema.

## 6. Backup & restore

- Managed Postgres should provide automated backups + point-in-time recovery.
  Record the retention window and RPO/RTO in `PRODUCTION.md` (Baseline records).
- **Restore rehearsal** (before launch and periodically):
  ```bash
  createdb <scratch_db>
  pg_restore --dbname <scratch_db_url> --clean --if-exists backup-YYYYMMDD-HHMMSS.dump
  # Run migrations if needed, then run the app (Bun or Worker dev) against the scratch DB
  DATABASE_URL=<scratch_db_url> bun run --cwd backend start
  # Check /ready and sign-in.
  ```
- A backup that has never been restored is not a backup.

## 7. Flush expired guests manually

The hourly Worker Cron Trigger (`[triggers] crons`) runs `purgeExpiredGuests`
under a Postgres advisory lock (`REAPER_LOCK_ID`). In the Worker this is invoked
from `scheduled()`; locally the Bun server runs `startGuestReaper` when
`GUEST_REAPER=true`. Both log `guest purge` with counts. To run on demand:

```bash
bun run --cwd backend purge:guests --dry-run   # count only
bun run --cwd backend purge:guests             # delete now
```

It removes guest messages (including those in other users' rooms), hosted rooms,
prefs, palettes and the user row (cascade removes sessions/accounts/friendships/
memberships/focus sessions) — idempotent and safe to repeat.

## 8. Investigate a broken room clock

Symptoms: clients in a room disagree on the countdown or the timer freezes.

1. Check `/ready` and `/health`; a 503 `/ready` points to DB connectivity or
   Hyperdrive configuration.
2. Check Worker logs (`wrangler tail`, or Cloudflare dashboard → Workers Logs)
   for `http request`, `trpc error`, and `worker request failed` lines.
3. Room clocks are authoritative in the room state written by the host's
   mutation; live events fan out through the room's Durable Object. If a Worker
   isolate restarts, subscriptions reconnect and the client re-fetches state.
   If a Durable Object was restarted, active SSE streams reconnect; the next
   room event or client re-fetch re-aligns state.
4. Check the room's Durable Object in the Cloudflare dashboard (Workers →
   Durable Objects) for errors, and confirm `ROOM_HUB` is bound in the deployed
   version.
5. Metrics: `syncfocus_http_requests_total`, `syncfocus_trpc_errors_total`
   (per-isolate unless scraped consistently; use Cloudflare Analytics/Logpush
   for global observability). `syncfocus_ws_connections` is the legacy metric
   name for live subscription connections.
6. As a last resort, redeploy/restart the Worker version and ask clients to
   reload; room state is persisted in Postgres, so a host can restart the timer.

## 9. Metrics, logs, alerts

- Structured JSON logs go to stdout and are captured by Cloudflare Workers Logs
  / Logpush (`backend/src/log.ts`), with request id (`x-request-id` response
  header), route, status, duration, user id; secrets/tokens/cookies are redacted.
  Use `wrangler tail` for live troubleshooting.
- Prometheus metrics at `/metrics` (if `METRICS_TOKEN` is set) are an in-memory
  per-isolate snapshot (`backend/src/metrics.ts`):
  `syncfocus_http_requests_total`, `syncfocus_http_request_duration_seconds`,
  `syncfocus_trpc_calls_total`, `syncfocus_trpc_errors_total`,
  `syncfocus_trpc_duration_seconds`, `syncfocus_ws_connections`,
  `syncfocus_ws_connections_total`, `syncfocus_signups_total{kind}`,
  `syncfocus_rooms_created_total`, `syncfocus_room_joins_total`,
  `syncfocus_timer_transitions_total`, `syncfocus_messages_sent_total`,
  `syncfocus_guest_purges_total`, `syncfocus_rate_limited_total`.
  For production alerting, prefer Cloudflare Workers Analytics / Logpush and
  external uptime checks; module-level counters reset on isolate eviction and
  are not aggregated across isolates.
- Suggested alerts: `/ready` failing >2 min, 5xx rate >1% for 5 min, tRPC error
  rate spike, Worker error/exception rate, Cron Trigger failures, Hyperdrive /
  Postgres connection or disk capacity, no `guest purge` log for >24h.
- SLO targets (initial): p95 `/trpc` < 300ms; availability 99.5%; SSE
  reconnect success >99%.

## 10. On-call escalation

- Primary on-call → backend owner → infrastructure/DB owner. Fill in real
  names/handles and the paging channel here before launch.
- Escalate immediately for: data loss or corruption, suspected secret leak
  (rotate secret, invalidate sessions), sustained 5xx >5 min, DB unavailable.
- Error reporting: `reportError` (`backend/src/error-report.ts`) logs through
  the structured logger; swap in Sentry (or similar) via `setErrorReporter`
  when a DSN/vendor is chosen.
