import { useState } from 'react';
import { trpc } from '../trpc';
import type { LeaderboardScope, StatsRange } from '@syncfocus/shared';
import { formatMinutes } from '../lib/format';
import { Avatar } from './Avatar';

const MEDAL = ['🥇', '🥈', '🥉'];

export function Leaderboard({
  myName,
  onOpenProfile,
}: {
  myName: string;
  onOpenProfile: (userId?: string) => void;
}) {
  const [scope, setScope] = useState<LeaderboardScope>('friends');
  const [range, setRange] = useState<StatsRange>('week');

  const board = trpc.stats.leaderboard.useQuery({ scope, range });
  const max = Math.max(1, ...(board.data?.map((r) => r.totalMinutes) ?? [1]));

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col lg:h-full lg:min-h-0 lg:max-w-4xl lg:overflow-hidden xl:max-w-5xl">
      <div className="mb-3 flex shrink-0 flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight">Leaderboard</h1>
          <p className="mt-0.5 text-xs text-sand/50">
            Who's putting in the deep work — you're <span className="font-semibold text-sand/80">{myName}</span>.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Segmented
            options={[
              { v: 'friends', label: 'Friends' },
              { v: 'global', label: 'Everyone' },
            ]}
            value={scope}
            onChange={(v) => setScope(v as LeaderboardScope)}
          />
          <Segmented
            options={[
              { v: 'week', label: 'Week' },
              { v: 'month', label: 'Month' },
              { v: 'all', label: 'All time' },
            ]}
            value={range}
            onChange={(v) => setRange(v as StatsRange)}
          />
        </div>
      </div>

      <div className="glass flex flex-col rounded-2xl shadow-xl lg:min-h-0 lg:flex-1 lg:overflow-hidden">
        {board.isLoading && <div className="p-6 text-center text-xs text-sand/40">Loading…</div>}
        {board.data?.length === 0 && (
          <div className="p-6 text-center text-xs text-sand/45">
            No focus sessions yet. Start a timer to appear here.
          </div>
        )}

        <ul className="thin-scroll divide-y divide-sand/8 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          {board.data?.map((row) => (
            <li
              key={row.userId}
              className={`flex items-center gap-3 px-3 py-2 transition lg:px-4 lg:py-2.5 ${
                row.isMe ? 'bg-coral/8' : 'hover:bg-slatelight/30'
              }`}
            >
              <button
                onClick={() => onOpenProfile(row.isMe ? undefined : row.userId)}
                title={`View ${row.name}'s profile`}
                className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
              >
                <span className="w-6 text-center text-xs font-bold text-sand/60">
                  {row.rank <= 3 ? MEDAL[row.rank - 1] : row.rank}
                </span>
                <Avatar name={row.name} image={row.image} size={30} className="rounded-full" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-xs font-bold">
                      {row.name}
                      {row.isMe && <span className="ml-1.5 text-[0.625rem] font-semibold text-coral">YOU</span>}
                    </p>
                  </div>
                  <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-sand/10">
                    <div
                      className="h-full rounded-full bg-coral transition-all"
                      style={{ width: `${Math.max(3, (row.totalMinutes / max) * 100)}%` }}
                    />
                  </div>
                </div>
              </button>
              <button
                onClick={() => onOpenProfile(row.isMe ? undefined : row.userId)}
                className="shrink-0 text-right"
              >
                <p className="text-xs font-extrabold tabular-nums">{formatMinutes(row.totalMinutes)}</p>
                <p className="text-[0.625rem] text-sand/40">
                  {row.totalSessions} session{row.totalSessions === 1 ? '' : 's'}
                </p>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Segmented({
  options,
  value,
  onChange,
}: {
  options: { v: string; label: string }[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex items-center gap-0.5 rounded-xl bg-slatebg/60 p-0.5">
      {options.map((o) => (
        <button
          key={o.v}
          onClick={() => onChange(o.v)}
          className={`rounded-lg px-2.5 py-1 text-[0.6875rem] font-semibold transition ${
            value === o.v ? 'bg-slatelight text-sand' : 'text-sand/50 hover:text-sand/80'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
