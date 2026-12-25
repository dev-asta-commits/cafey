/**
 * Stats aggregation — pure functions over focus-session rows (PLAN.md §9).
 * Streak is derived on read; there is no stored counter to drift.
 */
import type { StatsSummary, StatsRange, DailyPoint } from '@syncfocus/shared';

export interface SessionRow {
  minutes: number;
  endedAt: Date;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** YYYY-MM-DD key in UTC (server-authoritative day boundary for MVP). */
export function dayKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function rangeStart(range: StatsRange, now: Date): Date | null {
  if (range === 'all') return null;
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  if (range === 'week') {
    const dow = start.getUTCDay(); // 0=Sun
    const sinceMonday = (dow + 6) % 7;
    start.setUTCDate(start.getUTCDate() - sinceMonday);
  } else if (range === 'month') {
    start.setUTCDate(start.getUTCDate() - 29); // rolling 30 days
  }
  return start;
}

/**
 * Consecutive-day streak ending today (or yesterday, so a streak survives
 * until the current day's first session is logged).
 */
export function computeStreak(sessions: SessionRow[], now: Date): number {
  if (sessions.length === 0) return 0;
  const days = new Set(sessions.map((s) => dayKey(s.endedAt)));
  const cursor = new Date(now);
  cursor.setUTCHours(0, 0, 0, 0);
  if (!days.has(dayKey(cursor))) {
    cursor.setTime(cursor.getTime() - DAY_MS);
    if (!days.has(dayKey(cursor))) return 0;
  }
  let streak = 0;
  while (days.has(dayKey(cursor))) {
    streak++;
    cursor.setTime(cursor.getTime() - DAY_MS);
  }
  return streak;
}

/** Aggregate totals for a range; today's pomos come from all sessions. */
export function summarize(
  sessions: SessionRow[],
  now: Date,
  range: StatsRange = 'all',
): StatsSummary {
  const today = dayKey(now);
  const start = rangeStart(range, now);

  let totalMinutes = 0;
  let totalSessions = 0;
  let todayMinutes = 0;
  let todayPomos = 0;

  for (const s of sessions) {
    const key = dayKey(s.endedAt);
    if (key === today) {
      todayMinutes += s.minutes;
      todayPomos += 1;
    }
    if (!start || s.endedAt.getTime() >= start.getTime()) {
      totalMinutes += s.minutes;
      totalSessions += 1;
    }
  }

  return {
    totalMinutes,
    totalSessions,
    todayMinutes,
    todayPomos,
    streakDays: computeStreak(sessions, now),
  };
}

// ── Chart series (PLAN.md §9 extension) ───────────────────────────────────

function bucketize(sessions: SessionRow[], keyOf: (d: Date) => string): Map<string, DailyPoint> {
  const map = new Map<string, DailyPoint>();
  for (const s of sessions) {
    const key = keyOf(s.endedAt);
    const row = map.get(key) ?? { date: key, minutes: 0, sessions: 0 };
    row.minutes += s.minutes;
    row.sessions += 1;
    map.set(key, row);
  }
  return map;
}

/**
 * Zero-filled daily buckets for the last `days` days (oldest → newest), so a
 * chart can plot gaps instead of skipping them.
 */
export function dailySeries(sessions: SessionRow[], now: Date, days = 30): DailyPoint[] {
  const map = bucketize(sessions, dayKey);
  const cursor = new Date(now);
  cursor.setUTCHours(0, 0, 0, 0);
  cursor.setUTCDate(cursor.getUTCDate() - (days - 1));

  const out: DailyPoint[] = [];
  for (let i = 0; i < days; i++) {
    const key = dayKey(cursor);
    out.push(map.get(key) ?? { date: key, minutes: 0, sessions: 0 });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return out;
}

/** Monday of the week containing `d` (UTC). */
export function weekStart(d: Date): Date {
  const s = new Date(d);
  s.setUTCHours(0, 0, 0, 0);
  const sinceMonday = (s.getUTCDay() + 6) % 7;
  s.setUTCDate(s.getUTCDate() - sinceMonday);
  return s;
}

/** Zero-filled weekly buckets for the last `weeks` weeks (oldest → newest). */
export function weeklySeries(sessions: SessionRow[], now: Date, weeks = 12): DailyPoint[] {
  const map = bucketize(sessions, (d) => dayKey(weekStart(d)));
  const cursor = weekStart(now);
  cursor.setUTCDate(cursor.getUTCDate() - (weeks - 1) * 7);

  const out: DailyPoint[] = [];
  for (let i = 0; i < weeks; i++) {
    const key = dayKey(cursor);
    out.push(map.get(key) ?? { date: key, minutes: 0, sessions: 0 });
    cursor.setUTCDate(cursor.getUTCDate() + 7);
  }
  return out;
}

/** Minutes focused per hour-of-day (24 buckets, UTC). */
export function hourlyHistogram(sessions: SessionRow[]): number[] {
  const out = new Array(24).fill(0) as number[];
  for (const s of sessions) {
    const h = s.endedAt.getUTCHours();
    out[h] = (out[h] ?? 0) + s.minutes;
  }
  return out;
}
