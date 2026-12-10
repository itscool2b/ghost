/**
 * Keeps the desktop app's stylesheets on Graphite (docs/design/visual-language.md, section 3).
 * Every colour, space, radius, type size, line height, weight and duration in
 * apps/desktop/src/**\/*.css must come from a --g-* token. It fails on:
 *
 * - raw hex colours, including %23-encoded ones inside data URLs;
 * - px, rem or em lengths in margin, padding and gap (use --g-space-*; 0 and 1px hairlines pass);
 * - px, rem or em lengths in border radii (use --g-radius-*);
 * - font sizes and line heights that are not tokens (inherit and normal pass);
 * - font weights that are not the weight tokens (--g-weight-regular, -medium, -semibold), which
 *   each platform grades so text reads the same weight everywhere;
 * - transition and animation times that are not --g-dur-* tokens (0ms and 0s pass).
 *
 * It also fails, in the app, the website and the shared styles, on a token that nothing defines:
 * `var(--g-space-10)` with no such step makes the browser drop the whole declaration, silently
 * (the Update pill lost its padding that way, 19 November 2026).
 *
 * In the app's stylesheets and the shared primitives (packages/ui/src/graphite), outside the token
 * files themselves, it fails on what breaks a theme (Main, 4 December 2026):
 *
 * - a raw colour: hex, rgb(), hsl() and the other colour functions, or a named colour in a colour
 *   property, custom property definitions included (a colour named in a component is a second
 *   palette that no theme or appearance reaches);
 * - a soft shadow that is not a shadow token: a box-shadow layer that blurs must be
 *   var(--g-shadow-*) or var(--ui-*-shadow*); hairline rings (no blur) pass;
 * - a control height off the three (24, 28 and 32px, with the 30px row): a height on a button,
 *   field or select, or a --g-button-h, must be var(--g-control-sm), var(--g-control),
 *   var(--g-control-lg) or var(--g-row);
 * - a height off the scale on anything else (the Ghost standard, 9 December 2026): whatever stands
 *   from 24 to 68px tall is a control, a row, a tile, a tab or a band, so a height or a minimum
 *   height in that band is one of the tokens (tokens.css, "Control heights") or a sum of them and
 *   the spacing steps. Under 24px is a mark's own size (a dot, a bar, an icon, a badge), over 68px
 *   is layout (a well, a pane, a drawing), and a text area is as tall as its lines.
 *
 * The shared primitives' own stylesheet (graphite.css) is held to the scales as the app's are: its
 * spacing, radii, type and times are tokens, and the few optical values it keeps are on the
 * allowlist with their reasons.
 *
 * And in the app's and the shared primitives' components, on a raw colour in an inline style.
 *
 * The website's own sheets (apps/web/app/styles) keep to the site's system, which its base.css
 * defines (docs/design/visual-language.md, "Website"). base, chrome, home and pages fail on:
 *
 * - a length in margin, padding or gap that is not a --sp-* step (0 and 1px hairlines pass);
 * - a radius that is not var(--r), var(--r-pill) or var(--r-xs) (0 and 50% pass);
 * - a type size or line height that is not a --t-* size or its --l-* height (a size in em, for
 *   code set in a line, passes);
 * - a weight other than the site's two, 400 and 500.
 *
 * Those and mock.css (the app drawn in miniature, at the desktop's own measures) and admin.css (the
 * owner's tool page) fail, outside base.css's palettes, on a raw colour (rgb() of a palette's
 * channels at an alpha passes), and everywhere on what blurs or glows: a blur or drop-shadow
 * filter, a backdrop filter, a soft shadow. One motion is allowed (owner, 8 December 2026, after
 * Venice): what arrives may sharpen out of a blur, so a blur filter inside @keyframes passes.
 * Nothing rests blurred, and a drop shadow fails there too.
 *
 * Other custom property definitions are not checked: a value given a name is a token by
 * definition. The allowlist below holds the few justified exceptions, each with its reason; an
 * entry that no longer matches anything fails too, so the list only shrinks.
 *
 * Usage: node .github/scripts/check-styles.mjs [repository root]
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Justified exceptions: the file, a fragment of the declaration (or of the line, in a component),
 * and why it stays. Desktop stylesheets are named from apps/desktop/src, as the reports name them;
 * everything else from the repository's root. An entry without a fragment covers its whole file.
 */
