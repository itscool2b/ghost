import { AgentMark, BASE_THEME_BLURB, BASE_THEME_NAME, Logo, THEMES } from "@ghost/ui/graphite";
import { useId, useState, useSyncExternalStore } from "react";
import type { ThemePreference } from "../../bindings";
import { getResolvedAppearance, subscribeAppearance } from "../../lib/appearance";
import { swatch, ThemeWindow } from "./ThemeWindow";

type Family = "ghost" | "classic" | "agent";

interface Choice {
  readonly id: ThemePreference;
  readonly name: string;
  readonly blurb: string;
  readonly family: Family;
  readonly agent: string | null;
}

/** Ghost and its colorways, the classics, then the agents' themes: the order themes.ts keeps. */
const CHOICES: readonly Choice[] = [
  { id: "aura", name: BASE_THEME_NAME, blurb: BASE_THEME_BLURB, family: "ghost", agent: null },
  ...THEMES.map((theme) => ({
    id: theme.id,
    name: theme.name,
    blurb: theme.blurb,
    family: theme.family,
    agent: theme.agent ?? null,
  })),
];

/** The three groups, each named by one quiet line over its tiles. */
const GROUPS: readonly { readonly family: Family; readonly name: string }[] = [
  { family: "ghost", name: "Ghost" },
  { family: "classic", name: "Classics" },
  { family: "agent", name: "Agents" },
];

/** The appearance in effect: what System resolves to, or the one chosen. */
export function useResolvedAppearance(): "dark" | "light" {
  return useSyncExternalStore(subscribeAppearance, getResolvedAppearance, getResolvedAppearance);
}

/**
 * The window drawn large in a theme, with real words: the sidebar's chats and how each stands, a
 * sent message, an answer, its code (keyword, function, type, number, string, comment) and a diff
 * in plain ink on its tints (as the Changes view draws one), the terminal's colours, and the
 * message box with the caret and the button that acts. Painted from the theme's own tokens, so a
 * classic shows every colour it carries.
 */
function Stage({
  id,
  appearance,
}: {
  readonly id: ThemePreference;
  readonly appearance: "dark" | "light";
}) {
  return (
    <div className="theme-stage" style={swatch(id, appearance)} aria-hidden="true">
      <div className="theme-stage-side">
        <span className="theme-stage-wing">
          <Logo size={18} />
        </span>
        <span className="theme-stage-chat" data-on="">
          <span>Skip comments</span>
          <span className="theme-stage-dot" data-tone="mark" />
        </span>
        <span className="theme-stage-chat">
          <span>Ship the release</span>
          <span className="theme-stage-dot" data-tone="green" />
        </span>
        <span className="theme-stage-chat">
          <span>Review the plan</span>
          <span className="theme-stage-dot" data-tone="warning" />
        </span>
        <span className="theme-stage-chat">
          <span>Fix the build</span>
          <span className="theme-stage-dot" data-tone="red" />
        </span>
        <span className="theme-stage-ansi">
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <span key={index} style={{ backgroundColor: `var(--swatch-ansi-${index})` }} />
          ))}
        </span>
      </div>
      <div className="theme-stage-pane">
        <span className="theme-stage-sent">Skip comment lines in the parser</span>
        <span className="theme-stage-answer">Done. Lines that start with # are skipped now.</span>
        <span className="theme-stage-code">
          <span className="theme-stage-code-line">
            <span data-part="keyword">fn</span> <span data-part="function">parse</span>(src:{" "}
            <span data-part="type">&amp;str</span>) {"{"}
          </span>
          <span className="theme-stage-code-line">
            {"  "}
            <span data-part="keyword">let</span> limit = <span data-part="number">42</span>;{" "}
            <span data-part="comment">{"// lines"}</span>
          </span>
          {/* A diff's lines in plain code ink on their tints, as the Changes view draws them. */}
          <span className="theme-stage-code-line" data-diff="del">
            {"- if line.is_empty() {"}
          </span>
          <span className="theme-stage-code-line" data-diff="add">
            {'+ if line.starts_with("#") {'}
          </span>
        </span>
        <span className="theme-stage-box">
          <span className="theme-stage-caret" />
          <span className="theme-stage-placeholder">Ask for a change</span>
          <span className="theme-stage-send" />
        </span>
      </div>
    </div>
  );
}

/**
 * The theme picker: a large drawing of the window in the theme the pointer or the keyboard is on
 * (the chosen one otherwise), its name and sentence, then every theme as a small drawing of
 * itself, in three groups: Ghost's colorways, the classics, the agents'. One radio group: arrow
 * keys walk all of them, and a choice applies at once.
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
  const appearance = useResolvedAppearance();
  const describe = useId();
  const [peek, setPeek] = useState<ThemePreference | null>(null);
  const shown = CHOICES.find((choice) => choice.id === (peek ?? value)) ?? CHOICES[0];
  return (
    <fieldset className="settings-themes" disabled={disabled} data-testid="settings-themes">
      <legend className="sr-only">Theme</legend>
      {shown ? (
        <div className="theme-preview">
          <Stage id={shown.id} appearance={appearance} />
          <p className="theme-preview-caption" aria-hidden="true">
            <span className="theme-stage-name">{shown.name}</span>
            <span className="theme-preview-blurb">{shown.blurb}</span>
          </p>
        </div>
      ) : null}
      {GROUPS.map((group) => (
        <fieldset key={group.family} className="theme-group">
          <legend className="theme-group-name">{group.name}</legend>
          <div className="theme-tiles">
            {CHOICES.filter((choice) => choice.family === group.family).map((choice) => (
              <label
                key={choice.id}
                className="g-choice g-choice-picture settings-theme"
                data-testid={`theme-${choice.id}`}
                data-family={choice.family}
                onPointerEnter={() => setPeek(choice.id)}
                onPointerLeave={() => setPeek(null)}
              >
                <input
                  type="radio"
                  name="settings-theme"
                  value={choice.id}
                  checked={value === choice.id}
                  aria-describedby={`${describe}-${choice.id}`}
                  onChange={() => onChange(choice.id)}
                  onFocus={() => setPeek(choice.id)}
                  onBlur={() => setPeek(null)}
                />
                {/* The drawing is hidden, mark and all: the name alone labels the choice, where the
                    mark would read "Claude Code, Idle". */}
                <ThemeWindow
                  id={choice.id}
                  appearance={appearance}
                  className="g-choice-art"
                  mark={choice.agent ? <AgentMark agent={choice.agent} size={12} /> : undefined}
                />
                <span className="g-choice-name">
                  <span className="settings-theme-label">{choice.name}</span>
                </span>
                <span id={`${describe}-${choice.id}`} hidden>
                  {choice.blurb}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      ))}
    </fieldset>
  );
}
