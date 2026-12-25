# SyncFocus — Production Plan

Status: **DRAFT — planning only.** No application code has been touched.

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

- [ ] Freeze features: branch cut `release/0.1.0`; no feature work during hardening.
- [ ] Confirm a clean baseline on that commit:
  - [ ] `bun install --frozen-lockfile`
  - [ ] `npx tsc --noEmit` in `frontend/` and `backend/` → 0 errors
  - [ ] `bun run test` → backend 40 pass, frontend 5 pass, 0 fail
  - [ ] `bun run build` → `backend/dist` + `frontend/dist` produced
  - [ ] `bun run e2e` → passes
  - [ ] `bun run verify:tweaks` → passes
  - [ ] `bun run verify:palettes` → passes
- [ ] Record the baseline commit SHA in this file under Phase 11.
- [ ] Repo hygiene (`GAP`):
  - [ ] Delete the stray prototype `syncfocus_social_pomodoro_app.html`.
  - [ ] Delete the stray `Gemini_Generated_Image_1651a77d811f92d4.png`.
  - [ ] `BLOCKER` **Remove the in-place compiled `.js` shadow copies.**
        `backend/tsconfig.json` sets no `outDir` (it just extends
        `tsconfig.base.json` and includes `src`, `test`, `drizzle.config.ts`),
        so any plain `tsc` run emits `.js` **beside** each `.ts`. The tree
        currently contains shadow copies for `backend/src/{index,auth,env,guests,stats,timer}.js`,
        `backend/src/db/{index,schema}.js`, `backend/src/trpc/{hub,init,router}.js`,
        all seven `backend/src/trpc/routers/*.js`, `backend/drizzle.config.js`,
        and `backend/test/*.js` — and they are **newer** than the sources
        (emitted 13:21 from sources last edited 13:06). A stale `.js` can
        shadow its `.ts` at resolution time, so production could silently run
        old code. Delete them, add `outDir` (or use `--noEmit` everywhere), and
        confirm `bun src/index.ts` still boots with only `.ts` present.
  - [ ] Add `*.js` build-output patterns to `.gitignore` (it currently has no
        rule covering emitted `.js`), and confirm none of these shadow copies
        are tracked.
  - [ ] Add a CI check that fails if emitted `.js` appears under `backend/src`
        or `backend/test`.
  - [ ] Confirm `backend/dist/` and `frontend/dist/` are gitignored (`OK`,
        `.gitignore`) and untracked.
  - [ ] Confirm `.env` is gitignored (`OK`) and **no** secret is committed.
- [ ] Pin tool versions: record the Bun version (`bun --version`) and add
      `"engines"` / a `.tool-versions` note so builds are reproducible.
- [ ] Decide the release version (`package.json` is `0.1.0`).

---

## 4. Phase 1 — Configuration & secrets

All env access funnels through `backend/src/env.ts`; `.env.example` documents
the keys. Root `.env` is loaded explicitly from the repo root (`env.ts:8`).

- [ ] `BLOCKER` Set a real `BETTER_AUTH_SECRET`:
      `openssl rand -base64 32` → inject via the platform's secret store.
      Note `env.betterAuthSecret` **silently falls back** to
      `dev-secret-change-me-please-0123456789abcdef` (`env.ts:34`) — a deploy
      that forgets it will boot happily with a public secret.
- [ ] `BLOCKER` Set `BETTER_AUTH_URL` to the public HTTPS origin
      (e.g. `https://app.syncfocus.dev`). It is the BetterAuth `baseURL`
      (`auth.ts:13`).
- [ ] `BLOCKER` Set `FRONTEND_URL` to the same public origin. It is the sole
      CORS `Access-Control-Allow-Origin` (`index.ts:12`) **and** a trusted
      origin (`auth.ts:15`). A wrong value silently breaks login.
- [ ] `BLOCKER` Set `DATABASE_URL` to the managed Postgres connection string
      (with `sslmode=require`). Leaving it empty makes production run on
      embedded PGlite — a single-process, single-disk, non-replicated store.
- [ ] Set `API_PORT` / `WS_PORT` to the values the proxy targets
      (defaults `3000` / `3001` are fine if the proxy matches).
- [ ] Keep the two ports **bound to loopback** (`127.0.0.1`), never publicly.
- [ ] Store secrets in the platform secret manager, not in a committed file or
      image layer.
- [ ] Document rotation steps for `BETTER_AUTH_SECRET` (rotating it invalidates
      every session → all users are logged out; schedule accordingly).