export const ALLOWLIST = [
  {
    file: "components/chat/canvas.css",
    fragment: "font-size: var(--canvas-editor-size)",
    reason:
      "The canvas's text box sits over the drawing's own text at the current zoom, so its size is the drawing's, not the interface's scale.",
  },
  {
    file: "components/chat/canvas.css",
    fragment: "line-height: 1.3",
    reason:
      "The canvas's text box lines up with the drawing's text, which the SVG and the export set at 1.3 of its size.",
  },
  {
    file: "components/setup/setup.css",
    fragment: "0.01ms !important",
    reason: "The app's reduced-motion switch ends every animation at once and still fires its end.",
  },
  {
    file: "dev/glass-preview.css",
    reason:
      "A development fixture that paints a colourful desktop wallpaper behind the window, to test the window material; it is the world outside Ghost, not Ghost.",
  },
  {
    file: "apps/desktop/src/dev/browserPreview.tsx",
    fragment: 'background: "#fafafa"',
    reason:
      "The fixture's stand-in for a web page, which the native browser draws in the page's own colours, not Ghost's.",
  },
  {
    file: "shell.css",
    fragment: "height: 52px",
    reason:
      "The command palette's query is the palette's header line, set at its title's scale, not a form field (visual-language, Ghost: the command palette's rows).",
  },
  {
    file: "packages/ui/src/graphite/graphite.css",
    fragment: "--g-button-h: 36px",
    reason:
      "Setup's full-window pages (onboarding, cloning a first project) keep their larger answers, set before Main and not a dialog's or a toolbar's.",
  },
  {
    file: "packages/ui/src/graphite/graphite.css",
    fragment: "--g-button-h: 44px",
    reason: "The remote page's answers on a phone, 44px touch targets.",
  },
  {
    file: "packages/ui/src/graphite/graphite.css",
    fragment: "padding: 0 10px",
    reason:
      "A 28px pill, a segment and a field keep 10px at their sides: between the steps (8 reads cramped beside a 13px word, 12 loose), and the scale has no 10 on purpose.",
  },
  {
    file: "packages/ui/src/graphite/graphite.css",
    fragment: "padding: var(--g-space-6) 10px",
    reason: "A text area's sides line up with a field's 10px.",
  },
  {
    file: "packages/ui/src/graphite/graphite.css",
    fragment: "padding-right: 28px",
    reason: "Room for a select's 12px chevron, 10px from the field's edge and 6px from its words.",
  },
  {
    file: "packages/ui/src/graphite/graphite.css",
    fragment: "padding: 0 9px",
    reason: "A 22px chip's sides: 9px sets its word optically inside the pill's round ends.",
  },
  {
    file: "packages/ui/src/graphite/graphite.css",
    fragment: "padding: 0 5px",
    reason: "A 20px keycap's sides, so one letter makes a square key.",
  },
  {
    file: "packages/ui/src/graphite/graphite.css",
    fragment: "line-height: 1",
    reason:
      "An agent's letter in its mark and the wordmark are one line set in a box of their own size, not running text.",
  },
  {
    file: "packages/ui/src/graphite/graphite.css",
    fragment: "padding-top: 0.06em",
    reason: "Centres an agent's letter optically in its mark, at whatever size the mark is.",
  },
  {
    file: "packages/ui/src/graphite/graphite.css",
    fragment: "g-pixel-on 40ms",
    reason: "A pixel of the drawn check turns on in one step; the component sets each one's delay.",
  },
  {
    file: "packages/ui/src/graphite/graphite.css",
    fragment: "gap: 0.375em",
    reason: "The wordmark's wing stands off its word by a share of the type, at every size.",
  },
  {
    file: "components/chat/new-chat.css",
    fragment: "min-height: 64px",
    reason:
      "The start screen's message box is a text area: two lines and its padding, then it grows.",
  },
  {
    file: "components/browser/browser.css",
    fragment: "min-height: 44px",
    reason: "An annotation's note is a text area: two lines, then it grows.",
  },
  {
    file: "components/settings/settings.css",
    fragment: "height: 34px",
    reason:
      "The theme gallery's small drawing of the window: its message box is drawn to the drawing's scale, not a control.",
  },
  {
    file: "components/setup/agent-connect.css",
    fragment: "height: 66px",
    reason: "The hub of the drawing of agents joining Ghost, sized for the drawing.",
  },
  {
    file: "components/setup/agent-connect.css",
    fragment: "height: 44px",
    reason: "An agent's tile in that drawing, sized for the drawing.",
  },
  {
    file: "components/setup/setup-map.css",
    fragment: "height: 44px",
    reason: "A tile in onboarding's drawn map, sized for the drawing.",
  },
  {
    file: "styles/chat-images.css",
    fragment: "height: 68px",
    reason: "A draft picture's thumbnail in the message box: a picture's size, not a row's.",
  },
];

const SPACING = /^(?:margin|padding)(?:-[a-z-]+)?$|^(?:row-|column-)?gap$/;
const RADIUS = /^border(?:-[a-z]+)*-radius$/;
const LENGTH = /(?<![\w-])(-?\d*\.?\d+)(px|rem|em)\b/g;
const HEX = /#[0-9a-fA-F]{3,8}\b|%23[0-9a-fA-F]{3,8}\b/;
const TIME = /(?<![\w-])(\d*\.?\d+)(ms|s)\b/g;
const WEIGHTS = new Set(["inherit"]);

