import { describe, expect, test } from 'bun:test';
import { FixedWindowRateLimiter } from '../src/rate-limit';

describe('FixedWindowRateLimiter', () => {
  test('allows up to the limit then rejects with retryAfter', () => {
    let now = 1_000_000;
    const rl = new FixedWindowRateLimiter({ limit: 2, windowMs: 60_000, now: () => now });
    expect(rl.check('ip1').allowed).toBe(true);
    expect(rl.check('ip1').allowed).toBe(true);
    const blocked = rl.check('ip1');
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterMs).toBe(60_000);
    expect(rl.check('ip2').allowed).toBe(true); // keys are isolated
  });

  test('window resets after windowMs', () => {
    let now = 0;
    const rl = new FixedWindowRateLimiter({ limit: 1, windowMs: 1000, now: () => now });
    expect(rl.check('k').allowed).toBe(true);
    expect(rl.check('k').allowed).toBe(false);
    now = 1001;
    expect(rl.check('k').allowed).toBe(true);
  });

  test('limit <= 0 disables the limiter', () => {
    const rl = new FixedWindowRateLimiter({ limit: 0 });
    for (let i = 0; i < 100; i++) expect(rl.check('k').allowed).toBe(true);
  });

  test('bounds tracked keys (evicts oldest)', () => {
    const rl = new FixedWindowRateLimiter({ limit: 5, maxKeys: 2, windowMs: 60_000 });
    rl.check('a');
    rl.check('b');
    rl.check('c');
    expect(rl.size).toBe(2);
  });

  test('sweeps expired entries', () => {
    let now = 0;
    const rl = new FixedWindowRateLimiter({ limit: 5, windowMs: 100, now: () => now });
    rl.check('a');
    now = 200;
    rl.check('b');
    expect(rl.size).toBe(1);
  });
});
