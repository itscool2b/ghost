/**
 * The Graphite values code needs as numbers or hex strings: build steps rasterise brand images from
 * them (the website social card), and contrast is checked in tests. tokens.css is the source of
 * truth for styling; tokens.test.ts fails if the two drift.
 */

/** Solid colours, as lowercase `#rrggbb`, named after their `--g-*` custom property. */
export const GRAPHITE_COLORS = {
  bg: "#131211",
  "surface-1": "#181716",
  "surface-2": "#1c1b19",
  "surface-3": "#232220",
  "surface-4": "#292726",
  "line-faint": "#201f1d",
  line: "#2b2927",
  "line-strong": "#6e6b68",
  "fg-1": "#f6f5f3",
  "fg-2": "#adaaa6",
  "fg-3": "#979491",
  "fg-4": "#696663",
  "on-light": "#131211",
  primary: "#f6f5f3",
  "primary-hover": "#e2e0dd",
  "primary-active": "#cecbc7",
  volt: "#d6d4d0",
  green: "#5fd598",
  red: "#fd7772",
  "red-hover": "#fe938e",
  "diff-hunk": "#100f0e",
  selection: "#343230",
  focus: "#d6d4d0",
  "code-fg": "#d6d4d0",
  "code-bright": "#efedea",
  "code-dim": "#888582",
  "code-keyword": "#f89b8b",
  "code-string": "#91bef7",
  "code-number": "#c8aaf2",
  "code-function": "#efedea",
  "code-type": "#f89b8b",
  "code-builtin": "#f89b8b",
  "code-attr": "#efedea",
  "ansi-black": "#4f4c49",
  "ansi-red": "#fd7772",
  "ansi-green": "#5fd598",
  "ansi-yellow": "#e7cc76",
  "ansi-blue": "#80b3fd",
  "ansi-magenta": "#d2a0f1",
  "ansi-cyan": "#6ed4d7",
  "ansi-white": "#d6d4d0",
  "ansi-bright-black": "#888582",
  "ansi-bright-red": "#fe9b96",
  "ansi-bright-green": "#89e5b1",
  "ansi-bright-yellow": "#f4dd94",
  "ansi-bright-blue": "#a0c6ff",
  "ansi-bright-magenta": "#dfb9f8",
  "ansi-bright-cyan": "#98e4e6",
  "ansi-bright-white": "#efedea",
  "project-slate": "#8a98a6",
  "project-sand": "#a59e92",
  "project-sage": "#8c9c88",
  "project-clay": "#a88e80",
  "shade-near": "#080808",
  "shade-far": "#121212",
  hover: "#201f1d",
  selected: "#292726",
  outline: "#6e6b68",
  overlay: "#1c1b19",
  warning: "#e7cc76",
  "warning-tint": "#2c281d",
  "green-tint": "#1c2921",
  "red-tint": "#2f1e1d",
  "on-danger": "#171514",
  "code-bg": "#181716",
  "terminal-bg": "#131211",
  "terminal-fg": "#d6d4d0",
  "terminal-cursor": "#f6f5f3",
  "terminal-cursor-text": "#131211",
  "terminal-selection": "#343230",
  window: "#0e0d0c",
} as const;

