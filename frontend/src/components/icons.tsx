/**
 * Hand-rolled SVG icon set. Everything is inline (no icon-font, no raster
 * logo) and drawn with the active theme's CSS variables, so logos and icons
 * re-colour themselves along with the rest of the UI.
 */
import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Svg({ size = 18, children, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {children}
    </svg>
  );
}

/* ── Brand ───────────────────────────────────────────────────────────── */

export function LogoMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      className={className}
      role="img"
      aria-label="SyncFocus"
    >
      <defs>
        <linearGradient id="sf-logo-ring" x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--color-coral)" />
          <stop offset="100%" stopColor="var(--color-cobalt)" />
        </linearGradient>
      </defs>
      <rect
        x="1.25"
        y="1.25"
        width="37.5"
        height="37.5"
        rx="12"
        fill="var(--color-slatedark)"
        stroke="var(--sf-line)"
        strokeWidth="1.5"
      />
      {/* timer arc, broken to read as "in progress" */}
      <circle
        cx="20"
        cy="20"
        r="10.5"
        stroke="url(#sf-logo-ring)"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeDasharray="49 17"
        transform="rotate(-50 20 20)"
      />
      {/* clock hands */}
      <path
        d="M20 13.5V20l4.4 2.7"
        stroke="var(--color-sand)"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* two synced peers on the orbit */}
      <circle cx="20" cy="5.6" r="2.4" fill="var(--color-coral)" />
      <circle cx="34.4" cy="20" r="2.4" fill="var(--color-mint)" />
    </svg>
  );
}

/** Mark + wordmark, the one true lockup. */
export function Logo({ size = 32, showWordmark = true }: { size?: number; showWordmark?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <LogoMark size={size} />
      {showWordmark && (
        <span className="text-[1.05em] font-extrabold leading-none tracking-tight text-sand">
          SyncFocus
        </span>
      )}
    </span>
  );
}

/* ── Generic ─────────────────────────────────────────────────────────── */

export const FlameIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3c1.5 3 4.5 4.4 4.5 8a4.5 4.5 0 0 1-9 0c0-1.5.6-2.4 1.5-3.3" />
    <path d="M12 21a5 5 0 0 0 5-5c0-2-1-3.4-2.2-4.7" />
  </Svg>
);

export const TrophyIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M7 4h10v5a5 5 0 0 1-10 0V4Z" />
    <path d="M7 5H4v2a3 3 0 0 0 3 3M17 5h3v2a3 3 0 0 1-3 3" />
    <path d="M12 14v4M9 20h6" />
  </Svg>
);

/** Podium medal; `rank` picks the metal (1 gold, 2 silver, 3 bronze). */
export function ChatIcon({ size = 18, ...rest }: IconProps) {
  return (
    <Svg size={size} {...rest}>
      <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v6a2.5 2.5 0 0 1-2.5 2.5H9l-4 3.5V6.5Z" />
    </Svg>
  );
}

export function MedalIcon({ rank, size = 20, ...rest }: IconProps & { rank: number }) {
  const metal = rank === 1 ? '#F5C451' : rank === 2 ? '#CBD5E1' : '#D08B5B';
  return (
    <Svg size={size} strokeWidth={1.6} {...rest}>
      <path d="M7.5 3.5 11 10M16.5 3.5 13 10" stroke={metal} />
      <circle cx="12" cy="15" r="6" fill={metal} stroke={metal} />
      <circle cx="12" cy="15" r="3.1" stroke="rgba(0,0,0,0.35)" />
    </Svg>
  );
}

export const ChartIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
  </Svg>
);

export const UserIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="8.5" r="3.5" />
    <path d="M5 20a7 7 0 0 1 14 0" />
  </Svg>
);

export const PaletteIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-1 2-2s-.6-2-2-2h-1a2 2 0 0 1 0-4h5a4 4 0 0 0 4-4c0-3.3-3.6-6-8-6Z" />
    <circle cx="8" cy="10" r="1.1" fill="currentColor" />
    <circle cx="12" cy="7.5" r="1.1" fill="currentColor" />
    <circle cx="16" cy="10" r="1.1" fill="currentColor" />
  </Svg>
);

export const ImageIcon = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3" y="4.5" width="18" height="15" rx="3" />
    <circle cx="8.5" cy="10" r="1.6" />
    <path d="m4 17 4.5-4.5L13 17M14 15l2-2 4 4" />
  </Svg>
);

export const PlusIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 5v14M5 12h14" />
  </Svg>
);

