/**
 * Verification for the "minor tweaks" feature batch:
 *   • prefs round-trip (theme / custom theme / background / zen)
 *   • the free-form widget layout pref is gone (drag/resize was removed)
 *   • stats.profile for your own page AND for another user (public profiles)
 *   • friends request → accept friendship edge
 *
 * Boots the real API the same way e2e.ts does.
 * Run:  bun run backend/scripts/verify-tweaks.ts   (from repo root)
 */
import { createTRPCClient, httpBatchLink } from '@trpc/client';
import { eq } from 'drizzle-orm';
import type { AppRouter } from '../src/trpc/router';
import { getDb } from '../src/db';
import { session, user } from '../src/db/schema';

const API = 'http://localhost:3000';

let failures = 0;
function check(label: string, cond: boolean) {
  console.log(`${cond ? '  ✓' : '  ✗'} ${label}`);
  if (!cond) failures++;
}

function cookies(res: Response): string {
  const raw = res.headers.getSetCookie?.() ?? [];
  return raw.map((c) => c.split(';')[0]).join('; ');
}

async function signUp(name: string) {
  const slug = Math.random().toString(36).slice(2, 9);
  const email = `${name.toLowerCase()}_${slug}@syncfocus.test`;
  const res = await fetch(`${API}/api/auth/sign-up/email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'password-1234', name }),
  });
  if (!res.ok) throw new Error(`signup ${name} failed: ${res.status} ${await res.text()}`);
  let cookie = cookies(res);
  if (!cookie) {
    // Email verification is required — verify this test fixture directly, then sign in.
    const db = await getDb();
    await db.update(user).set({ emailVerified: true }).where(eq(user.email, email));
    const login = await fetch(`${API}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password: 'password-1234' }),
    });
    if (!login.ok) throw new Error(`signin ${name} failed: ${login.status} ${await login.text()}`);
    cookie = cookies(login);
  }
  return { cookie, name, email };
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

  const alice = await signUp('Alice');
  const bob = await signUp('Bob');
  const a = makeClient(alice.cookie);
  const b = makeClient(bob.cookie);

  console.log('\n▸ widget layout pref was removed');
  const gotLayout = await a.prefs.get.query();
  check('layout is no longer a pref', !('layout' in gotLayout));
  let layoutRejected = false;
  try {
    // @ts-expect-error — the `layout` input no longer exists
    await a.prefs.set.mutate({ layout: JSON.stringify([{ id: 'timer', x: 0, y: 0, w: 12 }]) });
  } catch {
    layoutRejected = true;
  }
  const afterLayout = await a.prefs.get.query();
  check(
    'a stray layout input is ignored, never stored',
    layoutRejected || !('layout' in afterLayout),
  );

  console.log('\n▸ zen mode pref');
  await a.prefs.set.mutate({ zen: true });
  check('zen persists when on', (await a.prefs.get.query()).zen === true);
  await a.prefs.set.mutate({ zen: false });
  check('zen persists when off', (await a.prefs.get.query()).zen === false);

  console.log('\n▸ custom theme prefs');
  const custom = {
    bg: '#101418',
    panel: '#1b2028',
    text: '#e8d5b7',
    accent: '#f85931',
    accent2: '#3b82f6',
  };
  await a.prefs.set.mutate({ theme: 'custom', customTheme: custom });
  const gotTheme = await a.prefs.get.query();
  check('theme id persists', gotTheme.theme === 'custom');
  check('custom palette persists', gotTheme.customTheme?.accent === '#f85931');

  console.log('\n▸ background image prefs');
  const bg = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
  await a.prefs.set.mutate({ background: bg });
  const gotBg = await a.prefs.get.query();
  check('background persists', gotBg.background === bg);

  console.log('\n▸ prefs reject malformed input');
  let rejected = false;
  try {
    // @ts-expect-error — deliberately wrong type to prove validation
    await a.prefs.set.mutate({ zen: 'yes please' });
  } catch {
    rejected = true;
  }
  check('bad zen value rejected', rejected);

  console.log('\n▸ profile stats visible to others');
  const mine = await a.stats.profile.query({ range: 'week' });
  check('own profile returns identity', mine.name === 'Alice');
  check('own profile flags isMe', mine.isMe === true);
  check('own profile has chart series', Array.isArray(mine.daily) && Array.isArray(mine.weekly));

  const theirs = await b.stats.profile.query({ userId: mine.userId, range: 'week' });
  check("bob can view alice's profile", theirs.name === 'Alice');
  check("bob's view is not flagged isMe", theirs.isMe === false);
  check('public profile exposes chart series', theirs.daily.length === mine.daily.length);

  const bobView = await b.stats.profile.query({ range: 'all' });
  check('bob sees his own profile by default', bobView.isMe === true && bobView.name === 'Bob');

  console.log('\n▸ friends can view each other after accepting');
  const toBob = { friendId: bobView.userId };
  const toAlice = { friendId: mine.userId };
  async function expectRejected(label: string, action: Promise<unknown>) {
    const rejected = await action.then(() => false, () => true);
    check(label, rejected);
  }
  const legacy = { ...toBob, accept: true };
  await expectRejected('sender cannot auto-approve', a.friends.request.mutate(legacy));
  await expectRejected('self requests rejected', a.friends.request.mutate(toAlice));
  await a.friends.request.mutate(toBob);
  check('outgoing request shown', (await a.friends.requests.query()).some((r) => r.userId === bobView.userId && r.direction === 'outgoing'));
  check('incoming request shown', (await b.friends.requests.query()).some((r) => r.userId === mine.userId && r.direction === 'incoming'));
  check('pending request grants no friend status', !(await b.friends.list.query()).length && (await a.friends.status.query(toBob)) === 'outgoing');
  check('pending users hidden from search', !(await b.friends.search.query({ query: 'Alice' })).some((p) => p.id === mine.userId));
  await expectRejected('sender cannot accept', a.friends.accept.mutate(toBob));
  await expectRejected('duplicate request rejected', a.friends.request.mutate(toBob));
  await expectRejected('reverse request rejected', b.friends.request.mutate(toAlice));
  await b.friends.decline.mutate(toAlice);
  check('declined user searchable again', (await b.friends.search.query({ query: 'Alice' })).some((p) => p.id === mine.userId));
  await a.friends.request.mutate(toBob);
  await a.friends.cancel.mutate(toBob);
  await expectRejected('withdrawn request cannot be accepted', b.friends.accept.mutate(toAlice));
  const req = await a.friends.request.mutate({ friendId: bobView.userId });
  check('friend request created', req.ok === true);
  await b.friends.accept.mutate({ friendId: mine.userId });
  check('accepted request cleared', !(await a.friends.requests.query()).length && !(await b.friends.requests.query()).length);
  await expectRejected('cancel cannot delete an accepted friendship', a.friends.cancel.mutate(toBob));
  check('friendship visible to sender', (await a.friends.status.query(toBob)) === 'accepted');
  const bobFriends = await b.friends.list.query();
  check('alice appears in bob friends', bobFriends.some((f) => f.name === 'Alice'));
  check('signed in without a heartbeat is offline', bobFriends[0]?.online === false);
  await a.friends.heartbeat.mutate();
  check('recent activity outside a room is online', (await b.friends.list.query())[0]?.online === true);
  check('heartbeat only updates its sender', (await a.friends.list.query())[0]?.online === false);
  const db = await getDb();
  await db.update(session).set({ lastSeenAt: new Date(Date.now() - 120_000) })
    .where(eq(session.userId, mine.userId));
  check('stale heartbeat goes offline', (await b.friends.list.query())[0]?.online === false);
  const aliceView = await b.stats.profile.query({ userId: mine.userId });
  check('alice is now marked as a friend to bob', aliceView.isFriend === true);

  console.log('\n▸ unknown user profile is rejected');
  let notFound = false;
  try {
    await a.stats.profile.query({ userId: 'does-not-exist-xyz' });
  } catch {
    notFound = true;
  }
  check('unknown userId errors', notFound);

  console.log(
    `\n${failures === 0 ? '✅ TWEAKS VERIFIED' : `❌ ${failures} CHECK(S) FAILED`}\n`,
  );
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('\n💥 verify-tweaks crashed:', err);
  process.exit(1);
});
