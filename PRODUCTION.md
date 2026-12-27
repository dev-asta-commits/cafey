# Cafey — Production Plan

Status: **IN PROGRESS — application hardening complete on `release/0.1.0`; Cloudflare Workers deployment implemented in code; account/domain provisioning remains manual.**

Completed in code (commits after baseline `840166b`): config guard + secure cookies +
backdoor removal (`e2a8517`), observability + resilience (`b177056`), security hardening
(`ae9efea`), zod security upgrade (`66765f8`), production bundle `NODE_ENV` fix
(`73ab532`), production build (`0fa3cec`), CI (`4678f72`), migration sync (`e266126`),
runbook/privacy draft/ops scripts, and Cloudflare Workers deployment (Worker entry,
Durable Object room hub, SSE subscriptions, Hyperdrive Postgres, static assets, Cron
Trigger guest purge, Wrangler config).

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

- **Runtime:** Bun workspace (`bun.lock` present) for local dev/tooling; the
  production runtime is a **Cloudflare Worker** (`backend/src/worker.ts`,
  `backend/wrangler.toml`) serving Vite assets and API routes on one origin.
- **Backend:** Bun HTTP server on `API_PORT=3000` for local dev (`backend/src/index.ts`);
  production uses the Worker fetch handler + `/trpc` SSE subscriptions. tRPC v11 +
  BetterAuth.
- **Database:** dual-driver — embedded **PGlite** when `DATABASE_URL` is empty
  (local dev, data in `backend/.data/pgdata`), otherwise Postgres via `pg`
  (`backend/src/db/postgres.ts`). In production the Worker uses a Hyperdrive binding
  and request-scoped pools; migrations run with `bun run --cwd backend db:migrate`.
  Local Bun boot still auto-applies migrations when `DB_MIGRATE_ON_BOOT=true`.
- **Migrations:** `backend/drizzle/0000_careless_mongu.sql`,
  `0001_careful_nuke.sql`, `0002_palette_and_zen.sql` + `meta/`.
- **Auth:** BetterAuth email/password (`backend/src/auth.ts:25`), session 30d,
  `updateAge` 24h (`:27`), cookie `sameSite:'lax', secure:false` (`:31`).
  Guest accounts are ordinary users with a `guest_*@syncfocus.local` email.
- **Guest lifecycle:** 30-day TTL; local Bun starts the hourly reaper at boot
  (`backend/src/guest-reaper.ts`), production uses the Worker Cron Trigger
  (`scheduled()` in `backend/src/worker.ts`), both advisory-locked in
  `backend/src/guests.ts`.
- **Frontend:** React 19 + Vite 6 + Tailwind 4 SPA. **Strictly same-origin** —
  `createAuthClient({})` (`frontend/src/auth-client.ts:10`) and relative
  `/api` + `/trpc` calls. No `VITE_*` reference exists anywhere in
  `frontend/src` or `backend/src`; `VITE_API_URL` is consumed **only** by the Vite
  *dev* proxy (`frontend/vite.config.ts:6`). Subscriptions use SSE through
  `httpSubscriptionLink` (`frontend/src/main.tsx`).
- **Tests:** `bun test` → 40 backend + 5 frontend tests; `bun run e2e`
  (`backend/scripts/e2e.ts`); `bun run verify:tweaks`, `verify:palettes`.
- **Absent:** no CI config, no structured logging/metrics, no rate limiting,
  no backups.

---

## 2. Target production topology

```
                         ┌──────────────────────────────────────────────┐
  Internet ─────────────▶│ Cloudflare edge (TLS, WAF, rate limiting)    │
                         │                                              │
                         │ Worker `cafey` (backend/src/worker.ts)       │
                         │   /, /assets/* → frontend/dist static assets │
                         │   /api/auth/*  → BetterAuth                  │
                         │   /trpc*       → tRPC HTTP + SSE             │
                         │   /health, /ready, /metrics                  │
                         └───────────────┬──────────────────────────────┘
                                         │
                 ┌───────────────────────┼───────────────────────┐
                 ▼                       ▼                       ▼
      ┌──────────────────┐   ┌────────────────────┐   ┌────────────────────┐
      │ RoomHubDO        │   │ Hyperdrive →       │   │ Cron Trigger       │
      │ (1 per room, SSE)│   │ Managed Postgres   │   │ hourly guest purge │
      └──────────────────┘   └────────────────────┘   └────────────────────┘
```

