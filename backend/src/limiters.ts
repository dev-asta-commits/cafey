/**
 * App-level rate limiters shared between HTTP and tRPC layers.
 * Limits are configurable via env (RATE_LIMIT_*_PER_MIN; 0 disables).
 */
import { TRPCError } from '@trpc/server';
import { env } from './env';
import { FixedWindowRateLimiter } from './rate-limit';
import { metrics } from './metrics';

/** /api/auth/* (sign-in, sign-up, guest sign-up) keyed by IP. */
export const authLimiter = new FixedWindowRateLimiter({ limit: env.rateLimitAuthPerMin });
/** Chat messages and reactions, keyed by user id. */
export const chatLimiter = new FixedWindowRateLimiter({ limit: env.rateLimitChatPerMin });
/** Lookup/enumeration-prone queries (room byCode, palette get/import, friend search), keyed by user/IP. */
export const lookupLimiter = new FixedWindowRateLimiter({ limit: env.rateLimitLookupPerMin });
/** General mutation / write budget, keyed by user id. */
export const writeLimiter = new FixedWindowRateLimiter({ limit: env.rateLimitWritePerMin });

export interface LimiterContext {
  user?: { id: string } | null;
  ip?: string;
}

/** Throws TOO_MANY_REQUESTS when the key has exhausted its budget. */
export function enforceLimit(ctx: LimiterContext, limiter: FixedWindowRateLimiter, scope: string): void {
  const key = ctx.user?.id ?? ctx.ip ?? 'anonymous';
  const res = limiter.check(key);
  if (!res.allowed) {
    metrics.rateLimitedTotal.inc({ scope });
    throw new TRPCError({
      code: 'TOO_MANY_REQUESTS',
      message: `Too many requests (${scope}); retry in ${Math.max(1, Math.ceil(res.retryAfterMs / 1000))}s`,
    });
  }
}
