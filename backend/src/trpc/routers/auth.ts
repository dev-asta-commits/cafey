import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { protectedProcedure, publicProcedure, router } from '../init';
import { env } from '../../env';
import { focusSession } from '../../db/schema';
import { summarize, computeStreak, type SessionRow } from '../../stats';
import { enforceLimit, writeLimiter } from '../../limiters';

export type SocialProvider = 'google' | 'github';

export const authRouter = router({
  /** Public auth capabilities derived from configured environment variables. */
  providers: publicProcedure.query(() => {
    const socialProviders: SocialProvider[] = [];
    if (env.googleClientId && env.googleClientSecret) socialProviders.push('google');
    if (env.githubClientId && env.githubClientSecret) socialProviders.push('github');
    return { socialProviders };
  }),

  /** Profile + derived streak + today's pomos. */
  me: protectedProcedure.query(async ({ ctx }) => {
    const rows = await ctx.db
      .select()
      .from(focusSession)
      .where(eq(focusSession.userId, ctx.user.id));
    const sessions: SessionRow[] = rows.map((r) => ({
      minutes: r.minutes,
      endedAt: r.endedAt,
    }));
    const now = new Date();
    return {
      ...ctx.user,
      streakDays: computeStreak(sessions, now),
      todayPomos: summarize(sessions, now, 'all').todayPomos,
    };
  }),

  /** Update the guest display name and/or avatar image. */
  updateProfile: protectedProcedure
    .input(
      z.object({
        name: z.string().min(1).max(40).optional(),
        image: z
          .string()
          .max(1_500_000, 'Avatar image is too large')
          .refine(
            (v) =>
              /^data:image\/(?:png|jpe?g|webp|gif|avif);base64,[A-Za-z0-9+/]+={0,2}$/.test(v) ||
              /^https?:\/\/\S+$/i.test(v),
            'Avatar must be an image data URL or http(s) URL',
          )
          .nullable()
          .optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      enforceLimit(ctx, writeLimiter, 'auth.updateProfile');
      const patch: { updatedAt: Date; name?: string; image?: string | null } = {
        updatedAt: new Date(),
      };
      if (input.name !== undefined) patch.name = input.name;
      if (input.image !== undefined) patch.image = input.image;
      if (patch.name === undefined && patch.image === undefined) return { ok: true };

      const { user } = await import('../../db/schema');
      await ctx.db.update(user).set(patch).where(eq(user.id, ctx.user.id));
      return { ok: true };
    }),
});
