/**
 * Dependency-free SVG charts for the profile page. Every chart is a plain
 * `<svg>` with a fixed viewBox that scales fluidly, uses the active theme's
 * CSS variables for colour, and is rendered from the `DailyPoint` series the
 * stats router returns.
 */
import { useId, useState } from 'react';
import type { DailyPoint } from '@syncfocus/shared';
import { formatMinutes } from '../lib/format';

const TONE: Record<string, { stroke: string; fill: string }> = {
  coral: { stroke: 'var(--color-coral)', fill: 'color-mix(in oklab, var(--color-coral) 42%, transparent)' },
  mint: { stroke: 'var(--color-mint)', fill: 'color-mix(in oklab, var(--color-mint) 38%, transparent)' },
  cobalt: { stroke: 'var(--color-cobalt)', fill: 'color-mix(in oklab, var(--color-cobalt) 42%, transparent)' },
};

function niceMax(values: number[]): number {
  const max = Math.max(1, ...values);
  const step = max <= 60 ? 15 : max <= 240 ? 60 : max <= 600 ? 120 : 240;
  return Math.ceil(max / step) * step;
}

function shortDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${d.getUTCDate()}`;
}

/* ── Daily bars ──────────────────────────────────────────────────────── */

export function BarChart({
  data,
  tone = 'coral',
  height = 190,
}: {
  data: DailyPoint[];
  tone?: keyof typeof TONE;
  height?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 720;
  const H = height;
  const PADX = 14;
  const PADY = 18;
  const max = niceMax(data.map((d) => d.minutes));
  const innerW = W - PADX * 2;
  const innerH = H - PADY * 2;
  const slot = innerW / Math.max(1, data.length);
  const barW = Math.min(18, slot * 0.6);
  const t = TONE[tone]!;
  const gid = useId();

  if (data.length === 0) return <Empty height={H} />;

  const active = hover !== null ? data[hover] : null;

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: 'auto' }} role="img">
        <defs>
          <linearGradient id={`bar-${gid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={t.fill} />
            <stop offset="100%" stopColor="transparent" />
          </linearGradient>
        </defs>

        {/* gridlines */}
        {[0, 0.5, 1].map((f) => (
          <line
            key={f}
            x1={PADX}
            x2={W - PADX}
            y1={PADY + innerH * f}
            y2={PADY + innerH * f}
            stroke="var(--sf-line)"
            strokeWidth={1}
          />
        ))}

        {data.map((d, i) => {
          const h = (d.minutes / max) * innerH;
          const x = PADX + i * slot + (slot - barW) / 2;
          const y = PADY + innerH - h;
          const on = hover === i;
          return (
            <g key={d.date}>
              <rect
                x={PADX + i * slot}
                y={PADY}
                width={slot}
                height={innerH}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover((h2) => (h2 === i ? null : h2))}
              />
              {d.minutes > 0 && (
                <rect
                  x={x}
                  y={y}
                  width={barW}
                  height={Math.max(2, h)}
                  rx={Math.min(4, barW / 2)}
                  fill={on ? t.stroke : `url(#bar-${gid})`}
                  stroke={t.stroke}
                  strokeWidth={on ? 1.2 : 0.8}
                  pointerEvents="none"
                />
              )}
            </g>
          );
        })}

        {/* x labels — every 5th day plus the last */}
        {data.map((d, i) =>
          i % 5 === 0 || i === data.length - 1 ? (
            <text
              key={`t-${d.date}`}
              x={PADX + i * slot + slot / 2}
              y={H - 4}
              textAnchor="middle"
              fontSize={11}
              fill="var(--color-sand)"
              opacity={0.45}
            >
              {shortDay(d.date)}
            </text>
          ) : null,
        )}
      </svg>

      {active && (
        <div className="pointer-events-none absolute left-1/2 top-0 -translate-x-1/2 rounded-lg border border-sand/15 bg-slatedark/95 px-2.5 py-1 text-xs font-semibold shadow-lg">
          {formatMinutes(active.minutes)}
          <span className="ml-1.5 font-normal text-sand/50">{active.date}</span>
        </div>
      )}
    </div>
  );
}

/* ── Weekly area ─────────────────────────────────────────────────────── */

function smoothPath(pts: Array<[number, number]>): string {
  if (pts.length === 0) return '';
  const first = pts[0]!;
  if (pts.length < 3) return pts.map((p, i) => `${i ? 'L' : 'M'} ${p[0]} ${p[1]}`).join(' ');

  let d = `M ${first[0]} ${first[1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[i + 2] ?? p2;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${p2[0]} ${p2[1]}`;
  }
  return d;
}