- [ ] Verify no other code path reads a secret with a permissive default:
      `grep -rn "process.env" backend/src`.

---

## 5. Phase 2 — Required application changes (inventory only)

**Do not implement in this phase.** This is the backlog that Phase 1 exposed.
Each item is small; none should be started until scope is agreed.

- [ ] `BLOCKER` **Cookie `secure` flag.** `backend/src/auth.ts:31` hard-codes
      `secure: false`, so the session cookie is sent over plaintext HTTP. Make
      it environment-driven (`secure: true` in production, `sameSite:'lax'`
      retained) and add a test asserting the production value.
- [ ] `BLOCKER` **Fail-fast config validation.** `env.ts` falls back for every
      value. Add a production-mode guard that throws at boot when
      `BETTER_AUTH_SECRET` / `BETTER_AUTH_URL` / `FRONTEND_URL` / `DATABASE_URL`
      are unset or still set to their dev placeholders.
- [ ] `BLOCKER` **Dev backdoor in the shipped bundle.**
      `frontend/src/auth-client.ts:29` `signInAs()` signs in with the
      deterministic, guessable password `guest-${slug}-0000`. It is exported
      from a module that ships to browsers. Remove it from the production build
      (or gate behind `import.meta.env.DEV`).
- [ ] `GAP` **Readiness probe.** `/health` returns `{ok:true}` without touching
      the DB (`index.ts:66`). Add a real readiness check that round-trips a
      trivial query, and keep `/health` as liveness.
- [ ] `GAP` **Structured logging.** Replace `console.log` with JSON logs
      (level, timestamp, request id, route, latency, userId) and redact
      secrets/cookies.
- [ ] `GAP` **Graceful shutdown ordering.** `shutdown` calls `http.stop()` /
      `wss.close()` then `process.exit(0)` immediately (`index.ts:96-103`),
      which races in-flight requests. Await drain, close the `pg` Pool, then
      exit; also treat `unhandledRejection`/`uncaughtException` explicitly.
- [ ] `GAP` **Migration concurrency.** Migrations run inside `getDb()` at every
      boot (`db/index.ts:36`). With N replicas, N processes race the migrator.
      Either run migrations as a one-shot job before rollout and disable boot
      migration in production, or take a Postgres advisory lock.
- [ ] `GAP` **Reaper concurrency.** `startGuestReaper(db)` (`index.ts:48`) runs
      per process, so N replicas sweep hourly in parallel. The purge is
      idempotent (`guests.ts` re-checks), so this is wasteful rather than
      corrupting, but move it to a single scheduled job / advisory lock.
- [ ] `GAP` **Error reporting.** Add an error reporter (Sentry or equivalent)
      wired into tRPC error handling and the process-level handlers.
- [ ] `GAP` **Observability instrumentation.** Counters/histograms for signups,
      guest signups, active rooms, WS connections, timer phase transitions,
      purge counts, tRPC error rate, p95 latency.
- [ ] `GAP` `requireEmailVerification: false` (`auth.ts:25`) means real
      accounts can be created with unowned email addresses. Decide: enforce
      verification for non-guest signups, or explicitly accept it.
- [ ] `DEFER` Password reset / account recovery flow (none exists today).

---

## 6. Phase 3 — Infrastructure & reverse proxy

- [ ] Provision the host/container platform (one of: single VM, Docker host,
      Fly.io/Render/Railway, Kubernetes).
- [ ] `BLOCKER` Terminate TLS at the proxy; obtain and auto-renew certificates
      (`Caddy` gets this for free; with nginx use certbot).
