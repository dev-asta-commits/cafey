import { initTRPC, TRPCError } from '@trpc/server';
import type { DB } from '../db';
import type { Auth } from '../auth';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  image?: string | null;
}

export interface Context {
  db: DB;
  auth: Auth;
  user: SessionUser | null;
}

const t = initTRPC.context<Context>().create();

export const router = t.router;
export const publicProcedure = t.procedure;
export const middleware = t.middleware;

/** Procedure that requires an authenticated (or guest) session. */
export const protectedProcedure = t.procedure.use(({ ctx, next }) => {
  if (!ctx.user) {
    throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Sign in required' });
  }
  return next({ ctx: { ...ctx, user: ctx.user } });
});
