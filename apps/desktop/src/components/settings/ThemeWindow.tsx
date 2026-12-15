import { GRAPHITE_THEMES, THEMES, themeTokens } from "@ghost/ui/graphite";
import type { CSSProperties, ReactNode } from "react";
import type { ThemePreference } from "../../bindings";

/**
 * Every colour a theme paints with in one appearance: its own tokens over the base palette's, as
 * themes.css lays them over tokens.css. The drawings read these and nothing of the page's own
 * palette, so a theme is shown as it is whatever theme the page wears.
 */
export function themeColors(
  id: ThemePreference,
  appearance: "dark" | "light",
): Readonly<Record<string, string>> {
  const theme = THEMES.find((candidate) => candidate.id === id);
  const base: Readonly<Record<string, string>> = GRAPHITE_THEMES[appearance];
  return theme ? { ...base, ...themeTokens(theme[appearance], appearance) } : base;
}

/** A theme's colours as the drawings' `--swatch-*` properties. */
export function swatch(id: ThemePreference, appearance: "dark" | "light"): CSSProperties {
  const tokens = themeColors(id, appearance);
  const value = (name: string, fallback = "") => tokens[name] ?? fallback;
  const tint = (color: string) =>
    `color-mix(in srgb, ${color} ${appearance === "dark" ? 10 : 8}%, transparent)`;
  const style: Record<string, string> = {
    "--swatch-window": value("window"),
    "--swatch-bg": value("bg"),
    // The base palette's pane is its page and what it raises is its overlay (tokens.css).
    "--swatch-pane": value("glass-layer", value("bg")),
    "--swatch-raised": value("glass-pop", value("overlay")),
    "--swatch-card": value("surface-2"),
    "--swatch-fg": value("fg-1"),
    "--swatch-soft": value("fg-2"),
    "--swatch-muted": value("fg-3"),
    "--swatch-accent": value("primary"),
    "--swatch-on-accent": value("on-light"),
    "--swatch-mark": value("volt"),
    "--swatch-selection": value("selection"),
    "--swatch-code-bg": value("code-bg"),
    "--swatch-code-fg": value("code-fg"),
    "--swatch-keyword": value("code-keyword"),
    "--swatch-string": value("code-string"),
    "--swatch-number": value("code-number"),
    "--swatch-function": value("code-function"),
    "--swatch-type": value("code-type", value("code-keyword")),
    "--swatch-comment": value("code-dim"),
    "--swatch-green": value("green"),
    "--swatch-red": value("red"),
    "--swatch-warning": value("warning"),
    "--swatch-terminal": value("terminal-bg"),
    // A diff's lines as the app tints them, so the preview's code keeps its contrast too. The
    // base palette's mirror has no diff tokens: its lines are green and red at tokens.css's
    // strengths (10% over the pane in dark, 8% in light).
    "--swatch-diff-add": value("diff-add-line", tint(value("green"))),
    "--swatch-diff-del": value("diff-del-line", tint(value("red"))),
  };
  // The terminal's eight colours, as the preview's strip shows them.
  for (const [index, name] of ["red", "green", "yellow", "blue", "magenta", "cyan"].entries())
    style[`--swatch-ansi-${index}`] = value(`ansi-${name}`);
  return style as CSSProperties;
}

/**
 * A small drawing of the window in a theme: the window under a sidebar with three rows (the first
 * chosen), the pane with a sent message, two lines of an answer and its code, and the message box
 * with the caret in the theme's mark and the button that acts. Every length is a share of the
 * drawing, so it draws the same at any width. Decorative: the choice's name says what it shows.
 * An agent's theme draws its agent's mark at the sidebar's head, where Ghost's wing stands.
 */
export function ThemeWindow({
  id,
  appearance,
  className,
  mark,
}: {
  readonly id: ThemePreference;
  readonly appearance: "dark" | "light";
  readonly className?: string;
  readonly mark?: ReactNode;
}) {
  return (
    <span
      className={className ? `theme-window ${className}` : "theme-window"}
      style={swatch(id, appearance)}
      data-appearance={appearance}
      aria-hidden="true"
    >
      <span className="theme-window-side">
        {mark ? <span className="theme-window-mark settings-theme-mark">{mark}</span> : null}
        <span className="theme-window-row" data-on="" />
        <span className="theme-window-row" />
        <span className="theme-window-row" data-short="" />
      </span>
      <span className="theme-window-pane">
        <span className="theme-window-sent" />
        <span className="theme-window-line" />
        <span className="theme-window-line" data-short="" />
        <span className="theme-window-code">
          <span data-part="keyword" />
          <span data-part="string" />
          <span data-part="number" />
        </span>
        <span className="theme-window-box">
          <span className="theme-window-caret" />
          <span className="theme-window-send" />
        </span>
      </span>
    </span>
  );
}
