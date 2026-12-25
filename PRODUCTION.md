# SyncFocus — Production Plan

Status: **IN PROGRESS — application hardening complete on `release/0.1.0`; deployment-side items remain manual.**

Completed in code (commits after baseline `840166b`): config guard + secure cookies +
backdoor removal (`e2a8517`), observability + resilience (`b177056`), security hardening
(`ae9efea`), zod security upgrade (`66765f8`), production bundle `NODE_ENV` fix
(`73ab532`), Docker artifact (`0fa3cec`), CI (`4678f72`), migration sync (`e266126`),
runbook/deploy examples/privacy draft/ops scripts (this commit).

Scope: take the working MVP (`PLAN.md`) from a single-machine dev setup
(embedded PGlite, `localhost`, `Secure=false` cookies) to a deployable,
monitored, recoverable production service.

Legend used throughout:

| Tag | Meaning |
| --- | --- |
| `OK` | Already implemented and production-viable as-is. |
| `GAP` | Missing; requires work. |
| `BLOCKER` | Must be resolved before any public traffic. |
| `DEFER` | Accepted for post-launch. |

---

## 1. Current state (baseline)

Verified from the working tree at the time of writing:

- **Runtime:** Bun workspace (`bun.lock` present), npm workspaces `shared`,
  `backend`, `frontend` (`package.json`).
- **Backend:** Bun HTTP server on `API_PORT=3000` + a separate `ws` server on
  `WS_PORT=3001` (`backend/src/index.ts:51`, `:83`). tRPC v11 + BetterAuth.
- **Database:** dual-driver — embedded **PGlite** when `DATABASE_URL` is empty
  (`backend/src/db/index.ts:22`, data in `backend/.data/pgdata`), otherwise a
  `pg` `Pool` (`:31`). Migrations auto-apply at boot (`:41`).
- **Migrations:** `backend/drizzle/0000_careless_mongu.sql`,
  `0001_careful_nuke.sql`, `0002_palette_and_zen.sql` + `meta/`.
- **Auth:** BetterAuth email/password (`backend/src/auth.ts:25`), session 30d,
  `updateAge` 24h (`:27`), cookie `sameSite:'lax', secure:false` (`:31`).
  Guest accounts are ordinary users with a `guest_*@syncfocus.local` email.
- **Guest lifecycle:** 30-day TTL, reaper started at boot and hourly
  (`backend/src/index.ts:48` → `backend/src/guests.ts`).
- **Frontend:** React 19 + Vite 6 + Tailwind 4 SPA. **Strictly same-origin** —
  `createAuthClient({})` (`frontend/src/auth-client.ts:10`) and relative
  `/api` + `/trpc` calls. No `VITE_*` reference exists anywhere in
  `frontend/src` or `backend/src`; `VITE_API_URL`/`VITE_WS_URL` are consumed
  **only** by the Vite *dev* proxy (`frontend/vite.config.ts:6-7`).
- **Tests:** `bun test` → 40 backend + 5 frontend tests; `bun run e2e`
  (`backend/scripts/e2e.ts`); `bun run verify:tweaks`, `verify:palettes`.
- **Absent:** no `Dockerfile`, no `.dockerignore`, no CI config, no structured
  logging/metrics, no rate limiting, no backups.

---

## 2. Target production topology

```
              ┌──────────────────────────────────────────┐
  Internet ──▶│  TLS terminator / reverse proxy          │
              │  (Caddy | nginx | platform LB)           │
              │                                          │
              │  /            → static SPA dist/         │
              │  /api/auth/*  → 127.0.0.1:3000           │
              │  /trpc*       → 127.0.0.1:3000           │
              │  /health      → 127.0.0.1:3000           │
              │  /ws          → 127.0.0.1:3001  (Upgrade)│
              └──────────────────────────────────────────┘
                              │
                    ┌─────────┴─────────┐
                    ▼                   ▼
            ┌───────────────┐   ┌────────────────┐
            │ bun backend   │──▶│ Managed        │
            │ (1..N)        │   │ Postgres       │
            └───────────────┘   └────────────────┘
```

**Single public origin is mandatory, not cosmetic.** The SPA hard-codes
same-origin paths, so the API and the static site must be reachable under one
hostname; otherwise every auth/tRPC call 404s. `WS_PORT` must also be published
behind the same host under `/ws`.

