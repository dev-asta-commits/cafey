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
  hostId: string;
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
  isHost: boolean;
  timerBusy: boolean;
  timerStatus: string;
  reviewTimer: (memberId: string, requestId: string, approve: boolean) => void;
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
export function useRoom(
  room: RoomMeta | null,
  userId: string | undefined,
  notify: (message: string) => void,
  onFocusEnd?: (seconds: number, completed: boolean, roomId: string, startedAt: number) => void,
): UseRoom {
  const roomId = room?.roomId ?? '';
  const enabled = Boolean(roomId);
  const isHost = !!room && room.hostId === userId;

  const [clock, setClock] = useState<RoomClock | null>(null);
  const [members, setMembers] = useState<PresenceMember[]>([]);
  const [live, setLive] = useState<ChatEvent[]>([]);
  const now = useNow(250);

  // The mutation response and the live stream can arrive in either order.
  function acceptClock(next: RoomClock | null) {
    if (next?.roomId !== roomId) return;
    setClock((current) => {
      if (current?.roomId === roomId && (current.startedAt ?? 0) > (next.startedAt ?? 0)) return current;
      return next;
    });
  }

  trpc.room.onState.useSubscription(
    { roomId },
    { enabled, onData: acceptClock },
  );
  trpc.room.onPresence.useSubscription(
    { roomId },
    { enabled, onData: (m) => setMembers(m) },
  );
  trpc.room.onMessage.useSubscription(
    { roomId },
    {
      enabled,
      onData: (m) => {
        if (m.timerDecision && m.timerDecision.memberId === userId) {
          notify(m.timerDecision.approved ? 'Timer request approved' : 'Timer request declined');
        }
        setLive((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
      },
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

  const timerOptions = {
    onSuccess: (next: RoomClock) => {
      if (next.roomId !== roomId) return;
      acceptClock(next);
      if (!isHost) notify('Timer request sent to the room creator');
    },
    onError: (error: { message: string }) => notify(error.message),
  };
  const startM = trpc.room.start.useMutation(timerOptions);
  const skipM = trpc.room.skip.useMutation(timerOptions);
  const reviewM = trpc.room.reviewTimer.useMutation(timerOptions);
  const sendM = trpc.room.send.useMutation();
  const reactM = trpc.room.react.useMutation();
  const presenceM = trpc.room.setPresence.useMutation();
  const leaveM = trpc.room.leave.useMutation();

  // Only credit time spent in group mode. A late joiner starts at their join time.
  const watching = useRef<{ roomId: string; since: number } | null>(null);
  const prevClock = useRef<RoomClock | null>(null);
  const logged = useRef<number | null>(null);
  useEffect(() => {
    if (!roomId || !onFocusEnd) {
      watching.current = null;
      prevClock.current = null;
      return;
    }
    if (watching.current?.roomId !== roomId) {
      watching.current = { roomId, since: Date.now() };
      prevClock.current = null;
      logged.current = null;
    }
    if (!clock || clock.roomId !== roomId) return;
    const prev = prevClock.current;
    prevClock.current = clock;
    const leavingFocus = prev?.phase === 'focus' && clock.phase !== 'focus';
    const block = leavingFocus ? prev : clock;
    if (block.phase !== 'focus' || block.startedAt === null || logged.current === block.startedAt) return;
    const end = block.startedAt + block.durationSec * 1000;
    if (!leavingFocus && now < end) return;
    const until = leavingFocus ? Math.min(clock.startedAt ?? now, end) : end;
    const since = Math.max(block.startedAt, watching.current.since);
    const seconds = Math.floor((until - since) / 1000);
    logged.current = block.startedAt;
    if (seconds > 0) onFocusEnd(seconds, seconds === block.durationSec, roomId, block.startedAt);
  }, [clock, now, roomId, onFocusEnd]);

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

  const waiting = members.some((m) => m.userId === userId && m.timerRequest);
  const hostPresent = members.some((m) => m.userId === room?.hostId);
  const timerStatus = !clock || !members.length ? 'Connecting…'
    : isHost ? 'You control the timer'
    : !hostPresent ? 'Waiting for the creator to rejoin'
    : waiting ? 'Waiting for creator approval'
    : 'Timer changes need creator approval';

  return {
    clock,
    members,
    messages,
    remaining,
    progress,
    ready: clock !== null,
    isHost,
    timerBusy: !clock || !hostPresent || waiting || startM.isPending || skipM.isPending || reviewM.isPending,
    timerStatus,
    reviewTimer: (memberId, requestId, approve) => reviewM.mutate({ roomId, memberId, requestId, approve }),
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
