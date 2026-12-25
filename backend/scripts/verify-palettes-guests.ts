/**
 * Verification for the shared-palette library and guest-account expiry.
 *
 *  • palette save / list / rename-on-collision / remove
 *  • share -> public preview by code -> import into another library
 *  • private palettes are NOT reachable by code
 *  • expired guests: purged with all their data; live guests and non-guests kept
 *  • an expired guest session is rejected immediately (before the reaper runs)
 *
 * Boots the real API the same way e2e.ts / verify-tweaks.ts do.
 * Run from repo root:  bun run verify:tweaks   (or directly with bun)
 */
import { createTRPCClient, httpBatchLink } from '@trpc/client';
import { eq } from 'drizzle-orm';
import type { AppRouter } from '../src/trpc/router';
import { getDb } from '../src/db';
import { message, palette, room, user, userPref } from '../src/db/schema';
import { GUEST_TTL_DAYS, isGuestEmail, purgeExpiredGuests } from '../src/guests';
import type { CustomTheme } from '@syncfocus/shared';

const API = 'http://localhost:3000';
const DAY = 24 * 60 * 60 * 1000;

let failures = 0;
function check(label: string, cond: boolean) {
  console.log(`${cond ? '  ✓' : '  ✗'} ${label}`);
  if (!cond) failures++;
}

function cookies(res: Response): string {
  const raw = res.headers.getSetCookie?.() ?? [];
  return raw.map((c) => c.split(';')[0]).join('; ');
}

async function signUp(name: string, email?: string) {
  const slug = Math.random().toString(36).slice(2, 9);
  const mail = email ?? `${name.toLowerCase()}_${slug}@syncfocus.test`;
  const res = await fetch(`${API}/api/auth/sign-up/email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: mail, password: 'password-1234', name }),
  });
  if (!res.ok) throw new Error(`signup ${mail} failed: ${res.status} ${await res.text()}`);
  let cookie = cookies(res);
  const db = await getDb();
  const [row] = await db.select().from(user).where(eq(user.email, mail));
  if (!cookie) {
    // Email verification is required — mark this test fixture verified, then sign in.
    await db.update(user).set({ emailVerified: true }).where(eq(user.id, row!.id));
    const login = await fetch(`${API}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: mail, password: 'password-1234' }),
    });
    if (!login.ok) throw new Error(`signin ${mail} failed: ${login.status} ${await login.text()}`);
    cookie = cookies(login);
  }
  return { cookie, name, email: mail, id: row!.id };
}

/** Rewrite a user's createdAt so we can simulate an account ageing out. */
async function backdate(id: string, days: number) {
  const db = await getDb();
  await db
    .update(user)
    .set({ createdAt: new Date(Date.now() - days * DAY) })
    .where(eq(user.id, id));
}

function makeClient(cookie: string) {
  return createTRPCClient<AppRouter>({
    links: [httpBatchLink({ url: `${API}/trpc`, headers: { cookie } })],
  });
}