- [ ] Configure routing on the single public origin:
      - [ ] `GET /` and asset paths → serve `frontend/dist/` as static files,
            with SPA fallback (`try_files $uri /index.html`) so client routes
            resolve.
      - [ ] `/api/*` → `http://127.0.0.1:3000` (preserve cookies; no path
            rewriting — BetterAuth's `basePath` is `/api/auth`, `auth.ts:14`).
      - [ ] `/trpc*` → `http://127.0.0.1:3000`.
      - [ ] `/health` → `http://127.0.0.1:3000`.
      - [ ] `/ws` → `http://127.0.0.1:3001` with WebSocket upgrade headers
            (`Upgrade`/`Connection`) and a long read/idle timeout.
- [ ] Set proxy timeouts for long-lived WS connections (nginx default
      `proxy_read_timeout 60s` will drop sockets; raise it).
- [ ] Confirm no direct public exposure of `3000`/`3001`.
- [ ] Add compression + immutable cache headers for hashed assets
      (`frontend/dist/assets/*`), and `no-cache` for `index.html`.
- [ ] Set security headers: `Strict-Transport-Security`, `X-Content-Type-Options`,
      `Referrer-Policy`, and a CSP compatible with Vite output.
- [ ] Verify CORS needs no change: since the SPA is same-origin, the
      `env.frontendUrl` CORS header (`index.ts:12`) only matters for
      cross-origin tooling. Keep it set to the public origin regardless.
- [ ] Decide the replica count and confirm the app is horizontally safe:
      stateless except for the DB; rooms are server-authoritative
      (`PLAN.md §9`) — but see the WS fan-out caveat in the risk register.

---

## 7. Phase 4 — Database

- [ ] Provision managed Postgres (Prisma Postgres, RDS, Neon, Supabase, Cloud SQL…).
- [ ] `BLOCKER` Create a dedicated role/database for the app (least privilege:
      no superuser, no `CREATEDB`).
- [ ] Require TLS (`sslmode=require`); verify the pool actually negotiates it.
- [ ] Set `Pool` sizing against the platform's connection limit; if the provider
      offers a pooler (PgBouncer), point `DATABASE_URL` at it.
- [ ] **Generate a clean migration path** — `drizzle/` currently carries
      MVP-era migrations including `0001_careful_nuke.sql`. Confirm the set
      applied to a **fresh** production database yields the intended schema:
      - [ ] `DATABASE_URL=<staging> bun run db:generate` produces **no** diff.
      - [ ] Apply migrations to a scratch database and diff the resulting schema
            against `backend/src/db/schema.ts`.
      - [ ] Explicitly review `0001_careful_nuke.sql` for destructive statements.
- [ ] Decide the production migration mechanism: one-shot job vs boot-time
      (see Phase 2), and document the rollout order (migrate → deploy).
- [ ] Enable automated backups + point-in-time recovery; record the retention
      window and the RPO/RTO targets.
- [ ] **Rehearse a restore** into a scratch instance and verify the app boots
      against it. A backup that has never been restored is not a backup.
- [ ] `GAP` Confirm index coverage for hot paths (leaderboard/stat aggregation,
      room lookup by code, guest purge by `createdAt`) —
      `EXPLAIN ANALYZE` the queries in `backend/src/stats.ts`.
- [ ] Verify the guest-purge delete path scales: `purgeExpiredGuests`
      (`guests.ts`) batches by id list; confirm a large purge won't hold a long
      transaction or blow parameter limits.
- [ ] Set up a DB connection/error alert (saturation, replication lag, disk).

---

## 8. Phase 5 — Build & release artifact

- [ ] Backend build: `bun build src/index.ts --target=bun --outdir=dist`
      (`backend/package.json`) — verify the output actually starts under the
      production Bun version.
- [ ] Frontend build: `npx vite build` → `frontend/dist` (hashed assets).
      Confirm the bundle contains **no** dev-only code (ties to the
      `signInAs` item in Phase 2).
- [ ] Verify the built SPA uses only relative `/api`, `/trpc`, `/ws` URLs
      (no baked `localhost`): `grep -rn "localhost" frontend/dist/assets`.
- [ ] Decide the artifact strategy: container image (preferred) or tarball.
      - [ ] If containerized, write a `Dockerfile` (multi-stage: build → slim
            runtime with Bun; non-root user; healthcheck hitting `/health`) and
            a `.dockerignore` (`node_modules`, `.data`, `frontend/dist`, `.env`).
- [ ] Note the build-vs-runtime split: the frontend is baked at **build** time
      and cannot be reconfigured at **runtime** (`frontend/vite.config.ts` uses
      `VITE_API_URL` only for the dev proxy, and nothing reads `VITE_*` in
      `frontend/src`). Any origin change requires a rebuild.
- [ ] Tag the artifact with the commit SHA; keep the mapping in the release notes.

---

## 9. Phase 6 — CI/CD & release gates

- [ ] Create CI (GitHub Actions or equivalent) with a required gate per PR:
      - [ ] `bun install --frozen-lockfile`
      - [ ] typecheck both packages (`tsc --noEmit`)
      - [ ] `bun run test` (backend + frontend)
      - [ ] `bun run e2e` against an ephemeral Postgres service container
      - [ ] `bun run verify:tweaks` and `bun run verify:palettes`
      - [ ] build both packages
      - [ ] secret scan / dependency audit
- [ ] Make these checks **required** on the main branch (no direct pushes).
- [ ] Add a staging environment that mirrors production config (real Postgres,
      real HTTPS origin) and deploy to it automatically from `main`.
- [ ] Production deploys: manual approval, rollback documented, artifact pinned
      by SHA (never `latest`).
- [ ] Ensure `bun install --frozen-lockfile` in CI so `bun.lock` is authoritative.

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

- [ ] Wire uptime monitoring to `/health` (liveness) and the readiness probe,
      with alerting to a real on-call channel.
- [ ] Ship structured logs to a queryable store; define retention.
- [ ] Build the first dashboard: request rate/latency/error-rate, WS connection
      count, active rooms, signups vs guest signups, guest-purge counts, DB pool
      usage.
- [ ] Define SLOs, e.g. p95 `/trpc` < 300 ms; availability 99.5%; WS success > 99%.
- [ ] Alert on: 5xx rate, tRPC error rate, DB saturation, WS drop spikes,
      failed migration, certificate expiry.
- [ ] Write a runbook: restart, rollback, restore-from-backup, rotate secrets,
      flush expired guests manually, investigate a broken room clock.
- [ ] Document the on-call escalation path.

---

## 12. Phase 9 — Security & abuse hardening

Findings grounded in the current code:

- [ ] `BLOCKER` No rate limiting anywhere. Protect at minimum
      `/api/auth/*` (signup, guest signup, sign-in — credential stuffing and
      account-farm abuse) and chat/message mutations. Prefer proxy/WAF limits
      plus app-level limits keyed by IP + session.
- [ ] `BLOCKER` Resolve the `secure:false` cookie and the `signInAs` backdoor
      (Phase 2) before public traffic.
- [ ] Guest signup is unauthenticated and auto-provisions an account
      (`auth-client.ts:18`). Add CAPTCHA and/or per-IP quotas; the 30-day purge
      bounds lifetime but not instantaneous volume.
- [ ] Palette share codes and room codes are short and human-typeable
      (`palette` router `share`/`get`, public `get`). Add length/entropy
      requirements and rate limiting to prevent enumeration; confirm a private
      palette is never retrievable (covered by
      `backend/scripts/verify-palettes-guests.ts` — keep it in CI).
- [ ] Review tRPC input validation: `PLAN.md §9` requires zod validation on
      **every** input *including subscription events*. Audit the routers for
      gaps.
- [ ] Confirm authorization on every mutation (ownership checks on palettes,
      room membership gates on chat, host-only controls).
- [ ] Add CSRF consideration for cookie-authenticated mutations
      (`sameSite:'lax'` mitigates but does not eliminate); verify state-changing
      endpoints reject cross-site requests.
- [ ] Verify passwords are hashed by BetterAuth (`OK`) and that no secret or
      session token is ever logged.
- [ ] Run a dependency audit and set up automated vulnerability alerts.
- [ ] Schedule an external review or pentest before scaling usage, focusing on
      the auth, room-join, and palette-share surfaces.
- [ ] Set up automated backups of `.env`-equivalent config in the secret store
      (or document recovery if the store is lost).

---

## 13. Phase 10 — Data lifecycle & privacy

- [ ] Guest data: confirm the 30-day TTL is documented in user-facing copy, and
      that purge removes *all* related rows — prefs, palettes, sessions,
      accounts, friendships, memberships, focus sessions, and messages the guest
      posted in other people's rooms (`guests.ts` `purgeExpiredGuests`).
- [ ] Verify the purge removes **messages in other users' rooms** too (the FK
      only nulls the author; the code deletes them explicitly).
- [ ] Define retention for chat messages, focus sessions, and logs.
- [ ] Write a privacy policy covering: email/password accounts, display names,
      focus stats, chat content, session cookies, and the guest purge.
- [ ] Provide account deletion + data export paths (none exist today) — at
      minimum a documented manual process.
- [ ] Confirm no PII lands in logs, analytics, or error reports.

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
| Baseline commit (Phase 0) | _TBD_ |
| Production origin | _TBD_ |
| Postgres instance | _TBD_ |
| Deployed SHA / date (Phase 7) | _TBD_ |
| Backup retention / RPO / RTO | _TBD_ |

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
bun run test                                            # 40 backend + 5 frontend
bun run e2e                                             # two-client join → synced focus
bun run verify:tweaks                                   # prefs, zen, profiles, friends
bun run verify:palettes                                 # palette share/import, guest expiry
bun run build                                           # backend dist + frontend dist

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
