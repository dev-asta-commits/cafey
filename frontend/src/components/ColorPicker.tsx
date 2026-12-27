import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { CheckIcon } from './icons';

const PRESETS = [
  '#2c2f37',
  '#1f2228',
  '#111827',
  '#3b2f2f',
  '#2d3a2e',
  '#2e2a4a',
  '#3a3f4b',
  '#f4e9d8',
  '#e8dfd1',
  '#f4f1ea',
  '#ffffff',
  '#14161a',
  '#ff6b5e',
  '#f97316',
  '#f59e0b',
  '#eab308',
  '#22c55e',
  '#14b8a6',
  '#3b82f6',
  '#6366f1',
  '#a855f7',
  '#ec4899',
];

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

function normalizeHex(value: string): string {
  const raw = value.trim().replace('#', '');
  if (/^[0-9a-fA-F]{6}$/.test(raw)) return `#${raw.toLowerCase()}`;
  if (/^[0-9a-fA-F]{3}$/.test(raw)) {
    return `#${raw
      .split('')
      .map((c) => c + c)
      .join('')
      .toLowerCase()}`;
  }
  return '#000000';
}

function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const value = normalizeHex(hex);
  const r = parseInt(value.slice(1, 3), 16) / 255;
  const g = parseInt(value.slice(3, 5), 16) / 255;
  const b = parseInt(value.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;

  let h = 0;
  if (delta !== 0) {
    if (max === r) h = ((g - b) / delta) % 6;
    else if (max === g) h = (b - r) / delta + 2;
    else h = (r - g) / delta + 4;
    h *= 60;
    if (h < 0) h += 360;
  }

  return { h, s: max === 0 ? 0 : delta / max, v: max };
}

function hsvToHex(h: number, s: number, v: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp01(s);
  const val = clamp01(v);
  const c = val * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = val - c;

  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  const channel = (n: number) =>
    Math.round((n + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${channel(r)}${channel(g)}${channel(b)}`;
}

type Props = {
  label: string;
  hint: string;
  value: string;
  onChange: (hex: string) => void;
};

export function ColorPicker({ label, hint, value, onChange }: Props) {
  const normalized = normalizeHex(value);
  const [open, setOpen] = useState(false);
  const [hsv, setHsv] = useState(() => hexToHsv(normalized));
  const [hexText, setHexText] = useState(normalized.toUpperCase());
  const lastEmitted = useRef<string | null>(null);

  // Sync local controls when the colour changes from outside the picker
  // (for example, typing in the hex field, applying a preset palette, or reset).
  useEffect(() => {
    const next = normalizeHex(value);
    setHexText(next.toUpperCase());
    if (lastEmitted.current === next) return;
    lastEmitted.current = null;
    setHsv(hexToHsv(next));
  }, [value]);

  function emit(next: { h: number; s: number; v: number }) {
    const hex = hsvToHex(next.h, next.s, next.v);
    lastEmitted.current = hex;
    setHsv(next);
    onChange(hex);
  }

  function updateSv(e: ReactPointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const s = clamp01((e.clientX - rect.left) / rect.width);
    const v = 1 - clamp01((e.clientY - rect.top) / rect.height);
    emit({ ...hsv, s, v });
  }

  function updateHue(e: ReactPointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = clamp01((e.clientX - rect.left) / rect.width);
    emit({ ...hsv, h: ratio * 360 });
  }

  function onSvPointer(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.buttons === 0 && e.type !== 'pointerdown') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateSv(e);
  }

  function onHuePointer(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.buttons === 0 && e.type !== 'pointerdown') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateHue(e);
  }

  function onHexInput(next: string) {
    setHexText(next.toUpperCase());
    if (/^#[0-9a-fA-F]{6}$/.test(next)) {
      const hex = normalizeHex(next);
      lastEmitted.current = hex;
      setHsv(hexToHsv(hex));
      onChange(hex);
    }
  }

  return (
    <div className="rounded-xl border border-sand/10 bg-slatebg/40">
      <div className="flex items-center gap-3 p-2.5">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-label={`Pick ${label.toLowerCase()} colour`}
          aria-expanded={open}
          className="h-9 w-9 shrink-0 cursor-pointer rounded-lg border border-sand/20 shadow-inner ring-offset-1 ring-offset-slatedark transition hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coral"
          style={{ background: normalized }}
        />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">{label}</span>
          <span className="block text-[0.6875rem] text-sand/40">{hint}</span>
        </span>
        <input
          value={hexText}
          onChange={(e) => onHexInput(e.target.value)}
          onBlur={() => setHexText(normalized.toUpperCase())}
          aria-label={`${label} hex colour`}
          spellCheck={false}
          maxLength={7}
          className="w-24 rounded-lg border border-sand/12 bg-slatebg/60 px-2 py-1 font-mono text-xs uppercase outline-none focus:border-coral/50"
        />
      </div>

      {open && (
        <div className="space-y-3 border-t border-sand/10 p-2.5">
          <div
            role="slider"
            aria-label={`${label} saturation and brightness`}
            aria-valuetext={normalized}
            tabIndex={0}
            onPointerDown={onSvPointer}
            onPointerMove={onSvPointer}
            className="relative h-28 w-full cursor-crosshair touch-none select-none overflow-hidden rounded-lg border border-sand/15"
            style={{
              background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h} 100% 50%))`,
            }}
          >
            <span
              className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.55)]"
              style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }}
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between text-[0.6875rem] text-sand/45">
              <span className="font-bold uppercase tracking-wide">Hue</span>
              <span className="font-mono">{Math.round(hsv.h)}°</span>
            </div>
            <div
              role="slider"
              aria-label={`${label} hue`}
              aria-valuemin={0}
              aria-valuemax={360}
              aria-valuenow={Math.round(hsv.h)}
              tabIndex={0}
              onPointerDown={onHuePointer}
              onPointerMove={onHuePointer}
              className="relative h-3 w-full cursor-pointer touch-none select-none rounded-full border border-sand/15"
              style={{
                background:
                  'linear-gradient(to right, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)',
              }}
            >
              <span
                className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.55)]"
                style={{ left: `${(hsv.h / 360) * 100}%` }}
              />
            </div>
          </div>

          <div>
            <span className="text-[0.6875rem] font-bold uppercase tracking-wide text-sand/45">
              Presets
            </span>
            <div className="mt-2 grid grid-cols-8 gap-1.5">
              {PRESETS.map((preset) => {
                const active = normalized === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    title={preset.toUpperCase()}
                    aria-label={`Use colour ${preset.toUpperCase()}`}
                    onClick={() => {
                      lastEmitted.current = preset;
                      setHsv(hexToHsv(preset));
                      onChange(preset);
                    }}
                    className={`relative aspect-square w-full rounded-md border transition hover:scale-110 ${
                      active ? 'border-white ring-2 ring-coral' : 'border-black/30'
                    }`}
                    style={{ background: preset }}
                  >
                    {active && (
                      <CheckIcon
                        size={12}
                        className="pointer-events-none absolute inset-0 m-auto text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.9)]"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between">
            <span className="font-mono text-xs text-sand/55">{normalized.toUpperCase()}</span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="flex items-center gap-1 rounded-lg bg-coral px-2.5 py-1 text-[0.6875rem] font-bold text-on-accent transition hover:brightness-110"
            >
              <CheckIcon size={12} />
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
