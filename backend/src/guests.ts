import { inArray, lt, like, and, eq } from 'drizzle-orm';
import { message, palette, room, userPref, user } from './db/schema';
import { REAPER_LOCK_ID, tryWithAdvisoryLock, type DB } from './db';
import { logger } from './log';
import { metrics } from './metrics';
import { reportError } from './error-report';

/**
 * Guest accounts are the throwaway accounts `continueAsGuest()` provisions:
 * an email/password identity under the `@syncfocus.local` domain. They are
 * meant to be disposable, so they expire after {@link GUEST_TTL_DAYS}.
 */

/** Emails matching this are guest accounts. Keep in sync with the client. */
export const GUEST_EMAIL_PATTERN = 'guest_%@syncfocus.local';

/** How long a guest account is allowed to live. */
export const GUEST_TTL_DAYS = 30;

export function isGuestEmail(email: string | null | undefined): boolean {
  return Boolean(email && /^guest_.*@syncfocus\.local$/i.test(email));
}

/** True when a guest account is past its TTL and should no longer be usable. */
export function isExpiredGuest(
  createdAt: Date | string | number | null | undefined,
  email: string,
  now: Date = new Date(),
): boolean {
  if (!isGuestEmail(email)) return false;
  if (!createdAt) return false;
  const created = createdAt instanceof Date ? createdAt : new Date(createdAt);
  if (Number.isNaN(created.getTime())) return false;
  return now.getTime() - created.getTime() >= GUEST_TTL_DAYS * 24 * 60 * 60 * 1000;
}

export function guestCutoff(now: Date = new Date()): Date {
  return new Date(now.getTime() - GUEST_TTL_DAYS * 24 * 60 * 60 * 1000);
}

export interface PurgeResult {
  /** Guest user ids that were removed. */
  deleted: string[];
  /** Rooms removed because a guest hosted them. */
  rooms: number;
  /** Chat/reaction messages authored by those guests, removed everywhere. */
  messages: number;
}

/**
 * Removes every guest account older than {@link GUEST_TTL_DAYS} together with
 * all data that belongs to it.
 *
 * Deletion order matters — `room.hostId` has no cascade, so rooms hosted by a
 * guest are dropped first (which cascades their members and messages), then the
 * user row goes, which cascades sessions, accounts, friendships, room
 * memberships, focus sessions, preferences and saved palettes.
 *
 * Messages the guest posted in *other* people's rooms are deleted explicitly:
 * the FK would only null the author, but a purge is meant to leave no trace.
 */
export async function purgeExpiredGuests(
  db: DB,
  { now = new Date(), dryRun = false }: { now?: Date; dryRun?: boolean } = {},
): Promise<PurgeResult> {
  const cutoff = guestCutoff(now);

  const candidates = await db
    .select({ id: user.id, email: user.email })
    .from(user)
    .where(and(like(user.email, GUEST_EMAIL_PATTERN), lt(user.createdAt, cutoff)));

  // `like` treats `_` as a single-character wildcard, so `guest_%@…` can also
  // catch a non-guest such as `guests@…`. Re-check with the strict pattern
  // before deleting anything.
  const ids = candidates.filter((r) => isGuestEmail(r.email)).map((r) => r.id);
  if (ids.length === 0) return { deleted: [], rooms: 0, messages: 0 };

  // Count what will go, so callers can log a meaningful summary.
  const hostedRooms = await db
    .select({ id: room.id })
    .from(room)
    .where(inArray(room.hostId, ids));
  const authored = await db
    .select({ id: message.id })
    .from(message)
    .where(inArray(message.userId, ids));

  if (dryRun) {
    return { deleted: ids, rooms: hostedRooms.length, messages: authored.length };
  }

  await db.delete(message).where(inArray(message.userId, ids));
  await db.delete(room).where(inArray(room.hostId, ids));

  // Belt and braces: the user FK cascades handle the rest, but remove the
  // guest's owned rows explicitly so the purge works even if a cascade is
  // missing on a future schema change.
  await db.delete(userPref).where(inArray(userPref.userId, ids));
  await db.delete(palette).where(inArray(palette.userId, ids));
  await db.delete(user).where(inArray(user.id, ids));

  return { deleted: ids, rooms: hostedRooms.length, messages: authored.length };
}

/**
 * Runs the purge now, then on a fixed interval. Returns a stop function.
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

/** Used by tests/scripts that need the count without deleting. */
export async function countExpiredGuests(db: DB, now: Date = new Date()): Promise<number> {
  return (await purgeExpiredGuests(db, { now, dryRun: true })).deleted.length;
}
