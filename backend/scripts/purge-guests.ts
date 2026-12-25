/**
 * Manually purge expired guest accounts (runbook action: "flush expired guests").
 *
 * Usage (from repo root):
 *   bun run --cwd backend purge:guests            # delete now
 *   bun run --cwd backend purge:guests --dry-run  # report count only
 *
 * Uses the same code path as the hourly reaper (backend/src/guests.ts), so the
 * operation is idempotent and safe to repeat.
 */
import { closeDb, getDb } from '../src/db';
import { countExpiredGuests, purgeExpiredGuests } from '../src/guests';

const dryRun = process.argv.includes('--dry-run');

const db = await getDb();
try {
  if (dryRun) {
    const count = await countExpiredGuests(db);
    console.log(`expired guests (dry run): ${count}`);
  } else {
    const res = await purgeExpiredGuests(db);
    console.log(`purged ${res.deleted.length} guests, ${res.rooms} rooms, ${res.messages} messages`);
  }
} finally {
  await closeDb();
}
