/**
 * In-process fixed-window rate limiter (PRODUCTION.md Phase 9).
 *
 * Single-process and dependency-free; behind multiple replicas each instance
 * enforces its own window (documented limitation — prefer proxy/WAF limits in
 * front for a hard global cap).
 */

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterMs: number;
}

export interface FixedWindowRateLimiterOptions {
  /** Max requests per window per key. <= 0 disables the limiter. */
  limit: number;
  windowMs?: number;
  /** Hard cap on tracked keys to bound memory; oldest key is evicted. */
  maxKeys?: number;
  now?: () => number;
}

interface Entry {
  count: number;
  resetAt: number;
}

export class FixedWindowRateLimiter {
  private entries = new Map<string, Entry>();
  private lastSweep = 0;
  private readonly windowMs: number;
  private readonly maxKeys: number;
  private readonly now: () => number;

  constructor(private readonly opts: FixedWindowRateLimiterOptions) {
    this.windowMs = opts.windowMs ?? 60_000;
    this.maxKeys = opts.maxKeys ?? 10_000;
    this.now = opts.now ?? Date.now;
  }

  check(key: string): RateLimitResult {
    const limit = this.opts.limit;
    if (limit <= 0) return { allowed: true, limit: 0, remaining: 0, retryAfterMs: 0 };

    const now = this.now();
    this.sweep(now);

    let entry = this.entries.get(key);
    if (entry && entry.resetAt <= now) {
      entry.count = 0;
      entry.resetAt = now + this.windowMs;
    }
    if (!entry) {
      if (this.entries.size >= this.maxKeys) {
        const oldest = this.entries.keys().next().value;
        if (oldest !== undefined) this.entries.delete(oldest);
      }
      entry = { count: 0, resetAt: now + this.windowMs };
      this.entries.set(key, entry);
    }

    entry.count += 1;
    const allowed = entry.count <= limit;
    return {
      allowed,
      limit,
      remaining: Math.max(0, limit - entry.count),
      retryAfterMs: allowed ? 0 : Math.max(0, entry.resetAt - now),
    };
  }

  /** Removes windows that have expired. Called opportunistically. */
  private sweep(now: number): void {
    if (now - this.lastSweep < this.windowMs) return;
    this.lastSweep = now;
    for (const [k, e] of this.entries) {
      if (e.resetAt <= now) this.entries.delete(k);
    }
  }

  reset(): void {
    this.entries.clear();
    this.lastSweep = 0;
  }

  get size(): number {
    return this.entries.size;
  }
}
