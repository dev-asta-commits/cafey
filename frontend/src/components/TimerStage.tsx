import { useState } from 'react';
import type { Phase } from '@syncfocus/shared';
import { trpc } from '../trpc';
import { TimerRing } from './TimerRing';
import { PHASE_LABEL, PHASE_TONE, formatClock } from '../lib/format';
import { Avatar } from './Avatar';
import type { SoloTimer } from '../hooks/useSoloTimer';
import type { UseRoom, RoomMeta } from '../hooks/useRoom';

export type Mode = 'solo' | 'group';

interface Props {
  mode: Mode;
  onMode: (m: Mode) => void;
  solo: SoloTimer;
  room: UseRoom;
  activeRoom: RoomMeta | null;
  onEnterRoom: (room: RoomMeta) => void;
  onLeaveRoom: () => void;
  task: string;
  onTask: (t: string) => void;
  notify: (msg: string) => void;
}

export function TimerStage(props: Props) {
  const { mode, onMode, solo, room, activeRoom, onEnterRoom, onLeaveRoom, task, onTask } = props;

  return (
    <section className="glass flex flex-col rounded-3xl p-5 shadow-2xl sm:p-7">
      <div className="mb-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-xl bg-slatebg/60 p-1">
          <ModeTab active={mode === 'solo'} onClick={() => onMode('solo')} tone="coral">
            Solo
          </ModeTab>
          <ModeTab active={mode === 'group'} onClick={() => onMode('group')} tone="cobalt">
            Group
          </ModeTab>
        </div>
        {activeRoom && mode === 'group' && (
          <RoomChip room={activeRoom} onLeave={onLeaveRoom} notify={props.notify} />
        )}
      </div>

      {mode === 'solo' ? (
        <SoloBody solo={solo} task={task} onTask={onTask} />
      ) : activeRoom ? (
        <GroupBody room={room} meta={activeRoom} task={task} onTask={onTask} />
      ) : (
        <RoomLobby onEnterRoom={onEnterRoom} notify={props.notify} />
      )}
    </section>
  );
}

function ModeTab({
  active,
  onClick,
  tone,
  children,
}: {
  active: boolean;
  onClick: () => void;
  tone: 'coral' | 'cobalt';
  children: React.ReactNode;
}) {
  const activeCls = tone === 'coral' ? 'bg-coral text-white' : 'bg-cobalt text-white';
  return (
    <button
      onClick={onClick}
      className={`rounded-lg px-4 py-1.5 text-sm font-bold transition ${
        active ? `${activeCls} shadow` : 'text-sand/50 hover:text-sand/85'
      }`}
    >
      {children}
    </button>
  );
}

/* ── Solo ─────────────────────────────────────────────────────────────── */

function SoloBody({ solo, task, onTask }: { solo: SoloTimer; task: string; onTask: (t: string) => void }) {
  const tone = PHASE_TONE[solo.phase];

  return (
    <div className="flex flex-col items-center">
      <PhasePicker current={solo.phase} onPick={solo.choosePhase} />

      <TimerRing progress={solo.progress} color={tone.ring} active={solo.running}>
        <div className="font-mono text-6xl font-bold tabular-nums tracking-tight sm:text-7xl">
          {formatClock(solo.remaining)}
        </div>
        <div className={`mt-1 text-sm font-semibold uppercase tracking-[0.2em] ${tone.text}`}>
          {PHASE_LABEL[solo.phase]}
        </div>
      </TimerRing>

      <RoundPips round={solo.round} total={solo.totalRounds} />

      <div className="mt-6 flex items-center gap-3">
        {solo.running ? (
          <button onClick={solo.pause} className="w-28 rounded-xl bg-coral px-4 py-2.5 font-bold text-white transition hover:brightness-110">
            Pause
          </button>
        ) : (
          <button onClick={solo.start} className="w-28 rounded-xl bg-coral px-4 py-2.5 font-bold text-white transition hover:brightness-110">
            Start
          </button>
        )}
        <button onClick={solo.skip} className="btn-ghost w-28">
          Skip
        </button>
        <button onClick={solo.reset} className="btn-ghost w-28">
          Reset
        </button>
      </div>

      <TaskField task={task} onTask={onTask} hint="What are you focusing on?" />
    </div>
  );
}

/* ── Group (live room) ────────────────────────────────────────────────── */