/** Light counterpart, with the same semantic keys. */
export const GRAPHITE_LIGHT_COLORS = {
  bg: "#ffffff",
  "surface-1": "#ffffff",
  "surface-2": "#f9f8f6",
  "surface-3": "#f3f2ef",
  "surface-4": "#edebe7",
  "line-faint": "#efeeea",
  line: "#e6e4df",
  "line-strong": "#8b8985",
  "fg-1": "#1c1b19",
  "fg-2": "#51504c",
  "fg-3": "#686662",
  "fg-4": "#a09e99",
  "on-light": "#ffffff",
  primary: "#1c1b19",
  "primary-hover": "#373532",
  "primary-active": "#000000",
  volt: "#403e3a",
  green: "#146736",
  red: "#b32322",
  "red-hover": "#971b1a",
  "diff-hunk": "#f7f6f3",
  selection: "#e2e0db",
  focus: "#6f6d68",
  "code-fg": "#2b2926",
  "code-bright": "#1c1b19",
  "code-dim": "#66635e",
  "code-keyword": "#a32418",
  "code-string": "#1a57ad",
  "code-number": "#6e3ca3",
  "code-function": "#1c1b19",
  "code-type": "#a32418",
  "code-builtin": "#a32418",
  "code-attr": "#1c1b19",
  "ansi-black": "#2b2926",
  "ansi-red": "#b32322",
  "ansi-green": "#146736",
  "ansi-yellow": "#795200",
  "ansi-blue": "#2256bb",
  "ansi-magenta": "#763ba7",
  "ansi-cyan": "#006774",
  "ansi-white": "#56534e",
  "ansi-bright-black": "#66635e",
  "ansi-bright-red": "#901e1c",
  "ansi-bright-green": "#0d532a",
  "ansi-bright-yellow": "#6b4300",
  "ansi-bright-blue": "#1a469d",
  "ansi-bright-magenta": "#622f8c",
  "ansi-bright-cyan": "#005461",
  "ansi-bright-white": "#1c1b19",
  "project-slate": "#8a98a6",
  "project-sand": "#a59e92",
  "project-sage": "#8c9c88",
  "project-clay": "#a88e80",
  "shade-near": "#e4e4e7",
  "shade-far": "#f0f0f2",
  hover: "#f3f2ef",
  selected: "#edebe7",
  outline: "#8b8985",
  overlay: "#ffffff",
  warning: "#894700",
  "warning-tint": "#f6f0eb",
  "green-tint": "#ecf3ef",
  "red-tint": "#faf0f0",
  "on-danger": "#fbfaf8",
  "code-bg": "#f7f6f3",
  "terminal-bg": "#fbfaf8",
  "terminal-fg": "#2b2926",
  "terminal-cursor": "#1c1b19",
  "terminal-cursor-text": "#fbfaf8",
  "terminal-selection": "#e2e0db",
  window: "#f5f4f1",
} as const;

export const GRAPHITE_THEMES = { dark: GRAPHITE_COLORS, light: GRAPHITE_LIGHT_COLORS } as const;

export type GraphiteColor = keyof typeof GRAPHITE_COLORS;

/** Durations in ms, mirroring `--g-dur-*` (authored; see docs/design/visual-language.md). */
export const GRAPHITE_DURATIONS = {
  glide: 240,
  bloom: 2400,
  micro: 80,
  fast: 120,
  base: 160,
  letter: 250,
  panel: 180,
  settle: 120,
  row: 240,
  dim: 120,
  step: 180,
  headline: 240,
  reveal: 240,
  count: 240,
  tick: 1100,
  shimmer: 1400,
  glint: 3000,
  cycle: 3000,
  timer: 7500,
  exit: 120,
  wave: 80,
  ink: 560,
  dissolve: 320,
  found: 1600,
  flight: 640,
  arrive: 1100,
  land: 360,
  hover: 4800,
  blink: 5600,
} as const;

/** Staggers in ms, mirroring `--g-stagger*`. */
export const GRAPHITE_STAGGERS = { word: 0, letter: 0, row: 0 } as const;

/** Cubic-bezier control points, mirroring `--g-ease*`. */
export const GRAPHITE_EASINGS = {
  ease: [0.2, 0, 0, 1],
  out: [0.2, 0, 0, 1],
  quint: [0.2, 0, 0, 1],
  smooth: [0.2, 0, 0, 1],
  settle: [0.2, 0, 0, 1],
  soft: [0.2, 0, 0, 1],
  step: [0.2, 0, 0, 1],
  "in-out": [0.2, 0, 0, 1],
  reveal: [0.2, 0, 0, 1],
  in: [0.2, 0, 0, 1],
  glide: [0.32, 0.72, 0, 1],
  expo: [0.16, 1, 0.3, 1],
} as const satisfies Record<string, readonly [number, number, number, number]>;

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of a `#rrggbb` colour; NaN for anything else. */
export function relativeLuminance(hex: string): number {
  const match = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match?.[1]) return Number.NaN;
  const n = Number.parseInt(match[1], 16);
  return (
    0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
  );
}

/** WCAG contrast ratio between two `#rrggbb` colours, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
