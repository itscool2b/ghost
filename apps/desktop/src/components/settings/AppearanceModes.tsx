import type { AppearancePreference, ThemePreference } from "../../bindings";
import { ThemeWindow } from "./ThemeWindow";

const MODES: readonly { readonly value: AppearancePreference; readonly name: string }[] = [
  { value: "system", name: "System" },
  { value: "light", name: "Light" },
  { value: "dark", name: "Dark" },
];

/**
 * Light or dark, as three pictures of the window in the chosen theme: System is the light and the
 * dark window cut on the diagonal, Light and Dark are each whole. One radio group: arrow keys move,
 * and a choice applies at once.
 */
export function AppearanceModes({
  value,
  theme,
  disabled,
  onChange,
}: {
  readonly value: AppearancePreference;
  readonly theme: ThemePreference;
  readonly disabled: boolean;
  readonly onChange: (value: AppearancePreference) => void;
}) {
  return (
    <fieldset className="appearance-modes" disabled={disabled} data-testid="settings-appearance">
      <legend className="sr-only">Appearance</legend>
      {MODES.map((mode) => (
        <label
          key={mode.value}
          className="g-choice g-choice-picture appearance-mode"
          data-testid={`appearance-${mode.value}`}
        >
          <input
            type="radio"
            name="settings-appearance"
            value={mode.value}
            checked={value === mode.value}
            onChange={() => onChange(mode.value)}
          />
          {mode.value === "system" ? (
            <span className="g-choice-art appearance-mode-split" aria-hidden="true">
              <ThemeWindow id={theme} appearance="light" />
              <ThemeWindow id={theme} appearance="dark" className="appearance-mode-night" />
            </span>
          ) : (
            <ThemeWindow id={theme} appearance={mode.value} className="g-choice-art" />
          )}
          <span className="g-choice-name">{mode.name}</span>
        </label>
      ))}
    </fieldset>
  );
}
