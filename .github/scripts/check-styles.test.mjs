import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { lintStylesheet } from "./check-styles.mjs";

const script = fileURLToPath(new URL("./check-styles.mjs", import.meta.url));
const problems = (css, file = "shell.css", allowlist) =>
  lintStylesheet(css, file, allowlist).map((found) => found.problem);

test("a stylesheet on Graphite's tokens passes", () => {
  const css = `
    /* #ff0000 in a comment is not a colour. */
    .row {
      --row-indent: 36px;
      margin: 0 calc(var(--g-space-8) * -1);
      padding: var(--g-space-12) var(--g-space-16);
      gap: 1px;
      border-radius: var(--g-radius-8);
      color: var(--g-fg-1);
      font-size: var(--g-text-ui);
      line-height: var(--g-leading-ui);
      font-weight: var(--g-weight-medium);
      transition: color var(--g-dur-fast) cubic-bezier(0.4, 0, 0.2, 1), opacity 0ms;
      animation: spin var(--g-dur-count) steps(1, end) infinite;
    }`;
  assert.deepEqual(problems(css), []);
});

test("raw hex colours fail, including ones encoded in data URLs", () => {
  assert.equal(problems(".a { color: #ededed; }").length, 1);
  assert.equal(problems(".a { border: 1px solid #FFF; }").length, 1);
  assert.equal(
    problems(`.a { background: url("data:image/svg+xml,stroke='%23858585'"); }`).length,
    1,
  );
  assert.deepEqual(problems("#add { color: var(--g-fg-1); }"), []);
});

test("raw colour functions and named colours fail outside the token files", () => {
  assert.equal(problems(".a { color: rgb(0 0 0 / 0.4); }").length, 1);
  assert.equal(problems(".a { background: hsl(210 20% 50%); }").length, 1);
  assert.equal(problems(".a { --tone: oklch(0.7 0.1 30); }").length, 1, "custom properties too");
  assert.equal(problems(".a { --tone: #fff; }").length, 1);
  assert.equal(problems(".a { border: 1px solid white; }").length, 1);
  assert.deepEqual(
    problems(
      ".a { color: color-mix(in srgb, var(--g-red) 40%, transparent); mask-image: linear-gradient(black, transparent); border-color: currentColor; }",
    ),
    [],
  );
  // The token files define the palette.
  assert.deepEqual(problems(".a { --g-fg-1: #ededed; }", "ui-tokens.css"), []);
});

test("a soft shadow must be a shadow token; hairline rings pass", () => {
  assert.match(problems(".a { box-shadow: 0 4px 12px var(--g-glass-rim); }")[0], /soft shadow/);
  assert.equal(problems(".a { box-shadow: var(--ui-thing); }").length, 1);
  assert.deepEqual(
    problems(
      ".a { box-shadow: inset 0 0 0 1px var(--g-glass-rim), 0 1px 0 var(--g-line), var(--g-shadow-pop); } .b { box-shadow: var(--ui-pane-shadow); } .c { box-shadow: none; }",
    ),
    [],
  );
});

test("controls take one of the three heights", () => {
  assert.equal(problems(".x .g-button { height: 36px; }").length, 1);
  assert.equal(problems(".x { --g-button-h: 30px; }").length, 1);
  assert.equal(problems(".palette-input { height: 52px; }", "chat.css").length, 1);
  assert.equal(problems(".x > select { min-height: 32px; }").length, 1, "on-scale px is raw too");
  assert.deepEqual(
    problems(
      [
        ".g-input { height: var(--g-control-lg); }",
        ".x { --g-button-h: var(--g-control-sm); }",
        ".x input[type='checkbox'] { height: 16px; }",
        '.x input:where([type="radio"]) { height: 16px; }',
        ".g-textarea, .g-input:where(textarea) { min-height: 72px; }",
        ".x .g-button::before { height: 6px; }",
        ".agent-row { min-height: var(--g-row-card); }",
        ".x .g-button-icon { height: 18px; }",
      ].join("\n"),
    ),
    [],
  );
});

