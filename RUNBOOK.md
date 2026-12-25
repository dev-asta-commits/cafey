# SyncFocus — Operations Runbook

Audience: whoever is on call for the production instance. Pairs with
`PRODUCTION.md` (plan + checklists) and `deploy/` (proxy + compose examples).

## 1. Topology at a glance

```
Internet → reverse proxy (TLS, single public origin)
             /, /assets/*  → static SPA (frontend/dist, SPA fallback to index.html)
             /api/*, /trpc*, /health, /ready → 127.0.0.1:3000  (bun backend HTTP)
             /ws                              → 127.0.0.1:3001  (bun backend WebSocket)
backend → managed Postgres via DATABASE_URL (no embedded PGlite in production)
```

- **One instance only** until WS fan-out/pub-sub exists (PRODUCTION.md R6).
  Rooms and timer clocks are in-process memory in `backend/src/trpc/hub.ts`.
- Health endpoints: `GET /health` (liveness, no DB), `GET /ready` (DB ping, 200/503),
  `GET /metrics` (Prometheus text; **never expose publicly** — scrape on loopback).
- Boot logs (JSON, `msg` field): `db ready (Postgres)`, `db migrations`,
  `boot: db + auth ready`, `boot: HTTP listening`, `boot: WS listening`.
  Any config problem aborts boot with `fatal boot error` and exit code 1
  (`Invalid production configuration: ...` lists every missing/unsafe value).

## 2. Required production configuration

Fail-fast guard in `backend/src/env-guard.ts` rejects boot unless:

| Variable | Requirement |
| --- | --- |
| `NODE_ENV` | `production` (baked into the Docker image) |
| `BETTER_AUTH_SECRET` | ≥32 chars, not the dev placeholder (`openssl rand -base64 32`) |
| `BETTER_AUTH_URL` | public `https://` origin, not localhost/`.local` |
| `FRONTEND_URL` | same public `https://` origin |
| `DATABASE_URL` | `postgres://` or `postgresql://` connection string |

Useful operational knobs (see `.env.example`): `API_PORT` (3000), `WS_PORT` (3001),
`TRUST_PROXY` (true), `DB_POOL_MAX` (10), `DB_MIGRATE_ON_BOOT` (true),
`GUEST_REAPER` (true), `RATE_LIMIT_{AUTH,CHAT,LOOKUP,WRITE}_PER_MIN`, `LOG_LEVEL`,
`SMTP_*`, OAuth ids/secrets.

## 3. Secrets

- Store all secrets in the platform secret manager; inject as env vars at runtime.
  Never bake them into the image or commit them.
- **Rotate `BETTER_AUTH_SECRET`:** generate a new secret, update the secret store,
  restart the service (rolling restart is fine on one instance: brief downtime).
  Rotation invalidates **every session** — all users are logged out. Schedule it
  accordingly and announce it.
- **Rotate `DATABASE_URL` credentials:** create new DB role/password → update
  secret → restart → revoke old credentials.
- **Rotate SMTP / OAuth secrets:** update secret → restart (new value read at boot).
- If the secret store itself is lost, recovery needs the escrowed values;
  document where backups of config live (Phase 9 checklist).

## 4. Deploy (artifact pinned by SHA)

1. CI on the commit must be green (`.github/workflows/ci.yml`).
2. Build and tag the image with the **commit SHA** (never `latest`):
   ```bash
   docker build -t syncfocus:<git-sha> .
   ```
3. **Back up Postgres before deploying** (especially when new migrations ship):
   ```bash
   pg_dump "$DATABASE_URL" --format=custom --file "backup-$(date +%Y%m%d-%H%M%S).dump"
   ```
4. Deploy the new SHA (`IMAGE_TAG=<git-sha> docker compose -f deploy/docker-compose.yml ... up -d`).
   Migrations run on boot under a Postgres advisory lock (`MIGRATION_LOCK_ID`), so
   N replicas cannot race; for a one-shot migration job set `DB_MIGRATE_ON_BOOT=false`
   and run migrations before rollout.
5. Update static files served by the proxy from the new image's `/app/public`
   (e.g. `docker run --rm --entrypoint tar syncfocus:<git-sha> -C /app/public -cf - . | tar -C /srv/syncfocus/public -xf -`).
6. Smoke test: `curl -fsS https://<origin>/health`, `curl -fsS https://<origin>/ready`,
   check boot logs, load the SPA, sign in, create/join a room, send a chat message.
7. Record the deployed SHA + timestamp in `PRODUCTION.md` (Baseline records).

## 5. Restart

```bash
docker compose -f deploy/docker-compose.yml restart api
```

- The process handles `SIGTERM`/`SIGINT` gracefully: stops the guest reaper,
  drains HTTP (`server.stop(false)`, up to 5s race), closes WebSockets with 1001
  and waits up to 5s, closes the DB pool, exits 0. A 10s force-exit guard
  ensures the container always stops.
