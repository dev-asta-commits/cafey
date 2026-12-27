import { z } from 'zod';
import { and, asc, desc, eq, or } from 'drizzle-orm';
import { TRPCError } from '@trpc/server';
import { protectedProcedure, router } from '../init';
import { friendship, message, room, roomMember, user } from '../../db/schema';
import { hub, type HubEvent } from '../hub';
import { nextPhase, toClock } from '../../timer';
import type { ChatEvent, Phase, PresenceMember, RoomClock } from '@syncfocus/shared';
import type { DB } from '../../db';
import { metrics } from '../../metrics';
import { chatLimiter, enforceLimit, lookupLimiter, writeLimiter } from '../../limiters';

// 32 symbols → `byte % 32` is uniform (no modulo bias).
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;

function makeCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

async function allocateCode(db: DB): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = makeCode();
    const [clash] = await db.select({ id: room.id }).from(room).where(eq(room.code, code));
    if (!clash) return code;
  }
  throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Could not allocate a room code' });
}

async function loadRoom(db: DB, roomId: string) {
  const [row] = await db.select().from(room).where(eq(room.id, roomId));
  return row ?? null;
}

async function loadClock(db: DB, roomId: string): Promise<RoomClock | null> {
  const row = await loadRoom(db, roomId);
  return row ? toClock(row) : null;
}

async function loadPresence(db: DB, roomId: string): Promise<PresenceMember[]> {
  const rows = await db
    .select({
      userId: roomMember.userId,
      state: roomMember.state,
      name: user.name,
      image: user.image,
    })
    .from(roomMember)
    .innerJoin(user, eq(roomMember.userId, user.id))
    .where(eq(roomMember.roomId, roomId))
    .orderBy(asc(roomMember.joinedAt));
  return rows.map((r) => ({ userId: r.userId, name: r.name, image: r.image, state: r.state }));
}

async function systemMessage(db: DB, roomId: string, body: string) {
  const [row] = await db
    .insert(message)
    .values({ roomId, body, kind: 'system' })
    .returning();
  const event: ChatEvent = {
    id: row!.id,
    roomId,
    userId: null,
    name: null,
    body,
    kind: 'system',
    createdAt: row!.createdAt.getTime(),
  };
  await hub.publish(roomId, { type: 'message', message: event });
  metrics.messagesSentTotal.inc({ kind: 'system' });
}

async function broadcastPresence(db: DB, roomId: string) {
  await hub.publish(roomId, { type: 'presence', members: await loadPresence(db, roomId) });
}

async function broadcastState(db: DB, roomId: string) {
  const clock = await loadClock(db, roomId);
  if (clock) await hub.publish(roomId, { type: 'state', clock });
}

async function assertMember(db: DB, roomId: string, userId: string) {
  const [m] = await db
    .select()
    .from(roomMember)
    .where(and(eq(roomMember.roomId, roomId), eq(roomMember.userId, userId)));
  return m ?? null;
}

async function requireMember(db: DB, roomId: string, userId: string) {
  const m = await assertMember(db, roomId, userId);
  if (!m) throw new TRPCError({ code: 'FORBIDDEN', message: 'You are not a member of this room' });
  return m;
}

/** Accepted friends of `userId` among `candidates` (filters invite ids). */
async function filterAcceptedFriends(db: DB, userId: string, candidates: string[]): Promise<string[]> {
  if (candidates.length === 0) return [];
  const wanted = new Set(candidates);
  const edges = await db
    .select()
    .from(friendship)
    .where(
      and(
        eq(friendship.status, 'accepted'),
        or(eq(friendship.userId, userId), eq(friendship.friendId, userId)),
      ),
    );
  const friends = new Set(edges.map((e) => (e.userId === userId ? e.friendId : e.userId)));
  return [...wanted].filter((id) => id !== userId && friends.has(id));
}

/** Bridge a hub channel into a tRPC async-generator subscription. */
function stream<T>(
  roomId: string,
  pick: (e: HubEvent) => T | undefined,
  initial: () => Promise<T | undefined>,
) {
  return async function* () {
    const queue: T[] = [];
    let wake: ((v: T) => void) | null = null;
    const unsub = hub.subscribe(roomId, (e) => {
      const v = pick(e);
      if (v === undefined) return;
      if (wake) {
        wake(v);
        wake = null;
      } else {
        queue.push(v);
      }
    });
    try {
      const first = await initial();
      if (first !== undefined) yield first;
      while (true) {
        const next =
          queue.length > 0
            ? queue.shift()!
            : await new Promise<T>((resolve) => {
                wake = resolve;
              });
        yield next;
      }
    } finally {
      unsub();
    }
  };
}

