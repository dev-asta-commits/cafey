# Changelog for agents

User-facing release notes live in `CHANGELOG.md`. This file is the agent-facing index of the current working-tree changes and the invariants to preserve.

## Current state (2026-12-27)

- **Brand:** User-facing name is `Cafey`, not `SyncFocus`. Internal identifiers remain unchanged: package scope `@syncfocus/*`, guest domain `*@syncfocus.local`, metric names `syncfocus_*`, and checklist key `syncfocus.checklist`.
- **No UI gradients:** Flat palette colours only. There must be no `gradient` token under `frontend/src`, `frontend/index.html`, or `frontend/public/logo.svg`.
- **Ambient sound removed:** `frontend/src/components/AmbientSound.tsx` is deleted and `frontend/src/App.tsx` renders only timer, today, and social modules.
- **Cloudflare Workers deployment:** production is a single Worker (`backend/src/worker.ts`, `backend/wrangler.toml`) serving `frontend/dist` via the `ASSETS` binding, `/api/*`, `/trpc/*`, `/health`, `/ready`, `/metrics` via `run_worker_first`, Postgres through `HYPERDRIVE`, and room fan-out through the `ROOM_HUB` Durable Object (`RoomHubDO` in `backend/src/cloudflare/room-hub.ts`). Local Bun dev still uses `backend/src/index.ts` and PGlite/`DATABASE_URL`. No Docker, Caddy, or nginx implementation remains under `deploy/` (directory removed).
- **SSE live channel:** tRPC subscriptions use `httpSubscriptionLink` over SSE through the same `/trpc` endpoint (no `ws` dependency, no standalone WebSocket port). Non-browser clients can pass the session cookie through `connectionParams` (`backend/src/http.ts`); browsers use same-origin cookies.
- **Worker DB lifecycle:** the Worker creates a request-scoped `pg` pool (`backend/src/db/postgres.ts`) and closes it when the response finishes; migrations run with `bun run --cwd backend db:migrate`, never on Worker boot (`DB_MIGRATE_ON_BOOT` forced false). The hourly Cron Trigger calls `scheduled()` for guest purge (`backend/src/guest-reaper.ts`).
- **Worker config placeholders:** replace `HYPERDRIVE.id`, `FRONTEND_URL`, and `BETTER_AUTH_URL` (`https://cafey.example.com`) in `backend/wrangler.toml`; set `BETTER_AUTH_SECRET` and optional `METRICS_TOKEN` via `wrangler secret put`.
- **Metrics naming:** metric names `syncfocus_ws_connections*` are retained for compatibility even though the live transport is SSE. `/metrics` requires `METRICS_TOKEN` in production (Bearer header or `?token=`).
- **Compact, non-scrolling pages:** `frontend/src/index.css` sets `html, body, #root { height: 100%; overflow: hidden; }`; `frontend/src/App.tsx` uses a viewport-height flex shell with hidden overflow. Internal panes (`.thin-scroll`) are the only scrollable areas.
- **Desktop scaling:** `frontend/src/index.css` raises the root font size to `112.5%` at `min-width: 1024px`; phone layout stays at `100%`. `.avatar` and `.timer-ring` use CSS variables (`--avatar-size`, `--timer-ring-size`) so numeric sizes scale at `lg+`; arbitrary small text uses rem-based values (`text-[0.5625rem]`, `text-[0.625rem]`, `text-[0.6875rem]`) so it scales with the root. Desktop containers in `frontend/src/App.tsx`, `TopNav.tsx`, `Leaderboard.tsx`, and `Profile.tsx` widen at `lg`/`xl`/`2xl`; `Profile.tsx` uses a `lg:grid-cols-2` chart grid with the daily chart spanning both columns.

## Where to edit

- **Brand strings:** `frontend/index.html`, `frontend/public/logo.svg`, `frontend/src/components/AuthGate.tsx`, `frontend/src/components/TopNav.tsx`, `frontend/src/components/icons.tsx`, `frontend/src/App.tsx`, `backend/src/auth.ts`, `backend/src/env.ts`, `.env.example`, and user-facing doc headings.
- **Theme and backgrounds:** `frontend/src/lib/theme.ts` emits `--sf-page: none`; `frontend/src/lib/backgrounds.ts` keeps the solid `none` preset plus URL/data image backdrops; `frontend/src/index.css` paints a solid page colour and a solid contrast veil for image backdrops.
- **Charts:** `frontend/src/components/charts.tsx` uses flat `TONE.fill`/`TONE.stroke` colours and no SVG gradient definitions.
- **Layout and desktop scaling:** `frontend/src/index.css`, `frontend/src/App.tsx`, and `frontend/src/components/{TopNav,TimerStage,TimerRing,TodayCard,SocialAside,FriendsPanel,ChatPanel,Leaderboard,Profile,AuthGate}.tsx`.
- **Deployment/runtime:** `backend/wrangler.toml`, `backend/src/worker.ts`, `backend/src/http.ts`, `backend/src/cloudflare/room-hub.ts`, `backend/src/cloudflare/room-binding.ts`, `backend/src/db/postgres.ts`, `backend/src/db/index.ts`, `backend/src/guest-reaper.ts`, `RUNBOOK.md`, `PRODUCTION.md`, `PLAN.md`.

## Verify

1. Run `bun run typecheck && bun run test && bun run e2e && bun run build` and confirm all commands exit 0. Current result: backend 43 pass, frontend 5 pass, e2e passed.
2. Build the frontend and validate the Worker bundle: `bun run --cwd frontend build && (cd backend && bunx wrangler deploy --dry-run)`; confirm `ROOM_HUB`, `HYPERDRIVE`, `ASSETS`, and vars are bound.
3. Run `grep -Rni gradient frontend/src frontend/index.html frontend/public/logo.svg` and confirm no matches.
4. Run `grep -Rn SyncFocus frontend/src frontend/index.html frontend/public/logo.svg backend/src` and confirm no matches (internal dollar-token imports use lowercase `@syncfocus`).
5. Run `test ! -e frontend/src/components/AmbientSound.tsx` and confirm success.
6. Run `grep -Rn 'overflow-y-auto' frontend/src/components` and confirm it appears only on internal list panes, not on page-level containers.
7. Confirm legacy deployment files are gone: `test ! -e Dockerfile && test ! -e .dockerignore && test ! -e deploy && test ! -e deploy/docker-compose.yml`; also `grep -RniE 'caddy|nginx|ws_port|websocket|vite_ws' --exclude-dir=.git --exclude-dir=node_modules --exclude-dir=dist .` should only match intentional historical/removal notes or metric-name compatibility text.
