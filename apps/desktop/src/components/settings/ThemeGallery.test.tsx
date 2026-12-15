import {
  BASE_THEME_NAME,
  GRAPHITE_THEMES,
  THEME_IDS,
  THEMES,
  themeTokens,
} from "@ghost/ui/graphite";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AppearanceModes } from "./AppearanceModes";
import { ThemeGallery } from "./ThemeGallery";
import { themeColors } from "./ThemeWindow";

const markup = (value: (typeof THEME_IDS)[number], disabled = false) =>
  renderToStaticMarkup(<ThemeGallery value={value} disabled={disabled} onChange={() => {}} />);

describe("Settings' theme gallery", () => {
  it("offers Ghost and its colorways, the classics, then every agent's theme, each named by the theme alone", () => {
    const html = markup("aura");
    const values = [...html.matchAll(/type="radio"[^>]*value="([^"]+)"/g)].map((match) => match[1]);
    expect(values).toEqual([...THEME_IDS]);
    const names = [...html.matchAll(/class="settings-theme-label">([^<]+)</g)].map(
      (match) => match[1],
    );
    expect(names).toEqual([BASE_THEME_NAME, ...THEMES.map((theme) => theme.name)]);
    expect(names.slice(0, 7)).toEqual([
      "Ghost",
      "Void",
      "Bone",
      "Obsidian",
      "Moss",
      "Orchid",
      "Gruvbox",
    ]);
    // Three groups, each named by a quiet line, never a heading.
    const groups = [...html.matchAll(/<legend class="theme-group-name">([^<]+)</g)].map(
      (match) => match[1],
    );
    expect(groups).toEqual(["Ghost", "Classics", "Agents"]);
    expect(html).not.toMatch(/<h[1-6]/);
    // Every theme is a drawing of itself, hidden; nine agents carry their mark, also hidden, so a
    // screen reader hears "Claude Code", not "Claude Code, Idle Claude Code".
    expect(html.match(/class="theme-window g-choice-art"[^>]*aria-hidden="true"/g)).toHaveLength(
      THEME_IDS.length,
    );
    expect(html.match(/class="theme-window-mark settings-theme-mark"/g)).toHaveLength(9);
    expect(html).toContain('<legend class="sr-only">Theme</legend>');
    // One group: every radio shares a name, so the arrow keys walk all sixteen.
    expect(html.match(/name="settings-theme"/g)).toHaveLength(THEME_IDS.length);
    for (const id of THEME_IDS) expect(html).toContain(`data-testid="theme-${id}"`);
  });

  it("describes each theme by its sentence, apart from its name", () => {
    const html = markup("aura");
    for (const theme of THEMES) {
      const id = new RegExp(
        `aria-describedby="([^"]+)" name="settings-theme"(?: checked="")? value="${theme.id}"`,
      ).exec(html)?.[1];
      expect(id, theme.id).toBeTruthy();
      expect(html, theme.id).toContain(
        `<span id="${id}" hidden="">${theme.blurb.replace(/'/g, "&#x27;")}</span>`,
      );
    }
  });

  it("checks the chosen theme only, and disables the whole group while preferences load", () => {
    const html = markup("gruvbox");
    expect(html.match(/checked=""/g)).toHaveLength(1);
    expect(html).toMatch(/checked="" value="gruvbox"/);
    expect(html).not.toMatch(/<fieldset[^>]*disabled/);
    expect(markup("grok", true)).toMatch(/<fieldset class="settings-themes" disabled=""/);
  });

  it("draws the large window in the chosen theme's own tokens, hidden from a screen reader", () => {
    // Server rendering has no window, so the appearance in effect resolves to dark.
    const stage = (id: (typeof THEME_IDS)[number]) =>
      /class="theme-stage" style="([^"]+)" aria-hidden="true"/.exec(markup(id))?.[1] ?? "";
    const base = GRAPHITE_THEMES.dark;
    expect(stage("aura")).toContain(`--swatch-window:${base.window}`);
    expect(stage("aura")).toContain(`--swatch-pane:${base.bg}`);
    expect(stage("aura")).toContain(`--swatch-raised:${base.overlay}`);
    expect(stage("aura")).toContain(`--swatch-accent:${base.primary}`);
    for (const theme of THEMES) {
      const tokens = themeTokens(theme.dark, "dark");
      const style = stage(theme.id);
      expect(style, theme.id).toContain(`--swatch-window:${tokens.window}`);
      expect(style, theme.id).toContain(`--swatch-pane:${tokens["glass-layer"]}`);
      expect(style, theme.id).toContain(`--swatch-raised:${tokens["glass-pop"]}`);
      expect(style, theme.id).toContain(`--swatch-fg:${tokens["fg-1"]}`);
      expect(style, theme.id).toContain(`--swatch-accent:${tokens.primary}`);
      expect(style, theme.id).toContain(`--swatch-mark:${tokens.volt}`);
      expect(style, theme.id).toContain(`--swatch-type:${tokens["code-type"]}`);
    }
    // The drawing names the theme it shows, with its sentence, for the eye only.
    expect(markup("obsidian")).toContain('<span class="theme-stage-name">Obsidian</span>');
    expect(markup("obsidian")).toMatch(/class="theme-preview-caption" aria-hidden="true"/);
  });

  it("paints Gruvbox's terminal, status and code from Gruvbox, and the rest from the base", () => {
    const gruvbox = themeColors("gruvbox", "dark");
    expect(gruvbox["ansi-red"]).toBe("#cc241d");
    expect(gruvbox.green).toBe("#b8bb26");
    expect(gruvbox["code-type"]).toBe("#fabd2f");
    const style = /class="theme-stage" style="([^"]+)"/.exec(markup("gruvbox"))?.[1] ?? "";
    expect(style).toContain("--swatch-ansi-0:#cc241d");
    expect(style).toContain("--swatch-green:#b8bb26");
    // A colorway keeps the base palette's terminal and status.
    const moss = themeColors("moss", "dark");
    expect(moss["ansi-red"]).toBe(GRAPHITE_THEMES.dark["ansi-red"]);
    expect(moss.green).toBe(GRAPHITE_THEMES.dark.green);
  });
});

