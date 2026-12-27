import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'drizzle-kit';

/**
 * Load DATABASE_URL from `.env` files the same way the app does. Drizzle Kit
 * runs from `backend/`, so the repo-root `.env` is not loaded automatically.
 */
function loadEnvFiles() {
  const configDir = fileURLToPath(new URL('.', import.meta.url));
  const candidates = [
    process.env.ENV_FILE ? resolve(process.env.ENV_FILE) : null,
    resolve(process.cwd(), '.env'),
    resolve(process.cwd(), '../.env'),
    resolve(configDir, '.env'),
    resolve(configDir, '../.env'),
  ].filter((p): p is string => Boolean(p));

  for (const file of candidates) {
    if (!existsSync(file)) continue;
    const text = readFileSync(file, 'utf8');
    for (const line of text.split('\n')) {
      const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      const [, key, raw] = m;
      if (key && process.env[key] === undefined) {
        process.env[key] = raw!.replace(/^['"]|['"]$/g, '');
      }
    }
  }
}

loadEnvFiles();

/**
 * Drizzle Kit config. Two drivers are supported by the app:
 *  - Prisma Postgres / any Postgres via DATABASE_URL (production)
 *  - embedded PGlite (local dev, ./backend/.data/pgdata)
 *
 * `bun run db:generate` produces SQL migrations from src/db/schema.ts; the
 * server applies them at boot via drizzle's migrator (works for both drivers).
 */
export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    url: process.env.DATABASE_URL || 'postgres://localhost:5432/syncfocus',
  },
});
