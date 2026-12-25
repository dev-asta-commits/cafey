/** Centralised environment access. Loads .env from the repo root if present. */

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const rootEnv = resolve(import.meta.dir, '../../.env');
if (existsSync(rootEnv)) {
  // Bun auto-loads .env, but only from cwd — load the root one explicitly.
  try {
    const text = await Bun.file(rootEnv).text();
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

function int(name: string, fallback: number): number {
  const v = process.env[name];
  return v ? Number.parseInt(v, 10) : fallback;
}

export const env = {
  apiPort: int('API_PORT', 3000),
  wsPort: int('WS_PORT', 3001),
  webPort: int('WEB_PORT', 5173),
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  betterAuthSecret:
    process.env.BETTER_AUTH_SECRET || 'dev-secret-change-me-please-0123456789abcdef',
  betterAuthUrl: process.env.BETTER_AUTH_URL || 'http://localhost:3000',
  /** Empty → embedded PGlite. Otherwise a Postgres connection string. */
  databaseUrl: process.env.DATABASE_URL || '',
  get useEmbeddedDb() {
    return this.databaseUrl === '';
  },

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
