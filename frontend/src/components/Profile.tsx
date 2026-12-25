import { useRef, useState } from 'react';
import { trpc } from '../trpc';
import type { StatsRange } from '@syncfocus/shared';
import { formatMinutes } from '../lib/format';
import { Avatar } from './Avatar';
import {
  AreaChart,
  BarChart,
  ChartCard,
  HourHistogram,
  Ring,
} from './charts';
import {
  ArrowLeftIcon,
  ChartIcon,
  CrownIcon,
  FlameIcon,
  FriendshipIcon,
  ImageIcon,
  TrophyIcon,
} from './icons';

const MAX_AVATAR_BYTES = 10_000_000;
const AVATAR_SIZE = 256;

interface Props {
  /** Whose profile to render; omit for the signed-in user. */
  userId?: string;
  /** Present when the profile was pushed on top of another view. */
  onBack?: () => void;
  /** Jump to the leaderboard (used from someone else's profile). */
  onLeaderboard?: () => void;
  notify: (m: string) => void;
}

const RANGES: { v: StatsRange; label: string }[] = [
  { v: 'week', label: 'Week' },
  { v: 'month', label: 'Month' },
  { v: 'all', label: 'All time' },
];

export function Profile({ userId, onBack, onLeaderboard, notify }: Props) {
  const [range, setRange] = useState<StatsRange>('all');
  const utils = trpc.useUtils();
  const fileInput = useRef<HTMLInputElement>(null);

  const profile = trpc.stats.profile.useQuery({ userId, range });
  const updateProfile = trpc.auth.updateProfile.useMutation({
    onSuccess: () => {
      void utils.auth.me.invalidate();
      void utils.stats.profile.invalidate();
      void utils.stats.leaderboard.invalidate();
      void utils.friends.list.invalidate();
    },
    onError: (err) => notify(err.message),
  });

  async function onAvatarFile(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      notify('That file is not an image.');
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      notify(`Image is too large (max ${(MAX_AVATAR_BYTES / 1_000_000).toFixed(0)} MB).`);
      return;
    }
    try {
      const image = await squareAvatarDataUrl(file);
      updateProfile.mutate({ image });
    } catch {
      notify('Could not read that image.');
    }
  }
  const request = trpc.friends.request.useMutation({
    onSuccess: () => {
      notify('Friend added — you can compare stats now');
      void utils.stats.profile.invalidate();
      void utils.friends.list.invalidate();
    },
  });

  const data = profile.data;

  if (profile.isLoading) {
    return (
      <div className="mx-auto w-full max-w-4xl">
        <div className="glass grid h-64 place-items-center rounded-3xl text-sm text-sand/40">Loading profile…</div>
      </div>
    );
  }

  if (profile.error || !data) {
    return (
      <div className="mx-auto w-full max-w-4xl">
        <div className="glass grid h-64 place-items-center rounded-3xl text-sm text-sand/50">
          {profile.error?.message ?? 'Profile unavailable'}
        </div>
      </div>
    );
  }

  const joined = new Date(data.joinedAt).toLocaleDateString(undefined, {
    month: 'short',
    year: 'numeric',
  });
  const weekDays = data.daily.filter((d) => d.minutes > 0).length;
  const avg = Math.round(data.daily.reduce((sum, d) => sum + d.minutes, 0) / 30);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5">
      {onBack && (
        <button onClick={onBack} className="btn-ghost !px-3 !py-1.5 text-sm">
          <ArrowLeftIcon size={16} />
          Back
        </button>
      )}

      {/* ── Identity ─────────────────────────────────────────────── */}
      <header className="glass overflow-hidden rounded-3xl shadow-xl">
        <div
          className="h-24"
          style={{
            background:
              'linear-gradient(120deg, color-mix(in oklab, var(--color-coral) 55%, transparent), color-mix(in oklab, var(--color-cobalt) 55%, transparent))',
          }}
        />
        <div className="flex flex-wrap items-end gap-4 px-5 pb-5">
          <div className="relative -mt-10 shrink-0">
            <Avatar name={data.name} image={data.image} size={80} className="rounded-2xl ring-4 ring-slatedark" />
            {data.isMe && (
              <>
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  disabled={updateProfile.isPending}
                  title="Change avatar"
                  aria-label="Change avatar"
                  className="absolute -bottom-2 -right-2 grid h-8 w-8 place-items-center rounded-full bg-coral text-white ring-2 ring-slatedark transition hover:brightness-110 disabled:opacity-50"
                >
                  <ImageIcon size={14} />
                </button>
                <input
                  ref={fileInput}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    void onAvatarFile(file);
                  }}
                />
              </>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-xl font-extrabold tracking-tight">{data.name}</h1>
              {data.isMe && (
                <span className="chip border-coral/40 text-coral">You</span>
              )}
              {!data.isMe && data.isFriend && (
                <span className="chip border-mint/40 text-mint">
                  <FriendshipIcon size={12} /> Friend
                </span>
              )}
            </div>
            <p className="mt-1 flex items-center gap-2 text-xs text-sand/45">
              <span>Member since {joined}</span>
              {data.isMe && data.image && (
                <button
                  type="button"
                  onClick={() => updateProfile.mutate({ image: null })}
                  disabled={updateProfile.isPending}
                  className="font-semibold transition hover:text-coral disabled:opacity-40"
                >
                  Remove avatar
                </button>
              )}
            </p>
          </div>

          {!data.isMe && !data.isFriend && (
            <button
              className="btn-primary w-auto"
              disabled={request.isPending}
              onClick={() => request.mutate({ friendId: data.userId, accept: true })}
            >
              <FriendshipIcon size={16} className="mr-2 inline" />
              {request.isPending ? 'Adding…' : 'Add friend'}
            </button>
          )}
        </div>
      </header>

      {/* ── Headline numbers ─────────────────────────────────────── */}
      <div className="glass rounded-3xl p-5 shadow-xl">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold tracking-tight">Focus statistics</h2>
          <div className="flex items-center gap-1 rounded-xl bg-slatebg/60 p-1">
            {RANGES.map((r) => (
              <button
                key={r.v}
                onClick={() => setRange(r.v)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  range === r.v ? 'bg-slatelight text-sand' : 'text-sand/50 hover:text-sand/80'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid items-center gap-6 sm:grid-cols-[auto_minmax(0,1fr)]">
          <div className="mx-auto">
            <Ring
              value={data.summary.todayMinutes}
              max={Math.max(120, data.summary.todayMinutes)}
              label={`${data.summary.todayMinutes}m`}
              sub="today"
            />
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Tile
              icon={<ChartIcon size={14} />}
              label="Focused"
              value={formatMinutes(data.summary.totalMinutes)}
            />
            <Tile icon={<TrophyIcon size={14} />} label="Sessions" value={String(data.summary.totalSessions)} />
            <Tile icon={<FlameIcon size={14} />} label="Streak" value={`${data.summary.streakDays}d`} />
            <Tile icon={<ChartIcon size={14} />} label="30-day avg" value={`${avg}m`} />
            <Tile icon={<CrownIcon size={14} />} label="Active days" value={`${weekDays}/30`} />
            <Tile
              icon={<CrownIcon size={14} />}
              label="Best day"
              value={data.bestDay ? formatMinutes(data.bestDay.minutes) : '—'}
            />
          </div>
        </div>
      </div>

      {/* ── Charts ───────────────────────────────────────────────── */}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="lg:col-span-2">
          <ChartCard title="Daily focus" hint="Minutes completed each of the last 30 days">
            <BarChart data={data.daily} tone="coral" />
          </ChartCard>
        </div>

        <ChartCard title="Weekly trend" hint="Total minutes per week, last 12 weeks">
          <AreaChart data={data.weekly} tone="cobalt" />
        </ChartCard>

        <ChartCard title="When they focus" hint="Minutes by hour of day (UTC)">
          <HourHistogram data={data.hourly} />
        </ChartCard>
      </div>

      {data.bestDay && (
        <p className="text-center text-xs text-sand/40">
          Personal best in the last month: {formatMinutes(data.bestDay.minutes)} on {data.bestDay.date}
        </p>
      )}

      {!data.isMe && onLeaderboard && (
        <div className="flex justify-center">
          <button className="btn-ghost text-sm" onClick={onLeaderboard}>
            <TrophyIcon size={16} />
            See them on the leaderboard
          </button>
        </div>
      )}
    </div>
  );
}

/** Center-crop an uploaded image to a square and encode a compact data URL. */
async function squareAvatarDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = AVATAR_SIZE;
    canvas.height = AVATAR_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    const side = Math.min(bitmap.width, bitmap.height);
    const sx = (bitmap.width - side) / 2;
    const sy = (bitmap.height - side) / 2;
    ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
    return canvas.toDataURL('image/webp', 0.85);
  } finally {
    bitmap.close();
  }
}

function Tile({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-2xl border border-sand/10 bg-slatebg/40 px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-sand/45">
        {icon}
        <span className="text-[10px] font-bold uppercase tracking-wide">{label}</span>
      </div>
      <p className="mt-1 text-lg font-extrabold tabular-nums">{value}</p>
    </div>
  );
}
