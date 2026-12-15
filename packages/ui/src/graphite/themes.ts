/**
 * Desktop themes. Ghost is the app's own theme and comes in colorways (owner, 9 December 2026:
 * "our own theme ... the ghost theme ... gonna be colorways"): Ghost itself, which is the base
 * palette in tokens.css under the stored id `aura`, then Void, Bone, Obsidian, Moss and Orchid.
 * Then the classics, editor palettes worn whole (owner, 14 December 2026: Gruvbox "all around,
 * every minute detail"), and one theme per supported agent (owner, 3 November 2026). A theme is a palette layer
 * over the Graphite tokens, independent of the appearance: each has a dark and a light set, so
 * System, Light and Dark keep working. It changes colour only, never type, spacing or motion, and
 * it adds no glow.
 *
 * A colorway keeps the button that acts in ink (white on dark, black on light) and wears its
 * colour small: the focus ring, selected text, the caret, links, a mark that needs you. An agent's
 * theme may fill its primary button with the agent's colour. A classic keeps the button in its own
 * ink too, and may set every colour that means something as its source draws it: the terminal's
 * sixteen, status and diffs, every kind of code and the project dots.
 *
 * This file is the source of truth. `themes.css` is generated from it (`node
 * packages/ui/scripts/write-themes.mts`), and themes.test.ts fails if the two drift or if any
 * theme misses the contrast the base palette keeps.
 */

/**
 * Every theme: Ghost first (the base palette itself, which sets no overrides), its colorways, then
 * the agents'. The ids are stored in profiles and sent to paired devices; never rename one.
 */
export const THEME_IDS = [
  "aura",
  "void",
  "bone",
  "obsidian",
  "moss",
  "orchid",
  "gruvbox",
  "claude",
  "codex",
  "grok",
  "pi",
  "antigravity",
  "cursor",
  "opencode",
  "oh_my_pi",
  "hermes",
] as const;
export type ThemeId = (typeof THEME_IDS)[number];

/** One appearance of a theme: the few colours everything else derives from. */
export interface ThemeSeed {
  /** The page, then surfaces 1 to 4 (dark: each lighter than the last). */
  readonly bg: string;
  readonly surfaces: readonly [string, string, string, string];
  /** Faint, ordinary and strong lines; the strong one also outlines controls. */
  readonly lines: readonly [string, string, string];
  /** Text from primary to disabled. */
  readonly fg: readonly [string, string, string, string];
  /** Filled controls: rest, hover, pressed, and the label on all three. */
  readonly primary: readonly [string, string, string];
  readonly onPrimary: string;
  /** The theme's mark: focus rings and the volt accent. */
  readonly accent: string;
  /**
   * What fills and hairlines are cut from, at set strengths: the first text colour unless a theme
   * names a more tinted one, so its edges and quiet fills carry its hue instead of a grey.
   */
  readonly ink?: string;
  /** Selected text and rows. */
  readonly selection: string;
  /** The opaque window under the glass. */
  readonly window: string;
  /** RGB channels of the solid pane and of what is raised off it (the message box, menus). */
  readonly glass: {
    readonly layer: readonly [number, number, number];
    readonly pop: readonly [number, number, number];
  };
  /**
   * Syntax colours that carry the theme in code. A kind the seed leaves out takes the colour it
   * has always shared: types and built-ins the keyword's, attributes the bright code text, a
   * function the first text, a comment the third.
   */
  readonly code: {
    readonly keyword: string;
    readonly string: string;
    readonly number: string;
    readonly function?: string;
    readonly type?: string;
    readonly attr?: string;
    readonly builtin?: string;
    readonly comment?: string;
  };
  /**
   * A classic's own colours for what the base palette otherwise keeps. Each is optional; left out,
   * the base palette's stays. The terminal's sixteen, in xterm's order (black, red, green, yellow,
   * blue, magenta, cyan, white, then the bright eight).
   */
  readonly ansi?: readonly string[];
  /** The terminal's ground and text, when they are not the code card's. */
  readonly terminal?: { readonly bg: string; readonly fg: string };
  /**
   * Status: what works, what failed (and under the hand) and what waits, and the label on the
   * destructive fill. Their tints and the diff's lines and words are cut from them.
   */
  readonly status?: {
    readonly green: string;
    readonly red: string;
    readonly redHover: string;
    readonly warning: string;
    readonly onDanger: string;
  };
  /** The four project dots: slate, sand, sage and clay, in the theme's own hues. */
  readonly projects?: readonly [string, string, string, string];
}

export interface ThemeDefinition {
  readonly id: Exclude<ThemeId, "aura">;
  /** The name Settings shows. */
  readonly name: string;
  /** A colorway of Ghost's own theme, a classic editor palette, or an agent's theme. */
  readonly family: "ghost" | "classic" | "agent";
  /** One sentence Settings shows under the theme's name. */
  readonly blurb: string;
  /** An agent theme's agent, whose mark Settings shows beside it (`AgentMark`'s id). */
  readonly agent?: string;
  readonly dark: ThemeSeed;
  readonly light: ThemeSeed;
}

/** The name of the base palette, the first colorway, which has no entry in `THEMES`. */
export const BASE_THEME_NAME = "Ghost";

/** The base palette's sentence in Settings. */
export const BASE_THEME_BLURB =
  "Ghost's own: the website's warm black and a warm paper, in one ink.";

