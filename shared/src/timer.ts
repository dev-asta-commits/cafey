/**
 * Timer state math — pure functions, fully unit-testable (PLAN.md §9).
 *
 * The server owns the clock: it stores `{ phase, durationSec, startedAt }` and
 * clients derive the remaining time from `Date.now()`. Nothing here ticks.
 */
import type { Phase, RoomClock } from './types';
import { DEFAULT_DURATIONS } from './types';

export const PHASE_DURATIONS: Record<Exclude<Phase, 'idle'>, number> = DEFAULT_DURATIONS;

/** Seconds remaining in the current phase, clamped to [0, durationSec]. */
export function computeRemaining(clock: RoomClock, nowMs: number): number {
  if (clock.phase === 'idle' || clock.startedAt == null) return clock.durationSec;
  const elapsed = Math.floor((nowMs - clock.startedAt) / 1000);
  return Math.max(0, Math.min(clock.durationSec, clock.durationSec - elapsed));
}

/** Fraction elapsed in [0,1] — drives the SVG ring dash-offset. */
export function elapsedFraction(clock: RoomClock, nowMs: number): number {
  if (clock.phase === 'idle' || clock.startedAt == null) return 0;
  const elapsed = (nowMs - clock.startedAt) / 1000;
  return Math.max(0, Math.min(1, elapsed / clock.durationSec));
}

/**
 * Given the current phase + round, what comes next (standard Pomodoro cycle):
 * after a focus block → short break (or long break every `totalRounds`), after
 * a break → focus with the round advanced.
 */
export function nextPhase(
  clock: Pick<RoomClock, 'phase' | 'round' | 'totalRounds'>,
): { phase: Exclude<Phase, 'idle'>; round: number } {
  const { phase, round, totalRounds } = clock;
  if (phase === 'focus') {
    const isLong = round % totalRounds === 0;
    return { phase: isLong ? 'long' : 'short', round };
  }
  // coming out of any break → next focus round
  const nextRound = phase === 'idle' ? round : round + 1;
  return { phase: 'focus', round: nextRound };
}

/** Build the broadcast clock payload from a room row. */
export function toClock(row: {
  id: string;
  phase: Phase;
  durationSec: number;
  startedAt: Date | null;
  round: number;
  totalRounds: number;
}): RoomClock {
  return {
    roomId: row.id,
    phase: row.phase,
    durationSec: row.durationSec,
    startedAt: row.startedAt ? row.startedAt.getTime() : null,
    round: row.round,
    totalRounds: row.totalRounds,
  };
}
