/**
 * Background presets. A background is stored as an opaque string so it can
 * round-trip through the prefs API:
 *
 *   null              → solid theme backdrop
 *   `preset:<id>`     → legacy preset id (falls back to the solid theme)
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

export const BACKGROUNDS: BackgroundPreset[] = [
  {
    id: 'none',
    label: 'Solid theme',
    css: '', // sentinel — resolved to the solid theme backdrop
  },
];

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
  if (!bg || bg.startsWith('preset:')) {
    return { image: themePage, size: undefined, opaque: false };
  }

  const href = bg.startsWith('url:') ? bg.slice(4) : bg.startsWith('data:') ? bg : null;
  if (!href) return { image: themePage, size: undefined, opaque: false };

  const image = `url("${href.replace(/"/g, '\\"')}")`;
  // Zen mode has almost no foreground chrome, so let the wallpaper shine
  // through untouched instead of dimming it behind a veil.
  if (unobstructed) return { image, size: 'cover', opaque: false };

  // Photographic backdrops get a solid veil via the data-bg hook so
  // foreground text keeps contrast.
  return { image, size: 'cover', opaque: true };
}

export const MAX_UPLOAD_BYTES = 10_000_000; // 10 MB before base64 inflation
