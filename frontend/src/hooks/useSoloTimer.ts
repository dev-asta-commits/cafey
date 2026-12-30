import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_DURATIONS,
  nextPhase,
  type Phase,
} from '@syncfocus/shared';
import { useNow } from './useNow';

export interface Durations {
  focus: number;
  short: number;
  long: number;
}

interface SoloConfig {
  durations?: Durations;
  totalRounds?: number;
  onFocusEnd?: (seconds: number, completed: boolean) => void;
  /** Fired on every phase transition to completion (for chimes). */
  onPhaseEnd?: (phase: Phase) => void;
}

export interface SoloTimer {
  phase: Phase;
  running: boolean;
  durationSec: number;
  remaining: number;
  /** 0 → just started, 1 → finished. */
  progress: number;
  round: number;
  totalRounds: number;
  start: () => void;
  pause: () => void;
  reset: () => void;
  skip: () => void;
  setDurations: (d: Partial<Durations>) => void;
  choosePhase: (p: Phase) => void;
  durations: Durations;
}

/**
 * When a paused block resumes, `startedAt` must be back-dated by however much of
 * the phase has already elapsed. Setting it to `Date.now()` instead would make
 * `remaining = durationSec - (now - startedAt) / 1000` restart from the full
 * duration — i.e. pausing would silently reset the phase.
 */
export function resumeStartedAt(durationSec: number, remaining: number, now: number): number {
  const elapsed = Math.max(0, Math.min(durationSec, durationSec - remaining));
  return now - elapsed * 1000;
}

/** Read the clock at the click, even if the last render was throttled. */
export function elapsedSeconds(durationSec: number, startedAt: number | null, pausedRemaining: number, now: number) {
  const ms = startedAt === null ? Math.round((durationSec - pausedRemaining) * 1000) : now - startedAt;
  return Math.max(0, Math.min(durationSec, Math.floor(ms / 1000)));
}

/**
 * Client-side Pomodoro used for solo focus (no room). The cycle logic mirrors
 * the server's `nextPhase` so solo and group modes feel identical.
 */
export function useSoloTimer(config: SoloConfig = {}): SoloTimer {
  const [durations, setDurationState] = useState<Durations>(() => ({
    focus: DEFAULT_DURATIONS.focus,
    short: DEFAULT_DURATIONS.short,
    long: DEFAULT_DURATIONS.long,
    ...config.durations,
  }));
  const totalRounds = config.totalRounds ?? 4;

  const [phase, setPhase] = useState<Phase>('focus');
  const [round, setRound] = useState(1);
  const [durationSec, setDurationSec] = useState(durations.focus);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [pausedRemaining, setPausedRemaining] = useState<number>(durations.focus);

  const now = useNow(250);
  const running = startedAt !== null;

  const remaining = useMemo(() => {
    if (startedAt === null) return Math.max(0, pausedRemaining);
    return Math.max(0, durationSec - Math.max(0, now - startedAt) / 1000);
  }, [startedAt, pausedRemaining, durationSec, now]);

  const progress = durationSec > 0 ? Math.min(1, Math.max(0, 1 - remaining / durationSec)) : 0;

  // Keep the config callback fresh without re-arming effects.
  const cbRef = useRef(config);
  cbRef.current = config;

  // Latest values for the imperative start/pause callbacks, so they stay stable
  // (identity-wise) and never read a stale `remaining`.
  const startedAtRef = useRef<number | null>(null);
  startedAtRef.current = startedAt;
  const remainingRef = useRef(0);
  remainingRef.current = remaining;

  const advance = useCallback(
    (completedPhase: Phase, currentRound: number) => {
      const next = nextPhase({ phase: completedPhase, round: currentRound, totalRounds });
      const dur =
        next.phase === 'focus'
          ? durations.focus
          : next.phase === 'short'
            ? durations.short
            : durations.long;
      setPhase(next.phase);
      setRound(next.round);
      setDurationSec(dur);
      setPausedRemaining(dur);
      setStartedAt(null);
      return { next, dur };
    },
    [durations, totalRounds],
  );

  const finish = useCallback((seconds: number) => {
    const completed = seconds === durationSec;
    if (completed) cbRef.current.onPhaseEnd?.(phase);
    if (phase === 'focus' && seconds > 0) cbRef.current.onFocusEnd?.(seconds, completed);
    advance(phase, round);
  }, [advance, phase, round, durationSec]);

  useEffect(() => {
    if (startedAt === null || remaining > 0) return;
    finish(durationSec);
  }, [remaining, startedAt, durationSec, finish]);

  const start = useCallback(() => {
    setStartedAt((prev) =>
      prev === null ? resumeStartedAt(durationSec, remainingRef.current, Date.now()) : prev,
    );
  }, [durationSec]);

  const pause = useCallback(() => {
    const started = startedAtRef.current;
    if (started === null) return;
    const left = durationSec - Math.max(0, Date.now() - started) / 1000;
    if (left <= 0) return finish(durationSec);
    setPausedRemaining(left);
    setStartedAt(null);
  }, [durationSec, finish]);

  const reset = useCallback(() => {
    setStartedAt(null);
    setPausedRemaining(durationSec);
  }, [durationSec]);

  const skip = useCallback(() => {
    finish(elapsedSeconds(durationSec, startedAt, pausedRemaining, Date.now()));
  }, [durationSec, startedAt, pausedRemaining, finish]);

  const setDurations = useCallback(
    (d: Partial<Durations>) => {
      setDurationState((prev) => {
        const merged = { ...prev, ...d };
        if (startedAt === null) {
          setDurationSec(
            phase === 'focus' ? merged.focus : phase === 'short' ? merged.short : merged.long,
          );
          setPausedRemaining(
            phase === 'focus' ? merged.focus : phase === 'short' ? merged.short : merged.long,
          );
        }
        return merged;
      });
    },
    [phase, startedAt],
  );

  /** Jump straight to a phase (used by the solo phase picker). */
  const choosePhase = useCallback(
    (p: Phase) => {
      if (p === phase) return;
      const dur = p === 'focus' ? durations.focus : p === 'short' ? durations.short : durations.long;
      setPhase(p);
      setDurationSec(dur);
      setStartedAt(null);
      setPausedRemaining(dur);
    },
    [durations, phase],
  );

  return {
    phase,
    running,
    durationSec,
    remaining,
    progress,
    round,
    totalRounds,
    start,
    pause,
    reset,
    skip,
    setDurations,
    choosePhase,
    durations,
  };
}