---

## 3. Phase 0 — Freeze, baseline & repo hygiene

- [x] Freeze features: branch cut `release/0.1.0`; no feature work during hardening.
- [x] Confirm a clean baseline on commit `840166b`:
  - [x] `bun install --frozen-lockfile`
  - [x] `npx tsc --noEmit` in `frontend/` and `backend/` → 0 errors
  - [x] `bun run test` → passes (43 backend + 5 frontend after hardening)
  - [x] `bun run build` → `backend/dist` + `frontend/dist` produced
  - [x] `bun run e2e` → passes
  - [x] `bun run verify:tweaks` → passes
  - [x] `bun run verify:palettes` → passes
- [x] Record the baseline commit SHA (`840166b`) under Baseline records.
- [x] Repo hygiene:
  - [x] Delete stray prototype HTML / PNG.
  - [x] Remove in-place compiled `.js` shadow copies; backend tsconfig sets `noEmit`.
  - [x] `.gitignore` covers emitted `.js`; none tracked.
  - [x] CI check (`bun run verify:hygiene`) fails if emitted `.js` appears.
  - [x] `backend/dist/` and `frontend/dist/` gitignored and untracked.
  - [x] `.env` gitignored; no secret committed.
- [x] Pin tool versions: Bun `1.4.5` in `package.json` (`packageManager`, `engines`).
- [x] Release version `0.1.0`.
---

## 4. Phase 1 — Configuration & secrets

All env access funnels through `backend/src/env.ts`; `.env.example` documents every key.

Application-side (done):
- [x] Fail-fast production guard: `productionConfigErrors` / `assertProductionConfig`
      in `backend/src/env-guard.ts`, called first in `main()` (`backend/src/index.ts:128`).
      Rejects unset/placeholder/short secret, non-HTTPS or localhost origins, missing or
      non-postgres `DATABASE_URL`. Tests: `backend/test/env-guard.test.ts`.
- [x] Session cookie policy env-driven: `backend/src/cookie-policy.ts` used by
      `backend/src/auth.ts` (`httpOnly`, `sameSite:'lax'`, `secure: isProduction`).
- [x] `NODE_ENV` read dynamically in `backend/src/env.ts` so `bun build` cannot fold
      it to `"development"` in the production bundle.
- [x] `.env.example` documents `LOG_LEVEL`, `TRUST_PROXY`, `DB_POOL_MAX`,
      `DB_MIGRATE_ON_BOOT`, `GUEST_REAPER`, `RATE_LIMIT_*_PER_MIN`.
- [x] Audited `process.env` reads; all go through `env.ts`.
- [x] Log redaction of secrets/cookies/tokens (`backend/src/log.ts`).
- [x] Secret rotation documented: `RUNBOOK.md` §3 (rotating `BETTER_AUTH_SECRET`
      invalidates every session — announce and schedule).

Deployment-side (manual, before Phase 7):
- [ ] Set a real `BETTER_AUTH_SECRET` from the secret store (`openssl rand -base64 32`).
- [ ] Set `BETTER_AUTH_URL` and `FRONTEND_URL` to the public HTTPS origin.
- [ ] Set `DATABASE_URL` to managed Postgres (`sslmode=require`).
- [ ] Set `API_PORT`/`WS_PORT` matching the proxy; keep bound to loopback.
- [ ] Store secrets in the platform secret manager, not a committed file or image layer.
---

## 5. Phase 2 — Required application changes

- [x] `BLOCKER` **Cookie `secure` flag** — env-driven via `backend/src/cookie-policy.ts`
      + `backend/src/auth.ts`; tests in `backend/test/env-guard.test.ts`.
- [x] `BLOCKER` **Fail-fast config validation** — `backend/src/env-guard.ts`, wired at boot.
- [x] `BLOCKER` **Dev backdoor** — `signInAs()` removed from `frontend/src/auth-client.ts`.
- [x] `GAP` **Readiness probe** — `GET /ready` pings DB with 2s timeout → 200 / 503;
      `/health` stays liveness (`backend/src/index.ts`).
- [x] `GAP` **Structured logging** — JSON logger `backend/src/log.ts` with level, ts,
      request id, route, status, latency, user id, secret redaction.
