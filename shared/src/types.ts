/** Shared domain types used by both tRPC routers and the React client. */

export type Phase = 'focus' | 'short' | 'long' | 'idle';
export type PresenceState = 'focus' | 'break' | 'idle';
export type MessageKind = 'chat' | 'reaction' | 'system';
export type FriendshipStatus = 'pending' | 'accepted' | 'blocked';
export type StatsRange = 'week' | 'month' | 'all';
export type LeaderboardScope = 'friends' | 'global';

/** Default Pomodoro durations in seconds. */
export const DEFAULT_DURATIONS = {
  focus: 25 * 60,
  short: 5 * 60,
  long: 15 * 60,
} as const;

/** Authoritative room clock payload (PLAN.md §4). */
export interface RoomClock {
  roomId: string;
  phase: Phase;
  durationSec: number;
  /** Server epoch ms when the phase started; null while idle. */
  startedAt: number | null;
  round: number;
  totalRounds: number;
}

export interface TimerRequest {
  id: string;
  action: 'start' | 'advance';
  phase: Exclude<Phase, 'idle'>;
  durationSec: number;
  round: number;
}

export interface PresenceMember {
  userId: string;
  name: string;
  image?: string | null;
  state: PresenceState;
  timerRequest?: TimerRequest | null;
}

export interface ChatEvent {
  /** Live notification attached to the creator's decision in room chat. */
  timerDecision?: { memberId: string; approved: boolean };
  id: string;
  roomId: string;
  userId: string | null;
  name: string | null;
  image?: string | null;
  body: string;
  kind: MessageKind;
  createdAt: number;
}

export interface StatsSummary {
  totalMinutes: number;
  totalSessions: number;
  todayMinutes: number;
  todayPomos: number;
  streakDays: number;
}

export interface LeaderboardRow extends StatsSummary {
  userId: string;
  name: string;
  image?: string | null;
}

// ── Charts / profile ──────────────────────────────────────────────────────

/** One bucket of a time series. `date` is a UTC day (or week-start) key. */
export interface DailyPoint {
  date: string;
  minutes: number;
  sessions: number;
}

/** Everything a profile page renders — own profile or someone else's. */
export interface ProfileData {
  userId: string;
  name: string;
  image?: string | null;
  /** Account creation, epoch ms. */
  joinedAt: number;
  summary: StatsSummary;
  /** Last 30 days, oldest → newest. */
  daily: DailyPoint[];
  /** Last 12 weeks, oldest → newest; `date` is the week's Monday. */
  weekly: DailyPoint[];
  /** Minutes per hour of day, index 0..23. */
  hourly: number[];
  /** Highest-minute day in the last 30, or null when there is no history. */
  bestDay: DailyPoint | null;
  isMe: boolean;
  isFriend: boolean;
}

// ── Preferences (theme / background / zen mode) ───────────────────────────

export type ThemeId =
  | 'midnight'
  | 'ember'
  | 'ocean'
  | 'forest'
  | 'rose'
  | 'nebula'
  | 'carbon'
  | 'daylight'
  | 'custom';

/** The five colours a user picks when building their own theme. */
export interface CustomTheme {
  bg: string;
  panel: string;
  text: string;
  accent: string;
  accent2: string;
}

/** A palette saved to a user's library (theme + metadata). */
export interface SavedPalette {
  id: string;
  name: string;
  theme: CustomTheme;
  /** Public share code, or null when the palette is private. */
  shareCode: string | null;
  createdAt: number;
  updatedAt: number;
}

/** A palette fetched by share code — shown as a preview before importing. */
export interface SharedPalette {
  name: string;
  theme: CustomTheme;
  author: string;
  shareCode: string;
}

export interface UserPrefs {
  theme: ThemeId;
  customTheme: CustomTheme | null;
  /** `preset:<id>`, `url:<href>` or `data:<base64>`; null = theme default. */
  background: string | null;
  /** Zen mode: only the timer, docked bottom-right. */
  zen: boolean;
}