**Single public origin is mandatory, not cosmetic.** The SPA hard-codes
same-origin paths, so the API and the static site must be reachable under one
hostname; otherwise every auth/tRPC call 404s. Live subscriptions use SSE
(`httpSubscriptionLink`) fanned out by one Durable Object per room; there is no
dedicated realtime port or reverse-proxy config to manage.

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
- [ ] Set `DATABASE_URL` to managed Postgres (`sslmode=require`) and create a
      Cloudflare Hyperdrive config pointing at it; paste the Hyperdrive id into
      `backend/wrangler.toml`.
- [ ] Configure `BETTER_AUTH_URL` and `FRONTEND_URL` in `backend/wrangler.toml`
      vars to the public Worker/custom-domain HTTPS origin.
- [ ] Store secrets (`BETTER_AUTH_SECRET`, optional `METRICS_TOKEN`, SMTP/OAuth)
      in Cloudflare Worker secrets, not a committed file or build artifact.
---

## 5. Phase 2 — Required application changes

- [x] `BLOCKER` **Cookie `secure` flag** — env-driven via `backend/src/cookie-policy.ts`
      + `backend/src/auth.ts`; tests in `backend/test/env-guard.test.ts`.
- [x] `BLOCKER` **Fail-fast config validation** — `backend/src/env-guard.ts`, wired at boot.
- [x] `BLOCKER` **Dev backdoor** — `signInAs()` removed from `frontend/src/auth-client.ts`.
- [x] `GAP` **Readiness probe** — `GET /ready` pings DB with 2s timeout → 200 / 503;
      `/health` stays liveness (`backend/src/http.ts`).
- [x] `GAP` **Structured logging** — JSON logger `backend/src/log.ts` with level, ts,
      request id, route, status, latency, user id, secret redaction.
- [x] `GAP` **Graceful shutdown** — local Bun `shutdown(signal, exitCode)` drains HTTP,
      closes SSE/HTTP connections, closes DB pool, force-exit timer 10s;
      `unhandledRejection` reported, `uncaughtException` reported + exit 1. Cloudflare
      Workers replace the process lifecycle.
- [x] `GAP` **Migration concurrency** — local boot migrations take Postgres advisory lock
      (`MIGRATION_LOCK_ID = 7_726_241_350`) in `backend/src/db/index.ts`;
      production runs `bun run --cwd backend db:migrate` as a release job and the
      Worker forces `DB_MIGRATE_ON_BOOT=false`.
- [x] `GAP` **Reaper concurrency** — `tryWithAdvisoryLock(REAPER_LOCK_ID, ...)` in
      `backend/src/guests.ts`; local Bun runs hourly when `GUEST_REAPER=true`,
      production runs via the Worker Cron Trigger (`scheduled()`).
- [x] `GAP` **Error reporting** — pluggable `ErrorReporter` in
      `backend/src/error-report.ts`, wired into tRPC `INTERNAL_SERVER_ERROR` and
      process handlers; swap in Sentry via `setErrorReporter` (vendor decision pending).
- [x] `GAP` **Observability instrumentation** — Prometheus registry
      `backend/src/metrics.ts` (HTTP, tRPC, live subscriptions, signups, rooms,
      timer transitions, messages, guest purges, rate limits); exposed at `/metrics`
      (optional `METRICS_TOKEN` bearer protection in production; per-isolate).
- [ ] `GAP` `requireEmailVerification: false` (`backend/src/auth.ts`) — **decision pending**
      for non-guest signups (currently accepted; SMTP verification optional).
- [x] `DEFER` Password reset / account recovery — still deferred post-launch.
---

## 6. Phase 3 — Infrastructure & Cloudflare Workers

