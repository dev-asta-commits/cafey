# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Deployable Cloudflare Workers build: `backend/src/worker.ts` + `backend/wrangler.toml` serve the built SPA from static assets, run the tRPC API on one HTTPS origin, connect to managed Postgres through Hyperdrive, and use an hourly Cron Trigger to purge expired guests.
- Durable Object room hub (`RoomHubDO`) fans out room state, presence, and chat events across Worker isolates.
- Optional bearer-token protection for `/metrics` via `METRICS_TOKEN`; production requires the token to expose metrics.
- `bun run deploy` (build frontend + `wrangler deploy`) and `bun run db:migrate` convenience scripts.

### Changed

- Live subscriptions now use server-sent events (SSE) via `httpSubscriptionLink` through `/trpc` instead of a dedicated WebSocket port.
- `RUNBOOK.md`, `PRODUCTION.md`, `PLAN.md`, and `.env.example` now document Cloudflare Workers deployment, Hyperdrive, Durable Objects, request-scoped Postgres pools, release migrations, and `wrangler` operations.
- Backend no longer depends on the `ws` package.

- Rebranded the application from SyncFocus to **Cafey** across the page title, logo, navigation, authentication screen, loading states, verification emails, SMTP sender name, environment examples, and documentation headings.
- Replaced all UI gradients with flat theme colours: the page glow, wallpaper presets, logo ring, profile header, and chart fills now use solid or translucent colours from the active palette.
- Compacted the interface so each page fits the viewport without document scrolling:
  - Tightened navigation, timer, checklist, social, leaderboard, profile, and authentication spacing and typography.
  - Made the app shell viewport-height with hidden document overflow; long lists scroll only inside their own panes.
  - Reduced timer ring size, chart heights, avatars, and statistic tiles for better fit on smaller screens.
- Improved desktop scaling and space usage at the `lg` breakpoint and wider: a larger root font scale, responsive timer ring and avatar sizing, wider app/profile/leaderboard containers, and a fuller two-column profile chart grid. Phone layout below `lg` is unchanged.

### Removed

- Removed all container and reverse-proxy deployment implementations (`Dockerfile`, `.dockerignore`, `deploy/docker-compose.yml`, `deploy/Caddyfile`, and `deploy/nginx.conf`).
- Removed the standalone WebSocket server and `WS_PORT` configuration.
- Removed the Ambient sounds module and its timer-page entry point.
- Removed the wallpaper gradient presets, keeping the solid theme backdrop and custom image wallpapers (external URL or upload) with a solid contrast veil.

## [0.1.0] - 2026-12-25

### Added

- Social Pomodoro MVP: solo and shared focus timers, Pomodoro phase cycling, session checklist, friends and friend requests, room chat and presence, focus statistics, leaderboards, profile pages, multiple themes, custom palettes, and wallpaper support.
- Guest accounts with automatic cleanup and account deletion scripts.
- Fail-fast production configuration guard, secure session cookies, and removal of the development sign-in backdoor.
- Structured logging, Prometheus metrics, rate limiting, readiness checks, live subscription heartbeats, and graceful shutdown.
- Security hardening for tRPC surfaces, room membership and chat access, cryptographic room codes, and friend-edge validation.
- Production deployment documentation and environment reference.
- Operations runbook, production plan, privacy policy draft, and GitHub Actions verification/build pipeline.
- Database migration aligning the default Zen preference with the schema.
- Automated backend and frontend test coverage for timer math, statistics, environment guards, and settings preferences.

### Fixed

- Upgraded Zod to resolve the high-severity GHSA-mrhx-c7xc-m3w5 advisory.
- Made production builds read `NODE_ENV` dynamically at runtime.