describe("Settings' light or dark", () => {
  const modes = (value: "system" | "light" | "dark", disabled = false) =>
    renderToStaticMarkup(
      <AppearanceModes value={value} theme="gruvbox" disabled={disabled} onChange={() => {}} />,
    );

  it("offers System, Light and Dark as pictures of the window in the chosen theme", () => {
    const html = modes("light");
    const values = [
      ...html.matchAll(/name="settings-appearance"(?: checked="")? value="([^"]+)"/g),
    ].map((match) => match[1]);
    expect(values).toEqual(["system", "light", "dark"]);
    expect(html.match(/checked=""/g)).toHaveLength(1);
    expect(html).toMatch(/checked="" value="light"/);
    const names = [...html.matchAll(/class="g-choice-name">([^<]+)</g)].map((match) => match[1]);
    expect(names).toEqual(["System", "Light", "Dark"]);
    // System draws both windows; each picture is the chosen theme in that appearance.
    const gruvbox = THEMES.find((theme) => theme.id === "gruvbox");
    if (!gruvbox) throw new Error("no Gruvbox");
    const light = themeTokens(gruvbox.light, "light");
    expect(html.match(/data-appearance="light"/g)).toHaveLength(2);
    expect(html.match(/data-appearance="dark"/g)).toHaveLength(2);
    expect(html).toContain(`--swatch-window:${light.window}`);
    expect(html).toContain('<legend class="sr-only">Appearance</legend>');
  });

  it("disables the group while preferences load", () => {
    expect(modes("system", true)).toMatch(/<fieldset class="appearance-modes" disabled=""/);
    expect(modes("system")).not.toMatch(/<fieldset[^>]*disabled/);
  });
});