Provided in repo:
- [x] Cloudflare Worker config `backend/wrangler.toml` and entry
      `backend/src/worker.ts`: static asset binding for `frontend/dist` with SPA
      fallback, `run_worker_first` for API routes, `ROOM_HUB` Durable Object
      binding (`RoomHubDO`), `HYPERDRIVE` binding for Postgres, `NODE_ENV` +
      origin vars, and an hourly Cron Trigger for guest purge.
- [x] Durable Object room hub `backend/src/cloudflare/room-hub.ts` fanning out
      room state/presence/chat events as SSE across Worker isolates.
- [x] Worker request path creates/closes a request-scoped Postgres pool, resolves
      client IP from `cf-connecting-ip`, and serves `/metrics` only with
      `METRICS_TOKEN` in production.
- [x] CORS is restricted to the configured origin(s) (`backend/src/http.ts`);
      cross-site state-changing requests rejected (`isCrossSiteRequest`).
- [x] Removed legacy container and reverse-proxy deployment implementations.

Manual provisioning:
- [ ] Provision a Cloudflare account, domain/DNS, and Worker environment.
- [ ] Provision managed Postgres and create a Hyperdrive config; paste its id into
      `backend/wrangler.toml`.
- [ ] Configure `FRONTEND_URL` / `BETTER_AUTH_URL` vars and Worker secrets
      (`BETTER_AUTH_SECRET`, optional `METRICS_TOKEN`/SMTP/OAuth).
- [ ] Optional: configure Cloudflare WAF/rate-limiting rules for auth/guest abuse.
- [ ] Launch with the Durable Object hub (multiple Worker isolates are safe);
      monitor Durable Object duration/cost (SSE streams use DO duration).
---

## 7. Phase 4 — Database

Verified in repo:
- [x] Migration path clean: `bun run db:generate` surfaced one schema drift
      (`user_pref.zen` default) → added `backend/drizzle/0003_groovy_power_pack.sql`.
- [x] `0001_careful_nuke.sql` reviewed — only creates `user_pref` + FK; no destructive
      statements despite the name.
- [x] All migrations applied cleanly to a fresh Postgres 16 database during the
      production smoke test (`/ready` returned `{"ok":true,"db":"ok"}`; boot logged
      `db migrations` + `boot: db + auth ready`).
- [x] Migration mechanism: `bun run --cwd backend db:migrate` for production
      release jobs; local Bun boot migrations are advisory-locked and idempotent;
      the Cloudflare Worker forces `DB_MIGRATE_ON_BOOT=false`.
- [x] Pool sizing env `DB_POOL_MAX` (default 10) for local Bun; Worker uses a
      request-scoped pool of 2 with 10s connect timeout and 5s idle timeout; TLS via
      `sslmode=require` in the Hyperdrive/Postgres URL.
- [x] Restore rehearsal procedure documented (`RUNBOOK.md` §6).

Manual provisioning:
- [ ] Provision managed Postgres; dedicated least-privilege role/database.
- [ ] Enable automated backups + PITR and record retention/RPO/RTO in Baseline records.
- [ ] Rehearse a restore into a scratch instance and boot the app against it.
- [ ] `EXPLAIN ANALYZE` hot-path queries (`backend/src/stats.ts`, room lookup by code,
      guest purge `createdAt`); confirm large purges stay bounded.
---

## 8. Phase 5 — Build & release artifact