function GroupBody({
  room,
  meta,
  task,
  onTask,
}: {
  room: UseRoom;
  meta: RoomMeta;
  task: string;
  onTask: (t: string) => void;
}) {
  const clock = room.clock;
  const phase: Phase = clock?.phase ?? 'idle';
  const tone = PHASE_TONE[phase];
  const idle = phase === 'idle';
  const running = !idle && room.remaining > 0;

  return (
    <div className="flex flex-col items-center">
      <div className="mb-4 flex items-center gap-2 text-sm text-sand/60">
        <span className="inline-flex h-2 w-2 animate-pulse-dot rounded-full bg-mint" />
        Live · synced to the room clock
      </div>

      <TimerRing progress={room.progress} color={tone.ring} active={running}>
        <div className="font-mono text-6xl font-bold tabular-nums tracking-tight sm:text-7xl">
          {formatClock(idle ? meta.focusMin * 60 : room.remaining)}
        </div>
        <div className={`mt-1 text-sm font-semibold uppercase tracking-[0.2em] ${tone.text}`}>
          {PHASE_LABEL[phase]}
        </div>
      </TimerRing>

      {clock && <RoundPips round={clock.round} total={clock.totalRounds} />}

      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        {idle ? (
          <>
            <button
              onClick={() => room.start('focus')}
              className="rounded-xl bg-coral px-5 py-2.5 font-bold text-white transition hover:brightness-110"
            >
              Start focus · {meta.focusMin}m
            </button>
            <button onClick={() => room.start('short')} className="btn-ghost">
              Short break
            </button>
          </>
        ) : (
          <>
            <button onClick={() => room.start('focus')} className="btn-ghost" title="Restart the focus phase">
              Restart
            </button>
            <button
              onClick={room.skip}
              className="rounded-xl bg-cobalt px-5 py-2.5 font-bold text-white transition hover:brightness-110"
            >
              Next phase
            </button>
          </>
        )}
      </div>

      <TaskField task={task} onTask={onTask} hint="Shared focus intention (optional)" />

      <PresenceStrip members={room.members} />
    </div>
  );
}

/* ── Room lobby (no room yet) ─────────────────────────────────────────── */

function RoomLobby({
  onEnterRoom,
  notify,
}: {
  onEnterRoom: (room: RoomMeta) => void;
  notify: (m: string) => void;
}) {
  const [tab, setTab] = useState<'join' | 'create'>('join');
  const [joinCode, setJoinCode] = useState('');
  const [name, setName] = useState('');
  const [focusMin, setFocusMin] = useState(25);

  const joinM = trpc.room.join.useMutation();
  const createM = trpc.room.create.useMutation();

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    const code = joinCode.trim().toUpperCase();
    if (code.length < 4) return;
    const res = await joinM.mutateAsync({ code });
    if (!res) return notify('No room found with that code');
    onEnterRoom({ roomId: res.roomId, code: res.code, name: res.name, focusMin: 25 });
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const res = await createM.mutateAsync({ name: name.trim(), focusMin, inviteFriendIds: [] });
    onEnterRoom({ roomId: res.roomId, code: res.code, name: res.name, focusMin });
    notify(`Room "${res.name}" created · code ${res.code}`);
  }

  return (
    <div className="mx-auto w-full max-w-sm">
      <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-slatebg/60 p-1">
        {(['join', 'create'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`rounded-lg px-3 py-2 text-sm font-semibold transition ${
              tab === t ? 'bg-slatelight text-sand' : 'text-sand/50 hover:text-sand/80'
            }`}
          >
            {t === 'join' ? 'Join a room' : 'Create a room'}
          </button>
        ))}
      </div>

      {tab === 'join' ? (
        <form onSubmit={handleJoin} className="space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-sand/45">
              Room code
            </span>
            <input
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="ABC123"
              maxLength={8}
              className="w-full rounded-xl border border-sand/12 bg-slatebg/60 px-4 py-3 text-center font-mono text-2xl font-bold tracking-[0.35em] text-sand placeholder:text-sand/25 outline-none focus:border-cobalt/60 focus:ring-2 focus:ring-cobalt/25"
            />
          </label>
          <button type="submit" disabled={joinM.isPending || joinCode.trim().length < 4} className="btn-primary">
            {joinM.isPending ? 'Joining…' : 'Join room'}
          </button>
        </form>
      ) : (
        <form onSubmit={handleCreate} className="space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-sand/45">
              Room name
            </span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Deep work sprint"
              className="w-full rounded-xl border border-sand/12 bg-slatebg/60 px-4 py-2.5 text-sand placeholder:text-sand/30 outline-none focus:border-coral/60 focus:ring-2 focus:ring-coral/25"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-sand/45">
              Focus length
            </span>
            <div className="flex gap-2">
              {[15, 25, 45, 50].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setFocusMin(m)}
                  className={`flex-1 rounded-lg border px-2 py-2 text-sm font-semibold transition ${
                    focusMin === m
                      ? 'border-coral/60 bg-coral/15 text-sand'
                      : 'border-sand/12 text-sand/55 hover:text-sand'
                  }`}
                >
                  {m}m
                </button>
              ))}
            </div>
          </label>
          <button type="submit" disabled={createM.isPending || !name.trim()} className="btn-primary">
            {createM.isPending ? 'Creating…' : 'Create room'}
          </button>
        </form>
      )}
    </div>
  );
}