export const GridIcon = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3.5" y="3.5" width="7" height="7" rx="2" />
    <rect x="13.5" y="3.5" width="7" height="7" rx="2" />
    <rect x="3.5" y="13.5" width="7" height="7" rx="2" />
    <rect x="13.5" y="13.5" width="7" height="7" rx="2" />
  </Svg>
);

export const SlidersIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 6h14M5 12h14M5 18h14" />
    <circle cx="9" cy="6" r="2" fill="var(--color-slatelight)" />
    <circle cx="15" cy="12" r="2" fill="var(--color-slatelight)" />
    <circle cx="8" cy="18" r="2" fill="var(--color-slatelight)" />
  </Svg>
);

/** Zen mode — collapse the page to a single docked timer. */
export const ZenIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8" />
    <path d="M12 7.5V12l3 1.8" />
    <path d="M2.5 2.5l3 3M21.5 2.5l-3 3M2.5 21.5l3-3M21.5 21.5l-3-3" />
  </Svg>
);

/** Share — publish a palette under a code others can import. */
export const ShareIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="17.5" cy="6" r="2.5" />
    <circle cx="6.5" cy="12" r="2.5" />
    <circle cx="17.5" cy="18" r="2.5" />
    <path d="m9 10.7 6-3.4M9 13.3l6 3.4" />
  </Svg>
);

/** Import — pull a shared palette into your library. */
export const DownloadIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3v10.5" />
    <path d="m8 10 4 4 4-4" />
    <path d="M4.5 17.5v1.5a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-1.5" />
  </Svg>
);

/** Save the current palette to your library. */
export const BookmarkIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6.5 4h11a1 1 0 0 1 1 1v15l-6.5-4-6.5 4V5a1 1 0 0 1 1-1Z" />
  </Svg>
);

export const TrashIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4.5 6.5h15M9.5 6.5v-2h5v2M6.5 6.5 7.5 20h9l1-13.5" />
  </Svg>
);

export const CopyIcon = (p: IconProps) => (
  <Svg {...p}>
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3" />
  </Svg>
);

export const CloseIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6 6l12 12M18 6 6 18" />
  </Svg>
);

export const ResetIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 12a8 8 0 1 0 2.6-5.9" />
    <path d="M4 4v4.5h4.5" />
  </Svg>
);

export const CheckIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="m5 12.5 4.5 4.5L19 7" />
  </Svg>
);

export const PlayIcon = (p: IconProps) => (
  <Svg fill="currentColor" stroke="none" {...p}>
    <path d="M8 5.2v13.6a1 1 0 0 0 1.53.85l10.7-6.8a1 1 0 0 0 0-1.7L9.53 4.35A1 1 0 0 0 8 5.2Z" />
  </Svg>
);

export const PauseIcon = (p: IconProps) => (
  <Svg fill="currentColor" stroke="none" {...p}>
    <rect x="7" y="4.5" width="3.6" height="15" rx="1.3" />
    <rect x="13.4" y="4.5" width="3.6" height="15" rx="1.3" />
  </Svg>
);

export const SkipIcon = (p: IconProps) => (
  <Svg fill="currentColor" stroke="none" {...p}>
    <path d="M6 5.4v13.2a1 1 0 0 0 1.52.85l9.1-6.6a1 1 0 0 0 0-1.7l-9.1-6.6A1 1 0 0 0 6 5.4Z" />
    <rect x="17.4" y="4.8" width="2.8" height="14.4" rx="1.2" />
  </Svg>
);

export const ArrowLeftIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M15 5l-7 7 7 7" />
  </Svg>
);

export const EyeOffIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 4l16 16" />
    <path d="M9.9 5.2A9.7 9.7 0 0 1 12 5c5 0 8.6 4 9.8 7-0.4 1.1-1.2 2.4-2.3 3.5M6.5 7.6C4.6 8.9 3.3 10.7 2.2 12c1.2 3 4.8 7 9.8 7 1.6 0 3-.4 4.3-1.1" />
    <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
  </Svg>
);

export const MoveIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3v18M3 12h18M12 3 9.5 5.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5" />
  </Svg>
);

export const CrownIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 8l3.5 3L12 5.5 16.5 11 20 8l-1.2 9.5H5.2L4 8Z" />
  </Svg>
);

export const FriendshipIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="9" cy="9" r="3.2" />
    <path d="M3.5 19a5.5 5.5 0 0 1 11 0" />
    <path d="M16 6.5a3.2 3.2 0 0 1 0 6M17 19a5.5 5.5 0 0 0-2-4.3" />
  </Svg>
);
