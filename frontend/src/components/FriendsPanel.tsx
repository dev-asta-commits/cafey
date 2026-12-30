import { useState } from 'react';
import { trpc } from '../trpc';
import { Avatar } from './Avatar';
import { FriendActions } from './FriendActions';
import type { RoomMeta } from '../hooks/useRoom';

export function FriendsPanel({
  requests = [],
  requestError,
  onJoinRoom,
  onOpenProfile,
  notify,
}: {
  requests?: { userId: string; name: string; image: string | null; direction: 'incoming' | 'outgoing' }[];
  requestError: boolean;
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
    onJoinRoom(res);
    notify(`Joined ${roomName}`);
    void utils.friends.list.invalidate();
  }

  return (
    <div className="flex flex-col lg:h-full">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-xs font-bold uppercase tracking-wide text-sand/50">Friends</h3>
        <button
          onClick={() => setAdding((a) => !a)}
          className="rounded-lg px-2 py-0.5 text-[0.6875rem] font-semibold text-cobalt transition hover:bg-cobalt/10"
        >
          {adding ? 'Close' : '+ Add'}
        </button>
      </div>

      <div className="thin-scroll -mr-2 space-y-1.5 pr-2 lg:flex-1 lg:overflow-y-auto">
        {adding && <AddFriend onDone={() => setAdding(false)} notify={notify} />}
        {requestError && <p className="text-xs text-coral">Couldn’t load friend requests.</p>}
        {(['incoming', 'outgoing'] as const).map((direction) => {
          const rows = requests.filter((r) => r.direction === direction);
          if (!rows.length) return null;
          return (
            <section key={direction} className="border-b border-sand/10 pb-2">
              <h4 className="mb-1 text-xs font-semibold text-sand/70">
                {direction === 'incoming' ? 'Friend requests' : 'Sent requests'} ({rows.length})
              </h4>
              {rows.map((r) => (
                <div key={r.userId} className="flex items-center gap-2 py-1">
                  <button onClick={() => onOpenProfile(r.userId)} className="flex min-w-0 flex-1 items-center gap-2">
                    <Avatar name={r.name} image={r.image} size={24} className="rounded-full" />
                    <span className="truncate text-xs font-semibold">{r.name}</span>
                  </button>
                  <FriendActions userId={r.userId} status={direction} notify={notify} />
                </div>
              ))}
            </section>
          );
        })}
        {friends.isLoading && <Skeleton rows={3} />}
        {friends.isError && <p className="text-xs text-coral">Couldn’t load friends.</p>}
        {friends.data?.length === 0 && !adding && !requests.length && (
          <p className="rounded-xl border border-dashed border-sand/12 p-4 text-center text-xs text-sand/45">
            Search by name or email to send a friend request.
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
              <span className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-slatedark ${f.online ? 'bg-mint' : 'bg-sand/40'}`} />
            </button>
            <button
              onClick={() => onOpenProfile(f.userId)}
              className="min-w-0 flex-1 text-left"
            >
              <p className="truncate text-xs font-semibold">{f.name}</p>
              <p className="truncate text-[0.625rem] text-sand/45">
                <span className={f.online ? 'text-mint' : 'text-sand/60'}>{f.online ? 'Online' : 'Offline'}</span>
                {f.roomName && ` · ${f.state === 'focus' ? 'Focusing in' : f.state === 'break' ? 'On break in' : 'In'} ${f.roomName}`}
              </p>
            </button>
            {f.roomCode && f.roomName && (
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
  const search = trpc.friends.search.useQuery({ query: query.trim() }, { enabled: query.trim().length > 0 });

  return (
    <div className="mb-2 rounded-xl border border-sand/12 bg-slatebg/40 p-2">
      <input
        value={query}
        maxLength={64}
        aria-label="Search by name or email"
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search by name or email…"
        className="w-full rounded-lg border border-sand/12 bg-slatebg/60 px-2.5 py-1.5 text-xs outline-none focus:border-cobalt/50"
      />
      {search.isError && <p className="mt-2 text-xs text-coral">Couldn’t search right now.</p>}
      {search.data && search.data.length > 0 && (
        <div className="mt-2 space-y-1">
          {search.data.map((p) => (
            <div
              key={p.id}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition hover:bg-slatelight/50"
            >
              <Avatar name={p.name} image={p.image} size={24} className="rounded-full" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-medium">{p.name}</span>
                <span className="block truncate text-[0.625rem] text-sand/40">{p.email}</span>
              </span>
              <FriendActions userId={p.id} status="none" notify={notify} onSent={onDone} />
            </div>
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
