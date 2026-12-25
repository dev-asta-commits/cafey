import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { trpc } from '../trpc';
import { useNow } from './useNow';
import {
  computeRemaining,
  elapsedFraction,
  type ChatEvent,
  type PresenceMember,
  type RoomClock,
} from '@syncfocus/shared';

export interface RoomMeta {
  roomId: string;
  code: string;
  name: string;
  focusMin: number;
}

export interface UseRoom {
  clock: RoomClock | null;
  members: PresenceMember[];
  messages: ChatEvent[];
  remaining: number;
  progress: number;
  /** true once the server has pushed an initial clock. */
  ready: boolean;
  start: (phase: 'focus' | 'short' | 'long', durationSec?: number) => void;
  skip: () => void;
  send: (body: string) => void;
  react: (emoji: string) => void;
  setPresence: (state: 'focus' | 'break' | 'idle') => void;
  leave: () => void;
  isPending: boolean;
}

/**
 * Live room channel. The server owns the clock (PLAN.md §4); the client merely
 * renders `computeRemaining(clock, now)` on every tick, so a late joiner lands
 * perfectly in sync with the room.
 */
export function useRoom(room: RoomMeta | null): UseRoom {
  const roomId = room?.roomId ?? '';
  const enabled = Boolean(roomId);

  const [clock, setClock] = useState<RoomClock | null>(null);
  const [members, setMembers] = useState<PresenceMember[]>([]);
  const [live, setLive] = useState<ChatEvent[]>([]);
  const now = useNow(250);

  const utils = trpc.useUtils();
  const bumpStats = useRef(false);

  trpc.room.onState.useSubscription(
    { roomId },
    { enabled, onData: (c) => setClock(c) },
  );
  trpc.room.onPresence.useSubscription(
    { roomId },
    { enabled, onData: (m) => setMembers(m) },
  );
  trpc.room.onMessage.useSubscription(
    { roomId },
    {
      enabled,
      onData: (m) =>
        setLive((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m])),
    },
  );

  const history = trpc.room.history.useQuery({ roomId, limit: 80 }, { enabled });

  // Reset transient channel state when the room changes.
  useEffect(() => {
    setClock(null);
    setMembers([]);
    setLive([]);
  }, [roomId]);

  const messages = useMemo(() => {
    const base = history.data ?? [];
    const seen = new Set(base.map((m) => m.id));
    return [...base, ...live.filter((m) => !seen.has(m.id))];
  }, [history.data, live]);

  const remaining = clock ? computeRemaining(clock, now) : 0;
  const progress = clock ? elapsedFraction(clock, now) : 0;

  const startM = trpc.room.start.useMutation({
    onSuccess: () => utils.stats.me.invalidate(),
  });
  const skipM = trpc.room.skip.useMutation();
  const sendM = trpc.room.send.useMutation();
  const reactM = trpc.room.react.useMutation();
  const presenceM = trpc.room.setPresence.useMutation();
  const leaveM = trpc.room.leave.useMutation();

  // Credit a focus block when the server clock rolls out of a focus phase.
  const prevClock = useRef<RoomClock | null>(null);
  useEffect(() => {
    const prev = prevClock.current;
    if (prev && clock && prev.phase === 'focus' && clock.phase !== 'focus' && !bumpStats.current) {
      bumpStats.current = true;
      utils.stats.me.invalidate();
      setTimeout(() => (bumpStats.current = false), 1000);
    }
    prevClock.current = clock;
  }, [clock, utils]);

  const start = useCallback(
    (phase: 'focus' | 'short' | 'long', durationSec?: number) => {
      if (!room) return;
      const secs =
        durationSec ??
        (phase === 'focus' ? room.focusMin * 60 : phase === 'short' ? 5 * 60 : 15 * 60);
      startM.mutate({ roomId: room.roomId, phase, durationSec: secs });
    },
    [room, startM],
  );

  const skip = useCallback(() => {
    if (!room) return;
    skipM.mutate({ roomId: room.roomId });
  }, [room, skipM]);

  const send = useCallback(
    (body: string) => {
      if (!room || !body.trim()) return;
      sendM.mutate({ roomId: room.roomId, body: body.trim() });
    },
    [room, sendM],
  );

  const react = useCallback(
    (emoji: string) => {
      if (!room) return;
      reactM.mutate({ roomId: room.roomId, emoji });
    },
    [room, reactM],
  );

  const setPresence = useCallback(
    (state: 'focus' | 'break' | 'idle') => {
      if (!room) return;
      presenceM.mutate({ roomId: room.roomId, state });
    },
    [room, presenceM],
  );

  const leave = useCallback(() => {
    if (!room) return;
    leaveM.mutate({ roomId: room.roomId });
  }, [room, leaveM]);

  return {
    clock,
    members,
    messages,
    remaining,
    progress,
    ready: clock !== null,
    start,
    skip,
    send,
    react,
    setPresence,
    leave,
    isPending:
      startM.isPending ||
      skipM.isPending ||
      sendM.isPending ||
      reactM.isPending ||
      presenceM.isPending,
  };
}