- [x] Backend build: `bun build src/index.ts --target=bun --outdir=dist` (`backend/package.json`) → `backend/dist/index.js` for local/server mode; the Worker is bundled by Wrangler from `backend/src/worker.ts`.
- [x] Frontend build: `tsc --noEmit && vite build` → `frontend/dist` hashed assets; `[assets]` in `backend/wrangler.toml` uploads this directory.
- [x] Built SPA contains no baked `localhost` (`grep -rn localhost frontend/dist/assets` → no hits; enforced in CI).
- [x] Artifact strategy: **Cloudflare Worker + static assets** — `bun run deploy` builds `frontend/dist` and runs `wrangler deploy` (config: `backend/wrangler.toml`). Migrations stay in `backend/drizzle/` and are applied with `bun run --cwd backend db:migrate` before deploy.
- [x] Worker bundle verified: `bunx wrangler deploy --dry-run` succeeds with `ROOM_HUB`, `HYPERDRIVE`, `ASSETS`, and vars bound.
- [x] Fail-fast config guard runs on first Worker request; production config requires secret, HTTPS origins, and a Postgres connection string.
- [x] Build-vs-runtime split documented: frontend is baked at build time; runtime origin change requires a rebuild (no `VITE_*` read in `frontend/src`).
- [x] Artifact tagging by commit SHA + rollout/rollback procedure in `RUNBOOK.md` §4/§5.
---

## 9. Phase 6 — CI/CD & release gates

In repo:
- [x] CI workflow `.github/workflows/ci.yml` (GitHub Actions) with an ephemeral
      Postgres 16 service, running:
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
- [ ] Production deploys: manual approval, rollback documented (`RUNBOOK.md` §5),
      Worker deployment pinned by commit SHA via `bun run deploy`.
---

## 10. Phase 7 — First deploy & smoke test

- [ ] Apply migrations to production (per the Phase 4 decision).
- [ ] Apply migrations: `bun run --cwd backend db:migrate`.
- [ ] Deploy the Worker: `bun run deploy`; watch Cloudflare deployment/logs for
the first request and Cron Trigger.
- [ ] Smoke test over the public HTTPS origin:
  - [ ] `GET /health` → `{"ok":true,...}`
  - [ ] SPA loads at `/`; deep-link a client route → served, not 404
  - [ ] sign up → session cookie present with `Secure`, `HttpOnly`, `SameSite`
  - [ ] reload → session persists (BetterAuth `getSession`)
  - [ ] `continueAsGuest` → guest account created with a `guest_*@syncfocus.local` email
  - [ ] create a room → second browser joins by code → timer stays in sync
  - [ ] SSE subscription connects to `/trpc` and receives `room.onState`;
        kill the stream → client re-subscribes and re-aligns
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
- [ ] Confirm the app is reachable only through the Worker HTTPS origin
      (no direct Postgres/public origin exposure).
- [ ] Record the deployed SHA and timestamp in this file.

---

## 11. Phase 8 — Observability & operations

Application-side (done):
- [x] `/health` (liveness), `/ready` (DB ping, 200/503), `/metrics` (Prometheus text, optional `METRICS_TOKEN`) in `backend/src/http.ts`.
- [x] Structured JSON logs (`backend/src/log.ts`) with request id, route, status, duration, ip, user id; secrets/cookies/tokens redacted; request id echoed in `x-request-id`.
- [x] Metrics: HTTP rate/latency/errors, tRPC calls/errors/duration, live connection gauge/total, signups (regular vs guest), rooms created/joins, timer transitions, messages sent, guest purges, rate-limited counts (`backend/src/metrics.ts`).
- [x] SSE heartbeats: Durable Object hub pings every 20s and drops dead streams.
- [x] Error reporter hook with pluggable backend (`backend/src/error-report.ts`).
- [x] Runbook written: `RUNBOOK.md` — restart, rollback, restore, rotate secrets, flush expired guests (`purge:guests`), investigate broken room clock, metrics/logs/alerts, escalation. Manual account deletion script: `backend/scripts/delete-account.ts`.

Deployment-side (manual):
- [ ] Wire uptime monitoring to `/health` and `/ready` with alerting to an on-call channel.
- [ ] Ship logs to a queryable store; define retention.
- [ ] Build dashboards (request rate/latency/error-rate, live connections, active rooms, Durable Object duration/errors, signups vs guest, purge counts, DB pool).
- [ ] Configure alert rules and SLO targets (p95 `/trpc` < 300ms; availability 99.5%; SSE reconnect success >99%).
- [ ] Choose error-reporting vendor and wire `setErrorReporter`.
- [ ] Fill in on-call names/escalation path in `RUNBOOK.md` §10.
---

