import { useState } from 'react';
import { ChatPanel } from './ChatPanel';
import { FriendsPanel } from './FriendsPanel';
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

  return (
    <aside className="glass flex min-h-0 flex-1 flex-col rounded-2xl p-3 shadow-lg">
      <div className="mb-2 grid grid-cols-2 gap-1 rounded-xl bg-slatebg/60 p-0.5">
        <button
          onClick={() => setTab('friends')}
          className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
            tab === 'friends' ? 'bg-slatelight text-sand' : 'text-sand/50 hover:text-sand/80'
          }`}
        >
          Friends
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

      <div className="min-h-0 flex-1">
        {tab === 'friends' ? (
          <FriendsPanel onJoinRoom={onJoinRoom} onOpenProfile={onOpenProfile} notify={notify} />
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