export const THEMES: readonly ThemeDefinition[] = [
  {
    id: "void",
    name: "Void",
    family: "ghost",
    blurb: "True black and pure white, with no colour at all.",
    // True black and pure white, with no warmth and no colour: the starkest Ghost.
    dark: {
      bg: "#080808",
      surfaces: ["#0d0d0d", "#121212", "#181818", "#1f1f1f"],
      lines: ["#181818", "#232323", "#707070"],
      fg: ["#ffffff", "#b2b2b2", "#999999", "#6a6a6a"],
      primary: ["#ffffff", "#e6e6e6", "#d0d0d0"],
      onPrimary: "#000000",
      accent: "#e0e0e0",
      selection: "#3a3a3a",
      window: "#000000",
      glass: { layer: [8, 8, 8], pop: [18, 18, 18] },
      code: { keyword: "#f5968c", string: "#96b9f2", number: "#c8abf0" },
    },
    light: {
      bg: "#ffffff",
      surfaces: ["#ffffff", "#f7f7f7", "#f1f1f1", "#eaeaea"],
      lines: ["#ebebeb", "#dedede", "#808080"],
      fg: ["#000000", "#4a4a4a", "#636363", "#9c9c9c"],
      primary: ["#000000", "#2b2b2b", "#000000"],
      onPrimary: "#ffffff",
      accent: "#333333",
      selection: "#dcdcdc",
      window: "#f2f2f2",
      glass: { layer: [255, 255, 255], pop: [255, 255, 255] },
      code: { keyword: "#b02a1c", string: "#0a52ad", number: "#6a25a6" },
    },
  },
  {
    id: "bone",
    name: "Bone",
    family: "ghost",
    blurb: "Cream ink on espresso, with ochre for what marks the place.",
    // Cream ink on espresso, cream paper in light, and ochre for what marks the place.
    dark: {
      bg: "#16130f",
      surfaces: ["#1b1813", "#201c17", "#27221c", "#2e2922"],
      lines: ["#231f19", "#2f2a22", "#73695a"],
      fg: ["#efe6d5", "#b3aa9a", "#9b9384", "#6d665a"],
      primary: ["#efe6d5", "#ddd3c0", "#c9bfab"],
      onPrimary: "#16130f",
      accent: "#d8b46a",
      ink: "#f0dcb4",
      selection: "#3a3327",
      window: "#100e0a",
      glass: { layer: [22, 19, 15], pop: [32, 28, 23] },
      code: { keyword: "#e5a877", string: "#b3c690", number: "#dba9b8" },
    },
    light: {
      bg: "#f6f1e6",
      surfaces: ["#fbf8f0", "#f1ebdf", "#eae3d5", "#e2dbcb"],
      lines: ["#e6dfd0", "#dbd3c2", "#857c6c"],
      fg: ["#2a241a", "#564e41", "#645b4c", "#9d9483"],
      primary: ["#2a241a", "#40382b", "#17120b"],
      onPrimary: "#f6f1e6",
      accent: "#7a5a14",
      ink: "#3d2f14",
      selection: "#e4d6b8",
      window: "#ece5d6",
      glass: { layer: [246, 241, 230], pop: [251, 248, 240] },
      code: { keyword: "#96461a", string: "#4b6418", number: "#8a3a5c" },
    },
  },
  {
    id: "obsidian",
    name: "Obsidian",
    family: "ghost",
    blurb: "Blue-black glass and a cool white, with steel blue.",
    // Blue-black glass and a cool white, with steel blue for what marks the place.
    dark: {
      bg: "#0f1218",
      surfaces: ["#13171f", "#171c25", "#1d232e", "#242b38"],
      lines: ["#1b202a", "#252c38", "#667083"],
      fg: ["#eef1f7", "#a6aebd", "#8e97a8", "#626a79"],
      primary: ["#eef1f7", "#dbe0ea", "#c6cdda"],
      onPrimary: "#0f1218",
      accent: "#8fb4ff",
      ink: "#bccdf5",
      selection: "#27344d",
      window: "#0a0c11",
      glass: { layer: [15, 18, 24], pop: [23, 28, 37] },
      code: { keyword: "#9fbcff", string: "#8ed3c0", number: "#d3b4fb" },
    },
    light: {
      bg: "#fbfcfe",
      surfaces: ["#ffffff", "#f5f7fa", "#eef1f6", "#e6eaf1"],
      lines: ["#e8ecf2", "#dde2ea", "#7f8898"],
      fg: ["#141a26", "#475063", "#5d667a", "#959daf"],
      primary: ["#141a26", "#2a3345", "#05080f"],
      onPrimary: "#ffffff",
      accent: "#2c5bd0",
      ink: "#16264d",
      selection: "#d6e2fb",
      window: "#edf0f5",
      glass: { layer: [255, 255, 255], pop: [255, 255, 255] },
      code: { keyword: "#2450c4", string: "#0b6b5c", number: "#7332b8" },
    },
  },
  {
    id: "moss",
    name: "Moss",
    family: "ghost",
    blurb: "Green-black and a soft white, with sage.",
    // Green-black and a soft white, with sage for what marks the place.
    dark: {
      bg: "#101410",
      surfaces: ["#141914", "#181e18", "#1e251e", "#252d25"],
      lines: ["#1c221c", "#262e26", "#68745f"],
      fg: ["#edf2ea", "#a7b0a2", "#8f998a", "#636c5f"],
      primary: ["#edf2ea", "#dae1d6", "#c5cec0"],
      onPrimary: "#101410",
      accent: "#a6cf8c",
      ink: "#c5dcb6",
      selection: "#2b3a27",
      window: "#0a0d0a",
      glass: { layer: [16, 20, 16], pop: [24, 30, 24] },
      code: { keyword: "#a6cf8c", string: "#e0c887", number: "#8ecad6" },
    },
    light: {
      bg: "#fbfcf8",
      surfaces: ["#ffffff", "#f5f7f1", "#eef1e9", "#e6eae0"],
      lines: ["#e8ecdf", "#dde2d3", "#7f8975"],
      fg: ["#182016", "#465043", "#5c6657", "#959e8f"],
      primary: ["#182016", "#2c372a", "#070b06"],
      onPrimary: "#ffffff",
      accent: "#3a6b28",
      ink: "#1d3413",
      selection: "#d9e8cd",
      window: "#edf0e8",
      glass: { layer: [255, 255, 255], pop: [255, 255, 255] },
      code: { keyword: "#2f6320", string: "#7a5a0c", number: "#0c6478" },
    },
  },
  {
    id: "orchid",
    name: "Orchid",
    family: "ghost",
    blurb: "Plum-black and a soft white, with lilac.",
    // Plum-black and a soft white, with lilac for what marks the place.
    dark: {
      bg: "#141017",
      surfaces: ["#19141d", "#1d1822", "#241e2a", "#2b2433"],
      lines: ["#211b27", "#2b2433", "#736682"],
      fg: ["#f2edf7", "#b0a7ba", "#988fa3", "#6b6375"],
      primary: ["#f2edf7", "#e0d9e8", "#ccc4d6"],
      onPrimary: "#141017",
      accent: "#c8a8ff",
      ink: "#d6c3f5",
      selection: "#3a2c50",
      window: "#0d0a10",
      glass: { layer: [20, 16, 23], pop: [29, 24, 34] },
      code: { keyword: "#c8a8ff", string: "#f0a9c4", number: "#8fcde4" },
    },
    light: {
      bg: "#fdfbfe",
      surfaces: ["#ffffff", "#f8f5fa", "#f1edf5", "#e9e4ef"],
      lines: ["#ece7f1", "#e1dae8", "#887d96"],
      fg: ["#1f1726", "#51475c", "#665c72", "#9e94aa"],
      primary: ["#1f1726", "#352a40", "#0d0812"],
      onPrimary: "#ffffff",
      accent: "#7040c4",
      ink: "#2f1a52",
      selection: "#e6d9fa",
      window: "#f1edf5",
      glass: { layer: [255, 255, 255], pop: [255, 255, 255] },
      code: { keyword: "#6a38bd", string: "#a12a5e", number: "#0c6282" },
    },
  },
  {
    id: "gruvbox",
    name: "Gruvbox",
    family: "classic",
    blurb: "Retro groove: warm cream and brown, with Gruvbox's faded colour everywhere.",
    // Gruvbox by Pavel Pertsev (morhetz/gruvbox, MIT), medium contrast, worn whole: its grounds,
    // its ink, its orange for what marks the place, and its colours in code, the terminal, status,
    // diffs and project dots. The terminal's sixteen are Gruvbox's exactly. Where a canonical
    // colour fell under the 4.5:1 that every theme keeps for text, it moved the least step along
    // its own hue that clears it:
    //   dark: red #fb4934 as text and the destructive fill -> #fc7b6c, in code -> #fb5c49;
    //         comment grey #928374 -> #9d9083; the strong line #7c6f64 -> #857868.
    //   light: orange #af3a03 -> #ad3903; green #79740e as status -> #67630c, in code -> #726d0d;
    //          yellow #b57614 as status -> #86570f, in code -> #946010; grey #928374 -> #75695d.
    dark: {
      bg: "#282828",
      surfaces: ["#2c2b2a", "#32302f", "#373432", "#3c3836"],
      lines: ["#32302f", "#3c3836", "#857868"],
      fg: ["#ebdbb2", "#d5c4a1", "#bdae93", "#928374"],
      primary: ["#ebdbb2", "#fbf1c7", "#d5c4a1"],
      onPrimary: "#282828",
      accent: "#fe8019",
      selection: "#504945",
      window: "#1d2021",
      glass: { layer: [40, 40, 40], pop: [50, 48, 47] },
      code: {
        keyword: "#fb5c49",
        string: "#b8bb26",
        number: "#d3869b",
        function: "#b8bb26",
        type: "#fabd2f",
        attr: "#83a598",
        builtin: "#fe8019",
        comment: "#9d9083",
      },
      ansi: [
        "#282828",
        "#cc241d",
        "#98971a",
        "#d79921",
        "#458588",
        "#b16286",
        "#689d6a",
        "#a89984",
        "#928374",
        "#fb4934",
        "#b8bb26",
        "#fabd2f",
        "#83a598",
        "#d3869b",
        "#8ec07c",
        "#ebdbb2",
      ],
      terminal: { bg: "#282828", fg: "#ebdbb2" },
      status: {
        green: "#b8bb26",
        red: "#fc7b6c",
        redHover: "#fd968a",
        warning: "#fabd2f",
        onDanger: "#282828",
      },
      projects: ["#83a598", "#fabd2f", "#8ec07c", "#fe8019"],
    },
    light: {
      bg: "#fbf1c7",
      surfaces: ["#f9f5d7", "#f5edca", "#f2e5bc", "#ebdbb2"],
      lines: ["#ebdbb2", "#d5c4a1", "#7c6f64"],
      fg: ["#3c3836", "#504945", "#665c54", "#928374"],
      primary: ["#3c3836", "#504945", "#282828"],
      onPrimary: "#fbf1c7",
      accent: "#ad3903",
      selection: "#d5c4a1",
      window: "#f2e5bc",
      glass: { layer: [251, 241, 199], pop: [249, 245, 215] },
      code: {
        keyword: "#9d0006",
        string: "#726d0d",
        number: "#8f3f71",
        function: "#726d0d",
        type: "#946010",
        attr: "#076678",
        builtin: "#af3a03",
        comment: "#75695d",
      },
      ansi: [
        "#fbf1c7",
        "#cc241d",
        "#98971a",
        "#d79921",
        "#458588",
        "#b16286",
        "#689d6a",
        "#7c6f64",
        "#928374",
        "#9d0006",
        "#79740e",
        "#b57614",
        "#076678",
        "#8f3f71",
        "#427b58",
        "#3c3836",
      ],
      terminal: { bg: "#fbf1c7", fg: "#3c3836" },
      status: {
        green: "#67630c",
        red: "#9d0006",
        redHover: "#7e0005",
        warning: "#86570f",
        onDanger: "#fbf1c7",
      },
      projects: ["#076678", "#b57614", "#427b58", "#af3a03"],
    },
  },
  {
    id: "claude",
    name: "Claude Code",
    family: "agent",
    blurb: "Warm graphite and ivory paper, terracotta for what you act on.",
    agent: "claude",
    // Warm graphite and ivory paper, terracotta for what you act on.
    dark: {
      bg: "#191817",
      surfaces: ["#1e1d1b", "#252421", "#2b2a26", "#2f2d2a"],
      lines: ["#2a2825", "#35332f", "#7a766c"],
      fg: ["#f5f1e8", "#c9c3b6", "#aba598", "#77736a"],
      primary: ["#d97757", "#e08b6e", "#cc6a4a"],
      onPrimary: "#1a1918",
      accent: "#e3896b",
      selection: "#3d2c24",
      window: "#121110",
      glass: { layer: [33, 32, 29], pop: [42, 40, 37] },
      code: { keyword: "#ee9a80", string: "#d6bd85", number: "#c3aef0" },
    },
    light: {
      bg: "#f8f6f1",
      surfaces: ["#ffffff", "#f2efe8", "#ede9e0", "#e5e0d5"],
      lines: ["#ebe7de", "#e2ddd2", "#8a8579"],
      fg: ["#1f1d1a", "#57524a", "#625d53", "#8a8579"],
      primary: ["#b4532f", "#a3482a", "#8f3e23"],
      onPrimary: "#ffffff",
      accent: "#a1461f",
      selection: "#f3dccf",
      window: "#eeebe4",
      glass: { layer: [255, 255, 255], pop: [255, 255, 255] },
      code: { keyword: "#a33a1e", string: "#7a5b12", number: "#6b3fa0" },
    },
  },
  {
    id: "codex",
    name: "Codex",
    family: "agent",
    blurb: "Cool slate with an ice-blue mark.",
    agent: "codex",
    // Cool slate with an ice-blue mark.
    dark: {
      bg: "#0f1115",
      surfaces: ["#13161b", "#1a1e24", "#20252c", "#282e36"],
      lines: ["#222830", "#2c333c", "#6c7684"],
      fg: ["#f2f6fa", "#b4bdc8", "#9ea8b5", "#67717e"],
      primary: ["#e9eef4", "#d6dee8", "#c3cdd9"],
      onPrimary: "#0f1115",
      accent: "#8fb3ff",
      selection: "#1f2b3d",
      window: "#0b0d10",
      glass: { layer: [22, 26, 31], pop: [30, 35, 42] },
      code: { keyword: "#ff9f9f", string: "#93c5fd", number: "#c4b5fd" },
    },
    light: {
      bg: "#f7f9fb",
      surfaces: ["#ffffff", "#f1f4f7", "#ebeff3", "#e2e7ed"],
      lines: ["#e8edf2", "#dfe5eb", "#848d99"],
      fg: ["#0f1720", "#4b5563", "#56606d", "#848d99"],
      primary: ["#111827", "#1f2937", "#030712"],
      onPrimary: "#f9fafb",
      accent: "#2557d6",
      selection: "#dbe6fb",
      window: "#edf0f4",
      glass: { layer: [255, 255, 255], pop: [255, 255, 255] },
      code: { keyword: "#b42318", string: "#0550ae", number: "#6b21a8" },
    },
  },
  {
    id: "grok",
    name: "Grok Build",
    family: "agent",
    blurb: "The Grok Bot app's graphite in dark, black on white in light.",
    agent: "grok",
    // The Grok Bot app's own colours in dark, read from the live app on its page (owner, 10
    // November 2026; docs/design/reference-audit.md): a graphite window, a lighter chat over it,
    // off-white text and paper for what you act on. Light stays black on white.
    dark: {
      bg: "#1f1f1e",
      surfaces: ["#202020", "#242424", "#282828", "#2c2c2c"],
      lines: ["#2e2e2e", "#383838", "#7a7a7a"],
      fg: ["#f2f2f2", "#bdbdbd", "#b0b0b0", "#757575"],
      primary: ["#ecece8", "#f5f5f2", "#d9d9d4"],
      onPrimary: "#141414",
      accent: "#ecece8",
      selection: "#3a3a3a",
      window: "#151514",
      glass: { layer: [38, 38, 38], pop: [46, 46, 46] },
      code: { keyword: "#ff9b9b", string: "#9cc8ff", number: "#d0b3ff" },
    },
    light: {
      bg: "#ffffff",
      surfaces: ["#ffffff", "#f5f5f5", "#efefef", "#e6e6e6"],
      lines: ["#ededed", "#e3e3e3", "#7a7a7a"],
      fg: ["#000000", "#4d4d4d", "#5a5a5a", "#808080"],
      primary: ["#000000", "#1f1f1f", "#333333"],
      onPrimary: "#ffffff",
      accent: "#000000",
      selection: "#e6e6e6",
      window: "#f2f2f2",
      glass: { layer: [255, 255, 255], pop: [255, 255, 255] },
      code: { keyword: "#b42318", string: "#0550ae", number: "#6b21a8" },
    },
  },
  {
    id: "pi",
    name: "Pi",
    family: "agent",
    blurb: "Charcoal and amber.",
    agent: "pi",
    // Charcoal and amber.
    dark: {
      bg: "#121316",
      surfaces: ["#17181c", "#1e1f24", "#24262b", "#2a2c31"],
      lines: ["#26272c", "#303237", "#73757d"],
      fg: ["#f6f2ea", "#c4beb3", "#aaa59b", "#6f7178"],
      primary: ["#f0a63a", "#f5b65c", "#dc9426"],
      onPrimary: "#121316",
      accent: "#f5b44f",
      selection: "#3b2f1b",
      window: "#0d0e10",
      glass: { layer: [26, 27, 31], pop: [36, 37, 42] },
      code: { keyword: "#ffb86b", string: "#9ccfd8", number: "#c4a7ff" },
    },
    light: {
      bg: "#fbf9f5",
      surfaces: ["#ffffff", "#f5f2ec", "#f0ece4", "#e8e3d9"],
      lines: ["#ece8df", "#e3ded3", "#888276"],
      fg: ["#1c1b18", "#57524a", "#625c52", "#8d877b"],
      primary: ["#8a4f00", "#7a4500", "#663a00"],
      onPrimary: "#ffffff",
      accent: "#8a4f00",
      selection: "#f6e3c2",
      window: "#efece5",
      glass: { layer: [255, 255, 255], pop: [255, 255, 255] },
      code: { keyword: "#9a3a00", string: "#0b5c73", number: "#6b21a8" },
    },
  },
  {
    id: "antigravity",
    name: "Antigravity",
    family: "agent",
    blurb: "Indigo night with a violet mark.",
    agent: "antigravity",
    // Indigo night with a violet mark.
    dark: {
      bg: "#0e0d18",
      surfaces: ["#13121f", "#1a1828", "#201e30", "#29263b"],
      lines: ["#232136", "#2e2b44", "#736e94"],
      fg: ["#f3f1ff", "#c3bee0", "#aaa4cc", "#6f6a8f"],
      primary: ["#b3a8ff", "#c3baff", "#9f92fb"],
      onPrimary: "#120f2a",
      accent: "#ab9dff",
      selection: "#2a2552",
      window: "#0a0912",
      glass: { layer: [24, 22, 38], pop: [34, 31, 52] },
      code: { keyword: "#ff9fc6", string: "#8fd1ff", number: "#c9b6ff" },
    },
    light: {
      bg: "#f8f7ff",
      surfaces: ["#ffffff", "#f2f0fd", "#edebfb", "#e4e1f6"],
      lines: ["#ebe8fa", "#e1ddf4", "#857fa3"],
      fg: ["#16132e", "#514c70", "#5c5780", "#8a85a6"],
      primary: ["#4a3ad6", "#3f30c2", "#3326a8"],
      onPrimary: "#ffffff",
      accent: "#4a3ad6",
      selection: "#e0dcff",
      window: "#efedfa",
      glass: { layer: [255, 255, 255], pop: [255, 255, 255] },
      code: { keyword: "#a8155d", string: "#0550ae", number: "#5b21b6" },
    },
  },
  {
    id: "cursor",
    name: "Cursor",
    family: "agent",
    blurb: "Ink with a periwinkle mark.",
    agent: "cursor",
    // Ink with a periwinkle mark.
    dark: {
      bg: "#0c0c11",
      surfaces: ["#111117", "#17171f", "#1d1d26", "#25252f"],
      lines: ["#20202a", "#2a2a36", "#707086"],
      fg: ["#f1f0f7", "#bfbdd0", "#a6a4bb", "#6c6c80"],
      primary: ["#c6cdf0", "#d5daf4", "#b3bbe6"],
      onPrimary: "#0c0c11",
      accent: "#a9b4e6",
      selection: "#23273c",
      window: "#08080c",
      glass: { layer: [21, 21, 28], pop: [30, 30, 39] },
      code: { keyword: "#ff9ccf", string: "#a5d6ff", number: "#d2b8ff" },
    },
    light: {
      bg: "#f8f8fb",
      surfaces: ["#ffffff", "#f2f2f7", "#ededf3", "#e4e4ec"],
      lines: ["#eaeaf1", "#e1e1ea", "#838396"],
      fg: ["#121218", "#50505f", "#5b5b6b", "#888899"],
      primary: ["#2d3561", "#252c52", "#1c2243"],
      onPrimary: "#ffffff",
      accent: "#3b4a8f",
      selection: "#dfe3f6",
      window: "#eeeef4",
      glass: { layer: [255, 255, 255], pop: [255, 255, 255] },
      code: { keyword: "#a8155d", string: "#0550ae", number: "#5b21b6" },
    },
  },
  {
    id: "opencode",
    name: "OpenCode",
    family: "agent",
    blurb: "A terminal at night: green-black and phosphor green.",
    agent: "opencode",
    // A terminal at night: deep green-black, phosphor green.
    dark: {
      bg: "#07100b",
      surfaces: ["#0b1510", "#101c15", "#15231a", "#1c2c22"],
      lines: ["#16251c", "#1f3127", "#62826d"],
      fg: ["#ecfff2", "#b2cdbb", "#98b5a2", "#5f7d6a"],
      primary: ["#3bdb75", "#5ee28f", "#2cc463"],
      onPrimary: "#04120a",
      accent: "#4fe085",
      selection: "#12361f",
      window: "#050b08",
      glass: { layer: [14, 26, 19], pop: [22, 36, 28] },
      code: { keyword: "#ffb86b", string: "#8ddcff", number: "#d2b4ff" },
    },
    light: {
      bg: "#f6fbf8",
      surfaces: ["#ffffff", "#eff7f2", "#e9f3ed", "#dfece4"],
      lines: ["#e6f0ea", "#dce8e1", "#7a8f83"],
      fg: ["#0c1a12", "#475a4f", "#506659", "#7f9488"],
      primary: ["#0d6b35", "#0b5c2e", "#094c26"],
      onPrimary: "#ffffff",
      accent: "#0d6b35",
      selection: "#d3efdc",
      window: "#ecf4ef",
      glass: { layer: [255, 255, 255], pop: [255, 255, 255] },
      code: { keyword: "#9a3a00", string: "#0550ae", number: "#6b21a8" },
    },
  },
  {
    id: "oh_my_pi",
    name: "oh-my-pi",
    family: "agent",
    blurb: "Plum dark and a magenta mark.",
    agent: "oh-my-pi",
    // Plum dark and a magenta mark.
    dark: {
      bg: "#130810",
      surfaces: ["#190b15", "#21101c", "#281522", "#321b2b"],
      lines: ["#2a1424", "#351b2e", "#86667e"],
      fg: ["#fff0f8", "#d8b7ca", "#c09fb3", "#82627a"],
      primary: ["#ff6cc4", "#ff86cf", "#f052b3"],
      onPrimary: "#1a0613",
      accent: "#ff7ccb",
      selection: "#42153a",
      window: "#0d050b",
      glass: { layer: [30, 14, 25], pop: [42, 20, 35] },
      code: { keyword: "#ffb27a", string: "#8fd8ff", number: "#d9b8ff" },
    },
    light: {
      bg: "#fff7fb",
      surfaces: ["#ffffff", "#fcf0f6", "#f9eaf2", "#f2dfea"],
      lines: ["#f7e8f0", "#efdde7", "#957a89"],
      fg: ["#24101c", "#5e4554", "#694f5e", "#9a7f8e"],
      primary: ["#a3146f", "#8f115f", "#7a0e51"],
      onPrimary: "#ffffff",
      accent: "#a3146f",
      selection: "#fbd9ec",
      window: "#f8eef3",
      glass: { layer: [255, 255, 255], pop: [255, 255, 255] },
      code: { keyword: "#9a3a00", string: "#0550ae", number: "#5b21b6" },
    },
  },
  {
    id: "hermes",
    name: "Hermes",
    family: "agent",
    blurb: "Warm black and gold.",
    agent: "hermes",
    // Warm black and gold.
    dark: {
      bg: "#13100a",
      surfaces: ["#18140d", "#1f1a11", "#262016", "#2f281d"],
      lines: ["#282118", "#332b20", "#7e735d"],
      fg: ["#fbf5e6", "#d2c6a9", "#b8ac90", "#7a6f5a"],
      primary: ["#f2c14e", "#f5cd6f", "#e3b03a"],
      onPrimary: "#1b1405",
      accent: "#f2c14e",
      selection: "#3b2e10",
      window: "#0e0b07",
      glass: { layer: [29, 24, 16], pop: [40, 33, 23] },
      code: { keyword: "#ff9f80", string: "#9dd7c4", number: "#c9b3ff" },
    },
    light: {
      bg: "#fdfaf2",
      surfaces: ["#ffffff", "#f8f3e7", "#f4eedf", "#ece4d0"],
      lines: ["#f2ecdd", "#e9e1ce", "#8a8065"],
      fg: ["#1f1a0e", "#5b5240", "#655b46", "#8f8569"],
      primary: ["#7a5512", "#6a490f", "#573c0c"],
      onPrimary: "#ffffff",
      accent: "#7a5512",
      selection: "#f6e7bf",
      window: "#f3eee2",
      glass: { layer: [255, 255, 255], pop: [255, 255, 255] },
      code: { keyword: "#9a3a00", string: "#0b5c73", number: "#6b21a8" },
    },
  },
];