## 12. Phase 9 — Security & abuse hardening

Implemented in code:
- [x] `BLOCKER` Rate limiting: app-level fixed-window limiter (`backend/src/rate-limit.ts`, `backend/src/limiters.ts`) keyed by user id or IP; `/api/auth/*` limited by IP in `backend/src/http.ts`; tRPC surfaces gated: chat (`room.send`, `room.react`), lookups (`room.byCode`, `room.join`, `palette.get`, `palette.import`, `friends.search`), writes (`room.create`, `room.start`, `room.skip`, `room.setPresence`, `room.leave`, `prefs.set`, `prefs.reset`, `palette.save/remove/toggle`, `friends.request/accept`). Configurable via `RATE_LIMIT_*_PER_MIN`. 429 includes `retry-after` and increments `syncfocus_rate_limited_total`.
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
- [ ] Deploy to production (`bun run deploy`) and run the full Phase 7 smoke test again.
- [ ] Announce to a small beta cohort first; keep the previous version warm.
- [ ] Rollback procedure (write it down, then test it):
  - [ ] Roll back with `wrangler rollback`, or redeploy the previous commit SHA.
  - [ ] Because migrations are forward-only: confirm whether the previous
            version is schema-compatible, and define the revert path if not.
  - [ ] Restore from backup only as a last resort, with the data-loss window
            stated.
- [ ] Post-launch cadence:
  - [ ] day 1: watch errors, latency, SSE/DO stability, signup abuse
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
| R6 | Room events split across Worker isolates | Clients miss live updates | Per-room Durable Object hub (`RoomHubDO`) fans out SSE across isolates |
| R7 | No rate limiting | Signup/message flooding, credential stuffing | Cloudflare WAF/rate limits + app limits, CAPTCHA |
| R8 | Enumerable short share/room codes | Unauthorized access to private rooms/palettes | Entropy floor + rate limiting |
| R9 | Local Bun `http.stop()` + immediate `process.exit(0)` | Dropped in-flight requests on deploy | Drain, close pool, then exit; Workers replaces process lifecycle |
| R10 | Never-restored backups | Unrecoverable outage | Rehearsed restore into a scratch instance |
| R11 | Frontend origin baked at build time | Config change requires a rebuild | Document; rebuild+redeploy on origin change |
| R12 | `/health` doesn't touch the DB | Traffic keeps hitting a DB-broken instance | Real readiness probe `/ready` |
| R13 | Scope creep during hardening | Slipped launch | Hard feature freeze (Phase 0) |
| R14 | Compiled `.js` shadow copies beside `.ts` sources (no `outDir`) | Production silently runs stale code; divergent builds | Delete them; set `outDir`/`--noEmit`; CI check |
| R15 | SSE streams long-lived in Durable Objects | DO duration/cost growth; connection limits | 20s heartbeats, membership-gated subscriptions, monitor DO metrics/cost |

---

## Appendix A — Environment reference

Sourced from `.env.example` and `backend/src/env.ts`.

| Variable / binding | Used by | Dev value | Production requirement |
| --- | --- | --- | --- |
| `BETTER_AUTH_SECRET` | `backend/src/env.ts` | `dev-secret-change-me-...` | Worker secret, random 32-byte value |
| `BETTER_AUTH_URL` | `backend/src/env.ts` | `http://localhost:3000` | Worker var, public HTTPS origin |
| `FRONTEND_URL` | `backend/src/env.ts` | `http://localhost:5173` | Worker var, public HTTPS origin (CORS + trusted origin) |
| `DATABASE_URL` | `backend/src/db/index.ts` | _(empty → PGlite)_ | Local server Postgres URL; Worker uses Hyperdrive binding (`env.HYPERDRIVE.connectionString`) |
| `HYPERDRIVE` (binding) | `backend/src/worker.ts` | — | Cloudflare Hyperdrive config id in `wrangler.toml` |
| `ROOM_HUB` (binding) | `backend/src/worker.ts` | — | Durable Object namespace `RoomHubDO` |
| `ASSETS` (binding) | `backend/src/worker.ts` | — | Static assets from `frontend/dist` |
| `API_PORT` | `backend/src/index.ts` | `3000` | Local Bun server only |
| `WEB_PORT` | `frontend/vite.config.ts` | `5173` | Dev only (prod serves static) |
| `VITE_API_URL` | `frontend/vite.config.ts` | `localhost` | **Build-time, dev-proxy only** — unused by `frontend/src` |
| `METRICS_TOKEN` | `backend/src/http.ts` | _(unset)_ | Required for `/metrics` access in production |
| `DB_MIGRATE_ON_BOOT` | `backend/src/index.ts` | `true` | Forced `false` in Worker; run `db:migrate` before deploy |
| `GUEST_REAPER` | `backend/src/guest-reaper.ts` | `true` | Local Bun only; Worker Cron Trigger handles purge |

