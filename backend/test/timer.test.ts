import { describe, expect, test } from 'bun:test';
import {
  computeRemaining,
  elapsedFraction,
  nextPhase,
  toClock,
  PHASE_DURATIONS,
} from '../src/timer';
import type { RoomClock } from '@syncfocus/shared';

const base: RoomClock = {
  roomId: 'r1',
  phase: 'focus',
  durationSec: 1500,
  startedAt: 1_000_000,
  round: 1,
  totalRounds: 4,
};

describe('computeRemaining', () => {
  test('full duration at phase start', () => {
    expect(computeRemaining(base, 1_000_000)).toBe(1500);
  });

  test('counts down with elapsed wall-clock time', () => {
    expect(computeRemaining(base, 1_000_000 + 60_000)).toBe(1440);
  });

  test('clamps at zero past the end', () => {
    expect(computeRemaining(base, 1_000_000 + 9_999_999)).toBe(0);
  });

  test('returns full duration while idle', () => {
    expect(computeRemaining({ ...base, phase: 'idle', startedAt: null }, 5)).toBe(1500);
  });
});

describe('elapsedFraction', () => {
  test('0 at start, 0.5 at midpoint, 1 at end', () => {
    expect(elapsedFraction(base, 1_000_000)).toBe(0);
    expect(elapsedFraction(base, 1_000_000 + 750_000)).toBeCloseTo(0.5, 5);
    expect(elapsedFraction(base, 1_000_000 + 1_500_000)).toBe(1);
  });
});

describe('nextPhase (Pomodoro cycle)', () => {
  test('focus → short break before the long-break round', () => {
    expect(nextPhase({ phase: 'focus', round: 1, totalRounds: 4 })).toEqual({
      phase: 'short',
      round: 1,
    });
  });

  test('focus at a multiple of totalRounds → long break', () => {
    expect(nextPhase({ phase: 'focus', round: 4, totalRounds: 4 })).toEqual({
      phase: 'long',
      round: 4,
    });
  });

  test('short break → next focus round', () => {
    expect(nextPhase({ phase: 'short', round: 2, totalRounds: 4 })).toEqual({
      phase: 'focus',
      round: 3,
    });
  });

  test('long break → next focus round', () => {
    expect(nextPhase({ phase: 'long', round: 4, totalRounds: 4 })).toEqual({
      phase: 'focus',
      round: 5,
    });
  });
});

describe('toClock', () => {
  test('serialises startedAt as epoch ms', () => {
    const d = new Date(1_700_000_000_000);
    const clock = toClock({
      id: 'room1',
      phase: 'focus',
      durationSec: PHASE_DURATIONS.focus,
      startedAt: d,
      round: 2,
      totalRounds: 4,
    });
    expect(clock).toEqual({
      roomId: 'room1',
      phase: 'focus',
      durationSec: 1500,
      startedAt: 1_700_000_000_000,
      round: 2,
      totalRounds: 4,
    });
  });
});
