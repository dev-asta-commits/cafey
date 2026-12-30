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
    <section className="glass flex flex-col rounded-2xl p-3 shadow-xl sm:p-4 lg:h-full lg:min-h-0">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-0.5 rounded-xl bg-slatebg/60 p-0.5">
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
  const activeCls = tone === 'coral' ? 'bg-coral text-on-accent' : 'bg-cobalt text-on-cobalt';
  return (
    <button
      onClick={onClick}
      className={`rounded-lg px-3 py-1 text-xs font-bold transition ${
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
    <div className="flex flex-1 flex-col items-center justify-center lg:min-h-0">
      <PhasePicker current={solo.phase} onPick={solo.choosePhase} />

      <TimerRing progress={solo.progress} color={tone.ring} active={solo.running}>
        <div className="font-mono text-4xl font-bold tabular-nums tracking-tight sm:text-5xl">
          {formatClock(solo.remaining)}
        </div>
        <div className={`mt-0.5 text-[0.6875rem] font-semibold uppercase tracking-[0.18em] ${tone.text}`}>
          {PHASE_LABEL[solo.phase]}
        </div>
      </TimerRing>

      <RoundPips round={solo.round} total={solo.totalRounds} />

      <div className="mt-3 flex items-center gap-2">
        {solo.running ? (
          <button onClick={solo.pause} className="w-24 rounded-xl bg-coral px-3 py-2 text-sm font-bold text-on-accent transition hover:brightness-110 lg:w-28">
            Pause
          </button>
        ) : (
          <button onClick={solo.start} className="w-24 rounded-xl bg-coral px-3 py-2 text-sm font-bold text-on-accent transition hover:brightness-110 lg:w-28">
            {solo.progress > 0 ? 'Resume' : 'Start'}
          </button>
        )}
        <button onClick={solo.skip} title={solo.phase === 'focus' ? 'Save elapsed focus time and move to break' : 'Skip break'} className="btn-ghost w-24 !py-2 text-sm lg:w-28">
          Skip
        </button>
        <button onClick={solo.reset} title="Discard progress and reset the timer" className="btn-ghost w-24 !py-2 text-sm lg:w-28">
          Reset
        </button>
      </div>

      <TaskField
        task={task}
        onTask={onTask}
        hint="What are you focusing on?"
        className="mt-3 w-full max-w-[19rem] lg:max-w-[22rem]"
      />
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
    <div className="flex flex-1 flex-col items-center justify-center lg:min-h-0">
      <div className="mb-2 flex items-center gap-2 text-xs text-sand/60">
        <span className="inline-flex h-2 w-2 animate-pulse-dot rounded-full bg-mint" />
        {room.timerStatus}
      </div>

      <TimerRing progress={room.progress} color={tone.ring} active={running}>
        <div className="font-mono text-4xl font-bold tabular-nums tracking-tight sm:text-5xl">
          {formatClock(idle ? meta.focusMin * 60 : room.remaining)}
        </div>
        <div className={`mt-0.5 text-[0.6875rem] font-semibold uppercase tracking-[0.18em] ${tone.text}`}>
          {PHASE_LABEL[phase]}
        </div>
      </TimerRing>

      {clock && <RoundPips round={clock.round} total={clock.totalRounds} />}

      <div className="mt-3 flex w-full max-w-[19rem] flex-col gap-3 lg:max-w-[22rem]">
        <fieldset disabled={room.timerBusy} className="grid w-full grid-cols-2 gap-2 disabled:opacity-50">
          {idle ? (
            <>
              <button
                onClick={() => room.start('focus')}
                className="w-full whitespace-nowrap rounded-xl bg-coral px-2 py-2 text-xs font-bold text-on-accent transition hover:brightness-110 sm:px-3 sm:text-sm"
              >
                {room.isHost ? 'Start focus' : 'Ask to start'} · {meta.focusMin}m
              </button>
              <button onClick={() => room.start('short')} className="btn-ghost w-full whitespace-nowrap !py-2 text-xs sm:text-sm">
                {room.isHost ? 'Short break' : 'Ask for break'}
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => room.start('focus')}
                className="btn-ghost w-full whitespace-nowrap !py-2 text-xs sm:text-sm"
                title="Restart the focus phase"
              >
                {room.isHost ? 'Restart' : 'Ask to restart'}
              </button>
              <button
                onClick={room.skip}
                className="w-full whitespace-nowrap rounded-xl bg-cobalt px-2 py-2 text-xs font-bold text-on-cobalt transition hover:brightness-110 sm:px-3 sm:text-sm"
              >
                {room.isHost ? 'Next phase' : 'Ask to skip'}
              </button>
            </>
          )}
        </fieldset>

        <TaskField task={task} onTask={onTask} hint="Shared focus intention (optional)" className="w-full" />
      </div>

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
    onEnterRoom(res);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const res = await createM.mutateAsync({ name: name.trim(), focusMin, inviteFriendIds: [] });
    onEnterRoom(res);
    notify(`Room "${res.name}" created · code ${res.code}`);
  }

  return (
    <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center">
      <div className="mb-3 grid grid-cols-2 gap-1 rounded-xl bg-slatebg/60 p-0.5">
        {(['join', 'create'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              tab === t ? 'bg-slatelight text-sand' : 'text-sand/50 hover:text-sand/80'
            }`}
          >
            {t === 'join' ? 'Join a room' : 'Create a room'}
          </button>
        ))}
      </div>

      {tab === 'join' ? (
        <form onSubmit={handleJoin} className="space-y-2.5">
          <label className="block">
            <span className="mb-1 block text-[0.625rem] font-semibold uppercase tracking-wide text-sand/45">
              Room code
            </span>
            <input
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="ABC123"
              maxLength={8}
              className="w-full rounded-xl border border-sand/12 bg-slatebg/60 px-3 py-2 text-center font-mono text-xl font-bold tracking-[0.25em] text-sand placeholder:text-sand/25 outline-none focus:border-cobalt/60 focus:ring-2 focus:ring-cobalt/25"
            />
          </label>
          <button type="submit" disabled={joinM.isPending || joinCode.trim().length < 4} className="btn-primary !py-2 text-sm">
            {joinM.isPending ? 'Joining…' : 'Join room'}
          </button>
        </form>
      ) : (
        <form onSubmit={handleCreate} className="space-y-2.5">
          <label className="block">
            <span className="mb-1 block text-[0.625rem] font-semibold uppercase tracking-wide text-sand/45">
              Room name
            </span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Deep work sprint"
              className="w-full rounded-xl border border-sand/12 bg-slatebg/60 px-3 py-2 text-sm text-sand placeholder:text-sand/30 outline-none focus:border-coral/60 focus:ring-2 focus:ring-coral/25"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[0.625rem] font-semibold uppercase tracking-wide text-sand/45">
              Focus length
            </span>
            <div className="flex gap-1.5">
              {[15, 25, 45, 50].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setFocusMin(m)}
                  className={`flex-1 rounded-lg border px-2 py-1.5 text-xs font-semibold transition ${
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
          <button type="submit" disabled={createM.isPending || !name.trim()} className="btn-primary !py-2 text-sm">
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
    <div className="mb-2 flex items-center gap-0.5 rounded-xl bg-slatebg/60 p-0.5">
      {choices.map((p) => (
        <button
          key={p}
          onClick={() => onPick(p)}
          className={`rounded-lg px-2.5 py-0.5 text-[0.625rem] font-bold uppercase tracking-wide transition ${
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
    <div className="mt-2.5 flex items-center gap-2">
      {Array.from({ length: total }).map((_, i) => (
        <span key={i} className={`h-1.5 rounded-full transition-all ${i < idx ? 'w-6 bg-coral' : 'w-3 bg-sand/20'}`} />
      ))}
      <span className="ml-2 text-xs font-semibold text-sand/45">
        Round {idx}/{total}
      </span>
    </div>
  );
}

function TaskField({
  task,
  onTask,
  hint,
  className = 'mt-3 w-full',
}: {
  task: string;
  onTask: (t: string) => void;
  hint: string;
  className?: string;
}) {
  return (
    <div className={className}>
      <input
        value={task}
        maxLength={200}
        onChange={(e) => onTask(e.target.value)}
        placeholder={hint}
        className="w-full rounded-xl border border-sand/10 bg-slatebg/40 px-3 py-2 text-center text-xs text-sand placeholder:text-sand/30 outline-none transition focus:border-sand/25"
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
    <div className="mt-3 flex flex-wrap items-center justify-center gap-2 border-t border-sand/10 pt-2">
      {members.map((m) => (
        <div key={m.userId} className="flex items-center gap-2">
          <span className="relative">
            <Avatar name={m.name} image={m.image} size={24} className="rounded-full" />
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