---

## Appendix B — Verification commands

```bash
# Baseline / CI gate
bun install --frozen-lockfile
(cd backend  && npx tsc --noEmit)
(cd frontend && npx tsc --noEmit)
bun run typecheck                                       # tsc --noEmit backend + frontend
bun run test                                            # 43 backend + 5 frontend
bun run e2e                                             # two-client join → synced focus (SSE)
bun run verify:tweaks                                   # prefs, zen, profiles, friends
bun run verify:palettes                                 # palette share/import, guest expiry
bun run build                                           # backend dist + frontend dist
bun run --cwd frontend build                            # build Worker static assets
(cd backend && bunx wrangler deploy --dry-run)          # validate Worker bundle/bindings
bun audit --prod                                        # expect: no vulnerabilities

# Repo hygiene guards
find backend/src backend/test -name '*.js' -not -path '*/node_modules/*'   # expect: no hits
find frontend/dist -name '*.js' | xargs grep -l localhost                  # expect: no hits

# Database
bun run db:generate                                     # expect no diff on an up-to-date schema
bun run db:migrate                                      # apply migrations (production/release job)

# Post-deploy probes
curl -fsS https://<origin>/health
grep -rn "localhost" frontend/dist/assets               # expect no hits
```

---

## Appendix C — Decisions to confirm before Phase 3

- [x] Hosting target: **Cloudflare Workers** (`backend/wrangler.toml`, `backend/src/worker.ts`).
- [ ] Postgres provider and region (latency to the app + to users).
- [x] Room fan-out: Durable Object `RoomHubDO` (`backend/src/cloudflare/room-hub.ts`).
- [x] Serving the frontend: Worker static assets binding from `frontend/dist` on the same origin.
- [ ] Enforce email verification for non-guest signups? (currently `false`)
- [ ] Reaper + migration scheduling model: per-process, single job, or locked.
- [ ] Error reporting and log vendor.
- [ ] Whether to resolve the three `PLAN.md §Open Questions` before launch
      (ambient sound files, friend-request flow, per-room stats scope).

---

## Appendix D — Decisions taken during hardening (code)

- Production runtime is a Cloudflare Worker; local dev still uses Bun (`backend/src/index.ts`).
- Room clocks/events fan out through one Durable Object per room (`RoomHubDO`), with SSE subscriptions (`httpSubscriptionLink`).
- Static SPA served by the Worker static assets binding from the same public origin; baked at build time, no runtime origin config.
- Postgres access in the Worker uses Hyperdrive with a request-scoped pool; PGlite remains local-dev only.
- Migrations stay in `backend/drizzle/` and run via `bun run --cwd backend db:migrate`; the Worker forces `DB_MIGRATE_ON_BOOT=false`.
- Error reporting is a pluggable `ErrorReporter`; default is structured logs, Sentry can be wired via `setErrorReporter`.
- Email verification remains off for non-guest signups until delivery (SMTP) and the product decision are confirmed.
- Zod upgraded to v4 (`^4.6.6`) to clear a high-severity memory-exhaustion advisory; tRPC/zod schemas verified by unit tests, e2e and verification scripts.
- Remaining audit finding is dev-only esbuild (`drizzle-kit`/`vite` dev servers); not shipped in the production bundle.