/** The files that define the palette and the shadows: raw values belong here and nowhere else. */
export const TOKEN_FILES = new Set([
  "packages/ui/src/graphite/tokens.css",
  "packages/ui/src/graphite/themes.css",
  "apps/desktop/src/ui-tokens.css",
]);

const COLOUR_FUNCTION = /(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i;
const COLOUR_PROPERTY =
  /^(?:color|background(?:-color)?|border(?:-(?:top|right|bottom|left|block|inline)(?:-start|-end)?)?(?:-color)?|outline(?:-color)?|fill|stroke|caret-color|accent-color|text-decoration(?:-color)?|column-rule(?:-color)?|box-shadow|text-shadow)$/;
const NAMED_COLOUR =
  /(?<![\w-])(?:white|black|red|green|blue|gray|grey|silver|orange|yellow|purple|pink|navy|teal)(?![\w-])/i;
const SHADOW_TOKEN = /^var\(--(?:g-shadow[\w-]*|ui-[\w-]*shadow[\w-]*)\)$/;
const CONTROL_HEIGHT =
  /^(?:var\(--g-(?:control-sm|control|control-lg|row|button-h)\)|auto|none|inherit|0|100%|fit-content)$/;
const HEIGHT = /^(?:height|min-height|block-size|min-block-size)$/;
/**
 * The band the scale of heights owns, in px: from the smallest control (24) to a card's row with a
 * tile (68). Under it stand marks (dots, bars, icons, badges) and over it layout (wells, panes,
 * drawings), which are sizes of their own.
 */
export const SCALE_BAND = [24, 68];

/** Comments become spaces, so offsets and line numbers stay true. */
function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "));
}

