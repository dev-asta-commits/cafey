import type { CSSProperties, ReactNode } from 'react';

const R = 112;
const STROKE = 12;
const CIRC = 2 * Math.PI * R; // ≈703.72

interface Props {
  /** 0 → just started (full ring), 1 → finished (empty ring). */
  progress: number;
  color: string;
  size?: number;
  /** Gentle pulse when the clock is live. */
  active?: boolean;
  children: ReactNode;
}

export function TimerRing({ progress, color, size = 200, active = false, children }: Props) {
  const clamped = Math.min(1, Math.max(0, progress));
  const offset = CIRC * clamped;

  return (
    <div
      className="timer-ring relative grid place-items-center"
      style={{ '--timer-ring-size': `${size}px` } as CSSProperties}
    >
      <svg
        viewBox="0 0 260 260"
        className="absolute inset-0 h-full w-full -rotate-90"
        aria-hidden
      >
        <circle cx="130" cy="130" r={R} fill="none" stroke="rgba(232,213,183,0.10)" strokeWidth={STROKE} />
        <circle
          cx="130"
          cy="130"
          r={R}
          fill="none"
          stroke={color}
          strokeWidth={STROKE}
          strokeLinecap="round"
          strokeDasharray={CIRC}
          strokeDashoffset={offset}
          style={{
            transition: 'stroke-dashoffset 0.6s linear, stroke 0.3s ease',
            filter: active ? `drop-shadow(0 0 10px ${color}66)` : undefined,
          }}
        />
      </svg>
      <div className="relative z-10 text-center">{children}</div>
    </div>
  );
}