test("a height from 24 to 68px is one of the scale's, on every selector", () => {
  assert.match(
    problems(".agent-row { min-height: 60px; }")[0],
    /^min-height: 60px; a height from 24 to 68px is one of the scale's/,
  );
  assert.equal(problems(".tab { height: 36px; }").length, 1);
  assert.equal(problems(".foot { min-height: calc(100% - 44px); }").length, 1, "in a sum too");
  assert.equal(
    problems(".a { block-size: 24px; } .b { min-block-size: 68px; }").length,
    2,
    "the band's two ends are in it",
  );
  assert.equal(
    problems(".note .g-textarea, .note .foot { min-height: 56px; }").length,
    1,
    "a list that is not text areas only",
  );
  assert.deepEqual(
    problems(
      [
        ".agent-row { min-height: var(--g-row-card); }",
        ".foot { min-height: calc(var(--g-control) + var(--g-space-24)); }",
        // Under the band: a mark's own size.
        ".dot { height: 6px; } .icon { height: 20px; } .badge { min-height: 23px; }",
        // Over it: layout. A maximum is a limit, and a width is not a height.
        ".well { height: 240px; max-height: 44px; width: 44px; }",
        ".pane { min-height: min(48vh, 480px); }",
        // A text area is as tall as its lines.
        ".note .g-textarea { min-height: 56px; }",
        ".a textarea, .b .x-textarea { min-height: 36px; }",
        // Not px, and a value given a name.
        ".line { height: 1.5em; }",
        ".x { --row-room: 44px; }",
      ].join("\n"),
    ),
    [],
  );
});

test("the shared primitives' own sheet is held to the scales; the token files define them", async (t) => {
  const { lintShared } = await import("./check-styles.mjs");
  const root = mkdtempSync(join(tmpdir(), "ghost-styles-shared-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const folder = join(root, "packages/ui/src/graphite");
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, "graphite.css"),
    [
      ".g-part { padding: 14px; }",
      ".g-part { min-height: 40px; }",
      ".g-part { font-size: 15px; }",
      ".g-part { gap: var(--g-space-8); min-height: var(--g-row-tall); border-radius: var(--g-radius-10); }",
    ].join("\n"),
  );
  writeFileSync(
    join(folder, "tokens.css"),
    ":root { --g-space-8: 8px; --g-row-tall: 40px; }\n.g-root { font-size: 13px; line-height: 20px; }",
  );
  const found = lintShared(root);
  assert.deepEqual(
    found.map(({ file, line }) => `${file}:${line}`),
    [1, 2, 3].map((line) => `packages/ui/src/graphite/graphite.css:${line}`),
  );
  assert.match(found[0].problem, /14px in padding/);
  assert.match(found[1].problem, /a height from 24 to 68px/);
  assert.match(found[2].problem, /font-size 15px/);
});

test("inline styles in components take no raw colour", async () => {
  const { lintInlineColours } = await import("./check-styles.mjs");
  const inline = (source) => lintInlineColours(source, "x.tsx", []).map((found) => found.line);
  assert.deepEqual(inline('<div style={{ color: "#fff", gap: 4 }} />'), [1]);
  assert.deepEqual(inline('<div\n  style={{ background: "rgb(0 0 0)" }} />'), [2]);
  assert.deepEqual(
    inline('Object.assign(frame.style, { border: "0", background: "white" });'),
    [1],
  );
  assert.deepEqual(inline('node.style.backgroundColor = "#000";'), [1]);
  assert.deepEqual(inline('node.style.setProperty("--tone-color", "hsl(0 0% 0%)");'), [1]);
  assert.deepEqual(
    inline(
      '<div style={{ color: "var(--g-fg-1)", "--x": project.color }} />\nconst project = { color: "#8c9c88" };',
    ),
    [],
  );
});

test("spacing must use --g-space-* tokens", () => {
  assert.match(problems(".a { padding: 10px 14px; }")[0], /10px in padding/);
  assert.equal(problems(".a { padding: 10px 14px; }").length, 2);
  assert.equal(problems(".a { margin-left: -18px; }").length, 1);
  assert.equal(problems(".a { gap: 12px; }").length, 1, "on-scale px is still a raw value");
  assert.equal(problems(".a { row-gap: 0.5rem; }").length, 1);
  assert.equal(problems(".a { padding-inline: 2em; }").length, 1);
  assert.deepEqual(
    problems(".a { margin: 0 auto; padding: 0px; gap: 1px; margin-top: -1px; }"),
    [],
  );
  assert.deepEqual(problems(".a { padding-top: clamp(var(--g-space-64), 16vh, 50%); }"), []);
});

test("radii must use --g-radius-* tokens", () => {
  assert.equal(problems(".a { border-radius: 10px; }").length, 1);
  assert.equal(problems(".a { border-top-left-radius: 2px; }").length, 1);
  assert.deepEqual(problems(".a { border-radius: 0 var(--g-radius-8) var(--g-radius-8) 0; }"), []);
});