/** Splits at commas outside parentheses and brackets: a selector list, or a shadow's layers. */
function splitTop(value) {
  const parts = [];
  let depth = 0;
  let current = "";
  for (const character of value) {
    if (character === "(" || character === "[") depth++;
    if (character === ")" || character === "]") depth--;
    if (character === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else current += character;
  }
  parts.push(current.trim());
  return parts.filter(Boolean);
}

/** Every block's opening offset, closing offset and prelude (its selector or at-rule). */
function blocksOf(text) {
  const blocks = [];
  const open = [];
  let start = 0;
  for (let at = 0; at < text.length; at++) {
    const character = text[at];
    if (character === "{") {
      open.push({ open: at, prelude: text.slice(start, at).trim() });
      start = at + 1;
    } else if (character === "}") {
      const block = open.pop();
      if (block) blocks.push({ ...block, close: at });
      start = at + 1;
    } else if (character === ";") start = at + 1;
  }
  return blocks;
}

/** Whether an offset is inside a @keyframes rule, in any of its frames. */
function inKeyframes(blocks, offset) {
  return blocks.some(
    (block) =>
      block.open < offset &&
      offset < block.close &&
      /^@(?:-webkit-)?keyframes\b/i.test(block.prelude),
  );
}

/** The selector of the innermost rule around an offset. */
function selectorAt(blocks, offset) {
  let inner = null;
  for (const block of blocks)
    if (block.open < offset && offset < block.close && (!inner || block.open > inner.open))
      inner = block;
  return inner?.prelude ?? "";
}

/**
 * Whether a selector list styles a control that takes one of the three heights: a button, a field or a
 * select (by Graphite's class, by tag, or by a class named "-input"). Pseudo-elements, text areas,
 * check boxes, radios, switches and ranges are not.
 */
export function stylesControl(selector) {
  return splitTop(selector).some((one) => {
    const compounds = one.split(/\s*[>+~]\s*|\s+(?![^[(]*[\])])/);
    const subject = compounds[compounds.length - 1] ?? "";
    // A pseudo-element and a text area (as tall as its lines) are not controls of one height.
    if (subject.includes("::") || /textarea/.test(subject)) return false;
    if (
      /\[(?:type=["']?(?:checkbox|radio|range|color|file|hidden)|role=["']?switch)\b/.test(subject)
    )
      return false;
    return (
      /\.g-(?:button|input|select)(?![\w-])/.test(subject) ||
      /^(?:input|select)(?![\w-])/.test(subject) ||
      /\.[\w-]+-input(?![\w-])/.test(subject)
    );
  });
}

/** The last compound of each selector in a list: what the rule styles. */
function subjectsOf(selector) {
  return splitTop(selector).map((one) => {
    const compounds = one.split(/\s*[>+~]\s*|\s+(?![^[(]*[\])])/);
    return compounds[compounds.length - 1] ?? "";
  });
}

/** Whether a selector list styles only text areas, which are as tall as their lines. */
export function stylesTextArea(selector) {
  const subjects = subjectsOf(selector);
  return subjects.length > 0 && subjects.every((subject) => /textarea/i.test(subject));
}

/**
 * What breaks a theme in one declaration: a raw colour, a soft shadow, an off-scale control, a
 * height off the scale.
 */
function themeProblems(property, value, selector) {
  const problems = [];
  const bare = withoutVars(value);
  if (HEX.test(value)) problems.push("raw hex colour; use a --g-* colour token");
  else if (COLOUR_FUNCTION.test(bare.replace(/color-mix\(/gi, "(")))
    problems.push("raw colour function; use a --g-* colour token (color-mix of tokens passes)");
  else if (
    (COLOUR_PROPERTY.test(property) || property.startsWith("--")) &&
    !/url\(/i.test(value) &&
    NAMED_COLOUR.test(bare)
  )
    problems.push("named colour; use a --g-* colour token");
  if (property === "box-shadow") {
    for (const layer of splitTop(value)) {
      if (/^(?:none|inherit|initial|unset)$/.test(layer) || SHADOW_TOKEN.test(layer)) continue;
      const lengths = [
        ...withoutVars(layer).matchAll(/(?<![\w-])-?\d*\.?\d+(?:px|rem|em)?(?![\w%-])/g),
      ];
      const blur = lengths[2] ? Number.parseFloat(lengths[2][0]) : 0;
      if (blur !== 0)
        problems.push(`a soft shadow (${layer}); use var(--g-shadow-*) or a hairline ring`);
      else if (lengths.length === 0)
        problems.push(`box-shadow ${layer} is not a shadow token; use var(--g-shadow-*)`);
    }
  }
  const control = property === "--g-button-h" || (HEIGHT.test(property) && stylesControl(selector));
  if (control && !CONTROL_HEIGHT.test(value.trim()))
    problems.push(
      `${property}: ${value.trim()} on a control; use var(--g-control-sm), var(--g-control) or var(--g-control-lg) (24, 28, 32px)`,
    );
  else if (HEIGHT.test(property) && !stylesTextArea(selector)) {
    for (const [, number, unit] of bare.matchAll(LENGTH)) {
      const size = Number(number);
      if (unit !== "px" || size < SCALE_BAND[0] || size > SCALE_BAND[1]) continue;
      problems.push(
        `${property}: ${number}px; a height from ${SCALE_BAND[0]} to ${SCALE_BAND[1]}px is one of the scale's: use a control's (var(--g-control-sm), var(--g-control), var(--g-control-lg)), a row's (var(--g-row), -tall, -plain, -card, -tile), var(--g-tile), var(--g-tile-sm), var(--g-tab), var(--g-band) or var(--g-band-window), or a sum of one and the spacing steps`,
      );
    }
  }
  return problems;
}

/** Whether an allowlist entry covers a declaration (or a line) in a file. */
function allowedBy(allowlist, file, text) {
  return allowlist.find(
    (entry) => entry.file === file && (!entry.fragment || text.includes(entry.fragment)),
  );
}

/** The website's stylesheets, from the repository's root. */
const SITE_STYLES = "apps/web/app/styles";
/** The sheets on the site's scales: spacing, radius, type and weight. */
const SITE_SCALED = new Set(["base.css", "chrome.css", "home.css", "pages.css"]);
/** The sheets held to the palettes and to nothing that blurs or glows. */
const SITE_SHEETS = [...SITE_SCALED, "mock.css", "admin.css"].sort();
/** Where the site's palettes are defined: raw colours belong here and nowhere else. */
const SITE_TOKEN_FILE = "base.css";
/** A palette's channels at an alpha: rgb(var(--s-k) / 0.5). */
const CHANNELS_AT_ALPHA = /rgba?\(\s*var\(--[\w-]+\)\s*\/\s*[\d.]+%?\s*\)/gi;

/** What leaves the site's scales in one declaration. */
export function siteScaleProblems(property, value) {
  const problems = [];
  const bare = withoutVars(value);
  const plain = value.trim();
  if (SPACING.test(property)) {
    for (const [, number, unit] of bare.matchAll(LENGTH)) {
      if (Number(number) === 0 || (unit === "px" && Math.abs(Number(number)) === 1)) continue;
      problems.push(`${number}${unit} in ${property}; use a --sp-* step`);
    }
  }
  if (RADIUS.test(property)) {
    for (const [, number, unit] of bare.matchAll(LENGTH)) {
      if (Number(number) === 0) continue;
      problems.push(`${number}${unit} radius; use var(--r), var(--r-pill) or var(--r-xs)`);
    }
  }
  if (property === "font-size" && !/^(?:inherit|var\(--t-\d\)|\d*\.?\d+em)$/.test(plain))
    problems.push(`font-size ${plain}; use a --t-* size`);
  if (property === "line-height" && !/^(?:inherit|normal|var\(--l-\d\))$/.test(plain))
    problems.push(`line-height ${plain}; use the --l-* height of its size`);
  if (property === "font-weight" && !/^(?:inherit|400|500)$/.test(plain))
    problems.push(`font-weight ${plain}; the site has two weights, 400 and 500`);
  return problems;
}

/**
 * A raw colour outside the palettes, or anything that blurs or glows, in one declaration. In a
 * keyframe (`moving`), a blur filter passes: an arrival sharpening out of a blur.
 */
export function sitePaletteProblems(property, value, tokens = false, moving = false) {
  const problems = [];
  const plain = value.trim();
  if (/backdrop-filter$/.test(property) && plain !== "none")
    problems.push("a backdrop filter; nothing on the site blurs");
  else if (/filter$/.test(property) && /drop-shadow\(/i.test(value))
    problems.push("a drop-shadow filter; nothing on the site glows");
  else if (/filter$/.test(property) && /blur\(/i.test(value) && !moving)
    problems.push(
      "a blur filter at rest; nothing on the site rests blurred (an arrival's @keyframes may blur)",
    );
  if (property === "box-shadow" || property === "text-shadow") {
    for (const layer of splitTop(value)) {
      if (/^(?:none|inherit|initial|unset)$/.test(layer)) continue;
      const lengths = [
        ...withoutVars(layer).matchAll(/(?<![\w-])-?\d*\.?\d+(?:px|rem|em)?(?![\w%-])/g),
      ];
      const blur = lengths[2] ? Number.parseFloat(lengths[2][0]) : 0;
      if (blur !== 0)
        problems.push(
          `a soft shadow (${layer}); nothing on the site glows, and a hairline ring passes`,
        );
    }
  }
  if (!tokens && (COLOUR_PROPERTY.test(property) || property.startsWith("--"))) {
    const bare = withoutVars(value.replace(CHANNELS_AT_ALPHA, ""));
    if (
      HEX.test(bare) ||
      COLOUR_FUNCTION.test(bare.replace(/color-mix\(/gi, "(")) ||
      (!/url\(/i.test(value) && NAMED_COLOUR.test(bare))
    )
      problems.push(
        "raw colour; use the site's palette (--s-*) or the drawn app's (--m-*), from base.css",
      );
  }
  return problems;
}

/** The problems in one of the website's sheets, `name` being its file name in the styles folder. */
export function lintSiteSheet(css, name, allowlist = ALLOWLIST) {
  const file = `${SITE_STYLES}/${name}`;
  const text = stripComments(css);
  const blocks = blocksOf(text);
  const found = [];
  for (const match of text.matchAll(
    /(?<=[{;]\s*)(-{0,2}[a-zA-Z][\w-]*)\s*:\s*([^;{}]+)(?=[;}])/g,
  )) {
    const [declaration, rawProperty, value] = match;
    const property = rawProperty.toLowerCase();
    const problems = [
      ...(SITE_SCALED.has(name) && !property.startsWith("--")
        ? siteScaleProblems(property, value)
        : []),
      ...sitePaletteProblems(
        property,
        value,
        name === SITE_TOKEN_FILE,
        inKeyframes(blocks, match.index),
      ),
    ];
    if (problems.length === 0) continue;
    const entry = allowedBy(allowlist, file, declaration);
    if (entry) {
      usedEntries.add(entry);
      continue;
    }
    const line = text.slice(0, match.index).split("\n").length;
    for (const problem of problems)
      found.push({ file, line, declaration: declaration.replace(/\s+/g, " ").trim(), problem });
  }
  return found;
}

/** Every problem in the website's sheets. */
export function lintSite(root) {
  return SITE_SHEETS.filter((name) => existsSync(resolve(root, SITE_STYLES, name))).flatMap(
    (name) => lintSiteSheet(readFileSync(resolve(root, SITE_STYLES, name), "utf8"), name),
  );
}

/** The entries that covered something, so a stale one can be reported. */
const usedEntries = new Set();

/** Removes var(...) references (with nesting), so token names never read as values. */
function withoutVars(value) {
  let out = value;
  for (;;) {
    const next = out.replace(/var\([^()]*\)/g, "");
    if (next === out) return out;
    out = next;
  }
}

function problemsIn(property, value) {
  const problems = [];
  const bare = withoutVars(value);
  if (SPACING.test(property)) {
    for (const [, number, unit] of bare.matchAll(LENGTH)) {
      if (Number(number) === 0 || (unit === "px" && Math.abs(Number(number)) === 1)) continue;
      problems.push(`${number}${unit} in ${property}; use a --g-space-* token`);
    }
  }
  if (RADIUS.test(property)) {
    for (const [, number, unit] of bare.matchAll(LENGTH)) {
      if (Number(number) === 0) continue;
      problems.push(`${number}${unit} radius; use a --g-radius-* token`);
    }
  }
  if (property === "font-size" && !/^(?:inherit|var\(--g-[\w-]+\))$/.test(value.trim())) {
    problems.push(`font-size ${value.trim()}; use a --g-text-* token`);
  }
  if (property === "line-height" && !/^(?:inherit|normal|var\(--g-[\w-]+\))$/.test(value.trim())) {
    problems.push(`line-height ${value.trim()}; use a --g-leading-* token`);
  }
  if (property === "font-weight") {
    const weight = value.trim();
    if (!WEIGHTS.has(weight) && !/^var\(--g-weight-[\w-]+\)$/.test(weight)) {
      problems.push(
        `font-weight ${weight}; use var(--g-weight-regular), -medium or -semibold, which each platform grades`,
      );
    }
  }
  if (/^(?:transition|animation)(?:-duration|-delay)?$/.test(property)) {
    for (const [, number] of bare.matchAll(TIME)) {
      if (Number(number) === 0) continue;
      problems.push(`${number} in ${property}; use a --g-dur-* token`);
    }
  }
  return problems;
}

/**
 * The problems in one stylesheet. `file` is its path relative to apps/desktop/src, with forward
 * slashes, as the allowlist names it.
 */
export function lintStylesheet(css, file, allowlist = ALLOWLIST, { scales = true } = {}) {
  const text = stripComments(css);
  const blocks = blocksOf(text);
  const tokens = TOKEN_FILES.has(file) || TOKEN_FILES.has(`apps/desktop/src/${file}`);
  const found = [];
  for (const match of text.matchAll(
    /(?<=[{;]\s*)(-{0,2}[a-zA-Z][\w-]*)\s*:\s*([^;{}]+)(?=[;}])/g,
  )) {
    const [declaration, rawProperty, value] = match;
    const property = rawProperty.toLowerCase();
    const custom = property.startsWith("--");
    const problems = [
      ...(scales && !custom ? problemsIn(property, value) : []),
      ...(tokens ? [] : themeProblems(property, value, selectorAt(blocks, match.index))),
    ];
    if (problems.length === 0) continue;
    const entry = allowedBy(allowlist, file, declaration);
    if (entry) {
      usedEntries.add(entry);
      continue;
    }
    const line = text.slice(0, match.index).split("\n").length;
    for (const problem of problems) {
      found.push({ file, line, declaration: declaration.replace(/\s+/g, " ").trim(), problem });
    }
  }
  return found;
}

/**
 * A raw colour in a component's inline style: `style={{ color: "#fff" }}`, a style object handed to
 * Object.assign, `.style.color = "..."` or setProperty. Data that happens to be a colour (a
 * project's chosen colour) is not a style and passes.
 */
export function lintInlineColours(source, file, allowlist = ALLOWLIST) {
  const found = [];
  const report = (offset, text) => {
    if (!(HEX.test(text) || COLOUR_FUNCTION.test(text) || NAMED_COLOUR.test(text))) return;
    const entry = allowedBy(allowlist, file, text);
    if (entry) {
      usedEntries.add(entry);
      return;
    }
    found.push({
      file,
      line: source.slice(0, offset).split("\n").length,
      declaration: text.trim(),
      problem: "raw colour in an inline style; use a --g-* colour token (var(--g-...))",
    });
  };
  /** The object literal that opens at `start` (its "{"), to its matching brace. */
  const objectAt = (start) => {
    let depth = 0;
    for (let at = start; at < source.length; at++) {
      if (source[at] === "{") depth++;
      else if (source[at] === "}" && --depth === 0) return source.slice(start, at + 1);
    }
    return source.slice(start);
  };
  const STYLE_OBJECT = /style=\{\{|Object\.assign\([\w.?]*\.style,\s*\{/g;
  for (const match of source.matchAll(STYLE_OBJECT)) {
    const open = match.index + match[0].length - 1;
    const body = objectAt(open);
    for (const entry of body.matchAll(/([\w$"'-]+)\s*:\s*(["'`])([^"'`]*)\2/g)) {
      const property = entry[1].replace(/["']/g, "");
      if (!/color|background|border|outline|fill|stroke|shadow|caret|accent/i.test(property))
        continue;
      report(open + entry.index, `${property}: ${entry[2]}${entry[3]}${entry[2]}`);
    }
  }
  for (const match of source.matchAll(
    /\.style\.(\w*(?:[cC]olor|[bB]ackground|[bB]order|[sS]hadow|fill|stroke)\w*)\s*=\s*(["'`])([^"'`]*)\2/g,
  ))
    report(match.index, match[0]);
  for (const match of source.matchAll(
    /setProperty\(\s*(["'])([\w-]*(?:color|background|border|shadow|fill|stroke)[\w-]*)\1\s*,\s*(["'`])([^"'`]*)\3/g,
  ))
    report(match.index, match[0]);
  return found;
}

/**
 * The shared primitives (packages/ui/src/graphite): their stylesheet is held to the scales and to
 * what breaks a theme, as the app's are, and their components' inline styles to the palette. The
 * token files define the scales, so only their colours' absence elsewhere is checked.
 */
export function lintShared(root) {
  const folder = resolve(root, "packages/ui/src/graphite");
  if (!existsSync(folder)) return [];
  return sources(folder, [".css", ".tsx"]).flatMap((path) => {
    const file = relative(root, path).split(sep).join("/");
    const text = readFileSync(path, "utf8");
    return path.endsWith(".css")
      ? lintStylesheet(text, file, ALLOWLIST, { scales: !TOKEN_FILES.has(file) })
      : lintInlineColours(text, file);
  });
}

/** Raw colours in the desktop app's inline styles. */
export function lintDesktopInline(root) {
  const folder = resolve(root, "apps/desktop/src");
  if (!existsSync(folder)) return [];
  return sources(folder, [".tsx", ".ts"])
    .filter((path) => !/\.test\.tsx?$/.test(path))
    .flatMap((path) =>
      lintInlineColours(readFileSync(path, "utf8"), relative(root, path).split(sep).join("/")),
    );
}

/**
 * The allowlist's entries that covered nothing in this run, in a tree that holds their file: stale,
 * so they must go.
 */
export function staleEntries(root, allowlist = ALLOWLIST) {
  return allowlist.filter(
    (entry) =>
      !usedEntries.has(entry) &&
      (existsSync(resolve(root, entry.file)) ||
        existsSync(resolve(root, "apps/desktop/src", entry.file))),
  );
}

function stylesheets(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...stylesheets(path));
    else if (name.endsWith(".css")) out.push(path);
  }
  return out.sort();
}

/** Lints every stylesheet under <root>/apps/desktop/src and returns the problems. */
export function lintDesktop(root) {
  const source = resolve(root, "apps/desktop/src");
  return stylesheets(source).flatMap((path) =>
    lintStylesheet(readFileSync(path, "utf8"), relative(source, path).split(sep).join("/")),
  );
}

/*
 * No eyebrows, ever (owner, 1 November 2026): no small label above a heading or a section on the
 * website or in the app. The checks catch the shapes eyebrows take in code:
 *
 * - uppercase text (a first letter capitalised with ::first-letter is a different thing);
 * - a class named for one: eyebrow, kicker, overline;
 * - a label generated by CSS that shouts (content with a run of capitals, like "AURACODE / ...").
 */
const EYEBROW_CLASS = /\b[\w-]*(?:eyebrow|kicker|overline)[\w-]*\b/i;
const SHOUTING = /content\s*:\s*(["'])[^"']*[A-Z]{3,}[^"']*\1/;

/** The eyebrow problems in one stylesheet or component source, by line. */
export function lintEyebrows(text, file) {
  const found = [];
  const lines = stripComments(text).split("\n");
  lines.forEach((line, index) => {
    const at = { file, line: index + 1, declaration: line.trim() };
    if (/text-transform\s*:\s*uppercase/i.test(line)) {
      const opening = lines
        .slice(0, index + 1)
        .reverse()
        .find((candidate) => candidate.includes("{"));
      if (!opening?.includes("::first-letter")) found.push({ ...at, problem: "uppercase text" });
    }
    const named = line.match(EYEBROW_CLASS);
    if (named && /class|\.|:is|:where/.test(line))
      found.push({ ...at, problem: `"${named[0]}" names an eyebrow` });
    if (SHOUTING.test(line)) found.push({ ...at, problem: "a generated uppercase label" });
  });
  return found;
}

function sources(dir, extensions) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (name === "node_modules" || name === "build" || name === "dist") continue;
    if (statSync(path).isDirectory()) out.push(...sources(path, extensions));
    else if (extensions.some((extension) => name.endsWith(extension))) out.push(path);
  }
  return out.sort();
}

/** Every eyebrow in the website, the desktop app and the shared primitives. */
export function lintEyebrowsIn(root) {
  const roots = ["apps/web/app", "apps/desktop/src", "packages/ui/src/graphite"];
  return roots
    .map((folder) => resolve(root, folder))
    .filter((folder) => existsSync(folder))
    .flatMap((folder) =>
      sources(folder, [".css", ".tsx"]).flatMap((path) =>
        lintEyebrows(readFileSync(path, "utf8"), relative(root, path).split(sep).join("/")),
      ),
    );
}

/*
 * A custom property that nothing defines. `var(--x)` with no fallback is then invalid at the
 * moment the browser computes the value, and the whole declaration falls back to nothing: a
 * padding of two tokens loses both when one of them is misspelt. A reference with a fallback
 * (`var(--x, 0px)`) is a deliberate "may be unset" and passes.
 */
const DEFINITION = /(--[a-zA-Z0-9_-]+)\s*:/g;
const NAMED_IN_SCRIPT = /["'`](--[a-zA-Z0-9_-]+)["'`]/g;
const BARE_REFERENCE = /var\(\s*(--[a-zA-Z0-9_-]+)\s*\)/g;

/** The custom properties a stylesheet defines, or a script names (an inline style, setProperty). */
export function definedIn(text, isStylesheet) {
  const source = isStylesheet ? stripComments(text) : text;
  const pattern = isStylesheet ? DEFINITION : NAMED_IN_SCRIPT;
  return [...source.matchAll(pattern)].map((match) => match[1]);
}

/** The references in one stylesheet to a custom property outside `defined`. */
export function lintUndefined(css, file, defined) {
  const found = [];
  stripComments(css)
    .split("\n")
    .forEach((line, index) => {
      for (const [, name] of line.matchAll(BARE_REFERENCE)) {
        if (defined.has(name)) continue;
        found.push({
          file,
          line: index + 1,
          declaration: line.trim(),
          problem: `${name} is defined nowhere, so this declaration is dropped`,
        });
      }
    });
  return found;
}

/** Every reference to an undefined custom property in the app, the website and the shared styles. */
export function lintUndefinedIn(root) {
  const files = ["apps/desktop/src", "apps/web/app", "packages/ui/src"]
    .map((folder) => resolve(root, folder))
    .filter((folder) => existsSync(folder))
    .flatMap((folder) => sources(folder, [".css", ".ts", ".tsx"]))
    .map((path) => ({ path, text: readFileSync(path, "utf8"), css: path.endsWith(".css") }));
  const defined = new Set(files.flatMap(({ text, css }) => definedIn(text, css)));
  return files
    .filter(({ css }) => css)
    .flatMap(({ path, text }) =>
      lintUndefined(text, relative(root, path).split(sep).join("/"), defined),
    );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(process.argv[2] ?? process.cwd());
  try {
    const problems = [
      ...lintDesktop(root).map((found) => ({ ...found, file: `apps/desktop/src/${found.file}` })),
      ...lintShared(root),
      ...lintDesktopInline(root),
      ...lintSite(root),
    ];
    if (problems.length === 0) {
      console.log(
        "Desktop stylesheets and the shared primitives use Graphite tokens only: no raw colour, soft shadow, off-scale control or height off the scale. The website's sheets keep to its scales and palettes, and nothing on it rests blurred or glows.",
      );
    } else {
      for (const { file, line, declaration, problem } of problems) {
        console.error(`${file}:${line}: ${problem}\n    ${declaration}`);
      }
      console.error(
        `${problems.length} declaration(s) leave their scales. Use the --g-* tokens in the app (docs/design/visual-language.md, "Ghost" and "Shared foundation") and the site's own in apps/web/app/styles ("Website"), or add a justified entry to ALLOWLIST in .github/scripts/check-styles.mjs.`,
      );
      process.exitCode = 1;
    }
    const stale = staleEntries(root);
    if (stale.length) {
      for (const entry of stale)
        console.error(
          `ALLOWLIST: ${entry.file}${entry.fragment ? ` "${entry.fragment}"` : ""} covers nothing any more; remove it.`,
        );
      process.exitCode = 1;
    }
    const eyebrows = lintEyebrowsIn(root);
    if (eyebrows.length === 0) {
      console.log("No eyebrows on the website or in the app.");
    } else {
      for (const { file, line, declaration, problem } of eyebrows) {
        console.error(`${file}:${line}: ${problem}\n    ${declaration}`);
      }
      console.error(
        `${eyebrows.length} eyebrow(s) found. Headings stand on their own: no label above a heading or section (docs/design/visual-language.md).`,
      );
      process.exitCode = 1;
    }
    const unset = lintUndefinedIn(root);
    if (unset.length === 0) {
      console.log("Every token a stylesheet uses is defined.");
    } else {
      for (const { file, line, declaration, problem } of unset) {
        console.error(`${file}:${line}: ${problem}\n    ${declaration}`);
      }
      console.error(
        `${unset.length} reference(s) to a token that does not exist. Use a step the scale has (packages/ui/src/graphite/tokens.css), or give the reference a fallback if it may be unset on purpose.`,
      );
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(`Could not check the desktop stylesheets: ${error.message}`);
    process.exitCode = 1;
  }
}
