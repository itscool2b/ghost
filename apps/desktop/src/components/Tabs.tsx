import type { KeyboardEvent } from "react";

/** One tab: its name, and the count of what it holds when that helps (`null`: no count). */
export interface TabItem<T extends string> {
  readonly id: T;
  readonly label: string;
  readonly count?: number | null;
  readonly testId?: string;
}

/** The id of a tab, for its panel's aria-labelledby. */
export const tabId = (base: string, id: string): string => `${base}-tab-${id}`;
/** The id of the panel the tabs control. */
export const panelId = (base: string): string => `${base}-panel`;

/**
 * Tabs (graphite.css, .g-tabs): the segmented control without its track, each tab a pill with
 * the count of what it holds. Left and Right move between them, Home and End jump to the ends,
 * and only the chosen tab takes Tab's stop. The panel is the caller's: one element with
 * role="tabpanel", id `panelId(base)` and aria-labelledby `tabId(base, value)`.
 */
export function Tabs<T extends string>({
  label,
  base,
  items,
  value,
  onChange,
  className,
}: {
  readonly label: string;
  /** A unique prefix (useId) for the tabs' and the panel's ids. */
  readonly base: string;
  readonly items: readonly TabItem<T>[];
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly className?: string;
}) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    const at = items.findIndex((item) => item.id === value);
    const index =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : (at + (event.key === "ArrowRight" ? 1 : -1) + items.length) % items.length;
    const next = items[index];
    if (!next) return;
    event.preventDefault();
    onChange(next.id);
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[index]?.focus();
  };
  return (
    <div
      className={className ? `g-tabs ${className}` : "g-tabs"}
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          role="tab"
          id={tabId(base, item.id)}
          className="g-segment"
          aria-selected={value === item.id}
          aria-controls={panelId(base)}
          tabIndex={value === item.id ? 0 : -1}
          data-testid={item.testId}
          onClick={() => onChange(item.id)}
        >
          {item.label}
          {/* The space is the tab's name read aloud: "Variables 3", not "Variables3". */}
          {item.count === null || item.count === undefined ? null : (
            <>
              {" "}
              <span className="g-tab-count">{item.count}</span>
            </>
          )}
        </button>
      ))}
    </div>
  );
}