- [x] `GAP` **Graceful shutdown** — `shutdown(signal, exitCode)` drains HTTP, closes WS
      with 1001, closes DB pool, force-exit timer 10s; `unhandledRejection` reported,
      `uncaughtException` reported + exit 1.
- [x] `GAP` **Migration concurrency** — boot migrations take Postgres advisory lock
      (`MIGRATION_LOCK_ID = 7_726_241_350`) in `backend/src/db/index.ts`;
      `DB_MIGRATE_ON_BOOT=false` supported for one-shot migration jobs.
- [x] `GAP` **Reaper concurrency** — `tryWithAdvisoryLock(REAPER_LOCK_ID, ...)` in
      `backend/src/guests.ts`; runs hourly, only when `GUEST_REAPER=true`.
- [x] `GAP` **Error reporting** — pluggable `ErrorReporter` in
      `backend/src/error-report.ts`, wired into tRPC `INTERNAL_SERVER_ERROR` and
      process handlers; swap in Sentry via `setErrorReporter` (vendor decision pending).
- [x] `GAP` **Observability instrumentation** — Prometheus registry
      `backend/src/metrics.ts` (HTTP, tRPC, WS, signups, rooms, timer transitions,
      messages, guest purges, rate limits); exposed at `/metrics` (loopback-only).
- [ ] `GAP` `requireEmailVerification: false` (`backend/src/auth.ts`) — **decision pending**
      for non-guest signups (currently accepted; SMTP verification optional).
- [x] `DEFER` Password reset / account recovery — still deferred post-launch.
---

## 6. Phase 3 — Infrastructure & reverse proxy

Provided in repo:
- [x] Reverse-proxy config templates: `deploy/Caddyfile` and `deploy/nginx.conf`
      (TLS/HSTS, static SPA with fallback, `/api` + `/trpc` + `/health` + `/ready`
      to `127.0.0.1:3000`, `/ws` upgrade to `127.0.0.1:3001` with long timeout,
      `/metrics` not exposed publicly, cache headers for hashed assets, `no-cache`
      for `index.html`, 16 MB body limit).
- [x] Compose example: `deploy/docker-compose.yml` (loopback-published ports,
      non-root image, healthcheck, log rotation).
- [x] CORS is restricted to the configured origin(s) (`backend/src/index.ts`);
      cross-site state-changing requests rejected (`isCrossSiteRequest`).

Manual provisioning:
- [ ] Provision host/container platform and DNS.
- [ ] Obtain/attach TLS certificates for the public origin.
- [ ] Run the proxy from `deploy/` and confirm no public exposure of `3000`/`3001`.
- [ ] Decide replica count: launch with **one instance** (rooms are in-process,
      PRODUCTION.md R6).
---

## 7. Phase 4 — Database

Verified in repo:
- [x] Migration path clean: `bun run db:generate` surfaced one schema drift
      (`user_pref.zen` default) → added `backend/drizzle/0003_groovy_power_pack.sql`.
- [x] `0001_careful_nuke.sql` reviewed — only creates `user_pref` + FK; no destructive
      statements despite the name.
- [x] All migrations applied cleanly to a fresh Postgres 16 container during the
      Docker smoke test (`/ready` returned `{"ok":true,"db":"ok"}`; boot logged
      `db migrations` + `boot: db + auth ready`).
- [x] Boot migration mechanism: advisory-locked, idempotent across replicas;
      `DB_MIGRATE_ON_BOOT=false` for one-shot migration jobs.
- [x] Pool sizing env `DB_POOL_MAX` (default 10), 10s connect timeout, 30s idle
      timeout, pool error listener; TLS via `sslmode=require` in the URL.
- [x] Restore rehearsal procedure documented (`RUNBOOK.md` §7).

Manual provisioning:
- [ ] Provision managed Postgres; dedicated least-privilege role/database.
- [ ] Enable automated backups + PITR and record retention/RPO/RTO in Baseline records.
- [ ] Rehearse a restore into a scratch instance and boot the app against it.
- [ ] `EXPLAIN ANALYZE` hot-path queries (`backend/src/stats.ts`, room lookup by code,
      guest purge `createdAt`); confirm large purges stay bounded.
---