test("type sizes and line heights must use tokens", () => {
  assert.equal(problems(".a { font-size: 14px; }").length, 1);
  assert.equal(problems(".a { font-size: 0.9em; }").length, 1);
  assert.equal(problems(".a { line-height: 1.5; }").length, 1);
  assert.equal(problems(".a { line-height: 22px; }").length, 1);
  assert.deepEqual(
    problems(
      ".a { font-size: inherit; line-height: normal; } .b { line-height: var(--g-leading-prose); }",
    ),
    [],
  );
});

test("weights come only from the weight tokens, which each platform grades", () => {
  assert.equal(problems(".a { font-weight: 450; }").length, 1);
  assert.equal(problems(".a { font-weight: 600; }").length, 1);
  assert.equal(problems(".a { font-weight: 700; }").length, 1);
  assert.equal(problems(".a { font-weight: bold; }").length, 1);
  assert.deepEqual(
    problems(
      ".a { font-weight: var(--g-weight-semibold); } .b { font-weight: var(--g-weight-medium); } .c { font-weight: inherit; }",
    ),
    [],
  );
});

test("durations must use --g-dur-* tokens", () => {
  assert.equal(problems(".a { animation: peek 220ms var(--g-ease-out); }").length, 1);
  assert.equal(problems(".a { animation: spin 0.9s linear infinite; }").length, 1);
  assert.equal(problems(".a { transition-duration: 240ms; }").length, 1);
  assert.deepEqual(problems(".a { transition-duration: 0ms; animation-delay: 0s; }"), []);
});

test("the allowlist names one declaration in one file", () => {
  const allowlist = [{ file: "setup.css", fragment: "line-height: 1.1875", reason: "fluid" }];
  assert.deepEqual(problems(".a { line-height: 1.1875; }", "setup.css", allowlist), []);
  assert.equal(problems(".a { line-height: 1.1875; }", "chat.css", allowlist).length, 1);
  assert.equal(problems(".a { line-height: 1.5; }", "setup.css", allowlist).length, 1);
});

test("problems carry their file and line", () => {
  const [found] = lintStylesheet(".a {\n  color: var(--g-fg-1);\n  padding: 10px;\n}", "chat.css");
  assert.equal(found.file, "chat.css");
  assert.equal(found.line, 3);
  assert.equal(found.declaration, "padding: 10px");
});

