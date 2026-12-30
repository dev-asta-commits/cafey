import { useState } from 'react';
import { ChatPanel } from './ChatPanel';
import { FriendsPanel } from './FriendsPanel';
import { trpc } from '../trpc';
import type { UseRoom, RoomMeta } from '../hooks/useRoom';

export function SocialAside({
  room,
  activeRoom,
  onJoinRoom,
  onOpenProfile,
  notify,
}: {
  room: UseRoom;
  activeRoom: RoomMeta | null;
  onJoinRoom: (r: RoomMeta) => void;
  onOpenProfile: (userId?: string) => void;
  notify: (m: string) => void;
}) {
  const [tab, setTab] = useState<'friends' | 'chat'>('friends');
  const requests = trpc.friends.requests.useQuery(undefined, { refetchInterval: 15_000 });
  const incoming = requests.data?.filter((r) => r.direction === 'incoming').length ?? 0;

  return (
    <aside className="glass flex flex-col rounded-2xl p-3 shadow-lg lg:min-h-0 lg:flex-1">
      <div className="mb-2 grid grid-cols-2 gap-1 rounded-xl bg-slatebg/60 p-0.5">
        <button
          onClick={() => setTab('friends')}
          className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
            tab === 'friends' ? 'bg-slatelight text-sand' : 'text-sand/50 hover:text-sand/80'
          }`}
        >
          Friends
          {incoming > 0 && <span className="ml-1.5 rounded-full bg-coral px-1.5 text-xs text-on-accent">{incoming}</span>}
        </button>
        <button
          onClick={() => setTab('chat')}
          className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
            tab === 'chat' ? 'bg-slatelight text-sand' : 'text-sand/50 hover:text-sand/80'
          }`}
        >
          Chat
        </button>
      </div>

      <div className="lg:min-h-0 lg:flex-1">
        {tab === 'friends' ? (
          <FriendsPanel requests={requests.data} requestError={requests.isError} onJoinRoom={onJoinRoom} onOpenProfile={onOpenProfile} notify={notify} />
        ) : (
          <ChatPanel
            messages={room.messages}
            onSend={room.send}
            onReact={room.react}
            roomName={activeRoom?.name ?? null}
          />
        )}
      </div>
    </aside>
  );
}
