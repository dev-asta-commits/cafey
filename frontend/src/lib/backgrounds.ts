/**
 * Background presets. A background is stored as an opaque string so it can
 * round-trip through the prefs API:
 *
 *   null              → let the theme's own glow show through
 *   `preset:<id>`     → one of the CSS recipes below
 *   `url:<href>`      → an external image
 *   `data:<base64>`   → an uploaded image (inlined)
 *
 * Everything is resolved to a single `background-image` value and written to
 * `--sf-page`, so the page backdrop is styled in exactly one place.
 */

export interface BackgroundPreset {
  id: string;
  label: string;
  css: string;
}

const c = (v: string, a: number) => `color-mix(in oklab, ${v} ${a * 100}%, transparent)`;

export const BACKGROUNDS: BackgroundPreset[] = [
  {
    id: 'none',
    label: 'Theme glow',
    css: '', // sentinel — resolved to the theme default
  },
  {
    id: 'aurora',
    label: 'Aurora',
    css: [
      `radial-gradient(1200px 800px at 15% 0%, ${c('var(--color-mint)', 0.35)}, transparent 60%)`,
      `radial-gradient(900px 700px at 85% 10%, ${c('var(--color-cobalt)', 0.4)}, transparent 60%)`,
      `radial-gradient(1000px 900px at 50% 110%, ${c('var(--color-coral)', 0.3)}, transparent 62%)`,
    ].join(', '),
  },
  {
    id: 'mesh',
    label: 'Mesh',
    css: [
      `radial-gradient(600px 600px at 20% 20%, ${c('var(--color-coral)', 0.5)}, transparent 70%)`,
      `radial-gradient(700px 700px at 80% 30%, ${c('var(--color-cobalt)', 0.45)}, transparent 70%)`,
      `radial-gradient(800px 800px at 65% 85%, ${c('var(--color-mint)', 0.35)}, transparent 70%)`,
      `radial-gradient(500px 500px at 10% 90%, ${c('var(--color-mint)', 0.3)}, transparent 70%)`,
    ].join(', '),
  },
  {
    id: 'depth',
    label: 'Depth',
    css: [
      `radial-gradient(120% 90% at 50% -20%, ${c('var(--color-cobalt)', 0.45)}, transparent 60%)`,
      `linear-gradient(180deg, transparent 40%, ${c('var(--color-slatedark)', 0.9)} 100%)`,
    ].join(', '),
  },
  {
    id: 'grid',
    label: 'Grid',
    css: [
      `linear-gradient(${c('var(--color-sand)', 0.09)} 1px, transparent 1px)`,
      `linear-gradient(90deg, ${c('var(--color-sand)', 0.09)} 1px, transparent 1px)`,
      `radial-gradient(900px 600px at 50% -10%, ${c('var(--color-cobalt)', 0.3)}, transparent 60%)`,
    ].join(', '),
  },
  {
    id: 'dots',
    label: 'Dots',
    css: [
      `radial-gradient(${c('var(--color-sand)', 0.16)} 1.5px, transparent 1.6px)`,
      `radial-gradient(900px 600px at 80% 0%, ${c('var(--color-coral)', 0.28)}, transparent 60%)`,
    ].join(', '),
  },
  {
    id: 'streaks',
    label: 'Streaks',
    css: [
      `repeating-linear-gradient(115deg, ${c('var(--color-mint)', 0.14)} 0 2px, transparent 2px 26px)`,
      `repeating-linear-gradient(115deg, ${c('var(--color-cobalt)', 0.12)} 0 2px, transparent 2px 58px)`,
      `radial-gradient(900px 700px at 20% 100%, ${c('var(--color-coral)', 0.25)}, transparent 60%)`,
    ].join(', '),
  },
];

/** Sizes that pair with each preset (grid/dots need tiling, the rest cover). */
const PRESET_SIZE: Record<string, string> = {
  grid: '44px 44px, 44px 44px, cover',
  dots: '26px 26px, cover',
  streaks: 'auto, auto, cover',
};

export const BACKGROUND_BY_ID = new Map(BACKGROUNDS.map((b) => [b.id, b]));

export interface ResolvedBackground {
  image: string | undefined;
  size: string | undefined;
  /** True when we should stop the theme glow from painting. */
  opaque: boolean;
}

/**
 * @param bg   stored background string
 * @param themePage  the active theme's own `background-image`
 * @param unobstructed  show the raw image with no scrim or page veil (zen mode)
 */
export function resolveBackground(
  bg: string | null,
  themePage: string,
  unobstructed = false,
): ResolvedBackground {
  if (!bg) return { image: themePage, size: undefined, opaque: false };

  if (bg.startsWith('preset:')) {
    const id = bg.slice(7);
    const preset = BACKGROUND_BY_ID.get(id);
    if (!preset || !preset.css) return { image: themePage, size: undefined, opaque: false };
    return { image: preset.css, size: PRESET_SIZE[id], opaque: false };
  }

  const href = bg.startsWith('url:') ? bg.slice(4) : bg.startsWith('data:') ? bg : null;
  if (!href) return { image: themePage, size: undefined, opaque: false };

  const image = `url("${href.replace(/"/g, '\\"')}")`;
  // Zen mode has almost no foreground chrome, so let the wallpaper shine
  // through untouched instead of dimming it behind a scrim and veil.
  if (unobstructed) return { image, size: 'cover', opaque: false };

  // Photographic backdrops get a scrim so foreground text keeps contrast.
  const scrim = `linear-gradient(var(--sf-panel), var(--sf-panel))`;
  return { image: `${scrim}, ${image}`, size: 'cover, cover', opaque: true };
}

export const MAX_UPLOAD_BYTES = 10_000_000; // 10 MB before base64 inflation
