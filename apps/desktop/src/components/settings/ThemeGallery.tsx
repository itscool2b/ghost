import {
  AgentMark,
  BASE_THEME_NAME,
  GRAPHITE_THEMES,
  Logo,
  THEMES,
  themeTokens,
} from "@ghost/ui/graphite";
import { type CSSProperties, type ReactNode, useState, useSyncExternalStore } from "react";
import type { ThemePreference } from "../../bindings";
import { getResolvedAppearance, subscribeAppearance } from "../../lib/appearance";

interface Choice {
  readonly id: ThemePreference;
  readonly name: string;
  readonly family: "ghost" | "agent";
  readonly agent: string | null;
}

/** Ghost and its colorways, then the agents' themes: the order themes.ts keeps. */
const CHOICES: readonly Choice[] = [
  { id: "aura", name: BASE_THEME_NAME, family: "ghost", agent: null },
  ...THEMES.map((theme) => ({
    id: theme.id,
    name: theme.name,
    family: theme.family,
    agent: theme.agent ?? null,
  })),
];

/**
 * What a theme paints with, from its own tokens in the appearance in effect: the drawn window
 * and a colorway's disc read these and nothing of the page's own palette.
 */
function swatch(id: ThemePreference, appearance: "dark" | "light"): CSSProperties {
  const theme = THEMES.find((candidate) => candidate.id === id);
  const tokens: Readonly<Record<string, string>> = theme
    ? themeTokens(theme[appearance], appearance)
    : GRAPHITE_THEMES[appearance];
  const value = (name: string, fallback = "") => tokens[name] ?? fallback;
  return {
    "--swatch-window": value("window"),
    "--swatch-bg": value("bg"),
    // The base palette's pane is its page and what it raises is its overlay (tokens.css).
    "--swatch-pane": value("glass-layer", value("bg")),
    "--swatch-raised": value("glass-pop", value("overlay")),
    "--swatch-card": value("surface-2"),
    "--swatch-fg": value("fg-1"),
    "--swatch-muted": value("fg-3"),
    "--swatch-accent": value("primary"),
    "--swatch-on-accent": value("on-light"),
    "--swatch-mark": value("volt"),
    "--swatch-keyword": value("code-keyword"),
    "--swatch-string": value("code-string"),
    "--swatch-number": value("code-number"),
  } as CSSProperties;
}

/**
 * The theme picker: Ghost in its six colorways, then one theme per supported agent, under a small
 * drawing of the window in the theme the pointer or the keyboard is on (the chosen one
 * otherwise). One radio group: arrow keys move between themes, and a choice applies at once.
 */
export function ThemeGallery({
  value,
  disabled,
  onChange,
}: {
  readonly value: ThemePreference;
  readonly disabled: boolean;
  readonly onChange: (value: ThemePreference) => void;
}) {
  const appearance = useSyncExternalStore(
    subscribeAppearance,
    getResolvedAppearance,
    getResolvedAppearance,
  );
  const [peek, setPeek] = useState<ThemePreference | null>(null);
  const shown = CHOICES.find((choice) => choice.id === (peek ?? value)) ?? CHOICES[0];
  /** One choice: its radio, what draws it, and its name, which alone labels it. */
  const option = (choice: Choice, kind: string, drawn: ReactNode) => (
    <label
      key={choice.id}
      className={`settings-theme ${kind}`}
      data-testid={`theme-${choice.id}`}
      onPointerEnter={() => setPeek(choice.id)}
      onPointerLeave={() => setPeek(null)}
    >
      <input
        type="radio"
        className="sr-only"
        name="settings-theme"
        value={choice.id}
        checked={value === choice.id}
        onChange={() => onChange(choice.id)}
        onFocus={() => setPeek(choice.id)}
        onBlur={() => setPeek(null)}
      />
      {drawn}
      <span className="settings-theme-label">{choice.name}</span>
    </label>
  );
  return (
    <fieldset className="settings-themes" disabled={disabled} data-testid="settings-themes">
      <legend className="sr-only">Theme</legend>
      <div
        className="theme-stage"
        style={shown ? swatch(shown.id, appearance) : undefined}
        aria-hidden="true"
      >
        <div className="theme-stage-side">
          <span className="theme-stage-wing">
            <Logo size={18} />
          </span>
          <span className="theme-stage-row" data-on="" />
          <span className="theme-stage-row" />
          <span className="theme-stage-row" data-short="" />
        </div>
        <div className="theme-stage-pane">
          <span className="theme-stage-sent" />
          <span className="theme-stage-line" />
          <span className="theme-stage-line" data-short="" />
          <span className="theme-stage-code">
            <span data-part="keyword" />
            <span data-part="string" />
            <span data-part="number" />
          </span>
          <span className="theme-stage-box">
            <span className="theme-stage-caret" />
            <span className="theme-stage-send" />
          </span>
        </div>
        <span className="theme-stage-name">{shown?.name}</span>
      </div>
      <div className="theme-colorways">
        {CHOICES.filter((choice) => choice.family === "ghost").map((choice) =>
          option(
            choice,
            "theme-colorway",
            <span
              className="theme-colorway-disc"
              style={swatch(choice.id, appearance)}
              aria-hidden="true"
            />,
          ),
        )}
      </div>
      <div className="theme-agents">
        {CHOICES.filter((choice) => choice.family === "agent").map((choice) =>
          option(
            choice,
            "theme-agent",
            // The name alone labels the choice; the mark would read "Claude Code, Idle".
            <span className="settings-theme-mark" aria-hidden="true">
              {choice.agent ? <AgentMark agent={choice.agent} size={16} /> : null}
            </span>,
          ),
        )}
      </div>
    </fieldset>
  );
}
