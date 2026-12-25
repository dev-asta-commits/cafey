import { z } from 'zod';
import { and, desc, eq } from 'drizzle-orm';
import { TRPCError } from '@trpc/server';
import { protectedProcedure, publicProcedure, router } from '../init';
import { palette, user } from '../../db/schema';
import type { DB } from '../../db';
import type { CustomTheme, SavedPalette, SharedPalette } from '@syncfocus/shared';
import { enforceLimit, lookupLimiter, writeLimiter } from '../../limiters';

/** Max palettes a single user may keep, so the library can't grow unbounded. */
const MAX_PALETTES = 50;
const MAX_NAME = 40;

/** Share codes avoid look-alike glyphs (0/O, 1/I/L) for easy dictation. */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;

function newShareCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

const hexColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{3,8}$/, 'Expected a hex colour like #1a2b3c')
  .max(64);

const customThemeSchema = z.object({
  bg: hexColor,
  panel: hexColor,
  text: hexColor,
  accent: hexColor,
  accent2: hexColor,
});

function parseTheme(raw: string): CustomTheme | null {
  try {
    const parsed = customThemeSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

type PaletteRow = typeof palette.$inferSelect;

function toSaved(row: PaletteRow): SavedPalette {
  return {
    id: row.id,
    name: row.name,
    theme: parseTheme(row.theme) ?? { ...FALLBACK },
    shareCode: row.shareCode,
    createdAt: row.createdAt.getTime(),
    updatedAt: row.updatedAt.getTime(),
  };
}

const FALLBACK: CustomTheme = {
  bg: '#252A33',
  panel: '#1B1F26',
  text: '#EAD9C0',
  accent: '#FF6B9D',
  accent2: '#5EEAD4',
};

/** Append " (2)", " (3)"… until the name is free in this user's library. */
function uniqueName(taken: string[], desired: string): string {
  const base = desired.slice(0, MAX_NAME - 4) || 'Palette';
  if (!taken.includes(base)) return base;
  for (let i = 2; i < 1000; i++) {
    const candidate = `${base} (${i})`;
    if (!taken.includes(candidate)) return candidate;
  }
  return `${base} (${Date.now() % 1000})`;
}

async function requireOwned(db: DB, userId: string, id: string): Promise<PaletteRow> {
  const [row] = await db
    .select()
    .from(palette)
    .where(and(eq(palette.id, id), eq(palette.userId, userId)));
  if (!row) throw new TRPCError({ code: 'NOT_FOUND', message: 'Palette not found' });
  return row;
}

export const paletteRouter = router({
  /** The signed-in user's palette library, newest first. */
  list: protectedProcedure.query(async ({ ctx }) => {
    const rows = await ctx.db
      .select()
      .from(palette)
      .where(eq(palette.userId, ctx.user.id))
      .orderBy(desc(palette.updatedAt));
    return rows.map(toSaved);
  }),

  /** Create a palette, or overwrite one you own when `id` is supplied. */
  save: protectedProcedure
    .input(
      z.object({
        id: z.string().max(64).optional(),
        name: z.string().trim().min(1).max(MAX_NAME),
        theme: customThemeSchema,
      }),
    )
    .mutation(async ({ ctx, input }) => {
      enforceLimit(ctx, writeLimiter, 'palette.save');
      const theme = JSON.stringify(input.theme);

      if (input.id) {
        const owned = await requireOwned(ctx.db, ctx.user.id, input.id);
        const [row] = await ctx.db
          .update(palette)
          .set({ name: input.name, theme, updatedAt: new Date() })
          .where(eq(palette.id, owned.id))
          .returning();
        return toSaved(row!);
      }

      const existing = await ctx.db
        .select({ name: palette.name })
        .from(palette)
        .where(eq(palette.userId, ctx.user.id));
      if (existing.length >= MAX_PALETTES) {
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message: `Palette library is full (max ${MAX_PALETTES})`,
        });
      }

      const [row] = await ctx.db
        .insert(palette)
        .values({
          userId: ctx.user.id,
          name: uniqueName(
            existing.map((e) => e.name),
            input.name,
          ),
          theme,
        })
        .returning();
      return toSaved(row!);
    }),

  remove: protectedProcedure
    .input(z.object({ id: z.string().max(64) }))
    .mutation(async ({ ctx, input }) => {
      enforceLimit(ctx, writeLimiter, 'palette.remove');
      await requireOwned(ctx.db, ctx.user.id, input.id);
      await ctx.db.delete(palette).where(eq(palette.id, input.id));
      return { ok: true } as const;
    }),

  /** Publish (or unpublish) a palette, returning its current share code. */
  share: protectedProcedure
    .input(z.object({ id: z.string().max(64), enabled: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      enforceLimit(ctx, writeLimiter, 'palette.share');
      const owned = await requireOwned(ctx.db, ctx.user.id, input.id);
      let code: string | null = owned.shareCode;

      if (input.enabled && !code) {
        // Retry a couple of times in case of an astronomically unlikely clash.
        for (let attempt = 0; attempt < 5; attempt++) {
          const candidate = newShareCode();
          const [clash] = await ctx.db
            .select({ id: palette.id })
            .from(palette)
            .where(eq(palette.shareCode, candidate));
          if (!clash) {
            code = candidate;
            break;
          }
        }
        if (!code) throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Could not allocate a share code' });
      }
      if (!input.enabled) code = null;

      const [row] = await ctx.db
        .update(palette)
        .set({ shareCode: code, updatedAt: new Date() })
        .where(eq(palette.id, owned.id))
        .returning();
      return { id: owned.id, shareCode: row!.shareCode };
    }),

  /** Public preview of a shared palette — no session required. */
  get: publicProcedure
    .input(z.object({ code: z.string().trim().min(4).max(32) }))
    .query(async ({ ctx, input }): Promise<SharedPalette> => {
      enforceLimit(ctx, lookupLimiter, 'palette.get');
      const code = input.code.toUpperCase();
      const [row] = await ctx.db
        .select({ p: palette, author: user.name })
        .from(palette)
        .innerJoin(user, eq(user.id, palette.userId))
        .where(eq(palette.shareCode, code));
      if (!row) throw new TRPCError({ code: 'NOT_FOUND', message: 'No palette with that code' });
      return {
        name: row.p.name,
        theme: parseTheme(row.p.theme) ?? { ...FALLBACK },
        author: row.author,
        shareCode: code,
      };
    }),

  /** Copy a shared palette into your own library. */
  import: protectedProcedure
    .input(z.object({ code: z.string().trim().min(4).max(32) }))
    .mutation(async ({ ctx, input }): Promise<SavedPalette> => {
      enforceLimit(ctx, lookupLimiter, 'palette.import');
      const code = input.code.toUpperCase();
      const [source] = await ctx.db
        .select({ p: palette, author: user.name })
        .from(palette)
        .innerJoin(user, eq(user.id, palette.userId))
        .where(eq(palette.shareCode, code));
      if (!source) throw new TRPCError({ code: 'NOT_FOUND', message: 'No palette with that code' });

      const existing = await ctx.db
        .select({ name: palette.name })
        .from(palette)
        .where(eq(palette.userId, ctx.user.id));
      if (existing.length >= MAX_PALETTES) {
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message: `Palette library is full (max ${MAX_PALETTES})`,
        });
      }

      const [row] = await ctx.db
        .insert(palette)
        .values({
          userId: ctx.user.id,
          name: uniqueName(existing.map((e) => e.name), source.p.name),
          theme: source.p.theme,
        })
        .returning();
      return toSaved(row!);
    }),
});