for (const [name, css, expected] of [
  ["a clean desktop tree", ".a { padding: var(--g-space-8); }", 0],
  ["a desktop tree off the scale", ".a { padding: 10px; }", 1],
  ["a desktop tree with a token nothing defines", ".a { padding: var(--g-space-10); }", 1],
]) {
  test(`the command reports ${name}`, (t) => {
    const root = mkdtempSync(join(tmpdir(), "auracode-styles-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    mkdirSync(join(root, "apps/desktop/src/components"), { recursive: true });
    writeFileSync(join(root, "apps/desktop/src/components/a.css"), css);
    mkdirSync(join(root, "packages/ui/src/graphite"), { recursive: true });
    writeFileSync(join(root, "packages/ui/src/graphite/tokens.css"), ":root { --g-space-8: 8px; }");
    const result = spawnSync(process.execPath, [script, root], { encoding: "utf8" });
    assert.equal(result.status, expected, result.stderr);
    if (expected !== 0)
      assert.match(
        result.stderr,
        /apps\/desktop\/src\/components\/a\.css:1: (?:10px|--g-space-10 is defined nowhere)/,
      );
  });
}

test("eyebrows fail wherever they hide", async () => {
  const { lintEyebrows } = await import("./check-styles.mjs");
  const eyebrows = (text) => lintEyebrows(text, "x.css").map((found) => found.problem);
  assert.equal(eyebrows(".a {\n  text-transform: uppercase;\n}").length, 1);
  assert.equal(eyebrows(".section-kicker {\n  color: red;\n}").length, 1);
  assert.equal(eyebrows('<p className="hero-eyebrow">Work</p>').length, 1);
  assert.equal(eyebrows('.page-head::before {\n  content: "AURACODE / INFORMATION";\n}').length, 1);
  assert.deepEqual(eyebrows(".cmd::first-letter {\n  text-transform: uppercase;\n}"), []);
  assert.deepEqual(eyebrows('.a::after {\n  content: "+";\n}'), []);
  assert.deepEqual(eyebrows(".title {\n  text-transform: none;\n}"), []);
});

test("a token nothing defines fails, since the browser drops the whole declaration", async () => {
  const { definedIn, lintUndefined, lintUndefinedIn } = await import("./check-styles.mjs");
  const tokens =
    ":root {\n  --g-space-8: 8px;\n  --g-space-12: 12px;\n}\n/* --g-space-10: 10px; */\n";
  const script =
    'node.style.setProperty("--row-height", "28px");\nconst style = { "--depth": 2 };\n';
  const defined = new Set([...definedIn(tokens, true), ...definedIn(script, false)]);
  assert.deepEqual([...defined].sort(), ["--depth", "--g-space-12", "--g-space-8", "--row-height"]);
  const sheet = [
    ".pill {",
    "  padding: 0 var(--g-space-12) 0 var(--g-space-10);",
    "  height: var(--row-height);",
    "  margin: var(--maybe-unset, 0px);",
    "  /* gap: var(--in-a-comment); */",
    "  z-index: var( --depth );",
    "}",
  ].join("\n");
  const found = lintUndefined(sheet, "shell.css", defined);
  assert.equal(found.length, 1);
  assert.equal(found[0].line, 2);
  assert.match(found[0].problem, /--g-space-10 is defined nowhere/);
  // The repository itself is clean.
  assert.deepEqual(lintUndefinedIn(fileURLToPath(new URL("../../", import.meta.url))), []);
});

test("the website's sheets keep to its scales, its palettes and nothing that blurs", async () => {
  const { lintSiteSheet, lintSite } = await import("./check-styles.mjs");
  const site = (css, name = "home.css") =>
    lintSiteSheet(css, name, []).map((found) => found.problem);
  // On the scales: steps, sizes with their heights, the radius and the pill, two weights, the
  // palettes, a palette's channels at an alpha, a hairline ring.
  assert.deepEqual(
    site(`.a {
      margin: 0 auto var(--sp-8);
      padding: var(--sp-4) calc(var(--sp-6) * -1);
      gap: 1px;
      font-size: var(--t-3);
      line-height: var(--l-3);
      font-weight: 500;
      border-radius: var(--r-pill);
      color: var(--s-soft);
      background-color: rgb(var(--s-k) / 0.08);
      box-shadow: inset 0 0 0 1px var(--s-line);
    }
    .b code { font-size: 0.88em; border-radius: 50%; }`),
    [],
  );
  // Off them.
  assert.match(site(".a { padding: 18px; }")[0], /--sp-\* step/);
  assert.match(site(".a { border-radius: 10px; }")[0], /var\(--r\)/);
  assert.match(site(".field-input { border-radius: 10px; }", "admin.css")[0], /var\(--r\)/);
  assert.match(site(".a { font-size: 15px; }")[0], /--t-\* size/);
  assert.match(site(".a { line-height: 1.4; }")[0], /--l-\* height/);
  assert.deepEqual(site(".a { font-weight: var(--s-medium); }"), []);
  assert.equal(site(".a { font-weight: 450; }").length, 1);
  assert.match(site(".a { font-weight: 600; }")[0], /400, 500 and var/);
  // Raw colours outside base.css, which defines the palettes.
  assert.match(site(".a { color: #fff; }")[0], /raw colour/);
  assert.match(site(".a { --tone: rgb(10 10 10); }", "chrome.css")[0], /raw colour/);
  assert.deepEqual(site(":root { --s-bg: #000000; }", "base.css"), []);
  // Nothing blurs or glows, in any of them, base.css and the drawn app included.
  assert.match(site(".a { backdrop-filter: blur(12px); }", "chrome.css")[0], /blurs/);
  assert.match(site(".a { filter: drop-shadow(0 0 8px var(--s-ink)); }", "mock.css")[0], /glows/);
  assert.match(site(".a { box-shadow: 0 0 24px var(--s-ink); }", "base.css")[0], /soft shadow/);
  assert.match(site(".a { text-shadow: 0 0 6px var(--m-fg-1); }", "mock.css")[0], /soft shadow/);
  // An arrival may sharpen out of a blur in its keyframes; nothing rests blurred, nothing glows.
  assert.deepEqual(site("@keyframes in { from { opacity: 0; filter: blur(14px); } }"), []);
  assert.deepEqual(site("@keyframes in { 0%, 50% { filter: blur(6px); } }", "base.css"), []);
  assert.match(site(".a { filter: blur(4px); }")[0], /at rest/);
  assert.match(site("@media (x) { .a { filter: blur(4px); } }")[0], /at rest/);
  assert.match(
    site("@keyframes in { from { filter: drop-shadow(0 0 8px var(--s-ink)); } }")[0],
    /glows/,
  );
  // The drawn app keeps the desktop's measures: only its palette and the no-blur rule apply.
  assert.deepEqual(site(".a { padding: 18px; font-size: 13px; }", "mock.css"), []);
  // The site itself is clean.
  assert.deepEqual(lintSite(fileURLToPath(new URL("../../", import.meta.url))), []);
});
