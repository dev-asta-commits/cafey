import type { UseRoom } from '../hooks/useRoom';
import { formatClock, PHASE_LABEL } from '../lib/format';

export function TimerApprovals({ room }: { room: UseRoom }) {
  if (!room.isHost) return null;
  const pending = room.members.filter((member) => member.timerRequest);
  if (!pending.length) return null;

  return (
    <aside
      aria-label="Timer requests"
      aria-live="polite"
      className="glass thin-scroll fixed inset-x-3 top-3 z-50 mx-auto max-h-[45dvh] max-w-sm space-y-2 overflow-y-auto rounded-xl p-3 shadow-xl"
    >
      <h3 className="text-xs font-bold text-sand">Timer requests · {pending.length}</h3>
      {pending.map((member) => {
        const request = member.timerRequest!;
        const verb = request.action === 'advance' ? 'move to'
          : request.phase === room.clock?.phase ? 'restart' : 'start';
        const review = (approve: boolean) => room.reviewTimer(member.userId, request.id, approve);
        return (
          <div key={request.id} className="space-y-2 border-t border-sand/10 pt-2">
            <p className="break-words text-xs text-sand/80">
              <strong>{member.name}</strong> wants to {verb} {PHASE_LABEL[request.phase].toLowerCase()}
              {' '}({formatClock(request.durationSec)}, round {request.round}).
            </p>
            <div className="flex gap-2">
              <button disabled={room.timerBusy} onClick={() => review(true)}
                className="rounded-lg bg-cobalt px-3 py-1.5 text-xs font-bold text-on-cobalt disabled:opacity-50">
                Approve
              </button>
              <button disabled={room.timerBusy} onClick={() => review(false)} className="btn-ghost !py-1.5 text-xs">
                Decline
              </button>
            </div>
          </div>
        );
      })}
      {pending.length > 1 && <p className="text-xs text-sand/60">Approving one change clears the other requests.</p>}
    </aside>
  );
}
