import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChatEvent } from '@syncfocus/shared';
import { relativeTime } from '../lib/format';
import { Avatar } from './Avatar';
import { ChatIcon } from './icons';

const QUICK = ['👍', '🔥', '☕', '💪', '🎉'];

export function ChatPanel({
  messages,
  onSend,
  onReact,
  roomName,
}: {
  messages: ChatEvent[];
  onSend: (body: string) => void;
  onReact: (emoji: string) => void;
  roomName: string | null;
}) {
  const [draft, setDraft] = useState('');
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);

  // Group consecutive reactions into a small burst row attached to chat flow.
  const view = useMemo(() => messages, [messages]);

  useEffect(() => {
    const el = scroller.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [view.length]);

  function onScroll() {
    const el = scroller.current;
    if (!el) return;
    pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.trim()) return;
    onSend(draft);
    setDraft('');
    pinned.current = true;
    requestAnimationFrame(() => {
      const el = scroller.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }

  if (!roomName) {
    return (
      <div className="flex flex-col items-center justify-center px-4 py-8 text-center lg:h-full">
        <span className="mb-2 text-sand/40">
          <ChatIcon size={28} />
        </span>
        <p className="text-xs font-semibold text-sand/70">No active room</p>
        <p className="mt-1 text-[0.6875rem] text-sand/40">
          Join or create a room to chat and send reactions with your focus group.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col lg:h-full">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="truncate text-xs font-bold uppercase tracking-wide text-sand/50">
          {roomName}
        </h3>
        <span className="inline-flex h-1.5 w-1.5 animate-pulse-dot rounded-full bg-mint" />
      </div>

      <div ref={scroller} onScroll={onScroll} className="thin-scroll -mr-2 space-y-2 pr-2 lg:flex-1 lg:overflow-y-auto">
        {view.length === 0 && (
          <p className="py-8 text-center text-xs text-sand/40">Say hi to your focus buddies 👋</p>
        )}
        {view.map((m) => (
          <MessageRow key={m.id} m={m} />
        ))}
      </div>

      <div className="mt-2 flex items-center gap-1">
        {QUICK.map((e) => (
          <button
            key={e}
            onClick={() => onReact(e)}
            className="grid h-7 w-7 place-items-center rounded-lg text-sm transition hover:bg-slatelight/60"
            title={`React ${e}`}
          >
            {e}
          </button>
        ))}
      </div>

      <form onSubmit={submit} className="mt-1.5 flex items-center gap-1.5">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Message the room…"
          maxLength={500}
          className="min-w-0 flex-1 rounded-xl border border-sand/12 bg-slatebg/50 px-3 py-1.5 text-xs outline-none focus:border-cobalt/50"
        />
        <button
          type="submit"
          disabled={!draft.trim()}
          className="grid h-8 w-8 place-items-center rounded-lg bg-cobalt text-sm font-bold text-on-cobalt transition hover:brightness-110 disabled:opacity-40"
          aria-label="Send"
        >
          ↑
        </button>
      </form>
    </div>
  );
}

function MessageRow({ m }: { m: ChatEvent }) {
  if (m.kind === 'system') {
    return (
      <p className="py-0.5 text-center text-[0.625rem] font-medium text-sand/40">{m.body}</p>
    );
  }

  if (m.kind === 'reaction') {
    return (
      <div className="flex items-center gap-2 pl-1 text-xs text-sand/45">
        <span className="text-lg">{m.body}</span>
        <span>{m.name ?? 'Someone'} reacted</span>
      </div>
    );
  }

  return (
    <div className="flex animate-rise items-start gap-2">
      <Avatar name={m.name ?? '?'} image={m.image} size={22} className="mt-0.5 rounded-full" />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="text-[0.6875rem] font-bold text-sand/80">{m.name ?? 'Someone'}</span>
          <span className="text-[0.625rem] text-sand/35">{relativeTime(m.createdAt)}</span>
        </div>
        <p className="mt-0.5 break-words rounded-xl rounded-tl-sm bg-slatelight/60 px-2.5 py-1 text-xs text-sand/95">
          {m.body}
        </p>
      </div>
    </div>
  );
}
