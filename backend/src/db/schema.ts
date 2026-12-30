import { sql } from 'drizzle-orm';
import type { TimerRequest } from '@syncfocus/shared';
import {
  pgTable,
  text,
  integer,
  jsonb,
  timestamp,
  boolean,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// ───────────────────────────────────────────────────────────────────────────
// BetterAuth core tables (mirrors `@better-auth/cli generate` output).
// `name` doubles as the guest display name.
// ───────────────────────────────────────────────────────────────────────────

export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const session = pgTable('session', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  token: text('token').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
});

export const account = pgTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
  scope: text('scope'),
  password: text('password'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// ───────────────────────────────────────────────────────────────────────────
// Application tables (PLAN.md §5).
// ───────────────────────────────────────────────────────────────────────────

export const friendship = pgTable(
  'friendship',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    friendId: text('friend_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    status: text('status')
      .$type<'pending' | 'accepted' | 'blocked'>()
      .notNull()
    .default('pending'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    uniq: uniqueIndex('friendship_unordered_pair').on(
      sql`(least(${t.userId}, ${t.friendId}))`,
      sql`(greatest(${t.userId}, ${t.friendId}))`,
    ),
  }),
);

export const room = pgTable('room', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  hostId: text('host_id')
    .notNull()
    .references(() => user.id),
  focusMin: integer('focus_min').notNull().default(25),
  phase: text('phase')
    .$type<'focus' | 'short' | 'long' | 'idle'>()
    .notNull()
    .default('idle'),
  durationSec: integer('duration_sec').notNull().default(1500),
  startedAt: timestamp('started_at', { withTimezone: true }),
  round: integer('round').notNull().default(1),
  totalRounds: integer('total_rounds').notNull().default(4),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const roomMember = pgTable(
  'room_member',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    roomId: text('room_id')
      .notNull()
      .references(() => room.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    state: text('state')
      .$type<'focus' | 'break' | 'idle'>()
      .notNull()
      .default('idle'),
    timerRequest: jsonb('timer_request').$type<TimerRequest>(),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ uniq: uniqueIndex('room_member_pair').on(t.roomId, t.userId) }),
);

export const message = pgTable('message', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  roomId: text('room_id')
    .notNull()
    .references(() => room.id, { onDelete: 'cascade' }),
  userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
  body: text('body').notNull(),
  kind: text('kind')
    .$type<'chat' | 'reaction' | 'system'>()
    .notNull()
    .default('chat'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Focus time, including partial blocks that don't count as completions. */
export const focusSession = pgTable('focus_session', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  minutes: integer('minutes').notNull(),
  extraSeconds: integer('extra_seconds').notNull().default(0),
  completed: boolean('completed').notNull().default(true),
  task: text('task'),
  roomId: text('room_id').references(() => room.id, { onDelete: 'set null' }),
  endedAt: timestamp('ended_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Per-user appearance preferences. One row per user, created lazily on first
 * save. Structured values are stored as JSON text so the shape can evolve
 * without a migration (MVP trade-off).
 */
export const userPref = pgTable('user_pref', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  theme: text('theme').notNull().default('midnight'),
  /** JSON-serialised CustomTheme, or null. */
  customTheme: text('custom_theme'),
  /** `preset:<id>` | `url:<href>` | `data:<base64>`, or null. */
  background: text('background'),
  /** Zen mode: hide everything but the docked timer. */
  zen: boolean('zen').notNull().default(false),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * A saved custom palette. Users keep a library of them and may publish one
 * with a short `shareCode` so anyone can preview and import it.
 */
export const palette = pgTable('palette', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  /** JSON-serialised CustomTheme. */
  theme: text('theme').notNull(),
  /** Public share code; null while the palette stays private. */
  shareCode: text('share_code').unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
