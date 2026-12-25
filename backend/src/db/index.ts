import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { Pool } from 'pg';
import * as schema from './schema';
import { env } from '../env';

export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;
export type Schema = typeof schema;

export { schema };

let instance: DB | null = null;

/**
 * Returns the shared Drizzle instance. Embedded PGlite by default (zero-ops
 * local dev), or a pooled Postgres connection when DATABASE_URL is set.
 */
export async function getDb(): Promise<DB> {
  if (instance) return instance;

  if (env.useEmbeddedDb) {
    const { PGlite } = await import('@electric-sql/pglite');
    const dataDir = new URL('../../.data/pgdata', import.meta.url).pathname;
    const { mkdirSync } = await import('node:fs');
    mkdirSync(dataDir, { recursive: true });
    const client = new PGlite(dataDir);
    instance = drizzlePglite(client, { schema }) as unknown as DB;
    console.log(`[db] embedded PGlite at ${dataDir}`);
  } else {
    const pool = new Pool({ connectionString: env.databaseUrl });
    instance = drizzlePg(pool, { schema }) as unknown as DB;
    console.log('[db] Postgres via DATABASE_URL');
  }

  await migrate(instance);
  return instance;
}

/** Applies generated SQL migrations (idempotent). */
async function migrate(db: DB): Promise<void> {
  const migrationsFolder = new URL('../../drizzle', import.meta.url).pathname;
  if (env.useEmbeddedDb) {
    const { migrate } = await import('drizzle-orm/pglite/migrator');
    await migrate(db as never, { migrationsFolder });
  } else {
    const { migrate } = await import('drizzle-orm/node-postgres/migrator');
    await migrate(db as never, { migrationsFolder });
  }
}
