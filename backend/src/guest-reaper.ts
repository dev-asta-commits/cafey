import { REAPER_LOCK_ID, purgeExpiredGuests } from './guests';
import { tryWithAdvisoryLock } from './db';
import type { DB } from './db/types';
import { logger } from './log';
import { metrics } from './metrics';
import { reportError } from './error-report';

/**
 * Runs the guest purge now, then on a fixed interval. Returns a stop function.
 * Failures are logged, never thrown — a cleanup hiccup must not take the
 * server down.
 *
 * In Postgres mode a session advisory lock makes the sweep single-writer, so
 * N replicas don't purge in parallel (the purge itself is idempotent).
 */
export function startGuestReaper(
  db: DB,
  { intervalMs = 60 * 60 * 1000 }: { intervalMs?: number } = {},
): () => void {
  let running = false;

  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await tryWithAdvisoryLock(REAPER_LOCK_ID, async () => {
        const res = await purgeExpiredGuests(db);
        if (res.deleted.length > 0) {
          metrics.guestPurgesTotal.inc({ kind: 'guests' }, res.deleted.length);
          metrics.guestPurgesTotal.inc({ kind: 'rooms' }, res.rooms);
          metrics.guestPurgesTotal.inc({ kind: 'messages' }, res.messages);
          logger.info('guest purge', {
            guests: res.deleted.length,
            rooms: res.rooms,
            messages: res.messages,
          });
        }
      });
    } catch (err) {
      reportError(err, { job: 'guest-reaper' });
    } finally {
      running = false;
    }
  };

  void tick();
  const timer = setInterval(() => void tick(), intervalMs);
  // Don't hold the process open just for the reaper.
  if (typeof timer.unref === 'function') timer.unref();

  return () => clearInterval(timer);
}
