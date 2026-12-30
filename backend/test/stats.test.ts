import { describe, expect, test } from 'bun:test';
import { computeStreak, dailySeries, dayKey, hourlyHistogram, summarize, weeklySeries, type SessionRow } from '../src/stats';

const at = (iso: string, minutes = 25): SessionRow => ({
  minutes,
  endedAt: new Date(iso),
});

test('partial focus adds time across charts without sessions or streaks', () => {
  const now = new Date('2026-03-01T10:20:00Z');
  const rows = [15, 45].map((extraSeconds) => ({
    minutes: 2, extraSeconds, endedAt: now, completed: false,
  }));
  expect(summarize(rows, now)).toEqual({
    totalMinutes: 5, todayMinutes: 5, totalSessions: 0, todayPomos: 0, streakDays: 0,
  });
  for (const series of [dailySeries, weeklySeries]) {
    expect(series(rows, now, 1)[0]).toMatchObject({ minutes: 5, sessions: 0 });
  }
  expect(hourlyHistogram(rows)[10]).toBe(5);
  expect(summarize([...rows, { minutes: 25, endedAt: now }], now)).toEqual({
    totalMinutes: 30, todayMinutes: 30, totalSessions: 1, todayPomos: 1, streakDays: 1,
  });
});

describe('dayKey', () => {
  test('formats as UTC YYYY-MM-DD', () => {
    expect(dayKey(new Date('2025-01-02T23:59:59Z'))).toBe('2025-01-02');
  });
});

describe('computeStreak', () => {
  const now = new Date('2025-01-10T12:00:00Z');

  test('zero with no sessions', () => {
    expect(computeStreak([], now)).toBe(0);
  });

  test('counts consecutive days ending today', () => {
    const s = [
      at('2025-01-10T09:00:00Z'),
      at('2025-01-09T09:00:00Z'),
      at('2025-01-08T09:00:00Z'),
    ];
    expect(computeStreak(s, now)).toBe(3);
  });

  test('survives until today’s first session (streak ending yesterday)', () => {
    const s = [at('2025-01-09T09:00:00Z'), at('2025-01-08T09:00:00Z')];
    expect(computeStreak(s, now)).toBe(2);
  });

  test('breaks on a gap', () => {
    const s = [
      at('2025-01-10T09:00:00Z'),
      // missing 01-09
      at('2025-01-08T09:00:00Z'),
    ];
    expect(computeStreak(s, now)).toBe(1);
  });

  test('multiple sessions in one day count once', () => {
    const s = [at('2025-01-10T08:00:00Z'), at('2025-01-10T18:00:00Z')];
    expect(computeStreak(s, now)).toBe(1);
  });

  test('stale streak (last session 2 days ago) is 0', () => {
    expect(computeStreak([at('2025-01-08T09:00:00Z')], now)).toBe(0);
  });
});

describe('summarize', () => {
  const now = new Date('2025-01-10T12:00:00Z');
  const sessions = [
    at('2025-01-10T09:00:00Z', 25),
    at('2025-01-10T10:00:00Z', 25),
    at('2025-01-01T09:00:00Z', 50),
  ];

  test('all-range totals + today', () => {
    const s = summarize(sessions, now, 'all');
    expect(s.totalMinutes).toBe(100);
    expect(s.totalSessions).toBe(3);
    expect(s.todayMinutes).toBe(50);
    expect(s.todayPomos).toBe(2);
  });

  test('week range excludes the old session but keeps today', () => {
    const s = summarize(sessions, now, 'week');
    expect(s.totalMinutes).toBe(50);
    expect(s.totalSessions).toBe(2);
    // today is still computed from the full set
    expect(s.todayPomos).toBe(2);
    expect(s.streakDays).toBe(1);
  });

  test('empty input is all zeros', () => {
    const s = summarize([], now, 'month');
    expect(s).toEqual({
      totalMinutes: 0,
      totalSessions: 0,
      todayMinutes: 0,
      todayPomos: 0,
      streakDays: 0,
    });
  });
});