export function AreaChart({
  data,
  tone = 'cobalt',
  height = 170,
}: {
  data: DailyPoint[];
  tone?: keyof typeof TONE;
  height?: number;
}) {
  const W = 720;
  const H = height;
  const PADX = 14;
  const PADY = 20;
  const innerW = W - PADX * 2;
  const innerH = H - PADY * 2;
  const max = niceMax(data.map((d) => d.minutes));
  const t = TONE[tone]!;
  const gid = useId();

  if (data.length < 2) return <Empty height={H} />;

  const pts = data.map((d, i) => {
    const x = PADX + (i / (data.length - 1)) * innerW;
    const y = PADY + innerH - (d.minutes / max) * innerH;
    return [x, y] as [number, number];
  });
  const line = smoothPath(pts);
  const area = `${line} L ${pts[pts.length - 1]![0]} ${PADY + innerH} L ${pts[0]![0]} ${PADY + innerH} Z`;

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: 'auto' }} role="img">
        <defs>
          <linearGradient id={`area-${gid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={t.fill} />
            <stop offset="100%" stopColor="transparent" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((f) => (
          <line
            key={f}
            x1={PADX}
            x2={W - PADX}
            y1={PADY + innerH * f}
            y2={PADY + innerH * f}
            stroke="var(--sf-line)"
            strokeWidth={1}
          />
        ))}
        <path d={area} fill={`url(#area-${gid})`} />
        <path
          d={line}
          fill="none"
          stroke={t.stroke}
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {pts.map((p, i) => (
          <circle key={i} cx={p[0]} cy={p[1]} r={2.6} fill="var(--color-slatedark)" stroke={t.stroke} strokeWidth={1.6} />
        ))}
        {data.map((d, i) =>
          i % 2 === 0 || i === data.length - 1 ? (
            <text
              key={`t-${d.date}`}
              x={PADX + (i / (data.length - 1)) * innerW}
              y={H - 4}
              textAnchor="middle"
              fontSize={11}
              fill="var(--color-sand)"
              opacity={0.45}
            >
              {d.date.slice(5).replace('-', '/')}
            </text>
          ) : null,
        )}
      </svg>
    </div>
  );
}

/* ── Hour-of-day histogram ───────────────────────────────────────────── */

export function HourHistogram({ data, height = 130 }: { data: number[]; height?: number }) {
  const W = 720;
  const H = height;
  const PADX = 14;
  const PADY = 14;
  const innerW = W - PADX * 2;
  const innerH = H - PADY * 2;
  const max = niceMax(data);
  const slot = innerW / 24;
  const barW = slot * 0.62;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: 'auto' }} role="img">
      {data.map((m, i) => {
        const h = (m / max) * innerH;
        return (
          <rect
            key={i}
            x={PADX + i * slot + (slot - barW) / 2}
            y={PADY + innerH - Math.max(2, h)}
            width={barW}
            height={Math.max(2, h)}
            rx={2}
            fill="var(--color-mint)"
            opacity={m > 0 ? 0.85 : 0.16}
          />
        );
      })}
      {[0, 6, 12, 18, 23].map((h) => (
        <text
          key={h}
          x={PADX + h * slot + slot / 2}
          y={H - 2}
          textAnchor="middle"
          fontSize={11}
          fill="var(--color-sand)"
          opacity={0.45}
        >
          {String(h).padStart(2, '0')}
        </text>
      ))}
    </svg>
  );
}

/* ── Ring + helpers ──────────────────────────────────────────────────── */

export function Ring({
  value,
  max,
  label,
  sub,
  size = 132,
}: {
  value: number;
  max: number;
  label: string;
  sub?: string;
  size?: number;
}) {
  const r = 54;
  const circ = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(1, max > 0 ? value / max : 0));
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg viewBox="0 0 128 128" className="h-full w-full -rotate-90">
        <circle cx="64" cy="64" r={r} fill="none" stroke="var(--sf-line)" strokeWidth={11} />
        <circle
          cx="64"
          cy="64"
          r={r}
          fill="none"
          stroke="var(--color-coral)"
          strokeWidth={11}
          strokeLinecap="round"
          strokeDasharray={`${circ * pct} ${circ}`}
        />
      </svg>
      <div className="absolute text-center">
        <p className="text-xl font-extrabold tabular-nums">{label}</p>
        {sub && <p className="text-[10px] font-semibold uppercase tracking-wide text-sand/45">{sub}</p>}
      </div>
    </div>
  );
}

function Empty({ height }: { height: number }) {
  return (
    <div
      className="grid place-items-center rounded-xl border border-dashed border-sand/15 text-xs text-sand/40"
      style={{ height }}
    >
      Not enough data yet
    </div>
  );
}

export function ChartCard({
  title,
  hint,
  right,
  children,
}: {
  title: string;
  hint?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="glass rounded-3xl p-4 shadow-lg">
      <header className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold tracking-tight">{title}</h3>
          {hint && <p className="mt-0.5 text-[11px] text-sand/45">{hint}</p>}
        </div>
        {right}
      </header>
      {children}
    </section>
  );
}
