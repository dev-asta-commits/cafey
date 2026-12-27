# Cafey MVP — Social Pomodoro Session Hub

> **Goal:** A web app where people run Pomodoro focus sessions **together** and **compare
> their statistics** against friends. Join a shared room, keep a synced timer, chat while
> working, then see a side-by-side stats leaderboard.

**Visual reference:** `Gemini_Generated_Image_1651a77d811f92d4.png` (resulting UI) ·
**Design tokens:** `syncfocus_social_pomodoro_app.html` + `palette.json`.

---

## 1. Product Scope (MVP)

The MVP proves two core loops:

1. **Joint Sessions** — create/join a room; everyone's timer runs on the same clock;
   live presence ("5/8 online"), shared chat + reactions.
2. **Statistics Comparison** — every finished focus block is logged to a per-user
   record; friends are ranked on a leaderboard and compared head-to-head.

### In scope
- Auth (email + guest display name) — minimal, single-session.
- Solo timer (25/5/15 defaults, Ring UI).
- Rooms: create, join by link/code, leave; synced timer broadcast.
- Room chat (text + quick emoji reactions) and system events.
- Session logging: each completed focus block → `{user, minutes, task, roomId?, endedAt}`.
- Stats: personal dashboard (streak, today's pomos, total focus) + friends leaderboard.
- Friends list with live status (Focusing / Break / Idle) and "Join" action.

### Out of scope (post-MVP)
- Payments, teams/organizations, mobile apps, push notifications.
- Ambient audio streaming (UI toggle only, or local file playback).
- Advanced analytics (charts, heatmaps), social graph beyond a friendship list.
- Offline mode / PWA sync.

---

## 2. Design Tokens

From `palette.json` and the reference HTML — reuse exactly.

| Token | Hex | Role |
|---|---|---|
| `mint` | `#A7DBD8` | Success, live/online indicators, break timer, secondary accent |
| `coral` | `#F85931` | Primary CTA, focus timer ring, solo mode, streak |
| `sand` | `#E8D5B7` | Body text on dark, borders at low opacity |
| `cobalt` | `#2575FC` | Group mode, chat bubbles, join/launch actions |
| `slatebg` | `#373B44` | Page background base |
| `slatedark` | `#2C2F37` | Panels / cards |
| `slatelight` | `#424752` | Hover / raised surfaces |

- **Fonts:** `Plus Jakarta Sans` (UI, 400–800), `JetBrains Mono` (timer digits, 500–700).
- **Surfaces:** glass panels — `rgba(44,47,55,0.68)` + `backdrop-blur(14px)` +
  `1px solid rgba(232,213,183,0.12)`.
- **Background:** slate base + three radial gradient glows (coral 15%/18%, cobalt
  82%/14%, mint 50%/90%).
- **Timer ring:** SVG circle r=112, stroke-width=12, dasharray `2πr ≈ 703.72`,
  `rotate(-90deg)`, `stroke-dashoffset` transitioned `0.6s linear`.

---

## 3. Tech Stack

The `backend/` and `frontend/` folders are currently empty — this is the initial decision.

| Layer | Choice | Why |
|---|---|---|
| Runtime | **Cloudflare Workers** (local dev/tooling: Bun) | Single-origin edge runtime with static assets, SSE, Durable Objects, Hyperdrive; Bun for local dev/tests/build |
| Frontend | **React + TypeScript + Tailwind** (Vite or Bun's bundler) | Reference is Tailwind; component reuse for timer/chat; TS guards sync state |
| API | **tRPC** | End-to-end types from router → React hooks, no codegen; one client for queries + subscriptions |
| Realtime | **tRPC subscriptions over SSE** + **Durable Object** per room | Room broadcast, presence, chat, reactions across Worker isolates — typed like the rest of the API |
| DB / ORM | **Drizzle ORM** on managed **Postgres** via **Hyperdrive** | Drizzle = typed schema + SQL-first migrations; Postgres + Hyperdrive = pooled edge access, zero-ops |
| Auth | **BetterAuth** | Sessions, email/password + OAuth, cookie handling; ships its own tables + Drizzle adapter |
| Monorepo | `frontend/` + `backend/` (Bun workspaces) | Already scaffolded as two folders |

> **Note:** Managed Postgres is reached from the Worker through a Cloudflare
> **Hyperdrive** binding; local dev uses embedded PGlite or a local `pg` URL. We use
> **Drizzle** as the ORM with the `pg` driver.

---

## 4. Architecture

```
frontend (React + tRPC client)
        │  ── HTTP query/mutation ──────────▶ Cloudflare Worker (tRPC routers)
        │                                          │  ├─▶ Drizzle ─▶ Hyperdrive ─▶ Postgres
        └─── SSE subscription ─────────────▶ Worker `/trpc` ─▶ RoomHubDO (per room)
                                                   │
                                              BetterAuth ── session cookie / token
```

- **tRPC routers** for auth session, friends, stats, room CRUD (request/response),
  served by the Worker fetch handler (`backend/src/http.ts`).
- **tRPC subscriptions over SSE** for the live channel: join/leave, tick sync,
  presence, chat, reactions. A Durable Object per room fans events out across
  isolates; the server is the single source of truth for the room clock.
- **BetterAuth** owns identity (session cookies); tRPC context resolves `ctx.user`
  from the session. The same session authenticates SSE subscriptions via the
  same-origin cookie.

### Synced timer model
Do **not** tick a counter on each server interval. On room start, server stores
`{ phase, durationSec, startedAt: serverEpochMs, round, totalRounds }` and broadcasts it.
Clients compute `remaining = duration - (now - startedAt)` locally (1s render tick),
resyncing on `state` events and on reconnect. This survives drift and tab-sleep.

---

## 5. Data Model (Drizzle schema)

`auth` tables (`user`, `session`, `account`, `verification`) are generated by the
BetterAuth CLI and extended with app fields where noted.

```ts
// backend/src/db/schema.ts  (drizzle-orm/pg-core)
import { pgTable, text, integer, timestamp, boolean, uniqueIndex } from 'drizzle-orm/pg-core';

// user / session / account / verification → generated by `bunx @better-auth/cli generate`

export const friendship = pgTable('friendship', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  friendId: text('friend_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  status: text('status').$type<'pending' | 'accepted' | 'blocked'>().notNull().default('accepted'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ uniq: uniqueIndex('friendship_pair').on(t.userId, t.friendId) }));

export const room = pgTable('room', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  code: text('code').notNull().unique(),           // invite code
  name: text('name').notNull(),
  hostId: text('host_id').notNull().references(() => user.id),
  focusMin: integer('focus_min').notNull().default(25),
  phase: text('phase').$type<'focus' | 'short' | 'long' | 'idle'>().notNull().default('idle'),
  durationSec: integer('duration_sec').notNull().default(1500),
  startedAt: timestamp('started_at', { withTimezone: true }),  // server-authoritative clock
  round: integer('round').notNull().default(1),
  totalRounds: integer('total_rounds').notNull().default(4),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const roomMember = pgTable('room_member', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  roomId: text('room_id').notNull().references(() => room.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  state: text('state').$type<'focus' | 'break' | 'idle'>().notNull().default('idle'),
  joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ uniq: uniqueIndex('room_member_pair').on(t.roomId, t.userId) }));

export const message = pgTable('message', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  roomId: text('room_id').notNull().references(() => room.id, { onDelete: 'cascade' }),
  userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
  body: text('body').notNull(),
  kind: text('kind').$type<'chat' | 'reaction' | 'system'>().notNull().default('chat'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/// A completed focus block — the unit of statistics.
export const focusSession = pgTable('focus_session', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  minutes: integer('minutes').notNull(),
  task: text('task'),
  roomId: text('room_id').references(() => room.id, { onDelete: 'set null' }),
  endedAt: timestamp('ended_at', { withTimezone: true }).notNull().defaultNow(),
});

// streak: derived on read from focus_session history (no stored counter to keep in sync)
```

---

## 6. API Surface — tRPC Routers (MVP)

All procedures validate input with **zod**. Queries/mutations over HTTP;
subscriptions over SSE. Auth endpoints are mounted by BetterAuth at
`/api/auth/*` (`signIn`, `signUp`, `signOut`, `session`).

**`auth`** — session is resolved into `ctx.user`; `auth.me` returns profile + derived streak + today's pomos.

**`stats`**
- `stats.me({ range: 'week'|'month'|'all' })`
- `stats.leaderboard({ scope: 'friends'|'global', range })`
- `stats.compare({ friendId })` — head-to-head totals
- `stats.logSession({ minutes, task?, roomId? })` — mutation: log a completed focus block

**`friends`**
- `friends.list()` · `friends.request({ friendId })` · `friends.accept({ friendId })`

**`room`**
- `room.create({ name, focusMin, inviteFriendIds? })`
- `room.byCode({ code })` · `room.join({ code })` · `room.leave({ roomId })`
- `room.start({ roomId, phase, durationSec })` · `room.skip({ roomId })`

**`room` subscriptions (SSE)**
- `room.onState({ roomId })` — `{ phase, durationSec, startedAt, round }` (authoritative clock)
- `room.onPresence({ roomId })` — members + `{ state }`
- `room.onMessage({ roomId })` — chat / reaction / system events
- mutations that drive the stream: `room.send({ roomId, body })`,
  `room.react({ roomId, emoji })`, `room.setPresence({ roomId, state })`

### tRPC + React client
- One `AppRouter` type exported from `backend`, consumed by the `frontend` client
  (`@trpc/react-query` `createTRPCReact<AppRouter>()`).
- Subscriptions use `httpSubscriptionLink` over SSE against the same `/trpc` endpoint.

---

## 7. Frontend Screen Map

Mirrors the reference image (`lg:grid-cols-12`, 8-col timer + 4-col social aside):

1. **Top nav** — logo/wordmark; Solo⇄Group mode pill; streak + today-pomos pill; profile.
2. **Timer stage** (center) —
   - active group banner (avatars, room name, SYNCED badge, invite/leave).
   - circular SVG timer with phase badge + mono countdown + round label.
   - mode tabs (Focus 25 / Short 5 / Long 15).
   - current-task input; Reset · Play/Pause · Skip controls.
   - ambient sound toggles + session checklist (bottom row).
3. **Social aside** —
   - tabs: **Friends** (search, live status list, "+ Start Group Session") /
     **Chat** (message stream, quick reactions, input).
4. **Create Room modal** — name, duration (25/45/50), invite friends, Launch.
5. **Leaderboard / Analytics** views — friends ranking + personal trends (coral/mint
   bars, mono numerals).

---

## 8. Milestones

| # | Milestone | Deliverable |
|---|---|---|
| M0 | Scaffold | Bun workspaces; React+TS+Tailwind frontend; tRPC on Cloudflare Workers (Bun local dev); Drizzle → Postgres via Hyperdrive; BetterAuth wired; shared token config |
| M1 | Solo timer | Ring timer, modes, task input, controls, checklist, sounds — pixel-match reference |
| M2 | Auth + profile | Register/login/refresh, `/me`, streak & today-pomos |
| M3 | Rooms (realtime) | Create/join/leave, synced clock, presence, member states |
| M4 | Chat | Message stream, quick reactions, system events |
| M5 | Stats | Session logging, personal dashboard, friends leaderboard, head-to-head compare |
| M6 | Polish | Glass/gradient finish, empty & error states, responsive, accessibility pass |

**Definition of done (MVP):** two users can join the same room, run a synced 25-minute
focus block, chat during it, and afterward see each other ranked on the leaderboard with
matching logged minutes.

---

## 9. Non-functional

- **Time correctness:** server is authoritative; clients never own the room clock.
- **Reconnect:** client re-subscribes to `room.onState` on socket reconnect and re-aligns.
- **Accessibility:** keyboard-operable timer controls, `aria-live` on countdown,
  WCAG-AA contrast on sand-on-slate text.
- **Security:** BetterAuth-managed sessions (hashed passwords, secure cookies);
  room-code join auth; validate every tRPC input — including subscription
events — with zod.
- **Tests:** unit tests for stats aggregation + timer-state math; one E2E
  (two-browser join → synced focus → leaderboard).

---

## Open Questions
- Ambient sound: ship local loop files, or stub as a UI toggle for MVP?
- Friend requests: mutual-accept flow, or invite-by-link shortcut for MVP?
- Stats scope: per-room comparisons in addition to global friends leaderboard?