/* ── Shared bits ──────────────────────────────────────────────────────── */

function PhasePicker({ current, onPick }: { current: Phase; onPick: (p: Phase) => void }) {
  const choices: Phase[] = ['focus', 'short', 'long'];
  return (
    <div className="mb-4 flex items-center gap-1 rounded-xl bg-slatebg/60 p-1">
      {choices.map((p) => (
        <button
          key={p}
          onClick={() => onPick(p)}
          className={`rounded-lg px-3 py-1 text-xs font-bold uppercase tracking-wide transition ${
            current === p ? 'bg-slatelight text-sand' : 'text-sand/45 hover:text-sand/80'
          }`}
        >
          {PHASE_LABEL[p]}
        </button>
      ))}
    </div>
  );
}

function RoundPips({ round, total }: { round: number; total: number }) {
  const idx = ((round - 1) % total) + 1;
  return (
    <div className="mt-5 flex items-center gap-2">
      {Array.from({ length: total }).map((_, i) => (
        <span key={i} className={`h-1.5 rounded-full transition-all ${i < idx ? 'w-6 bg-coral' : 'w-3 bg-sand/20'}`} />
      ))}
      <span className="ml-2 text-xs font-semibold text-sand/45">
        Round {idx}/{total}
      </span>
    </div>
  );
}

function TaskField({ task, onTask, hint }: { task: string; onTask: (t: string) => void; hint: string }) {
  return (
    <div className="mt-7 w-full">
      <input
        value={task}
        onChange={(e) => onTask(e.target.value)}
        placeholder={hint}
        className="w-full rounded-xl border border-sand/10 bg-slatebg/40 px-4 py-3 text-center text-sm text-sand placeholder:text-sand/30 outline-none transition focus:border-sand/25"
      />
    </div>
  );
}

function PresenceStrip({
  members,
}: {
  members: { userId: string; name: string; image?: string | null; state: string }[];
}) {
  if (members.length === 0) return null;
  return (
    <div className="mt-6 flex flex-wrap items-center justify-center gap-3 border-t border-sand/10 pt-5">
      {members.map((m) => (
        <div key={m.userId} className="flex items-center gap-2">
          <span className="relative">
            <Avatar name={m.name} image={m.image} size={28} className="rounded-full" />
            <span
              className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-slatedark ${
                m.state === 'focus' ? 'bg-coral' : m.state === 'break' ? 'bg-mint' : 'bg-sand/40'
              }`}
            />
          </span>
          <span className="text-xs font-medium text-sand/70">{m.name}</span>
        </div>
      ))}
    </div>
  );
}

function RoomChip({ room, onLeave, notify }: { room: RoomMeta; onLeave: () => void; notify: (m: string) => void }) {
  return (
    <div className="flex items-center gap-2">
      <button
        onClick={() => {
          void navigator.clipboard?.writeText(room.code);
          notify(`Copied code ${room.code}`);
        }}
        className="chip hover:border-sand/30"
        title="Copy room code"
      >
        <span className="text-sand/45">#{room.code}</span>
      </button>
      <button onClick={onLeave} className="chip hover:border-coral/40 hover:text-coral" title="Leave room">
        Leave
      </button>
    </div>
  );
}
