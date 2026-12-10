import {
  BASE_THEME_NAME,
  GRAPHITE_THEMES,
  THEME_IDS,
  THEMES,
  themeTokens,
} from "@ghost/ui/graphite";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ThemeGallery } from "./ThemeGallery";

const markup = (value: (typeof THEME_IDS)[number], disabled = false) =>
  renderToStaticMarkup(<ThemeGallery value={value} disabled={disabled} onChange={() => {}} />);

describe("Settings' theme gallery", () => {
  it("offers Ghost and its colorways, then every agent's theme, each named by the theme alone", () => {
    const html = markup("aura");
    const values = [...html.matchAll(/type="radio"[^>]*value="([^"]+)"/g)].map((match) => match[1]);
    expect(values).toEqual([...THEME_IDS]);
    const names = [...html.matchAll(/class="settings-theme-label">([^<]+)</g)].map(
      (match) => match[1],
    );
    expect(names).toEqual([BASE_THEME_NAME, ...THEMES.map((theme) => theme.name)]);
    expect(names.slice(0, 6)).toEqual(["Ghost", "Void", "Bone", "Obsidian", "Moss", "Orchid"]);
    // Six colorways, each a disc; nine agents, each with its mark. Both are hidden, so a screen
    // reader hears "Claude Code", not "Claude Code, Idle Claude Code".
    expect(html.match(/class="theme-colorway-disc"[^>]*aria-hidden="true"/g)).toHaveLength(6);
    expect(html.match(/class="settings-theme-mark" aria-hidden="true"/g)).toHaveLength(9);
    expect(html).toContain('<legend class="sr-only">Theme</legend>');
    // One group: every radio shares a name, so the arrow keys walk all fifteen.
    expect(html.match(/name="settings-theme"/g)).toHaveLength(THEME_IDS.length);
    for (const id of THEME_IDS) expect(html).toContain(`data-testid="theme-${id}"`);
  });

  it("checks the chosen theme only, and disables the whole group while preferences load", () => {
    const html = markup("grok");
    expect(html.match(/checked=""/g)).toHaveLength(1);
    expect(html).toMatch(/checked="" value="grok"/);
    expect(html).not.toMatch(/<fieldset[^>]*disabled/);
    expect(markup("grok", true)).toMatch(/<fieldset class="settings-themes" disabled=""/);
  });

  it("draws the window in the chosen theme's own tokens, hidden from a screen reader", () => {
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
    }
    // The drawing names the theme it shows, for the eye only.
    expect(markup("obsidian")).toContain('<span class="theme-stage-name">Obsidian</span>');
  });

  it("paints each colorway's disc from that colorway", () => {
    const discs = [...markup("aura").matchAll(/class="theme-colorway-disc" style="([^"]+)"/g)].map(
      (match) => match[1] ?? "",
    );
    const colorways = THEMES.filter((theme) => theme.family === "ghost");
    expect(discs).toHaveLength(colorways.length + 1);
    expect(discs[0]).toContain(`--swatch-window:${GRAPHITE_THEMES.dark.window}`);
    colorways.forEach((theme, index) => {
      const tokens = themeTokens(theme.dark, "dark");
      expect(discs[index + 1], theme.id).toContain(`--swatch-window:${tokens.window}`);
      expect(discs[index + 1], theme.id).toContain(`--swatch-mark:${tokens.volt}`);
    });
  });
});
