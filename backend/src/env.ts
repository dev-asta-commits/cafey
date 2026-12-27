/** Centralised environment access. Loads .env from the repo root if present. */

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

type EnvOverrides = Record<string, string | undefined>;

/** Cloudflare Workers passes bindings via globalThis.__CAFEY_ENV__ (no process.env mutation). */
function readEnv(name: string): string | undefined {
  const overrides = (globalThis as { __CAFEY_ENV__?: EnvOverrides }).__CAFEY_ENV__;
  if (overrides?.[name] !== undefined) return overrides[name];
  return typeof process !== 'undefined' ? process.env?.[name] : undefined;
}

function loadRootEnv() {
  // Cloudflare Workers receives its env from bindings; never touch the local FS.
  if (readEnv('CAFEY_WORKER') === '1') return;
  try {
    const sourceDir = typeof import.meta.dir === 'string' ? import.meta.dir : null;
    const cwd = typeof process.cwd === 'function' ? process.cwd() : '';
    const candidates = [
      process.env.ENV_FILE ? resolve(process.env.ENV_FILE) : null,
      // Source layout: backend/src/../.. = repo root. Bundled layout: dist/../../ = parent.
      sourceDir ? resolve(sourceDir, '../../.env') : null,
      cwd ? resolve(cwd, '.env') : null,
      cwd ? resolve(cwd, '../.env') : null,
    ].filter((p): p is string => Boolean(p));

    const file = candidates.find((p) => {
      try {
        return existsSync(p);
      } catch {
        return false;
      }
    });
    if (!file) return;
    const text = readFileSync(file, 'utf8');
    for (const line of text.split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      const [, key, raw] = m;
      if (key && process.env[key] === undefined) {
        process.env[key] = raw!.replace(/^['"]|['"]$/g, '');
      }
    }
  } catch {
    /* ignore */
  }
}

loadRootEnv();

function int(name: string, fallback: number): number {
  const v = readEnv(name);
  return v ? Number.parseInt(v, 10) : fallback;
}

// NOTE: read NODE_ENV through a dynamic key on purpose. `bun build` folds
// literal `process.env.NODE_ENV` at bundle time (to "development"), which
// would make a production bundle believe it is running in development and
// silently bypass the production config guard and Secure cookie policy.
function nodeEnv(): string {
  return readEnv(String.fromCharCode(78, 79, 68, 69, 95, 69, 78, 86)) || 'development';
}

function bool(name: string, fallback: boolean): boolean {
  const v = readEnv(name);
  if (v === undefined || v === '') return fallback;
  return !['0', 'false', 'off', 'no'].includes(v.toLowerCase());
}

/** Dev-only fallback secret. Rejected by the production guard. */
export const DEV_AUTH_SECRET = 'dev-secret-change-me-please-0123456789abcdef';

export const env = {
  nodeEnv: nodeEnv(),
  get isProduction() {
    return this.nodeEnv === 'production';
  },
  apiPort: int('API_PORT', 3000),
  webPort: int('WEB_PORT', 5173),
  frontendUrl: readEnv('FRONTEND_URL') || 'http://localhost:5173',
  betterAuthSecret: readEnv('BETTER_AUTH_SECRET') || DEV_AUTH_SECRET,
  betterAuthUrl: readEnv('BETTER_AUTH_URL') || 'http://localhost:3000',
  /** Empty → embedded PGlite. Otherwise a Postgres connection string. */
  get databaseUrl() {
    return readEnv('DATABASE_URL') || '';
  },
  get useEmbeddedDb() {
    return this.databaseUrl === '';
  },
  /** Size of the pg Pool in Postgres mode. */
  dbPoolMax: int('DB_POOL_MAX', 10),
  /** Apply SQL migrations at boot (advisory-locked in Postgres mode). */
  migrateOnBoot: bool('DB_MIGRATE_ON_BOOT', true),
  /** Run the hourly guest reaper in this process. */
  guestReaper: bool('GUEST_REAPER', true),
  /** Trust X-Forwarded-For / X-Real-IP from the reverse proxy (default on). */
  trustProxy: bool('TRUST_PROXY', true),
  /** Bearer token protecting /metrics; unset disables it in production. */
  metricsToken: readEnv('METRICS_TOKEN') || '',

  // ── Rate limits (per key per minute; 0 disables the limit) ──
  rateLimitAuthPerMin: int('RATE_LIMIT_AUTH_PER_MIN', 30),
  rateLimitChatPerMin: int('RATE_LIMIT_CHAT_PER_MIN', 60),
  rateLimitLookupPerMin: int('RATE_LIMIT_LOOKUP_PER_MIN', 60),
  rateLimitWritePerMin: int('RATE_LIMIT_WRITE_PER_MIN', 120),

  // ── OAuth providers (optional; a provider is enabled when both values are set) ──
  googleClientId: readEnv('GOOGLE_CLIENT_ID') || '',
  googleClientSecret: readEnv('GOOGLE_CLIENT_SECRET') || '',
  githubClientId: readEnv('GITHUB_CLIENT_ID') || '',
  githubClientSecret: readEnv('GITHUB_CLIENT_SECRET') || '',

  // ── Nodemailer SMTP (optional; without SMTP_HOST links are logged to console) ──
  smtpHost: readEnv('SMTP_HOST') || '',
  smtpPort: int('SMTP_PORT', 587),
  smtpSecure: readEnv('SMTP_SECURE') === 'true' || readEnv('SMTP_SECURE') === '1',
  smtpUser: readEnv('SMTP_USER') || '',
  smtpPass: readEnv('SMTP_PASS') || '',
  smtpFrom: readEnv('SMTP_FROM') || 'Cafey <no-reply@syncfocus.local>',
} as const;