- Verify after restart: `/health` 200, `/ready` 200 (`{"ok":true,"db":"ok"}`),
  boot logs show no `fatal boot error`.

## 6. Rollback

1. **Redeploy the previous image SHA** (pinned tag):
   `IMAGE_TAG=<previous-sha> docker compose ... up -d` and restore the previous
   static SPA files from that image.
2. **Schema check first.** Migrations are forward-only. Confirm the previous
   version is compatible with the schema the new version migrated to:
   - If the new release only added nullable columns/tables → old code usually works.
   - If it renamed/dropped/constrained things → old code may fail. Do **not**
     roll back the code; instead fix forward, or restore from backup (next step).
3. **Restore from backup only as a last resort** — state the data-loss window
   (time of backup → now) to stakeholders.

## 7. Backup & restore

- Managed Postgres should provide automated backups + point-in-time recovery.
  Record the retention window and RPO/RTO in `PRODUCTION.md` (Baseline records).
- **Restore rehearsal** (do this before launch, and repeat periodically):
  ```bash
  createdb <scratch_db>
  pg_restore --dbname <scratch_db_url> --clean --if-exists backup-YYYYMMDD-HHMMSS.dump
  # Boot a copy of the app pointed at the scratch DB and check /ready + a sign-in.
  DATABASE_URL=<scratch_db_url> NODE_ENV=development bun backend/src/index.ts
  ```
- A backup that has never been restored is not a backup.

## 8. Flush expired guests manually

The hourly reaper (`GUEST_REAPER=true`) purges guests older than 30 days under
an advisory lock, logging `guest purge` with counts. To run it on demand:

```bash
bun run --cwd backend purge:guests --dry-run   # count only
bun run --cwd backend purge:guests             # delete now
```

It removes guest messages (including those in other users' rooms), hosted rooms,
prefs, palettes and the user row (cascade removes sessions/accounts/friendships/
memberships/focus sessions) — idempotent and safe to repeat.

## 9. Investigate a broken room clock

Symptoms: clients in a room disagree on the countdown or the timer freezes.

1. Check `/ready` and `/health`; a 503 `/ready` points to DB connectivity.
2. Check logs for `ws connection` / `ws closed` and `trpc error` lines
   (`procedure: "room.*"`).
3. Room clocks live in memory in the single backend process. If the process
   restarted, in-flight room clocks reset — clients receive the new state on
   re-subscribe; a host can call `room.start` again.
4. Check the WS path end-to-end: proxy must forward `/ws` with `Upgrade` and a
   long read timeout (60s nginx default will drop idle sockets — the server
   pings every 30s, so a proxy timeout below 60s breaks long subscriptions).
   Test from a browser devtools: WebSocket to `wss://<origin>/ws`.
5. Metrics: `syncfocus_ws_connections`, `syncfocus_ws_connections_total`,
   `syncfocus_timer_transitions_total{phase,action}`,
   `syncfocus_trpc_errors_total{procedure,code}`.
6. If needed, restart the instance (graceful shutdown notifies WS clients with
   close code 1001; they reconnect and re-subscribe).

## 10. Metrics, logs, alerts

- Structured JSON logs on stdout (`backend/src/log.ts`), with request id
  (`x-request-id` response header), route, status, duration, user id; secrets/
  tokens/cookies are redacted. Ship to a queryable store; define retention.
- Prometheus metrics at `127.0.0.1:3000/metrics` (see `backend/src/metrics.ts`):
  `syncfocus_http_requests_total`, `syncfocus_http_request_duration_seconds`,
  `syncfocus_trpc_calls_total`, `syncfocus_trpc_errors_total`,
  `syncfocus_trpc_duration_seconds`, `syncfocus_ws_connections`,
  `syncfocus_ws_connections_total`, `syncfocus_signups_total{kind}`,
  `syncfocus_rooms_created_total`, `syncfocus_room_joins_total`,
  `syncfocus_timer_transitions_total`, `syncfocus_messages_sent_total`,
  `syncfocus_guest_purges_total`, `syncfocus_rate_limited_total`.
- Suggested alerts: `/ready` failing >2 min, 5xx rate >1% for 5 min, tRPC error
  rate spike, DB pool saturation (timeouts in logs), WS connection drop spike,
  failed migration at boot (`fatal boot error`), certificate expiry <14 days,
  disk usage on DB host, no `guest purge` log for >24h if reaper enabled.
- SLO targets (initial): p95 `/trpc` < 300ms; availability 99.5%; WS success >99%.

## 11. On-call escalation

- Primary on-call → backend owner → infrastructure/DB owner. Fill in real
  names/handles and the paging channel here before launch.
- Escalate immediately for: data loss or corruption, suspected secret leak
  (rotate secret, invalidate sessions), sustained 5xx >5 min, DB unavailable.
- Error reporting: `reportError` (`backend/src/error-report.ts`) logs through
  the structured logger; swap in Sentry (or similar) via `setErrorReporter`
  when a DSN/vendor is chosen.
