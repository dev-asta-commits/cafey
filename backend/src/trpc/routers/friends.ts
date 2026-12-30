import { z } from 'zod';
import { and, eq, ne, or, desc, inArray, notExists, sql } from 'drizzle-orm';
import { TRPCError } from '@trpc/server';
import { protectedProcedure, router } from '../init';
import { friendship, room, roomMember, session, user } from '../../db/schema';
import { enforceLimit, lookupLimiter, writeLimiter } from '../../limiters';

const targetInput = z.object({ friendId: z.string().min(1).max(64) }).strict();

function pair(me: string, other: string | typeof user.id) {
  return or(
    and(eq(friendship.userId, me), eq(friendship.friendId, other)),
    and(eq(friendship.friendId, me), eq(friendship.userId, other)),
  );
}

function pending(sender: string, recipient: string) {
  return and(
    eq(friendship.userId, sender),
    eq(friendship.friendId, recipient),
    eq(friendship.status, 'pending'),
  );
}

function requireChange(rows: unknown[]) {
  if (!rows.length) throw new TRPCError({ code: 'NOT_FOUND', message: 'This request is no longer pending.' });
  return { ok: true };
}

export const friendsRouter = router({
  heartbeat: protectedProcedure.mutation(async ({ ctx }) => {
    enforceLimit(ctx, writeLimiter, 'heartbeat');
    if (!ctx.sessionId) throw new TRPCError({ code: 'UNAUTHORIZED' });
    await ctx.db.update(session).set({ lastSeenAt: sql`now()` })
      .where(and(eq(session.id, ctx.sessionId), eq(session.userId, ctx.user.id)));
  }),

  /** Any recently active, valid session counts, even outside a room. */
  list: protectedProcedure.query(async ({ ctx }) => {
    const rows = await ctx.db
      .select()
      .from(friendship)
      .where(
        and(
          eq(friendship.status, 'accepted'),
          or(eq(friendship.userId, ctx.user.id), eq(friendship.friendId, ctx.user.id)),
        ),
      );
    const ids = rows.map((r) => (r.userId === ctx.user.id ? r.friendId : r.userId));
    if (ids.length === 0) return [];

    const people = await ctx.db
      .selectDistinct({
        id: user.id, name: user.name, image: user.image,
        online: sql<boolean>`${session.id} is not null`,
      })
      .from(user)
      .leftJoin(session, and(
        eq(session.userId, user.id),
        sql`${session.expiresAt} > now()`,
        sql`${session.lastSeenAt} > now() - interval '90 seconds'`,
      ))
      .where(inArray(user.id, ids));

    // Live state + room, if the friend is currently in a room.
    const memberships = await ctx.db
      .select({
        userId: roomMember.userId,
        state: roomMember.state,
        roomId: roomMember.roomId,
        roomName: room.name,
        roomCode: room.code,
      })
      .from(roomMember)
      .innerJoin(room, eq(roomMember.roomId, room.id))
      .where(inArray(roomMember.userId, ids))
      .orderBy(desc(roomMember.joinedAt));

    const active = new Map<string, (typeof memberships)[number]>();
    for (const m of memberships) if (!active.has(m.userId)) active.set(m.userId, m);

    return people.map((p) => {
      const m = p.online ? active.get(p.id) : undefined;
      return {
        userId: p.id,
        name: p.name,
        image: p.image,
        online: p.online,
        state: (m?.state ?? 'idle') as 'focus' | 'break' | 'idle',
        roomId: m?.roomId ?? null,
        roomName: m?.roomName ?? null,
        roomCode: m?.roomCode ?? null,
      };
    });
  }),

  requests: protectedProcedure.query(async ({ ctx }) => {
    const me = ctx.user.id;
    const rows = await ctx.db
      .select({ userId: user.id, name: user.name, image: user.image, sender: friendship.userId })
      .from(friendship)
      .innerJoin(user, pair(me, user.id))
      .where(eq(friendship.status, 'pending'))
      .orderBy(desc(friendship.createdAt));
    return rows.map(({ sender, ...person }) => ({
      ...person,
      direction: sender === me ? 'outgoing' as const : 'incoming' as const,
    }));
  }),

  status: protectedProcedure.input(targetInput).query(async ({ ctx, input }) => {
    const [row] = await ctx.db.select().from(friendship).where(pair(ctx.user.id, input.friendId));
    if (!row) return 'none' as const;
    if (row.status !== 'pending') return row.status;
    return row.userId === ctx.user.id ? 'outgoing' as const : 'incoming' as const;
  }),

  /** Search users to add as friends (excludes self + existing edges). */
  search: protectedProcedure
    .input(z.object({ query: z.string().trim().min(1).max(64) }))
    .query(async ({ ctx, input }) => {
      enforceLimit(ctx, lookupLimiter, 'friends.search');
      const q = input.query.toLowerCase();
      return ctx.db
        .select({ id: user.id, name: user.name, image: user.image, email: user.email })
        .from(user)
        .where(and(
          ne(user.id, ctx.user.id),
          notExists(ctx.db.select({ id: friendship.id }).from(friendship).where(pair(ctx.user.id, user.id))),
          or(sql`strpos(lower(${user.name}), ${q}) > 0`, sql`strpos(lower(${user.email}), ${q}) > 0`),
        ))
        .limit(10);
    }),

  request: protectedProcedure
    .input(targetInput)
    .mutation(async ({ ctx, input }) => {
      enforceLimit(ctx, writeLimiter, 'friends.request');
      if (input.friendId === ctx.user.id) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'Cannot friend yourself' });
      }
      const [target] = await ctx.db
        .select({ id: user.id })
        .from(user)
        .where(eq(user.id, input.friendId));
      if (!target) throw new TRPCError({ code: 'NOT_FOUND', message: 'No such user' });
      const [created] = await ctx.db
        .insert(friendship)
        .values({
          userId: ctx.user.id,
          friendId: input.friendId,
          status: 'pending',
        })
        .onConflictDoNothing()
        .returning({ id: friendship.id });
      if (!created) throw new TRPCError({ code: 'CONFLICT', message: 'Check your friends and pending requests.' });
      return { ok: true };
    }),

  accept: protectedProcedure
    .input(targetInput)
    .mutation(async ({ ctx, input }) => {
      enforceLimit(ctx, writeLimiter, 'friends.accept');
      if (input.friendId === ctx.user.id) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'Cannot accept yourself' });
      }
      // Only the recipient of a pending request (incoming edge) can accept it.
      const rows = await ctx.db
        .update(friendship)
        .set({ status: 'accepted' })
        .where(pending(input.friendId, ctx.user.id))
        .returning({ id: friendship.id });
      return requireChange(rows);
    }),

  decline: protectedProcedure.input(targetInput).mutation(async ({ ctx, input }) => {
    enforceLimit(ctx, writeLimiter, 'friends.decline');
    return requireChange(await ctx.db.delete(friendship)
      .where(pending(input.friendId, ctx.user.id)).returning({ id: friendship.id }));
  }),

  cancel: protectedProcedure.input(targetInput).mutation(async ({ ctx, input }) => {
    enforceLimit(ctx, writeLimiter, 'friends.cancel');
    return requireChange(await ctx.db.delete(friendship)
      .where(pending(ctx.user.id, input.friendId)).returning({ id: friendship.id }));
  }),
});
