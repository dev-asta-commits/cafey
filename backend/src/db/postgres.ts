import { drizzle } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
import { Pool } from 'pg';
import * as schema from './schema';
import type { DB } from './types';
import { logger } from '../log';

export interface PostgresDbHandle {
  db: DB;
  pool: Pool;
  close: () => Promise<void>;
}

/** Creates an isolated Postgres pool + Drizzle instance (no module-level cache). */
export function createPostgresDb(
  connectionString: string,
  { poolMax = 2 }: { poolMax?: number } = {},
): PostgresDbHandle {
  const pool = new Pool({
    connectionString,
    max: Math.max(1, poolMax),
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 5_000,
  });
  pool.on('error', (err) => {
    logger.error('pg pool error', { err });
  });
  const db = drizzle(pool, { schema }) as unknown as DB;
  return {
    db,
    pool,
    close: async () => {
      await pool.end();
    },
  };
}

/** Round-trips a trivial query; throws when the database is unreachable. */
export async function pingDb(db: DB): Promise<void> {
  await db.execute(sql`select 1`);
}

/**
 * Runs `fn` while holding a Postgres advisory lock on a dedicated client.
 * Returns `null` immediately when another process already holds the lock.
 */
export async function tryWithAdvisoryPool<T>(
  pool: Pool | null,
  lockId: number,
  fn: () => Promise<T>,
): Promise<T | null> {
  if (!pool) return fn();
  const client = await pool.connect();
  try {
    const res = await client.query<{ locked: boolean }>(
      'select pg_try_advisory_lock($1) as locked',
      [lockId],
    );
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
