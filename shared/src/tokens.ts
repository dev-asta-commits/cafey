export const tokens = {
  colors: {
    mint: '#A7DBD8', // success / live / break / secondary accent
    coral: '#F85931', // primary CTA / focus ring / solo / streak
    sand: '#E8D5B7', // body text on dark / borders (low opacity)
    cobalt: '#2575FC', // group mode / chat bubbles / join actions
    slatebg: '#373B44', // page background base
    slatedark: '#2C2F37', // panels / cards
    slatelight: '#424752', // hover / raised surfaces
  },
  surfaces: {
    glass: 'rgba(44,47,55,0.68)',
    glassBlur: '14px',
    glassBorder: 'rgba(232,213,183,0.12)',
  },
  fonts: {
    sans: '"Plus Jakarta Sans", system-ui, sans-serif',
    mono: '"JetBrains Mono", monospace',
  },
  /** SVG timer ring geometry. */
  ring: {
    radius: 112,
    strokeWidth: 12,
    /** 2πr */
    circumference: 2 * Math.PI * 112, // ≈703.72
    rotation: '-90deg',
    transition: '0.6s linear',
  },
} as const;

export type Tokens = typeof tokens;
