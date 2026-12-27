import { useState } from 'react';
import { trpc } from '../trpc';
import { Avatar } from './Avatar';
import type { RoomMeta } from '../hooks/useRoom';

const STATE_DOT: Record<string, string> = {
  focus: 'bg-coral',
  break: 'bg-mint',
  idle: 'bg-sand/40',
};

export function FriendsPanel({
  onJoinRoom,
  onOpenProfile,
  notify,
}: {
  onJoinRoom: (room: RoomMeta) => void;
  onOpenProfile: (userId?: string) => void;
  notify: (m: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const friends = trpc.friends.list.useQuery(undefined, { refetchInterval: 15_000 });
  const utils = trpc.useUtils();
  const joinM = trpc.room.join.useMutation();

  async function joinFriend(code: string, name: string, roomName: string) {
    const res = await joinM.mutateAsync({ code });
    if (!res) return notify(`Could not join ${name}'s room`);
    onJoinRoom({ roomId: res.roomId, code: res.code, name: res.name, focusMin: 25 });
    notify(`Joined ${roomName}`);
    void utils.friends.list.invalidate();
  }

  return (
    <div className="flex h-full flex-col">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-xs font-bold uppercase tracking-wide text-sand/50">Friends</h3>
        <button
          onClick={() => setAdding((a) => !a)}
          className="rounded-lg px-2 py-0.5 text-[0.6875rem] font-semibold text-cobalt transition hover:bg-cobalt/10"
        >
          {adding ? 'Close' : '+ Add'}
        </button>
      </div>

      {adding && <AddFriend onDone={() => setAdding(false)} notify={notify} />}

      <div className="thin-scroll -mr-2 flex-1 space-y-1.5 overflow-y-auto pr-2">
        {friends.isLoading && <Skeleton rows={3} />}
        {friends.data?.length === 0 && !adding && (
          <p className="rounded-xl border border-dashed border-sand/12 p-4 text-center text-xs text-sand/45">
            No friends yet. Add someone by name or email to focus together.
          </p>
        )}
        {friends.data?.map((f) => (
          <div key={f.userId} className="flex items-center gap-2 rounded-lg px-1.5 py-1.5 transition hover:bg-slatelight/40">
            <button
              onClick={() => onOpenProfile(f.userId)}
              title={`View ${f.name}'s profile`}
              className="relative shrink-0"
            >
              <Avatar name={f.name} image={f.image} size={28} className="rounded-full" />
              <span className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-slatedark ${STATE_DOT[f.state] ?? 'bg-sand/40'}`} />
            </button>
            <button
              onClick={() => onOpenProfile(f.userId)}
              className="min-w-0 flex-1 text-left"
            >
              <p className="truncate text-xs font-semibold">{f.name}</p>
              <p className="truncate text-[0.625rem] text-sand/45">
                {f.roomName ? `${f.state === 'focus' ? 'Focusing in' : 'In'} ${f.roomName}` : 'Idle'}
              </p>
            </button>
            {f.roomCode && f.roomCode !== undefined && f.roomName && (
              <button
                onClick={() => joinFriend(f.roomCode!, f.name, f.roomName!)}
                disabled={joinM.isPending}
                className="shrink-0 rounded-lg border border-cobalt/40 px-2 py-0.5 text-[0.6875rem] font-bold text-cobalt transition hover:bg-cobalt/15"
              >
                Join
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function AddFriend({ onDone, notify }: { onDone: () => void; notify: (m: string) => void }) {
  const [query, setQuery] = useState('');
  const utils = trpc.useUtils();
  const search = trpc.friends.search.useQuery({ query }, { enabled: query.trim().length > 0 });
  const requestM = trpc.friends.request.useMutation();

  async function add(friendId: string, name: string) {
    await requestM.mutateAsync({ friendId, accept: true });
    notify(`Added ${name} as a friend`);
    void utils.friends.list.invalidate();
    void utils.friends.search.invalidate();
    onDone();
  }

  return (
    <div className="mb-2 rounded-xl border border-sand/12 bg-slatebg/40 p-2">
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search by name or email…"
        className="w-full rounded-lg border border-sand/12 bg-slatebg/60 px-2.5 py-1.5 text-xs outline-none focus:border-cobalt/50"
      />
      {search.data && search.data.length > 0 && (
        <div className="mt-2 space-y-1">
          {search.data.map((p) => (
            <button
              key={p.id}
              onClick={() => add(p.id, p.name)}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition hover:bg-slatelight/50"
            >
              <Avatar name={p.name} image={p.image} size={24} className="rounded-full" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-medium">{p.name}</span>
                <span className="block truncate text-[0.625rem] text-sand/40">{p.email}</span>
              </span>
              <span className="text-xs font-bold text-cobalt">Add</span>
            </button>
          ))}
        </div>
      )}
      {query.trim() && search.data?.length === 0 && (
        <p className="mt-2 px-1 text-xs text-sand/40">No people found.</p>
      )}
    </div>
  );
}

function Skeleton({ rows }: { rows: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-10 animate-pulse rounded-xl bg-slatelight/30" />
      ))}
    </div>
  );
}
