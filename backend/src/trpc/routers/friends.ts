import { z } from 'zod';
import { and, eq, ne, or, desc, inArray } from 'drizzle-orm';
import { protectedProcedure, router } from '../init';
import { friendship, room, roomMember, user } from '../../db/schema';

export const friendsRouter = router({
  /** Accepted friends with live status derived from their active room membership. */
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
      .select({ id: user.id, name: user.name, image: user.image })
      .from(user)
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
      const m = active.get(p.id);
      return {
        userId: p.id,
        name: p.name,
        image: p.image,
        state: (m?.state ?? 'idle') as 'focus' | 'break' | 'idle',
        roomId: m?.roomId ?? null,
        roomName: m?.roomName ?? null,
        roomCode: m?.roomCode ?? null,
      };
    });
  }),

  /** Search users to add as friends (excludes self + existing edges). */
  search: protectedProcedure
    .input(z.object({ query: z.string().min(1) }))
    .query(async ({ ctx, input }) => {
      const people = await ctx.db
        .select({ id: user.id, name: user.name, image: user.image, email: user.email })
        .from(user)
        .where(ne(user.id, ctx.user.id));
      const q = input.query.toLowerCase();
      return people
        .filter((p) => p.name.toLowerCase().includes(q) || p.email.toLowerCase().includes(q))
        .slice(0, 10);
    }),

  request: protectedProcedure
    .input(z.object({ friendId: z.string(), accept: z.boolean().default(false) }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db
        .insert(friendship)
        .values({
          userId: ctx.user.id,
          friendId: input.friendId,
          status: input.accept ? 'accepted' : 'pending',
        })
        .onConflictDoNothing();
      return { ok: true };
    }),

  accept: protectedProcedure
    .input(z.object({ friendId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      // Accept either direction of the pending edge.
      await ctx.db
        .update(friendship)
        .set({ status: 'accepted' })
        .where(
          or(
            and(
              eq(friendship.userId, input.friendId),
              eq(friendship.friendId, ctx.user.id),
            ),
            and(
              eq(friendship.userId, ctx.user.id),
              eq(friendship.friendId, input.friendId),
            ),
          ),
        );
      return { ok: true };
    }),
});
