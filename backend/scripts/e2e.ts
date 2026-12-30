/**
 * End-to-end acceptance test (PLAN.md §9 / M6).
 *
 * Boots the real API process (HTTP + SSE), then drives it with the same
 * tRPC client stack the browser uses — over the wire, with real session
 * cookies. Covers the full MVP loop:
 *
 *   two users sign up → A creates a room → B joins by code →
 *   A starts focus → B's subscription receives the synced clock →
 *   chat travels both ways → sessions land on the leaderboard.
 *
 * Run:  bun run e2e      (from backend/)
 */
import { createTRPCClient, httpBatchLink, httpSubscriptionLink, splitLink } from '@trpc/client';
import { eq } from 'drizzle-orm';
import type { AppRouter } from '../src/trpc/router';
import { getDb } from '../src/db';
import { user } from '../src/db/schema';
import type { ChatEvent, PresenceMember, RoomClock } from '@syncfocus/shared';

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
  return { cookie, name };
}

/**
 * Bun has no global EventSource; this minimal fetch-based implementation lets
 * the e2e script exercise the same SSE link as the browser.
 */
class FetchEventSource {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  readyState = 0;
  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSED = 2;
  private readonly listeners = new Map<string, Set<(event: any) => void>>();
  private readonly abort = new AbortController();

  constructor(url: string, init?: RequestInit) {
    const headers = new Headers(init?.headers);
    headers.set('accept', 'text/event-stream');
    void fetch(url, { ...init, headers, signal: this.abort.signal }).then(async (res) => {
      if (!res.ok || !res.body) {
        this.readyState = 2;
        this.emit('error', { type: 'error', message: `SSE ${res.status}` });
        return;
      }
      this.readyState = 1;
      this.emit('open', { type: 'open' });
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        for (;;) {
          const split = buffer.search(/\r?\n\r?\n/);
          if (split < 0) break;
          const raw = buffer.slice(0, split);
          buffer = buffer.slice(split).replace(/^\r?\n\r?\n/, '');
          this.dispatch(raw);
        }
      }
      this.readyState = 2;
    }).catch((err) => {
      if (this.abort.signal.aborted) return;
      this.readyState = 2;
      this.emit('error', { type: 'error', error: err });
    });
  }

  private emit(type: string, event: any) {
    for (const fn of this.listeners.get(type) ?? []) fn(event);
  }

  private dispatch(raw: string) {
    let type = 'message';
    const data: string[] = [];
    for (const line of raw.split(/\r?\n/)) {
      if (line.startsWith('event:')) type = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
    }
    if (!data.length) return;
    this.emit(type, { type, data: data.join('\n') });
  }

  addEventListener(type: string, listener: (event: any) => void) {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: (event: any) => void) {
    this.listeners.get(type)?.delete(listener);
  }

  close() {
    this.readyState = 2;
    this.abort.abort();
  }
}

