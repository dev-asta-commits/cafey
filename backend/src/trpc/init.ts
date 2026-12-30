import { initTRPC, TRPCError } from '@trpc/server';
import type { DB } from '../db';
import type { Auth } from '../auth';
import { logger } from '../log';
import { metrics } from '../metrics';
import { reportError } from '../error-report';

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
  sessionId?: string;
  /** Correlates HTTP/WS requests with log lines. */
  requestId?: string;
  /** Client IP (resolved behind the proxy) for rate limiting. */
  ip?: string;
}

const t = initTRPC.context<Context>().create();

export const router = t.router;
export const middleware = t.middleware;

/**
 * Counts calls, measures latency and reports unexpected errors for every
 * procedure. Applied to `publicProcedure`, so protected procedures inherit it.
 */
export const observabilityMiddleware = t.middleware(async ({ ctx, path, type, next }) => {
  const started = performance.now();
  const result = await next();
  const durationSec = (performance.now() - started) / 1000;

  metrics.trpcCallsTotal.inc({ procedure: path, type });
  // Subscriptions stay open for the room lifetime — observing that as latency
  // would be meaningless.
  if (type !== 'subscription') {
    metrics.trpcDurationSeconds.observe(durationSec, { procedure: path });
  }

  if (!result.ok) {
    const code = result.error.code;
    metrics.trpcErrorsTotal.inc({ procedure: path, code });
    const context = {
      procedure: path,
      type,
      code,
      message: result.error.message,
      requestId: ctx.requestId,
      userId: ctx.user?.id,
    };
    if (code === 'INTERNAL_SERVER_ERROR') {
      reportError(result.error, context);
    } else {
      logger.warn('trpc error', context);
    }
  }
  return result;
});

export const publicProcedure = t.procedure.use(observabilityMiddleware);

/** Procedure that requires an authenticated (or guest) session. */
export const protectedProcedure = publicProcedure.use(({ ctx, next }) => {
  if (!ctx.user) {
    throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Sign in required' });
  }
  return next({ ctx: { ...ctx, user: ctx.user } });
});
