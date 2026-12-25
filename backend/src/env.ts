/** Centralised environment access. Loads .env from the repo root if present. */

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function loadRootEnv() {
  const candidates = [
    process.env.ENV_FILE ? resolve(process.env.ENV_FILE) : null,
    // Source layout: backend/src/../.. = repo root. Bundled layout: dist/../../ = parent.
    resolve(import.meta.dir, '../../.env'),
    resolve(process.cwd(), '.env'),
    resolve(process.cwd(), '../.env'),
  ].filter((p): p is string => Boolean(p));

  const file = candidates.find((p) => existsSync(p));
  if (!file) return;
  try {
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
  const v = process.env[name];
  return v ? Number.parseInt(v, 10) : fallback;
}

// NOTE: read NODE_ENV through a dynamic key on purpose. `bun build` folds
// literal `process.env.NODE_ENV` at bundle time (to "development"), which
// would make a production bundle believe it is running in development and
// silently bypass the production config guard and Secure cookie policy.
function nodeEnv(): string {
  return process.env[String.fromCharCode(78, 79, 68, 69, 95, 69, 78, 86)] || 'development';
}

function bool(name: string, fallback: boolean): boolean {
  const v = process.env[name];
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
  wsPort: int('WS_PORT', 3001),
  webPort: int('WEB_PORT', 5173),
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  betterAuthSecret: process.env.BETTER_AUTH_SECRET || DEV_AUTH_SECRET,
  betterAuthUrl: process.env.BETTER_AUTH_URL || 'http://localhost:3000',
  /** Empty → embedded PGlite. Otherwise a Postgres connection string. */
  databaseUrl: process.env.DATABASE_URL || '',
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

  // ── Rate limits (per key per minute; 0 disables the limit) ──
  rateLimitAuthPerMin: int('RATE_LIMIT_AUTH_PER_MIN', 30),
  rateLimitChatPerMin: int('RATE_LIMIT_CHAT_PER_MIN', 60),
  rateLimitLookupPerMin: int('RATE_LIMIT_LOOKUP_PER_MIN', 60),
  rateLimitWritePerMin: int('RATE_LIMIT_WRITE_PER_MIN', 120),

  // ── OAuth providers (optional; a provider is enabled when both values are set) ──
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
  githubClientId: process.env.GITHUB_CLIENT_ID || '',
  githubClientSecret: process.env.GITHUB_CLIENT_SECRET || '',

  // ── Nodemailer SMTP (optional; without SMTP_HOST links are logged to console) ──
  smtpHost: process.env.SMTP_HOST || '',
  smtpPort: int('SMTP_PORT', 587),
  smtpSecure: process.env.SMTP_SECURE === 'true' || process.env.SMTP_SECURE === '1',
  smtpUser: process.env.SMTP_USER || '',
  smtpPass: process.env.SMTP_PASS || '',
  smtpFrom: process.env.SMTP_FROM || 'SyncFocus <no-reply@syncfocus.local>',
} as const;