function makeClient(cookie: string) {
  return createTRPCClient<AppRouter>({
    links: [
      splitLink({
        condition: (op) => op.type === 'subscription',
        true: httpSubscriptionLink({
          url: `${API}/trpc`,
          connectionParams: { cookie },
          EventSource: FetchEventSource as unknown as typeof EventSource,
        }),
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

  console.log('\n▸ live subscription (HTTP SSE)');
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

  const target = { roomId: room.roomId };
  const memberId = (await b.auth.me.query()).id;
  let members: PresenceMember[] = [];
  a.room.onPresence.subscribe(target, { onData: (rows) => { members = rows; } });
  const pending = () => members.find((m) => m.userId === memberId)?.timerRequest ?? undefined;
  const nextRequest = (previousId?: string) => waitFor(() => {
    const request = pending();
    return request?.id !== previousId ? request : undefined;
  }, 8000, 'timer request delivered to creator');
  const rejected = (operation: Promise<unknown>, code: string) =>
    operation.then(() => false, (error) => error.data?.code === code);

  const initial = await b.room.start.mutate({ ...target, phase: 'short', durationSec: 300 });
  check('member start leaves room idle', initial.phase === 'idle' && initial.startedAt === null);
  const first = await nextRequest();
  const decision = { ...target, memberId, requestId: first.id, approve: true };
  check('creator receives requested action', first.phase === 'short' && first.durationSec === 300);
  check('member cannot approve', await rejected(b.room.reviewTimer.mutate(decision), 'FORBIDDEN'));
  check('one outstanding request per member', await rejected(b.room.skip.mutate(target), 'CONFLICT'));
  const declined = await a.room.reviewTimer.mutate({ ...decision, approve: false });
  check('decline leaves clock unchanged', declined.phase === 'idle' && declined.startedAt === null);
  await waitFor(() => messages.find((m) => m.timerDecision?.memberId === memberId && !m.timerDecision.approved),
    8000, 'member receives decline notification');

  await a.room.start.mutate({ roomId: room.roomId, phase: 'focus', durationSec: 1500 });

  const live = await waitFor(
    () => states.find((s) => s.phase === 'focus' && s.startedAt !== null),
    8_000,
    'focus state broadcast',
  );
  check('host start broadcast to the joiner', live.phase === 'focus' && live.round >= 1);

  const unchanged = await b.room.skip.mutate(target);
  check('skip waits for approval', unchanged.phase === 'focus' && unchanged.startedAt === live.startedAt);
  const second = await nextRequest(first.id);
  const approval = { ...decision, requestId: second.id };
  const advanced = await a.room.reviewTimer.mutate(approval);
  check('approval performs requested skip', advanced.phase === 'short' && advanced.durationSec === 300);
  await waitFor(() => states.find((s) => s.phase === 'short'), 8000, 'approved state reaches member');
  check('approval cannot be reused', await rejected(a.room.reviewTimer.mutate(approval), 'CONFLICT'));
  const restart = await b.room.start.mutate({ ...target, phase: 'focus', durationSec: 1500 });
  check('approval grants no further control', restart.phase === 'short');
  const third = await nextRequest(second.id);
  await a.room.skip.mutate(target);
  check('creator action invalidates older requests',
    await rejected(a.room.reviewTimer.mutate({ ...decision, requestId: third.id }), 'CONFLICT'));
  await b.room.skip.mutate(target);
  const fourth = await nextRequest(third.id);
  await a.room.leave.mutate(target);
  check('members cannot take over when creator leaves', await rejected(b.room.skip.mutate(target), 'CONFLICT'));
  const rejoined = await a.room.join.mutate({ code: room.code });
  check('creator retains control on rejoin', rejoined?.hostId === meA.id);
  check('creator departure clears pending changes',
    await rejected(a.room.reviewTimer.mutate({ ...decision, requestId: fourth.id }), 'CONFLICT'));

  console.log('\n▸ chat');
  await b.room.send.mutate({ roomId: room.roomId, body: 'focusing with you!' });
  const got = await waitFor(
    () => messages.find((m) => m.body === 'focusing with you!'),
    8_000,
    'chat message',
  );
  check('chat delivered to the other member', got.name === 'Bob' && got.kind === 'chat');

  console.log('\n▸ stats + leaderboard');
  await a.stats.logSession.mutate({ minutes: 5, completed: false, task: 'skipped' });
  const partial = await a.stats.me.query({ range: 'all' });
  check('skip saves five minutes only', partial.todayMinutes === 5 && partial.totalSessions === 0 && partial.todayPomos === 0);
  const profile = await a.stats.profile.query({ range: 'all' });
  check('profile distinguishes skipped time', profile.bestDay?.minutes === 5 && profile.bestDay.sessions === 0);
  const afterSkip = await a.auth.me.query();
  check('skip leaves streak and pomos unchanged', afterSkip.streakDays === 0 && afterSkip.todayPomos === 0);
  await a.stats.logSession.mutate({ minutes: 25, task: 'e2e' });
  await b.stats.logSession.mutate({ minutes: 50, task: 'e2e' });
  const board = await b.stats.leaderboard.query({ scope: 'global', range: 'all' });
  const bobRow = board.find((r) => r.name === 'Bob');
  check('leaderboard ranks by minutes', board[0]!.name === 'Bob' && (bobRow?.totalMinutes ?? 0) >= 50);
  check('my own row is flagged', board.some((r) => r.isMe && r.name === 'Bob'));

  const summary = await a.stats.me.query({ range: 'all' });
  check('session counted into my summary', summary.todayPomos === 1 && summary.totalMinutes === 30);
  check('leaderboard includes partial time', board.some((r) => r.userId === meA.id && r.totalMinutes === 30 && r.totalSessions === 1));

  const roomEntry = {
    minutes: 0, extraSeconds: 30, completed: false, roomId: room.roomId, roomStartedAt: Date.now(),
  };
  await a.stats.logSession.mutate(roomEntry);
  await a.stats.logSession.mutate(roomEntry);
  const synced = await a.stats.me.query({ range: 'all' });
  check('repeated room updates credit elapsed seconds once', synced.totalMinutes === 30.5 && synced.todayPomos === 1);

  console.log(`\n${failures === 0 ? '✅ E2E PASSED' : `❌ E2E FAILED (${failures})`}\n`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('\n❌ E2E crashed:', err);
  process.exit(1);
});
