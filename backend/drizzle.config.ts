import { defineConfig } from 'drizzle-kit';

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
