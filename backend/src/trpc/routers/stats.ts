import { z } from 'zod';
import { and, desc, eq, inArray, or } from 'drizzle-orm';
import { TRPCError } from '@trpc/server';
import { protectedProcedure, router } from '../init';
import { focusSession, friendship, user } from '../../db/schema';
import { summarize, dailySeries, weeklySeries, hourlyHistogram, type SessionRow } from '../../stats';
import type { StatsRange, LeaderboardRow, ProfileData } from '@syncfocus/shared';
import type { DB } from '../../db';
import { enforceLimit, lookupLimiter, writeLimiter } from '../../limiters';

const rangeSchema = z.enum(['week', 'month', 'all']);

async function sessionsFor(db: DB, userId: string): Promise<SessionRow[]> {
  const rows = await db
    .select()
    .from(focusSession)
    .where(eq(focusSession.userId, userId))
    .orderBy(desc(focusSession.endedAt));
  return rows;
}

/** All accepted friend ids of `userId`, excluding themselves. */
async function friendIds(db: DB, userId: string): Promise<string[]> {
  const rows = await db
    .select()
    .from(friendship)
    .where(
      and(
        eq(friendship.status, 'accepted'),
        or(eq(friendship.userId, userId), eq(friendship.friendId, userId)),
      ),
    );
  return rows.map((r) => (r.userId === userId ? r.friendId : r.userId));
}

export const statsRouter = router({
  me: protectedProcedure
    .input(z.object({ range: rangeSchema.default('all') }))
    .query(async ({ ctx, input }) => {
      const sessions = await sessionsFor(ctx.db, ctx.user.id);
      return summarize(sessions, new Date(), input.range as StatsRange);
    }),

  leaderboard: protectedProcedure
    .input(
      z.object({
        scope: z.enum(['friends', 'global']).default('friends'),
        range: rangeSchema.default('all'),
      }),
    )
    .query(async ({ ctx, input }) => {
      const db = ctx.db;
      let ids: string[];
      if (input.scope === 'global') {
        const users = await db.select({ id: user.id }).from(user);
        ids = users.map((u) => u.id);
      } else {
        ids = [ctx.user.id, ...(await friendIds(db, ctx.user.id))];
      }

      const people = await db
        .select({ id: user.id, name: user.name, image: user.image })
        .from(user)
        .where(inArray(user.id, ids));

      const allSessions = await db
        .select()
        .from(focusSession)
        .where(inArray(focusSession.userId, ids));

      const byUser = new Map<string, SessionRow[]>();
      for (const s of allSessions) {
        const arr = byUser.get(s.userId) ?? [];
        arr.push(s);
        byUser.set(s.userId, arr);
      }

      const now = new Date();
      const rows: LeaderboardRow[] = people.map((p) => ({
        userId: p.id,
        name: p.name,
        image: p.image,
        ...summarize(byUser.get(p.id) ?? [], now, input.range as StatsRange),
      }));

      rows.sort((a, b) => b.totalMinutes - a.totalMinutes);
      return rows.map((r, i) => ({ ...r, rank: i + 1, isMe: r.userId === ctx.user.id }));
    }),

  compare: protectedProcedure
    .input(z.object({ friendId: z.string() }))
    .query(async ({ ctx, input }) => {
      enforceLimit(ctx, lookupLimiter, 'stats.compare');
      const [mine, theirs] = await Promise.all([
        sessionsFor(ctx.db, ctx.user.id),
        sessionsFor(ctx.db, input.friendId),
      ]);
      const now = new Date();
      const [them] = await ctx.db
        .select({ id: user.id, name: user.name, image: user.image })
        .from(user)
        .where(eq(user.id, input.friendId));
      return {
        me: summarize(mine, now, 'all'),
        friend: {
          userId: input.friendId,
          name: them?.name ?? 'Friend',
          image: them?.image ?? null,
          ...summarize(theirs, now, 'all'),
        },
      };
    }),

  /**
   * Full chart-ready profile for any user — your own page and other people's.
   * `userId` defaults to the caller so the same query powers both.
   */
  profile: protectedProcedure
    .input(
      z.object({
        userId: z.string().optional(),
        range: rangeSchema.default('all'),
      }),
    )
    .query(async ({ ctx, input }): Promise<ProfileData> => {
      enforceLimit(ctx, lookupLimiter, 'stats.profile');
      const targetId = input.userId ?? ctx.user.id;

      const [person] = await ctx.db
        .select({ id: user.id, name: user.name, image: user.image, createdAt: user.createdAt })
        .from(user)
        .where(eq(user.id, targetId));
      if (!person) throw new TRPCError({ code: 'NOT_FOUND', message: 'No such user' });

      const sessions = await sessionsFor(ctx.db, targetId);
      const now = new Date();
      const daily = dailySeries(sessions, now, 30);
      const close = await friendIds(ctx.db, ctx.user.id);

      const bestDay = daily.reduce<ProfileData['daily'][number] | null>(
        (best, d) => (d.minutes > (best?.minutes ?? 0) ? d : best),
        null,
      );

      return {
        userId: person.id,
        name: person.name,
        image: person.image,
        joinedAt: person.createdAt.getTime(),
        summary: summarize(sessions, now, input.range as StatsRange),
        daily,
        weekly: weeklySeries(sessions, now, 12),
        hourly: hourlyHistogram(sessions),
        bestDay: bestDay && bestDay.minutes > 0 ? bestDay : null,
        isMe: targetId === ctx.user.id,
        isFriend: close.includes(targetId),
      };
    }),

  logSession: protectedProcedure
    .input(
      z.object({
        minutes: z.number().int().nonnegative().max(24 * 60),
        extraSeconds: z.number().int().min(0).max(59).default(0),
        completed: z.boolean().default(true),
        task: z.string().max(200).optional(),
        roomId: z.string().optional(),
        roomStartedAt: z.number().int().nonnegative().optional(),
      }).refine(({ minutes, extraSeconds }) => {
        const seconds = minutes * 60 + extraSeconds;
        return seconds > 0 && seconds <= 86400;
      }),
    )
    .mutation(async ({ ctx, input }) => {
      enforceLimit(ctx, writeLimiter, 'stats.logSession');
      // The same room transition can reach several tabs for one member.
      const id = input.roomId && input.roomStartedAt != null
        ? JSON.stringify([ctx.user.id, input.roomId, input.roomStartedAt])
        : crypto.randomUUID();
      const [row] = await ctx.db
        .insert(focusSession)
        .values({
          id,
          userId: ctx.user.id,
          minutes: input.minutes,
          extraSeconds: input.extraSeconds,
          completed: input.completed,
          task: input.task ?? null,
          roomId: input.roomId ?? null,
        })
        .onConflictDoNothing()
        .returning();
      return { id: row?.id ?? id };
    }),
});