/** The two sRGB colours' midpoint, as `#rrggbb`: code text sits between fg-1 and fg-2. */
function mid(a: string, b: string): string {
  const parts = (hex: string) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
  const [x, y] = [parts(a), parts(b)];
  return `#${x
    .map((value, index) =>
      Math.round((value + (y[index] ?? value)) / 2)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

function rgba([r, g, b]: readonly [number, number, number], alpha: number): string {
  return `rgb(${r} ${g} ${b} / ${alpha})`;
}

function hex([r, g, b]: readonly [number, number, number]): string {
  return `#${[r, g, b].map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

function channels(hex: string): readonly [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** `top` laid over `under` at `share`, as an opaque `#rrggbb`: a light tint cut from a colour. */
function tint(under: string, top: string, share: number): string {
  const [a, b] = [channels(under), channels(top)];
  return hex(
    [0, 1, 2].map((index) => {
      const [u, t] = [a[index] ?? 0, b[index] ?? 0];
      return Math.round(u + (t - u) * share);
    }) as unknown as readonly [number, number, number],
  );
}

/** The terminal's sixteen, in the order a seed lists them and the tokens are named. */
export const ANSI_NAMES = [
  "black",
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white",
  "bright-black",
  "bright-red",
  "bright-green",
  "bright-yellow",
  "bright-blue",
  "bright-magenta",
  "bright-cyan",
  "bright-white",
] as const;

/**
 * Status and diff tokens from a seed's status colours, at the strengths tokens.css gives the base
 * palette: dark lays a colour over the page at 10% for a line and 24% for a word, light cuts solid
 * tints from the page (8% and 20%; 8% for a notice's tint).
 */
function statusTokens(
  status: NonNullable<ThemeSeed["status"]>,
  bg: string,
  dark: boolean,
): Record<string, string> {
  const line = (color: string) => (dark ? rgba(channels(color), 0.1) : tint(bg, color, 0.08));
  const word = (color: string) => (dark ? rgba(channels(color), 0.24) : tint(bg, color, 0.2));
  const quiet = dark ? 0.1 : 0.08;
  return {
    green: status.green,
    red: status.red,
    "red-hover": status.redHover,
    warning: status.warning,
    "on-danger": status.onDanger,
    "green-tint": tint(bg, status.green, quiet),
    "red-tint": tint(bg, status.red, quiet),
    "warning-tint": tint(bg, status.warning, quiet),
    "diff-add-line": line(status.green),
    "diff-add-word": word(status.green),
    "diff-del-line": line(status.red),
    "diff-del-word": word(status.red),
  };
}

/**
 * The strengths fills and hairlines take of a theme's ink, by appearance: the same ones
 * tokens.css gives the base palette. Light has no raised fill; what is raised there is white.
 */
const INK = {
  dark: {
    "fill-primary-disabled": 0.13,
    "glass-raised": 0.1,
    "glass-card": 0.04,
    "glass-control": 0.06,
    "glass-control-hover": 0.1,
    "glass-control-active": 0.16,
    "switch-off": 0.16,
    "glass-selected": 0.08,
    "glass-rim": 0.08,
    "glass-rim-strong": 0.14,
  },
  light: {
    "fill-primary-disabled": 0.15,
    "glass-card": 0.035,
    "glass-control": 0.05,
    "glass-control-hover": 0.08,
    "glass-control-active": 0.12,
    "switch-off": 0.2,
    "glass-selected": 0.06,
    "glass-rim": 0.08,
    "glass-rim-strong": 0.14,
  },
} as const;

/**
 * Every `--g-*` value one appearance of a theme sets, without the `--g-` prefix, in the order
 * themes.css writes them. Status colours, the terminal's sixteen, shadows and every non-colour
 * token stay the base palette's.
 */
export function themeTokens(
  seed: ThemeSeed,
  appearance: "dark" | "light",
): Readonly<Record<string, string>> {
  const dark = appearance === "dark";
  const [s1, s2, s3, s4] = seed.surfaces;
  const [faint, line, strong] = seed.lines;
  const [fg1, fg2, fg3, fg4] = seed.fg;
  const [primary, hover, active] = seed.primary;
  const codeBg = dark ? s1 : s2;
  const codeFg = mid(fg1, fg2);
  const { code } = seed;
  const terminalBg = seed.terminal?.bg ?? codeBg;
  const ink = channels(seed.ink ?? fg1);
  return {
    // Graphite sets the logo plate once, in dark; light keeps it.
    ...(dark ? { "brand-plate": s3 } : {}),
    bg: seed.bg,
    "surface-1": s1,
    "surface-2": s2,
    "surface-3": s3,
    "surface-4": s4,
    "line-faint": faint,
    line,
    "line-strong": strong,
    "fg-1": fg1,
    "fg-2": fg2,
    "fg-3": fg3,
    "fg-4": fg4,
    "on-light": seed.onPrimary,
    primary,
    "primary-hover": hover,
    "primary-active": active,
    volt: seed.accent,
    "volt-tint": rgba(channels(seed.accent), dark ? 0.12 : 0.08),
    focus: seed.accent,
    selection: seed.selection,
    hover: s3,
    selected: s4,
    outline: strong,
    overlay: dark ? s2 : s1,
    "diff-hunk": dark ? seed.bg : s2,
    "code-bg": codeBg,
    "code-fg": codeFg,
    "code-bright": fg1,
    "code-dim": code.comment ?? fg3,
    "code-keyword": code.keyword,
    "code-string": code.string,
    "code-number": code.number,
    "code-function": code.function ?? fg1,
    "code-type": code.type ?? code.keyword,
    "code-builtin": code.builtin ?? code.keyword,
    "code-attr": code.attr ?? fg1,
    "terminal-bg": terminalBg,
    "terminal-fg": seed.terminal?.fg ?? codeFg,
    "terminal-cursor": fg1,
    "terminal-cursor-text": terminalBg,
    "terminal-selection": seed.selection,
    window: seed.window,
    "window-tint": rgba(channels(seed.window), 0.6),
    // Solid layers, as the Grok Bot app draws them (owner, 17 November 2026): no translucency,
    // so a theme reads the same over any window material and on Linux, which has none.
    "glass-layer": hex(seed.glass.layer),
    "glass-bar": hex(seed.glass.layer),
    "glass-pop": hex(seed.glass.pop),
    // Fills and hairlines in the theme's own ink, so a tinted theme has no grey edges.
    ...Object.fromEntries(
      Object.entries(INK[appearance]).map(([name, alpha]) => [name, rgba(ink, alpha)]),
    ),
    // A classic's own colours for what every other theme leaves to the base palette.
    ...(seed.ansi
      ? Object.fromEntries(
          ANSI_NAMES.map((name, index) => [`ansi-${name}`, seed.ansi?.[index] ?? ""]),
        )
      : {}),
    ...(seed.status ? statusTokens(seed.status, seed.bg, dark) : {}),
    ...(seed.projects
      ? {
          "project-slate": seed.projects[0],
          "project-sand": seed.projects[1],
          "project-sage": seed.projects[2],
          "project-clay": seed.projects[3],
        }
      : {}),
  };
}

/** themes.css, as `node packages/ui/scripts/write-themes.mts` writes it. */
export function themesCss(): string {
  const blocks = THEMES.flatMap((theme) =>
    (["dark", "light"] as const).map((appearance) => {
      const tokens = themeTokens(theme[appearance], appearance);
      const lines = Object.entries(tokens).map(([name, value]) => `  --g-${name}: ${value};`);
      return `/* ${theme.name}, ${appearance} */\n:root[data-palette="${theme.id}"][data-theme="${appearance}"] {\n${lines.join("\n")}\n}\n`;
    }),
  );
  return [
    "/*",
    " * Generated from themes.ts by `node packages/ui/scripts/write-themes.mts`. Do not edit: change",
    " * themes.ts and write it again (themes.test.ts fails when the two drift).",
    " *",
    " * A theme is a palette over the Graphite tokens for one appearance. The selectors outrank",
    " * tokens.css's light block, so the order of the two files does not matter.",
    " */",
    "",
    ...blocks,
    "/* Reduce transparency: a theme's layers turn solid too, as Graphite's do (ui-tokens.css). */",
    "@media (prefers-reduced-transparency: reduce) {",
    "  :root[data-palette][data-theme] {",
    "    --g-glass-layer: var(--g-surface-1);",
    "    --g-glass-bar: var(--g-surface-1);",
    "    --g-glass-pop: var(--g-overlay);",
    "  }",
    "}",
    "",
  ].join("\n");
}

/** The base palette's values in both appearances, as tokens.ts mirrors them (`GRAPHITE_THEMES`). */
type BasePalette = Readonly<Record<"dark" | "light", Readonly<Record<string, string>>>>;

/**
 * The colours the desktop's native window takes from a theme in one appearance: `--g-window`, the
 * opaque ground behind the page and the Windows title bar, and `--g-fg-2`, the title bar's text.
 */
export function nativeColors(
  id: ThemeId,
  appearance: "dark" | "light",
  base: BasePalette,
): { readonly window: string; readonly text: string } {
  const theme = THEMES.find((candidate) => candidate.id === id);
  const tokens = theme ? themeTokens(theme[appearance], appearance) : base[appearance];
  const [window, text] = [tokens.window, tokens["fg-2"]];
  if (!window || !text) throw new Error(`${id} has no window colour or second text colour`);
  return { window, text };
}

/**
 * The desktop's `src-tauri/src/theme_colors.rs`, as `node packages/ui/scripts/write-themes.mts`
 * writes it: every theme's native colours as a Rust table, so the window's own ground and title
 * bar follow the profile's theme.
 */
export function nativeColorsRust(base: BasePalette): string {
  // A saved name as the Rust enum writes it: `oh_my_pi` is `OhMyPi`.
  const variant = (id: ThemeId) =>
    id
      .split("_")
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join("");
  const rgb = (value: string) => `[${channels(value).join(", ")}]`;
  const arms = THEME_IDS.flatMap((id) =>
    (["dark", "light"] as const).map((appearance) => {
      const { window, text } = nativeColors(id, appearance, base);
      return `        (ThemePreference::${variant(id)}, ${appearance === "dark"}) => NativeColors {\n            window: ${rgb(window)},\n            text: ${rgb(text)},\n        },`;
    }),
  );
  return [
    "//! Generated from `packages/ui/src/graphite/themes.ts` by",
    "//! `node packages/ui/scripts/write-themes.mts`. Do not edit: change the theme there and write",
    "//! it again (`packages/ui/src/graphite/themes.test.ts` fails when the two drift).",
    "//!",
    "//! What the native window takes from the profile's theme: the opaque ground behind the page",
    "//! and, on Windows, the title bar and its text. A theme with no arm here does not compile.",
    "",
    "use ghost_core::onboarding::ThemePreference;",
    "",
    "/// A theme's `--g-window` and `--g-fg-2` in one appearance, as red, green and blue.",
    "#[derive(Debug, Clone, Copy, PartialEq, Eq)]",
    "pub struct NativeColors {",
    "    pub window: [u8; 3],",
    "    pub text: [u8; 3],",
    "}",
    "",
    "/// The colours of `theme` in the dark or the light appearance.",
    "pub const fn native_colors(theme: ThemePreference, dark: bool) -> NativeColors {",
    "    match (theme, dark) {",
    ...arms,
    "    }",
    "}",
    "",
  ].join("\n");
}