export const roomRouter = router({
  create: protectedProcedure
    .input(
      z.object({
        name: z.string().min(1).max(60),
        focusMin: z.number().int().min(5).max(120).default(25),
        inviteFriendIds: z.array(z.string().max(64)).max(50).default([]),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      enforceLimit(ctx, writeLimiter, 'room.create');
      const code = await allocateCode(ctx.db);
      const [row] = await ctx.db
        .insert(room)
        .values({
          code,
          name: input.name,
          hostId: ctx.user.id,
          focusMin: input.focusMin,
          durationSec: input.focusMin * 60,
          phase: 'idle',
        })
        .returning();

      const invited = await filterAcceptedFriends(ctx.db, ctx.user.id, input.inviteFriendIds);
      const members = [ctx.user.id, ...invited];
      await ctx.db
        .insert(roomMember)
        .values(members.map((uid) => ({ roomId: row!.id, userId: uid })))
        .onConflictDoNothing();

      await systemMessage(ctx.db, row!.id, `${ctx.user.name} created "${input.name}"`);
      metrics.roomsCreatedTotal.inc();
      return { roomId: row!.id, code: row!.code, name: row!.name };
    }),

  byCode: protectedProcedure
    .input(z.object({ code: z.string().min(4).max(12) }))
    .query(async ({ ctx, input }) => {
      enforceLimit(ctx, lookupLimiter, 'room.byCode');
      const [row] = await ctx.db
        .select()
        .from(room)
        .where(eq(room.code, input.code.toUpperCase()));
      if (!row) return null;
      return {
        ...row,
        clock: toClock(row),
        members: await loadPresence(ctx.db, row.id),
      };
    }),

  join: protectedProcedure
    .input(z.object({ code: z.string().min(4).max(12) }))
    .mutation(async ({ ctx, input }) => {
      enforceLimit(ctx, lookupLimiter, 'room.join');
      const [row] = await ctx.db
        .select()
        .from(room)
        .where(eq(room.code, input.code.toUpperCase()));
      if (!row) return null;
      await ctx.db
        .insert(roomMember)
        .values({ roomId: row.id, userId: ctx.user.id })
        .onConflictDoNothing();
      await systemMessage(ctx.db, row.id, `${ctx.user.name} joined the room`);
      await broadcastPresence(ctx.db, row.id);
      metrics.roomJoinsTotal.inc();
      return { roomId: row.id, code: row.code, name: row.name };
    }),

  leave: protectedProcedure
    .input(z.object({ roomId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const member = await assertMember(ctx.db, input.roomId, ctx.user.id);
      if (!member) return { ok: true };
      await ctx.db
        .delete(roomMember)
        .where(
          and(eq(roomMember.roomId, input.roomId), eq(roomMember.userId, ctx.user.id)),
        );
      await systemMessage(ctx.db, input.roomId, `${ctx.user.name} left the room`);
      await broadcastPresence(ctx.db, input.roomId);
      return { ok: true };
    }),

  start: protectedProcedure
    .input(
      z.object({
        roomId: z.string(),
        phase: z.enum(['focus', 'short', 'long']),
        durationSec: z.number().int().positive().max(24 * 60 * 60),
        round: z.number().int().positive().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      enforceLimit(ctx, writeLimiter, 'room.start');
      await requireMember(ctx.db, input.roomId, ctx.user.id);
      const [row] = await ctx.db
        .update(room)
        .set({
          phase: input.phase,
          durationSec: input.durationSec,
          startedAt: new Date(),
          round: input.round ?? 1,
        })
        .where(eq(room.id, input.roomId))
        .returning();
      await systemMessage(
        ctx.db,
        input.roomId,
        `${ctx.user.name} started a ${Math.round(input.durationSec / 60)}m ${input.phase} phase`,
      );
      await broadcastState(ctx.db, input.roomId);
      metrics.timerTransitionsTotal.inc({ phase: input.phase, action: 'start' });
      return toClock(row!);
    }),

  skip: protectedProcedure
    .input(z.object({ roomId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      enforceLimit(ctx, writeLimiter, 'room.skip');
      await requireMember(ctx.db, input.roomId, ctx.user.id);
      const current = await loadRoom(ctx.db, input.roomId);
      if (!current) return null;
      const { phase, round } = nextPhase({
        phase: current.phase,
        round: current.round,
        totalRounds: current.totalRounds,
      });
      const durationSec =
        phase === 'focus'
          ? current.focusMin * 60
          : phase === 'short'
            ? 5 * 60
            : 15 * 60;
      const [row] = await ctx.db
        .update(room)
        .set({ phase, durationSec, startedAt: new Date(), round })
        .where(eq(room.id, input.roomId))
        .returning();
      await systemMessage(ctx.db, input.roomId, `${ctx.user.name} moved to ${phase}`);
      await broadcastState(ctx.db, input.roomId);
      metrics.timerTransitionsTotal.inc({ phase, action: 'advance' });
      return toClock(row!);
    }),

  setPresence: protectedProcedure
    .input(
      z.object({
        roomId: z.string(),
        state: z.enum(['focus', 'break', 'idle']),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const res = await ctx.db
        .update(roomMember)
        .set({ state: input.state })
        .where(
          and(eq(roomMember.roomId, input.roomId), eq(roomMember.userId, ctx.user.id)),
        )
        .returning({ userId: roomMember.userId });
      if (res.length > 0) await broadcastPresence(ctx.db, input.roomId);
      return { ok: true };
    }),

  history: protectedProcedure
    .input(z.object({ roomId: z.string().max(64), limit: z.number().int().min(1).max(200).default(60) }))
    .query(async ({ ctx, input }) => {
      await requireMember(ctx.db, input.roomId, ctx.user.id);
      const rows = await ctx.db
        .select({
          id: message.id,
          roomId: message.roomId,
          userId: message.userId,
          body: message.body,
          kind: message.kind,
          createdAt: message.createdAt,
          name: user.name,
          image: user.image,
        })
        .from(message)
        .leftJoin(user, eq(message.userId, user.id))
        .where(eq(message.roomId, input.roomId))
        .orderBy(desc(message.createdAt))
        .limit(input.limit);
      return rows
        .map((r) => ({
          id: r.id,
          roomId: r.roomId,
          userId: r.userId,
          name: r.name,
          image: r.image,
          body: r.body,
          kind: r.kind,
          createdAt: r.createdAt.getTime(),
        }))
        .reverse();
    }),

  send: protectedProcedure
    .input(
      z.object({ roomId: z.string().max(64), body: z.string().trim().min(1).max(500) }),
    )
    .mutation(async ({ ctx, input }) => {
      enforceLimit(ctx, chatLimiter, 'room.send');
      await requireMember(ctx.db, input.roomId, ctx.user.id);
      const [row] = await ctx.db
        .insert(message)
        .values({ roomId: input.roomId, userId: ctx.user.id, body: input.body, kind: 'chat' })
        .returning();
      await hub.publish(input.roomId, {
        type: 'message',
        message: {
          id: row!.id,
          roomId: input.roomId,
          userId: ctx.user.id,
          name: ctx.user.name,
          image: ctx.user.image ?? null,
          body: input.body,
          kind: 'chat',
          createdAt: row!.createdAt.getTime(),
        },
      });
      metrics.messagesSentTotal.inc({ kind: 'chat' });
      return { id: row!.id };
    }),

  react: protectedProcedure
    .input(z.object({ roomId: z.string().max(64), emoji: z.string().min(1).max(8) }))
    .mutation(async ({ ctx, input }) => {
      enforceLimit(ctx, chatLimiter, 'room.react');
      await requireMember(ctx.db, input.roomId, ctx.user.id);
      const [row] = await ctx.db
        .insert(message)
        .values({ roomId: input.roomId, userId: ctx.user.id, body: input.emoji, kind: 'reaction' })
        .returning();
      await hub.publish(input.roomId, {
        type: 'message',
        message: {
          id: row!.id,
          roomId: input.roomId,
          userId: ctx.user.id,
          name: ctx.user.name,
          image: ctx.user.image ?? null,
          body: input.emoji,
          kind: 'reaction',
          createdAt: row!.createdAt.getTime(),
        },
      });
      metrics.messagesSentTotal.inc({ kind: 'reaction' });
      return { id: row!.id };
    }),

  // ── SSE subscriptions (server-authoritative, PLAN.md §4/§6) ──────
  onState: protectedProcedure
    .input(z.object({ roomId: z.string().max(64) }))
    .subscription(({ ctx, input }) => {
      const guard = async () => {
        await requireMember(ctx.db, input.roomId, ctx.user.id);
      };
      return stream<RoomClock>(
        input.roomId,
        (e) => (e.type === 'state' ? e.clock : undefined),
        async () => {
          await guard();
          return (await loadClock(ctx.db, input.roomId)) ?? undefined;
        },
      )();
    }),

  onPresence: protectedProcedure
    .input(z.object({ roomId: z.string().max(64) }))
    .subscription(({ ctx, input }) =>
      stream<PresenceMember[]>(
        input.roomId,
        (e) => (e.type === 'presence' ? e.members : undefined),
        async () => {
          await requireMember(ctx.db, input.roomId, ctx.user.id);
          return loadPresence(ctx.db, input.roomId);
        },
      )(),
    ),

  onMessage: protectedProcedure
    .input(z.object({ roomId: z.string().max(64) }))
    .subscription(({ ctx, input }) =>
      stream<ChatEvent>(
        input.roomId,
        (e) => (e.type === 'message' ? e.message : undefined),
        async () => {
          await requireMember(ctx.db, input.roomId, ctx.user.id);
          return undefined;
        },
      )(),
    ),
});