## 8. Phase 5 — Build & release artifact

- [x] Backend build: `bun build src/index.ts --target=bun --outdir=dist` (`backend/package.json`) → `backend/dist/index.js` (~3.1 MB, all JS deps bundled).
- [x] Frontend build: `tsc --noEmit && vite build` → `frontend/dist` hashed assets.
- [x] Built SPA contains no baked `localhost` (`grep -rn localhost frontend/dist/assets` → no hits; enforced in CI).
- [x] Artifact strategy: **container image** — multi-stage `Dockerfile` (build → `oven/bun:1.4.5-slim` runtime, non-root `bun` user, healthcheck on `/health`, migrations at `/app/drizzle`, SPA at `/app/public`) + `.dockerignore`.
- [x] Built artifact verified: image starts, **fail-fast config guard aborts with exit 1** when prod env is missing, and full container run against Postgres 16 succeeds (`db ready (Postgres)`, migrations, `boot: HTTP listening`, `/health` 200, `/ready` 200).
- [x] Build-vs-runtime split documented: frontend is baked at build time; runtime origin change requires a rebuild (no `VITE_*` read in `frontend/src`).
- [x] Artifact tagging by commit SHA + rollout/rollback procedure in `RUNBOOK.md` §4/§6.
---

## 9. Phase 6 — CI/CD & release gates

In repo:
- [x] CI workflow `.github/workflows/ci.yml` (GitHub Actions) with an ephemeral
      `postgres:16-alpine` service, running:
      - [x] `bun install --frozen-lockfile`
      - [x] typecheck both packages (`bun run typecheck`)
      - [x] `bun run test` (backend + frontend)
      - [x] `bun run e2e` against the Postgres service
      - [x] `bun run verify:tweaks` and `bun run verify:palettes`
      - [x] `bun run verify:hygiene`
      - [x] build both packages + no-`localhost` check on SPA assets
      - [x] dependency audit gate (`bun audit --prod`; dev-only esbuild advisory reported informationally)

Manual / GitHub settings:
- [ ] Make `verify` a required check on `main`; disable direct pushes.
- [ ] Add a staging environment mirroring production config; auto-deploy from `main`.
- [ ] Production deploys: manual approval, rollback documented (`RUNBOOK.md` §6),
      artifact pinned by SHA (never `latest`).
---

## 10. Phase 7 — First deploy & smoke test

- [ ] Apply migrations to production (per the Phase 4 decision).
- [ ] Deploy the artifact; watch boot logs for `[boot] db + auth ready`,
      `[boot] HTTP`, `[boot] WS` (`index.ts:45`, `:80`, `:94`).
