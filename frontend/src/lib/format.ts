import type { Phase } from '@syncfocus/shared';

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.ceil(totalSeconds));
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export function formatMinutes(min: number): string {
  const seconds = Math.round(min * 60);
  min = Math.floor(seconds / 60);
  if (seconds < 60 && seconds > 0) return `${seconds}s`;
  if (min < 60) return seconds % 60 ? `${min}m ${seconds % 60}s` : `${min}m`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export const PHASE_LABEL: Record<Phase, string> = {
  focus: 'Focus',
  short: 'Short break',
  long: 'Long break',
  idle: 'Ready',
};

export const PHASE_TONE: Record<Phase, { text: string; ring: string; bg: string }> = {
  focus: { text: 'text-coral', ring: '#F85931', bg: 'bg-coral' },
  short: { text: 'text-mint', ring: '#A7DBD8', bg: 'bg-mint' },
  long: { text: 'text-cobalt', ring: '#2575FC', bg: 'bg-cobalt' },
  idle: { text: 'text-sand/60', ring: '#424752', bg: 'bg-slatelight' },
};

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
}

/** Deterministic pastel avatar colour from a seed string. */
export function avatarColor(seed: string): string {
  const palette = ['#F85931', '#A7DBD8', '#2575FC', '#E8D5B7', '#C084FC', '#34D399'];
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return palette[Math.abs(h) % palette.length]!;
}

export function relativeTime(ts: number, now = Date.now()): string {
  const diff = Math.max(0, now - ts);
  const s = Math.floor(diff / 1000);
  if (s < 60) return 'now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}
