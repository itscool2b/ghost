import { useRef } from "react";
import { nextIndex } from "./figures";

/**
 * A pill row of choices, one chosen: a radio group the keyboard reaches once, with the arrow keys
 * moving the choice and the focus together.
 */
export function Segmented<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  readonly label: string;
  readonly options: readonly { readonly value: T; readonly label: string }[];
  readonly value: T;
  readonly onChange: (value: T) => void;
}) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const chosen = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((option, at) => (
        // biome-ignore lint/a11y/useSemanticElements: a pill row, not a form's radio inputs.
        <button
          key={option.value}
          ref={(button) => {
            buttons.current[at] = button;
          }}
          type="button"
          role="radio"
          aria-checked={at === chosen}
          tabIndex={at === chosen ? 0 : -1}
          className="segmented-option"
          onClick={() => onChange(option.value)}
          onKeyDown={(event) => {
            const next = nextIndex(event.key, at, options.length);
            const choice = next === null ? undefined : options[next];
            if (next === null || choice === undefined) return;
            event.preventDefault();
            onChange(choice.value);
            buttons.current[next]?.focus();
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
