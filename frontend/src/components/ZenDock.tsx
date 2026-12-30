import { PHASE_LABEL, PHASE_TONE, formatClock } from '../lib/format';
import type { SoloTimer } from '../hooks/useSoloTimer';
import type { UseRoom, RoomMeta } from '../hooks/useRoom';
import type { Mode } from './TimerStage';
import { CloseIcon, PauseIcon, PlayIcon, ResetIcon, SkipIcon, ZenIcon } from './icons';

interface Props {
  solo: SoloTimer;
  room: UseRoom;
  mode: Mode;
  activeRoom: RoomMeta | null;
  /** Leave zen mode and bring the full page back. */
  onExit: () => void;
}

/**
 * Zen mode: the page is reduced to nothing but this docked timer, pinned to the
 * bottom-right corner. It reuses the very same timer instances the full page
 * uses, so leaving zen never interrupts a running block.
 */
export function ZenDock({ solo, room, mode, activeRoom, onExit }: Props) {
  const group = mode === 'group' && activeRoom;
  const phase = group ? (room.clock?.phase ?? 'idle') : solo.phase;
  const remaining = group ? room.remaining : solo.remaining;
  const progress = group ? room.progress : solo.progress;
  const running = group ? Boolean(room.clock?.startedAt) && remaining > 0 : solo.running;
  const durationSec = group ? (room.clock?.durationSec ?? 0) : solo.durationSec;
  const tone = PHASE_TONE[group && phase === 'idle' ? 'focus' : (phase as keyof typeof PHASE_TONE)];
  const round = group ? (room.clock?.round ?? 1) : solo.round;
  const totalRounds = group ? (room.clock?.totalRounds ?? 4) : solo.totalRounds;

  // A finished block flips `running` to false; give the user a beat to notice.
  const done = !running && remaining === 0 && durationSec > 0;

  const locked = Boolean(group) && room.timerBusy;
  function toggle() {
    if (group) {
      if (!running) room.start(phase === 'idle' ? 'focus' : (phase as 'focus' | 'short' | 'long'));
      return;
    }
    if (running) solo.pause();
    else solo.start();
  }

  const primaryLabel = group
    ? running
      ? 'Running'
      : phase === 'idle'
        ? 'Start focus'
        : 'Start'
    : running
      ? 'Pause'
      : done
        ? 'Again'
        : solo.progress > 0 ? 'Resume' : 'Start';

  function restart() {
    if (group) room.start(phase === 'idle' ? 'focus' : (phase as 'focus' | 'short' | 'long'));
    else solo.reset();
  }

  return (
    <div className="fixed bottom-5 right-5 z-40 flex flex-col items-end gap-2">
      <div
        className="glass w-[268px] animate-rise rounded-3xl p-3.5 shadow-2xl"
        role="region"
        aria-label="Zen timer"
      >
        <div className="mb-2 flex items-center gap-2">
          <span className="grid h-6 w-6 place-items-center rounded-lg bg-slatebg/60 text-sand/50">
            <ZenIcon size={13} />
          </span>
          <span
            className="rounded-md px-2 py-0.5 text-[0.625rem] font-bold uppercase tracking-wider"
            style={{ background: tone.bg, color: tone.text }}
          >
            {phase === 'idle' ? 'Ready' : PHASE_LABEL[phase as keyof typeof PHASE_LABEL]}
          </span>
          <span className="text-[0.625rem] font-semibold tabular-nums text-sand/40">
            {round}/{totalRounds}
          </span>
          {group && (
            <span className="chip ml-auto max-w-[86px] truncate !px-2 !py-0.5 text-[0.625rem]">
              {activeRoom!.name}
            </span>
          )}
          <button
            onClick={onExit}
            title="Leave zen mode"
            aria-label="Leave zen mode"
            className={`grid h-7 w-7 place-items-center rounded-lg border border-sand/12 text-sand/50 transition hover:bg-slatelight/50 hover:text-sand ${
              group ? '' : 'ml-auto'
            }`}
          >
            <CloseIcon size={14} />
          </button>
        </div>

        {group && <p className="mb-2 text-xs text-sand/70" role="status">{room.timerStatus}</p>}
        <button
          onClick={toggle}
          disabled={locked || (Boolean(group) && running)}
          className="group flex w-full items-center gap-3 rounded-2xl bg-slatebg/45 px-3 py-2.5 text-left transition hover:bg-slatebg/65 disabled:cursor-default"
          title={primaryLabel}
        >
          <Ring progress={progress} color={tone.ring} done={done} />
          <span className="min-w-0 flex-1">
            <span className="block font-mono text-3xl font-bold leading-none tabular-nums tracking-tight">
              {formatClock(remaining)}
            </span>
            <span className="mt-1 block text-[0.6875rem] font-medium text-sand/45">
              {done ? 'Block complete' : running ? (group ? 'In progress' : 'Click to pause') : 'Click to start'}
            </span>
          </span>
        </button>

        <div className="mt-2.5 flex items-center gap-2">
          <button
            onClick={restart}
            disabled={locked}
            className="btn-ghost flex-1 !py-1.5 text-xs"
            title={group ? 'Restart this phase' : 'Restart'}
          >
            <ResetIcon size={13} />
          </button>
          <button
            onClick={toggle}
            disabled={locked || (Boolean(group) && running)}
            className="flex flex-[2] items-center justify-center gap-1.5 rounded-xl bg-coral px-3 py-1.5 text-xs font-bold text-on-accent transition hover:brightness-110 disabled:opacity-60"
          >
            {running ? <PauseIcon size={13} /> : <PlayIcon size={13} />}
            {primaryLabel}
          </button>
          <button
            onClick={() => (group ? room.skip() : solo.skip())}
            disabled={locked}
            className="btn-ghost flex-1 !py-1.5 text-xs"
            title={phase === 'focus' ? 'Save elapsed focus time and move to break' : 'Skip to next phase'}
          >
            <SkipIcon size={13} />
          </button>
        </div>
      </div>

      <button
        onClick={onExit}
        className="rounded-full border border-sand/12 bg-slatebg/70 px-3 py-1 text-[0.625rem] font-semibold text-sand/45 backdrop-blur transition hover:text-sand"
        title="Press Z to leave zen mode"
      >
        Zen mode · press Z to exit
      </button>
    </div>
  );
}

function Ring({ progress, color, done }: { progress: number; color: string; done: boolean }) {
  const r = 17;
  const circ = 2 * Math.PI * r;
  const clamped = Math.min(1, Math.max(0, progress));
  return (
    <span className={`relative grid h-11 w-11 shrink-0 place-items-center ${done ? 'animate-pulse' : ''}`}>
      <svg viewBox="0 0 44 44" width={44} height={44} className="absolute -rotate-90">
        <circle cx="22" cy="22" r={r} fill="none" stroke="var(--sf-line)" strokeWidth="3.5" />
        <circle
          cx="22"
          cy="22"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={circ * clamped}
        />
      </svg>
      <span className="h-2 w-2 rounded-full" style={{ background: color }} />
    </span>
  );
}
