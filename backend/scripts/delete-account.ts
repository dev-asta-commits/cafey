/**
 * Manual account deletion (Phase 10 privacy — no self-serve deletion flow yet).
 *
 * Deletes an account and all of its data in one run:
 *   - authored messages (including in other users' rooms)
 *   - rooms hosted by the user (cascades room members, messages, focus sessions)
 *   - preferences, palettes, and the user row (cascades sessions, accounts,
 *     friendships, room memberships, remaining focus sessions)
 *
 * Usage (from repo root):
 *   bun run --cwd backend delete:account -- --email user@example.com --dry-run
 *   bun run --cwd backend delete:account -- --email user@example.com --confirm
 *   bun run --cwd backend delete:account -- --id <userId> --confirm
 *
 * Dry-run is the default when --confirm is omitted.
 */
import { eq } from 'drizzle-orm';
import { closeDb, getDb } from '../src/db';
import { message, palette, room, user, userPref } from '../src/db/schema';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const email = arg('--email');
const id = arg('--id');
const confirm = process.argv.includes('--confirm');

if (!email && !id) {
  console.error('Usage: delete-account.ts (--email <email> | --id <userId>) [--confirm]');
  process.exit(2);
}

const db = await getDb();
try {
  const [target] = id
    ? await db.select().from(user).where(eq(user.id, id))
    : await db.select().from(user).where(eq(user.email, email!));
  if (!target) {
    console.error(`No user found for ${id ? `id=${id}` : `email=${email}`}`);
    process.exit(1);
  }

  const authored = await db.select().from(message).where(eq(message.userId, target.id));
  const hosted = await db.select().from(room).where(eq(room.hostId, target.id));
  const prefs = await db.select().from(userPref).where(eq(userPref.userId, target.id));
  const palettes = await db.select().from(palette).where(eq(palette.userId, target.id));

  console.log(
    `account ${target.id} <${target.email}>: ${hosted.length} hosted rooms, ${authored.length} messages, ` +
      `${prefs.length} prefs, ${palettes.length} palettes`,
  );
  if (!confirm) {
    console.log('dry run — re-run with --confirm to delete');
    process.exit(0);
  }

  await db.delete(message).where(eq(message.userId, target.id));
  await db.delete(room).where(eq(room.hostId, target.id));
  await db.delete(userPref).where(eq(userPref.userId, target.id));
  await db.delete(palette).where(eq(palette.userId, target.id));
  await db.delete(user).where(eq(user.id, target.id));
  console.log(`deleted account ${target.id}`);
} finally {
  await closeDb();
}
