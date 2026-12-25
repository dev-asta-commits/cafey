import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { protectedProcedure, router } from '../init';
import { userPref } from '../../db/schema';
import type { DB } from '../../db';
import type { UserPrefs, ThemeId, CustomTheme } from '@syncfocus/shared';
import { enforceLimit, writeLimiter } from '../../limiters';

const THEMES = [
  'midnight',
  'ember',
  'ocean',
  'forest',
  'rose',
  'nebula',
  'carbon',
  'daylight',
  'custom',
] as const;

const DEFAULT_PREFS: UserPrefs = {
  theme: 'midnight',
  customTheme: null,
  background: null,
  zen: false,
};

const customThemeSchema = z.object({
  bg: z.string().max(64),
  panel: z.string().max(64),
  text: z.string().max(64),
  accent: z.string().max(64),
  accent2: z.string().max(64),
});

/** Bounds a stored pref so a rogue client can't stuff the row. */
const backgroundSchema = z.string().max(14_000_000); // 10 MB upload → ~13.4 MB base64 data URL

function parse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function toPrefs(row: {
  theme: string;
  customTheme: string | null;
  background: string | null;
  zen: boolean;
} | undefined): UserPrefs {
  if (!row) return DEFAULT_PREFS;
  return {
    theme: (THEMES.includes(row.theme as ThemeId) ? row.theme : 'midnight') as ThemeId,
    customTheme: parse<CustomTheme | null>(row.customTheme, null),
    background: row.background,
    zen: row.zen,
  };
}

async function upsert(db: DB, userId: string, patch: Partial<UserPrefs>) {
  const set: Record<string, unknown> = { updatedAt: new Date() };
  if (patch.theme !== undefined) set.theme = patch.theme;
  if (patch.customTheme !== undefined)
    set.customTheme = patch.customTheme === null ? null : JSON.stringify(patch.customTheme);
  if (patch.background !== undefined) set.background = patch.background;
  if (patch.zen !== undefined) set.zen = patch.zen;

  const [row] = await db
    .insert(userPref)
    .values({ userId, ...set })
    .onConflictDoUpdate({ target: userPref.userId, set })
    .returning();
  return toPrefs(row);
}

export const prefsRouter = router({
  get: protectedProcedure.query(async ({ ctx }) => {
    const [row] = await ctx.db
      .select()
      .from(userPref)
      .where(eq(userPref.userId, ctx.user.id));
    return toPrefs(row);
  }),

  /** Partial update — omit a field to leave it untouched. */
  set: protectedProcedure
    .input(
      z.object({
        theme: z.enum(THEMES).optional(),
        customTheme: customThemeSchema.nullable().optional(),
        background: backgroundSchema.nullable().optional(),
        zen: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      enforceLimit(ctx, writeLimiter, 'prefs.set');
      return upsert(ctx.db, ctx.user.id, input);
    }),

  reset: protectedProcedure.mutation(async ({ ctx }) => {
    enforceLimit(ctx, writeLimiter, 'prefs.reset');
    const [row] = await ctx.db
      .insert(userPref)
      .values({ userId: ctx.user.id, ...DEFAULT_PREFS, customTheme: null })
      .onConflictDoUpdate({
        target: userPref.userId,
        set: {
          theme: DEFAULT_PREFS.theme,
          customTheme: null,
          background: null,
          zen: false,
          updatedAt: new Date(),
        },
      })
      .returning();
    return toPrefs(row);
  }),
});
