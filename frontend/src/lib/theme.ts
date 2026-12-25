import type { CustomTheme, ThemeId } from '@syncfocus/shared';

/**
 * Theme engine.
 *
 * Tailwind v4 compiles every colour utility to `var(--color-<name>)`, so
 * re-theming the whole app is just a matter of rewriting those custom
 * properties on `<html>` — no rebuild, no component changes. Each theme also
 * supplies the semantic surface variables (`--sf-*`) that the `.glass`
 * utilities and the page backdrop consume.
 */

export interface ThemeDef {
  id: ThemeId;
  label: string;
  /** Drives `color-scheme` (native form controls, scrollbars). */
  scheme: 'dark' | 'light';
  /** Three swatches for the picker tile. */
  swatch: [string, string, string];
  vars: Record<string, string>;
}

function hexToRgba(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = Number.parseInt(full, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Mix a hex toward white (t>0) or black (t<0); t in [-1, 1]. */
export function shade(hex: string, t: number): string {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = Number.parseInt(full, 16);
  const to = t >= 0 ? 255 : 0;
  const p = Math.abs(t);
  const ch = (shift: number) => {
    const c = (n >> shift) & 255;
    return Math.round(c + (to - c) * p);
  };
  return `#${[16, 8, 0].map((s) => ch(s).toString(16).padStart(2, '0')).join('')}`;
}

/** Glow layers used as the page backdrop, tinted from the theme accents. */
function pageGlow(accent: string, accent2: string, cobalt?: string): string {
  const third = cobalt ?? accent2;
  return [
    `radial-gradient(900px 600px at 12% -8%, ${hexToRgba(cobalt ?? accent2, 0.18)}, transparent 60%)`,
    `radial-gradient(760px 520px at 96% 4%, ${hexToRgba(accent, 0.16)}, transparent 58%)`,
    `radial-gradient(700px 700px at 50% 118%, ${hexToRgba(third, 0.12)}, transparent 60%)`,
  ].join(', ');
}

interface Palette {
  bg: string;
  dark: string;
  light: string;
  text: string;
  accent: string;
  accent2: string;
  cobalt: string;
}

/** Build the full variable map for a palette (shared by presets + custom). */
export function paletteToVars(p: Palette, scheme: 'dark' | 'light'): Record<string, string> {
  const panelAlpha = scheme === 'dark' ? 0.68 : 0.72;
  const softAlpha = scheme === 'dark' ? 0.42 : 0.5;
  const lineAlpha = scheme === 'dark' ? 0.12 : 0.14;
  return {
    '--color-slatebg': p.bg,
    '--color-slatedark': p.dark,
    '--color-slatelight': p.light,
    '--color-sand': p.text,
    '--color-coral': p.accent,
    '--color-mint': p.accent2,
    '--color-cobalt': p.cobalt,
    '--sf-panel': hexToRgba(p.dark, panelAlpha),
    '--sf-panel-soft': hexToRgba(p.dark, softAlpha),
    '--sf-line': hexToRgba(p.text, lineAlpha),
    '--sf-line-soft': hexToRgba(p.text, lineAlpha * 0.66),
    '--sf-shadow': hexToRgba(scheme === 'dark' ? '#000000' : p.dark, scheme === 'dark' ? 0.55 : 0.22),
    '--sf-page': pageGlow(p.accent, p.accent2, p.cobalt),
    'color-scheme': scheme,
  };
}

function preset(
  id: ThemeId,
  label: string,
  scheme: 'dark' | 'light',
  p: Palette,
): ThemeDef {
  return {
    id,
    label,
    scheme,
    swatch: [p.accent, p.accent2, p.bg],
    vars: paletteToVars(p, scheme),
  };
}

export const THEMES: ThemeDef[] = [
  preset('midnight', 'Midnight', 'dark', {
    bg: '#373B44',
    dark: '#2C2F37',
    light: '#424752',
    text: '#E8D5B7',
    accent: '#F85931',
    accent2: '#A7DBD8',
    cobalt: '#2575FC',
  }),
  preset('ember', 'Ember', 'dark', {
    bg: '#2A1E1A',
    dark: '#1F1512',
    light: '#3A2A23',
    text: '#F3E1CE',
    accent: '#FF7A45',
    accent2: '#FFC46B',
    cobalt: '#E4572E',
  }),
  preset('ocean', 'Ocean', 'dark', {
    bg: '#0B2233',
    dark: '#081A27',
    light: '#12324A',
    text: '#D6EAF5',
    accent: '#22D3EE',
    accent2: '#7DD3FC',
    cobalt: '#2563EB',
  }),
  preset('forest', 'Forest', 'dark', {
    bg: '#101F18',
    dark: '#0B1712',
    light: '#1A3126',
    text: '#DDEBD9',
    accent: '#4ADE80',
    accent2: '#A3E635',
    cobalt: '#14B8A6',
  }),
  preset('rose', 'Rose', 'dark', {
    bg: '#2A1520',
    dark: '#1F0F18',
    light: '#3C1F2E',
    text: '#F6DCE6',
    accent: '#FB7185',
    accent2: '#F0ABFC',
    cobalt: '#C084FC',
  }),
  preset('nebula', 'Nebula', 'dark', {
    bg: '#1B1035',
    dark: '#130A28',
    light: '#2A1B4D',
    text: '#E6DFFA',
    accent: '#A855F7',
    accent2: '#22D3EE',
    cobalt: '#6366F1',
  }),
  preset('carbon', 'Carbon', 'dark', {
    bg: '#16181C',
    dark: '#0E1013',
    light: '#22262C',
    text: '#CBD5E1',
    accent: '#F1F5F9',
    accent2: '#94A3B8',
    cobalt: '#64748B',
  }),
  preset('daylight', 'Daylight', 'light', {
    bg: '#F3EFE7',
    dark: '#FFFFFF',
    light: '#E7E0D3',
    text: '#2E2A24',
    accent: '#E4572E',
    accent2: '#0E9F94',
    cobalt: '#2563EB',
  }),
];

export const THEME_BY_ID = new Map(THEMES.map((t) => [t.id, t]));

export const DEFAULT_CUSTOM: CustomTheme = {
  bg: '#252A33',
  panel: '#1B1F26',
  text: '#EAD9C0',
  accent: '#FF6B9D',
  accent2: '#5EEAD4',
};

/** Turn a user-authored palette into a theme definition. */
export function customThemeDef(c: CustomTheme): ThemeDef {
  const scheme: 'dark' | 'light' = luminance(c.bg) > 0.55 ? 'light' : 'dark';
  return {
    id: 'custom',
    label: 'Custom',
    scheme,
    swatch: [c.accent, c.accent2, c.bg],
    vars: paletteToVars(
      {
        bg: c.bg,
        dark: c.panel,
        light: shade(c.panel, scheme === 'dark' ? 0.14 : -0.06),
        text: c.text,
        accent: c.accent,
        accent2: c.accent2,
        cobalt: mix(c.accent, c.accent2, 0.5),
      },
      scheme,
    ),
  };
}

function mix(a: string, b: string, t: number): string {
  const pa = parseInt(a.replace('#', ''), 16);
  const pb = parseInt(b.replace('#', ''), 16);
  const ch = (s: number) => {
    const ca = (pa >> s) & 255;
    const cb = (pb >> s) & 255;
    return Math.round(ca + (cb - ca) * t);
  };
  return `#${[16, 8, 0].map((s) => ch(s).toString(16).padStart(2, '0')).join('')}`;
}

/** Relative luminance of a hex colour (0..1) — cheap, sRGB-approx. */
export function luminance(hex: string): number {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = Number.parseInt(full, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => c / 255);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** Every variable a theme writes, so switching can clear the previous set. */
export const THEME_VARS = [
  '--color-slatebg',
  '--color-slatedark',
  '--color-slatelight',
  '--color-sand',
  '--color-coral',
  '--color-mint',
  '--color-cobalt',
  '--sf-panel',
  '--sf-panel-soft',
  '--sf-line',
  '--sf-line-soft',
  '--sf-shadow',
  '--sf-page',
  'color-scheme',
] as const;

export function resolveTheme(id: ThemeId, custom: CustomTheme | null): ThemeDef {
  if (id === 'custom') return customThemeDef(custom ?? DEFAULT_CUSTOM);
  return THEME_BY_ID.get(id) ?? THEMES[0]!;
}

export function applyTheme(def: ThemeDef, root: HTMLElement = document.documentElement) {
  for (const key of THEME_VARS) {
    const val = def.vars[key];
    if (val === undefined) root.style.removeProperty(key);
    else root.style.setProperty(key, val);
  }
  root.dataset.theme = def.id;
  root.dataset.scheme = def.scheme;
}
