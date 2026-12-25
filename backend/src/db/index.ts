import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { Pool } from 'pg';
import * as schema from './schema';
import { env } from '../env';
import { logger } from '../log';

export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;
export type Schema = typeof schema;

export { schema };

/** Arbitrary but fixed Postgres advisory-lock ids (shared across processes). */
export const MIGRATION_LOCK_ID = 7_726_241_350;
export const REAPER_LOCK_ID = 7_726_241_351;

let instance: DB | null = null;
let pool: Pool | null = null;
let closeFn: (() => Promise<void>) | null = null;

function resolveMigrationsFolder(): string {
  const candidates = [
    process.env.MIGRATIONS_DIR ? resolve(process.env.MIGRATIONS_DIR) : null,
    resolve(import.meta.dir, '../../drizzle'), // backend/src/db → backend/drizzle
    resolve(import.meta.dir, '../drizzle'), // bundled dist → backend/drizzle
    resolve(process.cwd(), 'backend/drizzle'),
    resolve(process.cwd(), 'drizzle'),
  ].filter((p): p is string => Boolean(p));
  return candidates.find((p) => existsSync(p)) ?? resolve(import.meta.dir, '../../drizzle');
}

function resolvePgliteDataDir(): string {
  if (process.env.PGLITE_DATA_DIR) return resolve(process.env.PGLITE_DATA_DIR);
  // Source layout: backend/src/db → backend/.data/pgdata (unchanged behaviour).
  const parts = import.meta.dir.split(/[\\/]/);
  if (parts.at(-1) === 'db' && parts.at(-2) === 'src') {
    return resolve(import.meta.dir, '../../.data/pgdata');
  }
  // Bundled layout: <app>/dist/index.js → <app>/.data/pgdata.
  return resolve(import.meta.dir, '../.data/pgdata');
}

async function runMigrations(db: DB): Promise<void> {
  const migrationsFolder = resolveMigrationsFolder();
  logger.info('db migrations', { migrationsFolder });
  if (env.useEmbeddedDb) {
    const { migrate } = await import('drizzle-orm/pglite/migrator');
    await migrate(db as never, { migrationsFolder });
  } else {
    const { migrate } = await import('drizzle-orm/node-postgres/migrator');
    await migrate(db as never, { migrationsFolder });
  }
}

/**
 * Serialises migrations across replicas with a session-level Postgres
 * advisory lock held on a dedicated pool client. PGlite is single-process, so
 * no cross-process race exists there.
 */
async function migrateWithLock(db: DB, pgPool: Pool | null): Promise<void> {
  if (!pgPool) {
    await runMigrations(db);
    return;
  }
  const client = await pgPool.connect();
  try {
    await client.query('select pg_advisory_lock($1)', [MIGRATION_LOCK_ID]);
    try {
      await runMigrations(db);
    } finally {
      await client.query('select pg_advisory_unlock($1)', [MIGRATION_LOCK_ID]).catch((err) => {
        logger.warn('failed to release migration advisory lock', { err });
      });
    }
  } finally {
    client.release();
  }
}

/**
 * Returns the shared Drizzle instance. Embedded PGlite by default (zero-ops
 * local dev), or a pooled Postgres connection when DATABASE_URL is set.
 *
 * Migrations run at boot when DB_MIGRATE_ON_BOOT is enabled (default), under
 * an advisory lock so concurrent replicas do not race the migrator.
 */
export async function getDb(): Promise<DB> {
  if (instance) return instance;

  let db: DB;
  let pgPool: Pool | null = null;
  let close: () => Promise<void>;

  if (env.useEmbeddedDb) {
    const { PGlite } = await import('@electric-sql/pglite');
    const dataDir = resolvePgliteDataDir();
    mkdirSync(dataDir, { recursive: true });
    const client = new PGlite(dataDir);
    db = drizzlePglite(client, { schema }) as unknown as DB;
    close = async () => {
      await client.close();
    };
    logger.info('db ready (embedded PGlite)', { dataDir });
  } else {
    pgPool = new Pool({
      connectionString: env.databaseUrl,
      // One connection is held for the migration advisory lock; never let the
      // pool starve to a single client.
      max: Math.max(2, env.dbPoolMax),
      connectionTimeoutMillis: 10_000,
      idleTimeoutMillis: 30_000,
    });
    pgPool.on('error', (err) => {
      logger.error('pg pool error', { err });
    });
    db = drizzlePg(pgPool, { schema }) as unknown as DB;
    close = async () => {
      await pgPool!.end();
    };
    logger.info('db ready (Postgres)', { poolMax: Math.max(2, env.dbPoolMax) });
  }

  try {
    if (env.migrateOnBoot) {
      await migrateWithLock(db, pgPool);
    } else {
      logger.info('db migrations skipped (DB_MIGRATE_ON_BOOT=false)');
    }
  } catch (err) {
    await close().catch(() => {});
    throw err;
  }

  instance = db;
  pool = pgPool;
  closeFn = close;
  return db;
}

/** Closes the pool / PGlite handle. Safe to call when never opened. */
export async function closeDb(): Promise<void> {
  const fn = closeFn;
  closeFn = null;
  instance = null;
  pool = null;
  if (fn) await fn();
}

/** Round-trips a trivial query; throws when the database is unreachable. */
export async function pingDb(db: DB): Promise<void> {
  await db.execute(sql`select 1`);
}

/**
 * Runs `fn` while holding a Postgres advisory lock. In Postgres mode returns
 * `null` immediately when another process already holds the lock; in embedded
 * mode always runs `fn`. Used to make the guest reaper single-writer.
 */
export async function tryWithAdvisoryLock<T>(lockId: number, fn: () => Promise<T>): Promise<T | null> {
  const pgPool = pool;
  if (!pgPool) return fn();
  const client = await pgPool.connect();
  try {
    const res = await client.query<{ locked: boolean }>('select pg_try_advisory_lock($1) as locked', [lockId]);
    if (!res.rows[0]?.locked) return null;
    try {
      return await fn();
    } finally {
      await client.query('select pg_advisory_unlock($1)', [lockId]).catch(() => {});
    }
  } finally {
    client.release();
  }
}
