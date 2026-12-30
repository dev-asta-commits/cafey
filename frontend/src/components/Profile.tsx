import { useRef, useState } from 'react';
import { trpc } from '../trpc';
import type { StatsRange } from '@syncfocus/shared';
import { formatMinutes } from '../lib/format';
import { Avatar } from './Avatar';
import { FriendActions } from './FriendActions';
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
  const data = profile.data;
  const relationship = trpc.friends.status.useQuery(
    { friendId: data?.userId ?? '' },
    { enabled: !!data && !data.isMe, refetchInterval: 15_000 },
  );
  const status = relationship.data ?? (data?.isFriend ? 'accepted' : undefined);
  const friends = trpc.friends.list.useQuery(undefined, {
    enabled: status === 'accepted',
    refetchInterval: 15_000,
  });
  const online = friends.data?.find((friend) => friend.userId === data?.userId)?.online;

  if (profile.isLoading) {
    return (
      <div className="mx-auto w-full max-w-4xl lg:max-w-5xl xl:max-w-6xl">
        <div className="glass grid h-48 place-items-center rounded-2xl text-xs text-sand/40 lg:h-56">Loading profile…</div>
      </div>
    );
  }

  if (profile.error || !data) {
    return (
      <div className="mx-auto w-full max-w-4xl lg:max-w-5xl xl:max-w-6xl">
        <div className="glass grid h-48 place-items-center rounded-2xl text-xs text-sand/50 lg:h-56">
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
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-2.5 lg:h-full lg:min-h-0 lg:max-w-5xl lg:gap-3 lg:overflow-hidden xl:max-w-6xl">
      {onBack && (
        <button onClick={onBack} className="btn-ghost w-fit !px-2.5 !py-1 text-xs">
          <ArrowLeftIcon size={14} />
          Back
        </button>
      )}

      {/* ── Identity ─────────────────────────────────────────────── */}
      <header className="glass shrink-0 overflow-hidden rounded-2xl shadow-xl">
        <div className="h-8 bg-coral/25" />
        <div className="flex flex-wrap items-end gap-3 px-3 pb-3">
          <div className="relative -mt-5 shrink-0">
            <Avatar name={data.name} image={data.image} size={52} className="rounded-2xl ring-2 ring-slatedark" />
            {data.isMe && (
              <>
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  disabled={updateProfile.isPending}
                  title="Change avatar"
                  aria-label="Change avatar"
                  className="absolute -bottom-1.5 -right-1.5 grid h-6 w-6 place-items-center rounded-full bg-coral text-on-accent ring-2 ring-slatedark transition hover:brightness-110 disabled:opacity-50"
                >
                  <ImageIcon size={12} />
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
              <h1 className="truncate text-lg font-extrabold tracking-tight">{data.name}</h1>
              {data.isMe && (
                <span className="chip border-coral/40 text-coral">You</span>
              )}
              {!data.isMe && status === 'accepted' && (
                <span className="chip border-mint/40 text-mint">
                  <FriendshipIcon size={12} /> Friend
                </span>
              )}
              {status === 'accepted' && online !== undefined && (
                <span className={`text-xs ${online ? 'text-mint' : 'text-sand/60'}`}>
                  {online ? 'Online' : 'Offline'}
                </span>
              )}
            </div>
            <p className="mt-0.5 flex items-center gap-2 text-[0.6875rem] text-sand/45">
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

          {!data.isMe && status && status !== 'accepted' && status !== 'blocked' && (
            <div className="flex flex-wrap items-center gap-2">
              {status !== 'none' && (
                <span className="text-xs text-sand/60">{status === 'incoming' ? 'Friend request' : 'Request sent'}</span>
              )}
              <FriendActions userId={data.userId} status={status} notify={notify} />
            </div>
          )}
        </div>
      </header>

      {/* ── Headline numbers ─────────────────────────────────────── */}
      <div className="glass shrink-0 rounded-2xl p-3 shadow-xl">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-bold tracking-tight">Focus statistics</h2>
          <div className="flex items-center gap-0.5 rounded-xl bg-slatebg/60 p-0.5">
            {RANGES.map((r) => (
              <button
                key={r.v}
                onClick={() => setRange(r.v)}
                className={`rounded-lg px-2.5 py-1 text-[0.6875rem] font-semibold transition ${
                  range === r.v ? 'bg-slatelight text-sand' : 'text-sand/50 hover:text-sand/80'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid items-center gap-3 sm:grid-cols-[auto_minmax(0,1fr)]">
          <div className="mx-auto">
            <Ring
              value={data.summary.todayMinutes}
              max={Math.max(120, data.summary.todayMinutes)}
              label={formatMinutes(data.summary.todayMinutes)}
              sub="today"
              size={76}
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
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
      <div className="grid shrink-0 gap-2.5 lg:grid-cols-2">
        <div className="lg:col-span-2">
          <ChartCard title="Daily focus" hint="Minutes completed each of the last 30 days">
            <BarChart data={data.daily} tone="coral" height={90} />
          </ChartCard>
        </div>

        <ChartCard title="Weekly trend" hint="Total minutes per week, last 12 weeks">
          <AreaChart data={data.weekly} tone="cobalt" height={90} />
        </ChartCard>

        <ChartCard title="When they focus" hint="Minutes by hour of day (UTC)">
          <HourHistogram data={data.hourly} height={80} />
        </ChartCard>
      </div>

      {data.bestDay && (
        <p className="shrink-0 text-center text-[0.625rem] text-sand/40">
          Personal best in the last month: {formatMinutes(data.bestDay.minutes)} on {data.bestDay.date}
        </p>
      )}

      {!data.isMe && onLeaderboard && (
        <div className="flex shrink-0 justify-center">
          <button className="btn-ghost !py-1 text-xs" onClick={onLeaderboard}>
            <TrophyIcon size={14} />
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
    <div className="rounded-xl border border-sand/10 bg-slatebg/40 px-2.5 py-1.5">
      <div className="flex items-center gap-1 text-sand/45">
        {icon}
        <span className="text-[0.5625rem] font-bold uppercase tracking-wide">{label}</span>
      </div>
      <p className="mt-0.5 text-sm font-extrabold tabular-nums">{value}</p>
    </div>
  );
}