async function waitFor<T>(
  pred: () => T | undefined | Promise<T | undefined>,
  ms: number,
  label: string,
): Promise<T> {
  const started = Date.now();
  for (;;) {
    const v = await pred();
    if (v !== undefined) return v;
    if (Date.now() - started > ms) throw new Error(`timeout waiting for ${label}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

const THEME: CustomTheme = {
  bg: '#101418',
  panel: '#1b2028',
  text: '#e8d5b7',
  accent: '#f85931',
  accent2: '#3b82f6',
};

async function main() {
  console.log('\n▸ booting API process…');
  await import('../src/index');
  await waitFor(
    async () => {
      try {
        return (await fetch(`${API}/health`)).ok || undefined;
      } catch {
        return undefined;
      }
    },
    10_000,
    'server health',
  );
  console.log('  ✓ server is up');

  const db = await getDb();
  const alice = await signUp('Alice');
  const bob = await signUp('Bob');
  const a = makeClient(alice.cookie);
  const b = makeClient(bob.cookie);

  // ── Palette library ────────────────────────────────────────────────
  console.log('\n▸ palette save + list');
  check('library starts empty', (await a.palette.list.query()).length === 0);

  const saved = await a.palette.save.mutate({ name: 'Sunset drift', theme: THEME });
  check('save returns an id', typeof saved.id === 'string' && saved.id.length > 0);
  check('new palette is private', saved.shareCode === null);
  check('palette keeps its name', saved.name === 'Sunset drift');
  check('palette keeps its colours', saved.theme.accent === '#f85931');

  const dupe = await a.palette.save.mutate({ name: 'Sunset drift', theme: THEME });
  check('duplicate names are made unique', dupe.name === 'Sunset drift (2)');
  check('two palettes in library', (await a.palette.list.query()).length === 2);

  const renamed = await a.palette.save.mutate({
    id: saved.id,
    name: 'Sunset drift v2',
    theme: { ...THEME, accent: '#22c55e' },
  });
  check('save with id overwrites in place', renamed.id === saved.id);
  check('overwrite keeps the new name', renamed.name === 'Sunset drift v2');
  check('overwrite keeps the new colour', renamed.theme.accent === '#22c55e');
  check('overwrite did not add a row', (await a.palette.list.query()).length === 2);

  // ── Sharing ────────────────────────────────────────────────────────
  console.log('\n▸ private palettes are not reachable by code');
  let leaked = false;
  try {
    await b.palette.get.query({ code: 'ZZZZZZZZ' });
  } catch {
    leaked = true;
  }
  check('unknown code is rejected', leaked);

  console.log('\n▸ share → public preview');
  const shared = await a.palette.share.mutate({ id: saved.id, enabled: true });
  const code = shared.shareCode;
  check('share allocates a code', typeof code === 'string' && code!.length >= 6);

  const anon = await fetch(`${API}/trpc/palette.get?input=${encodeURIComponent(JSON.stringify({ code }))}`);
  check('preview works without a session', anon.ok);

  const preview = await b.palette.get.query({ code: code! });
  check('preview carries the palette name', preview.name === 'Sunset drift v2');
  check('preview attributes the author', preview.author === 'Alice');
  check("preview exposes alice's colours", preview.theme.accent === '#22c55e');

  console.log('\n▸ import copies into another library');
  const imported = await b.palette.import.mutate({ code: code! });
  check('import creates a new row for bob', imported.id !== saved.id);
  check('import is a copy, not a share', imported.shareCode === null);
  check('bob now owns a palette', (await b.palette.list.query()).length === 1);
  check('bob copied alice’s colours', imported.theme.accent === '#22c55e');

  const second = await b.palette.import.mutate({ code: code! });
  check('re-importing makes a second copy', second.id !== imported.id);
  check('the copy gets a de-duplicated name', second.name !== imported.name);
  check('bob now has two palettes', (await b.palette.list.query()).length === 2);

  console.log('\n▸ unpublish hides it again');
  await a.palette.share.mutate({ id: saved.id, enabled: false });
  let unsharedBlocked = false;
  try {
    await b.palette.get.query({ code: code! });
  } catch {
    unsharedBlocked = true;
  }
  check('revoked code no longer resolves', unsharedBlocked);

  console.log('\n▸ ownership is enforced');
  let crossDelete = false;
  try {
    await b.palette.remove.mutate({ id: saved.id });
  } catch {
    crossDelete = true;
  }
  check("bob cannot delete alice's palette", crossDelete);

  await a.palette.remove.mutate({ id: dupe.id });
  check('owner can delete their palette', (await a.palette.list.query()).length === 1);

  // ── Guest expiry ───────────────────────────────────────────────────
  console.log('\n▸ guest email classification');
  check('guest_abc@… is a guest', isGuestEmail('guest_abc@syncfocus.local'));
  check('alice is not a guest', !isGuestEmail(alice.email));
  check('guests@… is not a guest (LIKE-wildcard trap)', !isGuestEmail('guests@syncfocus.local'));

  const guestOld = await signUp('Old Guest', `guest_old${Math.random().toString(36).slice(2, 8)}@syncfocus.local`);
  const guestFresh = await signUp('Fresh Guest', `guest_new${Math.random().toString(36).slice(2, 8)}@syncfocus.local`);
  // A non-guest whose address still trips the SQL LIKE pattern: `guest_%`
  // treats `_` as any single character, so `guests+…@…` matches the LIKE too.
  const nearGuest = await signUp('Near Miss', `guests+${Math.random().toString(36).slice(2, 8)}@syncfocus.local`);

  // Guest posts a message in Alice's (non-guest) room before expiring; the purge
  // must delete that message too while leaving Alice's room intact.
  const aliceRoom = await a.room.create.mutate({ name: 'Alice room' });
  const guestClient = makeClient(guestOld.cookie);
  await guestClient.room.join.mutate({ code: aliceRoom.code });
  await guestClient.room.send.mutate({ roomId: aliceRoom.roomId, body: 'hello from an expiring guest' });
  const guestMsgBefore = await db.select().from(message).where(eq(message.userId, guestOld.id));
  check('guest message stored in another user\'s room', guestMsgBefore.length === 1);

  await backdate(guestOld.id, GUEST_TTL_DAYS + 10);
  await backdate(guestFresh.id, GUEST_TTL_DAYS - 20);
  await backdate(nearGuest.id, GUEST_TTL_DAYS + 10);

  // Give the doomed guest a palette + prefs row so we can prove the cascade.
  const gdb = await getDb();
  await gdb.insert(userPref).values({ userId: guestOld.id, theme: 'custom' }).onConflictDoNothing();
  await gdb.insert(palette).values({
    userId: guestOld.id,
    name: 'Guest glow',
    theme: JSON.stringify(THEME),
  });

  console.log('\n▸ expired guest sign-in is refused before any sweep');
  const g = makeClient(guestOld.cookie);
  let blocked = false;
  try {
    await g.prefs.get.query();
  } catch {
    blocked = true;
  }
  check('expired guest session is rejected', blocked);
  check('fresh guest session still works', (await makeClient(guestFresh.cookie).prefs.get.query()) !== null);

  console.log('\n▸ purge removes the guest and all of its data');
  const result = await purgeExpiredGuests(db);
  check('purge reported the aged guest', result.deleted.includes(guestOld.id));
  check('purge left the fresh guest alone', !result.deleted.includes(guestFresh.id));
  check('purge left the non-guest alone', !result.deleted.includes(nearGuest.id));

  const goneUser = await db.select().from(user).where(eq(user.id, guestOld.id));
  const gonePref = await db.select().from(userPref).where(eq(userPref.userId, guestOld.id));
  const gonePalette = await db.select().from(palette).where(eq(palette.userId, guestOld.id));
  const goneMsg = await db.select().from(message).where(eq(message.userId, guestOld.id));
  const aliceRoomRow = await db.select().from(room).where(eq(room.id, aliceRoom.roomId));
  check('guest user row deleted', goneUser.length === 0);
  check('guest preferences deleted', gonePref.length === 0);
  check('guest palettes deleted', gonePalette.length === 0);
  check('guest message in another user\'s room deleted', goneMsg.length === 0);
  check('other user\'s room survives guest purge', aliceRoomRow.length === 1);

  const keptUser = await db.select().from(user).where(eq(user.id, guestFresh.id));
  check('fresh guest user row kept', keptUser.length === 1);

  console.log('\n▸ purge is idempotent');
  const third = await purgeExpiredGuests(db);
  check('second purge deletes nothing', third.deleted.length === 0);

  console.log(
    `\n${failures === 0 ? '✅ PALETTES + GUEST EXPIRY VERIFIED' : `❌ ${failures} CHECK(S) FAILED`}\n`,
  );
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('\n💥 verify-palettes-guests crashed:', err);
  process.exit(1);
});
