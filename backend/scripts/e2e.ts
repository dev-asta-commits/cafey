/**
 * End-to-end acceptance test (PLAN.md §9 / M6).
 *
 * Boots the real API process (HTTP + WebSocket), then drives it with the same
 * tRPC client stack the browser uses — over the wire, with real session
 * cookies. Covers the full MVP loop:
 *
 *   two users sign up → A creates a room → B joins by code →
 *   A starts focus → B's subscription receives the synced clock →
 *   chat travels both ways → sessions land on the leaderboard.
 *
 * Run:  bun run e2e      (from backend/)
 */
import { createTRPCClient, httpBatchLink, splitLink, wsLink, createWSClient } from '@trpc/client';
import { eq } from 'drizzle-orm';
import type { AppRouter } from '../src/trpc/router';
import { getDb } from '../src/db';
import { user } from '../src/db/schema';
import type { ChatEvent, RoomClock } from '@syncfocus/shared';

const API = 'http://localhost:3000';
const WS = 'ws://localhost:3001';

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
  return { cookie, name };
}

function makeClient(cookie: string) {
  const ws = createWSClient({ url: WS, connectionParams: { cookie } });
  return createTRPCClient<AppRouter>({
    links: [
      splitLink({
        condition: (op) => op.type === 'subscription',
        true: wsLink({ client: ws }),
        false: httpBatchLink({ url: `${API}/trpc`, headers: { cookie } }),
      }),
    ],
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
        const r = await fetch(`${API}/health`);
        return r.ok ? true : undefined;
      } catch {
        return undefined;
      }
    },
    10_000,
    'server health',
  );
  console.log('  ✓ server is up');

  console.log('\n▸ auth');
  const alice = await signUp('Alice');
  const bob = await signUp('Bob');
  check('both users got session cookies', alice.cookie.length > 0 && bob.cookie.length > 0);

  const a = makeClient(alice.cookie);
  const b = makeClient(bob.cookie);

  const meA = await a.auth.me.query();
  check('auth.me returns the profile', meA.name === 'Alice');

  console.log('\n▸ rooms');
  const room = await a.room.create.mutate({ name: 'Deep Work', focusMin: 25, inviteFriendIds: [] });
  check('room created with a code', room.code.length === 6 && room.roomId.length > 0);

  const joined = await b.room.join.mutate({ code: room.code });
  check('second user joined by code', joined?.roomId === room.roomId);

  console.log('\n▸ live subscription (WebSocket)');
  const states: RoomClock[] = [];
  const messages: ChatEvent[] = [];
  b.room.onState.subscribe(
    { roomId: room.roomId },
    { onData: (c) => states.push(c), onError: (e) => console.error('  [onState error]', e.message) },
  );
  b.room.onMessage.subscribe(
    { roomId: room.roomId },
    { onData: (m) => messages.push(m), onError: (e) => console.error('  [onMessage error]', e.message) },
  );

  await waitFor(() => (states.length > 0 ? states[0] : undefined), 8_000, 'initial clock');
  check('joiner received the initial clock', states[0]!.roomId === room.roomId);

  await a.room.start.mutate({ roomId: room.roomId, phase: 'focus', durationSec: 1500 });

  const live = await waitFor(
    () => states.find((s) => s.phase === 'focus' && s.startedAt !== null),
    8_000,
    'focus state broadcast',
  );
  check('host start broadcast to the joiner', live.phase === 'focus' && live.round >= 1);

  console.log('\n▸ chat');
  await b.room.send.mutate({ roomId: room.roomId, body: 'focusing with you!' });
  const got = await waitFor(
    () => messages.find((m) => m.body === 'focusing with you!'),
    8_000,
    'chat message',
  );
  check('chat delivered to the other member', got.name === 'Bob' && got.kind === 'chat');

  console.log('\n▸ stats + leaderboard');
  await a.stats.logSession.mutate({ minutes: 25, task: 'e2e' });
  await b.stats.logSession.mutate({ minutes: 50, task: 'e2e' });
  const board = await b.stats.leaderboard.query({ scope: 'global', range: 'all' });
  const bobRow = board.find((r) => r.name === 'Bob');
  check('leaderboard ranks by minutes', board[0]!.name === 'Bob' && (bobRow?.totalMinutes ?? 0) >= 50);
  check('my own row is flagged', board.some((r) => r.isMe && r.name === 'Bob'));

  const summary = await a.stats.me.query({ range: 'all' });
  check('session counted into my summary', summary.todayPomos >= 1 && summary.totalMinutes >= 25);

  console.log(`\n${failures === 0 ? '✅ E2E PASSED' : `❌ E2E FAILED (${failures})`}\n`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('\n❌ E2E crashed:', err);
  process.exit(1);
});
