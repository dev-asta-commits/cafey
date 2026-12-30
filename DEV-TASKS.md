# Dev Tasks — Pre-Deploy Setup

Checklist of manual setup required before deploying Cafey to Cloudflare Workers. Do not commit real credentials or fill secrets into `wrangler.toml`.

## 1. Cloudflare account and CLI

- [ ] Confirm the Cloudflare account/plan supports Workers, Durable Objects (SQLite-backed), and Hyperdrive.
- [x] Install dependencies: `bun install`
- [x] Authenticate Wrangler: `cd backend && bunx wrangler login`
- [x] Check the Worker name in `backend/wrangler.toml` (`name = "cafey"`); change it if it conflicts with an existing Worker.

## 2. Postgres database

- [x] Create a Postgres database reachable from Cloudflare (not `localhost`).
- [x] Copy its connection string (TLS enabled, e.g. `?sslmode=require`). If the database has an IP allowlist, allow Cloudflare/Hyperdrive connections.
- [x] Apply migrations before the first Worker request:

```bash
DATABASE_URL="postgres://USER:PASSWORD@HOST:5432/DB?sslmode=require" \
  bun run --cwd backend db:migrate
```

## 3. Hyperdrive binding

- [x] Create a Hyperdrive config for the database:

```bash
cd backend
bunx wrangler hyperdrive create cafey-db \
  --connection-string="postgres://USER:PASSWORD@HOST:5432/DB?sslmode=require"
```

- [x] Replace the placeholder `id` in `backend/wrangler.toml` under `[[hyperdrive]]` with the created Hyperdrive ID.

## 4. Public origin and custom domain

- [ ] Choose the public HTTPS origin (e.g. `https://cafey.example.com`; a `workers.dev` origin also works).
- [ ] Attach that hostname to the Worker (Cloudflare Dashboard → Workers & Pages → `cafey` → Settings → Domains & Routes → Add custom domain), or use the Worker's `workers.dev` URL.
- [ ] Update both placeholders in `backend/wrangler.toml`:

```toml
FRONTEND_URL = "https://your-domain"
BETTER_AUTH_URL = "https://your-domain"
```

- [ ] Ensure the frontend and API use the same origin. Do not leave `https://cafey.example.com` in production.

## 5. Required Worker secrets

- [x] Generate a strong auth secret (32+ bytes):

```bash
openssl rand -base64 32
```

- [ ] Store it as a Worker secret:

```bash
cd backend
bunx wrangler secret put BETTER_AUTH_SECRET
```

- [ ] Confirm `BETTER_AUTH_SECRET` is not the development placeholder (`dev-secret-change-me-please-0123456789abcdef`); the production guard rejects it.
- [ ] Optionally protect `/metrics` with a bearer token:

```bash
bunx wrangler secret put METRICS_TOKEN
```

  In production `/metrics` returns 404 unless `METRICS_TOKEN` is set; requests must send `Authorization: Bearer <token>` or `?token=<token>`.

## 6. Email verification (required for password signup/signin)

Password accounts require email verification. Without SMTP configured, verification links are written to Worker logs; configure SMTP for real users.

- [ ] Set one or more of these optional Worker secrets:

```bash
bunx wrangler secret put SMTP_HOST
bunx wrangler secret put SMTP_PORT
bunx wrangler secret put SMTP_SECURE   # true/false
bunx wrangler secret put SMTP_USER
bunx wrangler secret put SMTP_PASS
bunx wrangler secret put SMTP_FROM    # e.g. "Cafey <no-reply@your-domain>"
```

- [ ] If SMTP is intentionally omitted, verify the Worker logs are accessible so you can retrieve verification links during testing.

## 7. Optional features

### OAuth providers

Only enabled when both values for a provider are set.

- [x] Google: set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` as Worker secrets and add redirect URI `https://your-domain/api/auth/callback/google`.
- [ ] GitHub: set `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` as Worker secrets and add redirect URI `https://your-domain/api/auth/callback/github`.

```bash
cd backend
bunx wrangler secret put GOOGLE_CLIENT_ID
bunx wrangler secret put GOOGLE_CLIENT_SECRET
bunx wrangler secret put GITHUB_CLIENT_ID
bunx wrangler secret put GITHUB_CLIENT_SECRET
```

### Rate limits and other tuning (optional)

- [x] Override defaults in `backend/wrangler.toml` `[vars]` only if needed: `RATE_LIMIT_AUTH_PER_MIN`, `RATE_LIMIT_CHAT_PER_MIN`, `RATE_LIMIT_LOOKUP_PER_MIN`, `RATE_LIMIT_WRITE_PER_MIN`, `DB_POOL_MAX`.
- [ ] Leave `DB_MIGRATE_ON_BOOT` and `GUEST_REAPER` unset in Cloudflare; the Worker forces migrations off and runs guest purge via the hourly Cron Trigger.

## 8. Build, validate, and deploy

- [x] Run checks locally:

```bash
bun run typecheck
bun run test
bun run e2e
bun run --cwd frontend build
(cd backend && bunx wrangler deploy --dry-run)
```

- [x] Deploy (builds frontend and uploads Worker + static assets):

```bash
bun run deploy
```

## 9. Post-deploy verification

- [x] `curl https://your-domain/health` returns healthy.
- [x] `curl https://your-domain/ready` reports database readiness.
- [x] `curl https://your-domain/metrics` returns 404 without a token (or 401/200 with `METRICS_TOKEN` configured).
- [ ] Sign up, receive/verify email, sign in, and confirm session cookies work over HTTPS.
- [ ] Create a room, join from a second browser, start a timer, and confirm live state/chat updates arrive over SSE.
- [ ] Confirm the hourly Cron Trigger runs (Cloudflare Dashboard → Worker → Cron Triggers / Logs).
- [x] Verify rollback procedure in `RUNBOOK.md` and keep the Hyperdrive ID and secrets recoverable.
