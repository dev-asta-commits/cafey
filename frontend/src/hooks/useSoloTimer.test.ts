import { describe, expect, test } from 'bun:test';
import { resumeStartedAt } from './useSoloTimer';

/** Mirrors the hook's `remaining` derivation. */
const remainingAt = (durationSec: number, startedAt: number | null, paused: number, now: number) =>
  startedAt === null ? Math.max(0, paused) : Math.max(0, durationSec - (now - startedAt) / 1000);

/** Mirrors the hook's `pause` derivation. */
const pausedAfter = (durationSec: number, startedAt: number, now: number) =>
  Math.max(0, durationSec - (now - startedAt) / 1000);

describe('resumeStartedAt', () => {
  test('a fresh start is not back-dated', () => {
    const now = 1_000_000;
    expect(resumeStartedAt(1500, 1500, now)).toBe(now);
  });

  test('resuming preserves the remaining time (regression: pause reset the phase)', () => {
    const start = 0;
    const now = 600_000; // 10 minutes into a 25-minute focus block
    const left = pausedAfter(1500, start, now);
    expect(left).toBe(900);

    const resumedAt = resumeStartedAt(1500, left, now);
    expect(remainingAt(1500, resumedAt, left, now)).toBe(900);

    // …and it keeps counting down from there, not from the top.
    expect(remainingAt(1500, resumedAt, left, now + 60_000)).toBe(840);
  });

  test('repeated pause/resume cycles never leak time', () => {
    let left = 1500;
    let startedAt = resumeStartedAt(1500, left, 0);
    let clock = 0;
    for (let i = 0; i < 5; i++) {
      clock += 120_000; // run for 2 minutes
      left = pausedAfter(1500, startedAt, clock); // pause
      expect(left).toBe(1500 - 120 * (i + 1));
      startedAt = resumeStartedAt(1500, left, clock); // resume
      expect(remainingAt(1500, startedAt, left, clock)).toBe(left);
    }
  });

  test('a fully elapsed phase resumes at zero', () => {
    const now = 500_000;
    const resumedAt = resumeStartedAt(1500, 0, now);
    expect(remainingAt(1500, resumedAt, 0, now)).toBe(0);
  });

  test('elapsed time is clamped to the phase length', () => {
    const now = 500_000;
    // remaining > durationSec must not push startedAt into the future.
    expect(resumeStartedAt(1500, 9999, now)).toBe(now);
    expect(resumeStartedAt(1500, -50, now)).toBe(now - 1500 * 1000);
  });
});