- [ ] Smoke test over the public HTTPS origin:
  - [ ] `GET /health` → `{"ok":true,...}`
  - [ ] SPA loads at `/`; deep-link a client route → served, not 404
  - [ ] sign up → session cookie present with `Secure`, `HttpOnly`, `SameSite`
  - [ ] reload → session persists (BetterAuth `getSession`)
  - [ ] `continueAsGuest` → guest account created with a `guest_*@syncfocus.local` email
  - [ ] create a room → second browser joins by code → timer stays in sync
  - [ ] WebSocket connects over `wss://` through `/ws` and receives
        `room.onState`; kill the socket → client re-subscribes and re-aligns
  - [ ] start/pause/**resume** the solo timer → counts down from the paused
        value (regression guard for the resume fix)
  - [ ] zen mode (`Z`) → only the bottom-right dock is visible
  - [ ] save a custom palette → share → open the share code in a **logged-out**
        browser → preview renders → import into a second account
  - [ ] chat message + reaction fan out to both clients live
  - [ ] leaderboard/profile aggregates render with real data
  - [ ] sign out → session cleared, protected routes refuse
- [ ] Verify CORS: an unexpected `Origin` does **not** receive
      `Access-Control-Allow-Origin`.
- [ ] Confirm nothing is reachable on `3000`/`3001` from the public internet.
- [ ] Record the deployed SHA and timestamp in this file.

---

## 11. Phase 8 — Observability & operations

Application-side (done):
- [x] `/health` (liveness), `/ready` (DB ping, 200/503), `/metrics` (Prometheus text) in `backend/src/index.ts`.
- [x] Structured JSON logs (`backend/src/log.ts`) with request id, route, status, duration, ip, user id; secrets/cookies/tokens redacted; request id echoed in `x-request-id`.
- [x] Metrics: HTTP rate/latency/errors, tRPC calls/errors/duration, WS connections gauge/total, signups (regular vs guest), rooms created/joins, timer transitions, messages sent, guest purges, rate-limited counts (`backend/src/metrics.ts`).
- [x] WS heartbeat: server pings every 30s, terminates dead sockets.
- [x] Error reporter hook with pluggable backend (`backend/src/error-report.ts`).
- [x] Runbook written: `RUNBOOK.md` — restart, rollback, restore, rotate secrets, flush expired guests (`purge:guests`), investigate broken room clock, metrics/logs/alerts, escalation. Manual account deletion script: `backend/scripts/delete-account.ts`.

Deployment-side (manual):
- [ ] Wire uptime monitoring to `/health` and `/ready` with alerting to an on-call channel.
- [ ] Ship logs to a queryable store; define retention.
- [ ] Build dashboards (request rate/latency/error-rate, WS count, active rooms, signups vs guest, purge counts, DB pool).
- [ ] Configure alert rules and SLO targets (p95 `/trpc` < 300ms; availability 99.5%; WS success >99%).
- [ ] Choose error-reporting vendor and wire `setErrorReporter`.
- [ ] Fill in on-call names/escalation path in `RUNBOOK.md` §11.
---

## 12. Phase 9 — Security & abuse hardening

Implemented in code:
- [x] `BLOCKER` Rate limiting: app-level fixed-window limiter (`backend/src/rate-limit.ts`, `backend/src/limiters.ts`) keyed by user id or IP; `/api/auth/*` limited by IP in `backend/src/index.ts`; tRPC surfaces gated: chat (`room.send`, `room.react`), lookups (`room.byCode`, `room.join`, `palette.get`, `palette.import`, `friends.search`), writes (`room.create`, `room.start`, `room.skip`, `room.setPresence`, `room.leave`, `prefs.set`, `prefs.reset`, `palette.save/remove/toggle`, `friends.request/accept`). Configurable via `RATE_LIMIT_*_PER_MIN`. 429 includes `retry-after` and increments `syncfocus_rate_limited_total`.
- [x] `BLOCKER` `secure:false` cookie fixed + `signInAs` backdoor removed.
- [x] Room codes now generated with `crypto` (non-enumerable); palette share codes already used crypto; both lookup paths rate-limited.
- [x] tRPC input validation audited: zod schemas on all inputs including subscription events; friend search query capped at 64 chars and **no longer returns emails**; `friends.request` rejects self/unknown; accept/reject validated.
- [x] Authorization: `room.send`/`react`/`history`/`setPresence`/`leave` require membership; `onState`/`onPresence`/`onMessage` subscriptions require membership; host-only timer controls; palette ownership checks.
- [x] CSRF: cross-site non-GET requests with foreign `Origin` (or `sec-fetch-site: cross-site` with no Origin) rejected with 403; CORS only echoes the configured origin; cookies `SameSite=Lax` + `Secure` in prod.
- [x] Passwords hashed by BetterAuth (`OK`); logs redact secrets/cookies/tokens; error reporter context excludes request bodies.
- [x] Dependency audit run: upgraded zod to `^4.6.6` clearing high advisory GHSA-mrhx-c7xc-m3w5; CI runs `bun audit --prod` (clean); remaining moderate esbuild advisory is dev-only (drizzle-kit/vite dev servers) and reported informationally.
- [x] Guest signups bounded by `/api/auth` IP rate limit + 30-day purge; app-level quotas in place.

Remaining (manual / launch decision):
- [ ] Add CAPTCHA / WAF challenge on guest signup if abuse is observed.
- [ ] Schedule external review/pentest (auth, room-join, palette-share).
- [ ] Set up automated backup of secret-store config / document recovery.
---

## 13. Phase 10 — Data lifecycle & privacy

- [x] Guest purge deletes all related rows: authored messages (including in other users' rooms), hosted rooms, prefs, palettes, user row (cascades sessions, OAuth accounts, friendships, room memberships, focus sessions). Verified in `backend/scripts/verify-palettes-guests.ts` (now also checks a guest message in another user's room is deleted while that room survives).
- [x] Guest 30-day TTL documented in `PRIVACY.md`; expired guest sessions rejected immediately.
- [x] Retention defined for guest data, account data, chat messages, focus sessions, logs (`PRIVACY.md`).
- [x] Privacy policy draft written: `PRIVACY.md` (data collected, use, guest expiry, retention, deletion/export, logging).
- [x] Manual account deletion path: `backend/scripts/delete-account.ts` (`--email/--id`, dry run, `--confirm` removes messages, hosted rooms, prefs, palettes, user cascade). Data export remains a manual operator procedure (`PRIVACY.md`).
- [x] No PII/secrets in logs or error reports (redaction + tests in `backend/test/observability.test.ts`).
- [ ] Legal review of `PRIVACY.md` + add operator contact before launch.
---

## 14. Phase 11 — Launch, rollback & post-launch

- [ ] Final go/no-go review: every `BLOCKER` above is checked, or explicitly
      accepted in writing with a named owner.
- [ ] Freeze config; snapshot the exact env values (secrets referenced by
      handle, never copied into this file).
- [ ] Deploy to production and run the full Phase 7 smoke test again.
- [ ] Announce to a small beta cohort first; keep the previous version warm.
- [ ] Rollback procedure (write it down, then test it):
  - [ ] Redeploy the previous artifact SHA.
  - [ ] Because migrations are forward-only: confirm whether the previous
            version is schema-compatible, and define the revert path if not.
  - [ ] Restore from backup only as a last resort, with the data-loss window
            stated.
- [ ] Post-launch cadence:
  - [ ] day 1: watch errors, latency, WS stability, signup abuse
  - [ ] week 1: verify the first guest purge produced sane counts; confirm
        backups ran and are restorable
  - [ ] month 1: review SLOs, cost, and the `DEFER` backlog

### Baseline records (fill in as phases complete)

| Item | Value |
| --- | --- |
| Baseline commit (Phase 0) | `840166b` |
| Hardening release head | `release/0.1.0` (see `git log`) |
| Production origin | _TBD (deployment)_ |
| Postgres instance | _TBD (deployment)_ |
| Deployed SHA / date (Phase 7) | _TBD_ |
| Backup retention / RPO / RTO | _TBD (set with Postgres provider)_ |
---

## 15. Risk register

| # | Risk | Impact | Mitigation |
| --- | --- | --- | --- |
| R1 | `DATABASE_URL` left empty → production silently runs embedded PGlite | Data loss on redeploy; no replication or backup | Boot guard (Phase 2); explicit Phase 1 checklist item; assert `!useEmbeddedDb` in prod |
| R2 | Default `BETTER_AUTH_SECRET` in production | Session forgery | Fail-fast validation; `openssl rand -base64 32` |
| R3 | `secure:false` session cookie over HTTP | Session hijacking | Set `secure:true`; enforce HTTPS + HSTS |
| R4 | Shipped `signInAs` backdoor with a guessable password | Account takeover | Strip from the production bundle |
| R5 | Multi-replica boot migrations race | Corrupt/failed schema apply | One-shot migration job or advisory lock |
| R6 | Multiple instances sit behind one WS port / no sticky routing | Rooms split across processes; one client misses events | Single instance until a pub/sub fan-out layer exists, or sticky routing + shared adapter |
| R7 | No rate limiting | Signup/message flooding, credential stuffing | Proxy + app limits, CAPTCHA |
| R8 | Enumerable short share/room codes | Unauthorized access to private rooms/palettes | Entropy floor + rate limiting |
| R9 | `http.stop()` + immediate `process.exit(0)` | Dropped in-flight requests on deploy | Drain, close pool, then exit |
| R10 | Never-restored backups | Unrecoverable outage | Rehearsed restore into a scratch instance |
| R11 | Frontend origin baked at build time | Config change requires a rebuild | Document; rebuild+redeploy on origin change |
| R12 | `/health` doesn't touch the DB | LB keeps routing to a DB-broken instance | Real readiness probe |
| R13 | Scope creep during hardening | Slipped launch | Hard feature freeze (Phase 0) |
| R14 | Compiled `.js` shadow copies beside `.ts` sources (no `outDir`) | Production silently runs stale code; divergent builds | Delete them; set `outDir`/`--noEmit`; CI check |

---

## Appendix A — Environment reference

Sourced from `.env.example` and `backend/src/env.ts`.

| Variable | Used by | Dev value | Production requirement |
| --- | --- | --- | --- |
| `BETTER_AUTH_SECRET` | `auth.ts:12` | `dev-secret-change-me-...` | Random 32-byte secret from a secret manager |
| `BETTER_AUTH_URL` | `auth.ts:13` | `http://localhost:3000` | Public HTTPS origin |
| `FRONTEND_URL` | `index.ts:12`, `auth.ts:15` | `http://localhost:5173` | Public HTTPS origin (CORS + trusted origin) |
| `DATABASE_URL` | `db/index.ts:31` | _(empty → PGlite)_ | Managed Postgres URL with `sslmode=require` |
| `API_PORT` | `index.ts:52` | `3000` | Loopback port for the proxy |
| `WS_PORT` | `index.ts:83` | `3001` | Loopback port for the proxy |
| `WEB_PORT` | `vite.config.ts:12` | `5173` | Dev only (prod serves static) |
| `VITE_API_URL` / `VITE_WS_URL` | `vite.config.ts:6-7` | `localhost` | **Build-time, dev-proxy only** — unused by `frontend/src` |

---

## Appendix B — Verification commands

```bash
# Baseline / CI gate
bun install --frozen-lockfile
(cd backend  && npx tsc --noEmit)
(cd frontend && npx tsc --noEmit)
bun run typecheck                                       # tsc --noEmit backend + frontend
bun run test                                            # 43 backend + 5 frontend
bun run e2e                                             # two-client join → synced focus
bun run verify:tweaks                                   # prefs, zen, profiles, friends
bun run verify:palettes                                 # palette share/import, guest expiry
bun run build                                           # backend dist + frontend dist
bun audit --prod                                        # expect: no vulnerabilities

# Repo hygiene guards
find backend/src backend/test -name '*.js' -not -path '*/node_modules/*'   # expect: no hits
find frontend/dist -name '*.js' | xargs grep -l localhost                  # expect: no hits

# Database
bun run db:generate                                     # expect no diff on an up-to-date schema
bun run db:push

# Post-deploy probes
curl -fsS https://<origin>/health
grep -rn "localhost" frontend/dist/assets               # expect no hits
```

---

## Appendix C — Decisions to confirm before Phase 3

- [ ] Hosting target: single VM vs container platform vs Kubernetes.
- [ ] Postgres provider and region (latency to the app + to users).
- [ ] Single-instance launch (recommended) vs multi-replica with WS fan-out.
- [ ] Embedding the frontend in the backend container, or serving it separately
      behind the same proxy (same-origin either way).
- [ ] Enforce email verification for non-guest signups? (currently `false`)
- [ ] Reaper + migration scheduling model: per-process, single job, or locked.
- [ ] Error reporting and log vendor.
- [ ] Whether to resolve the three `PLAN.md §Open Questions` before launch
      (ambient sound files, friend-request flow, per-room stats scope).

---

## Appendix D — Decisions taken during hardening (code)

- Single-instance launch: room clocks live in-process (`backend/src/trpc/hub.ts`); horizontal scaling needs a shared pub/sub adapter first.
- Static SPA served by the reverse proxy from the same public origin; baked at build time, no runtime origin config.
- Container artifact is self-contained JavaScript (no runtime `node_modules`); migrations are copied to `/app/drizzle` and run on boot under a Postgres advisory lock.
- Boot-time migrations kept (advisory-locked, idempotent); set `DB_MIGRATE_ON_BOOT=false` if a one-shot migration job is preferred later.
- Error reporting is a pluggable `ErrorReporter`; default is structured logs, Sentry can be wired via `setErrorReporter`.
- Email verification remains off for non-guest signups until delivery (SMTP) and the product decision are confirmed.
- Zod upgraded to v4 (`^4.6.6`) to clear a high-severity memory-exhaustion advisory; tRPC/zod schemas verified by unit tests, e2e and verification scripts.
- Remaining audit finding is dev-only esbuild (`drizzle-kit`/`vite` dev servers); not shipped in the production bundle.
