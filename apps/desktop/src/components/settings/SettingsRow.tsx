import { type ReactNode, useId } from "react";

/*
 * Settings' parts, to the Ghost standard (docs/design/visual-language.md): a page is a title and
 * one line, then sections; a section is a heading, at most one action, and one card of rows; a row
 * is one thing with at most one line and one control. Every part here draws Graphite's shared one
 * (graphite.css, "parts"); the settings-* names stay beside them for the checks and the search.
 */

/**
 * A section of a page: its heading, at most one action beside it, at most one line under it, then
 * what it holds (a Card, an Empty, a Notice).
 */
export function Section({
  title,
  note,
  action,
  id,
  setting,
  children,
}: {
  readonly title: string;
  readonly note?: ReactNode;
  readonly action?: ReactNode;
  readonly id?: string;
  /** The name Settings' search finds this section by, when it is one of its results. */
  readonly setting?: string;
  readonly children: ReactNode;
}) {
  const own = useId();
  const heading = id ?? own;
  return (
    <section
      className="g-section settings-section"
      aria-labelledby={heading}
      data-setting={setting}
    >
      <div className="g-section-head">
        <h2 className="g-section-title" id={heading}>
          {title}
        </h2>
        {action}
      </div>
      {note ? <p className="g-section-note">{note}</p> : null}
      {children}
    </section>
  );
}

/** One card of rows. */
export function Card({
  children,
  className,
  testId,
}: {
  readonly children: ReactNode;
  readonly className?: string;
  readonly testId?: string;
}) {
  return (
    <div
      className={className ? `g-card settings-group ${className}` : "g-card settings-group"}
      data-testid={testId}
    >
      {children}
    </div>
  );
}

/**
 * A settings row: the label, an optional one-line description, and at most one control. Settings'
 * search finds it by `setting`, its title unless the title varies (settingsIndex.ts). `mark` leads
 * the row with a tile holding the glyph of what the row is about; `badge` sits beside the label.
 */
export function Row({
  title,
  detail,
  children,
  setting = title,
  mark,
  badge,
}: {
  readonly title: string;
  readonly detail?: ReactNode;
  readonly children?: ReactNode;
  readonly setting?: string;
  readonly mark?: ReactNode;
  readonly badge?: ReactNode;
}) {
  return (
    <div className="g-card-row settings-row" data-setting={setting}>
      <div className="g-card-text settings-row-text">
        {mark ? (
          <span className="g-tile-mark settings-tile" aria-hidden="true">
            {mark}
          </span>
        ) : null}
        <div>
          {badge ? (
            <span className="settings-row-title">
              <strong>{title}</strong>
              {badge}
            </span>
          ) : (
            <strong>{title}</strong>
          )}
          {detail ? <p>{detail}</p> : null}
        </div>
      </div>
      {children}
    </div>
  );
}

/**
 * How something stands, as a dot and a few words: green when it works, amber when it waits, red
 * when it failed, volt when it needs the person, off when it is not there. With no tone the dot is
 * quiet: all is well and nothing asks for a look.
 */
export function State({
  tone,
  children,
  className,
}: {
  readonly tone?: "green" | "amber" | "red" | "off" | "volt";
  readonly children: ReactNode;
  /** Sets its words' size and colour where it stands; the dot stays the shared one. */
  readonly className?: string;
}) {
  return (
    <span
      className={className ? `g-state settings-state ${className}` : "g-state settings-state"}
      data-tone={tone}
    >
      <span className="g-status-dot" data-tone={tone} aria-hidden="true" />
      {children}
    </span>
  );
}

/** A row's switch (4.3): a native checkbox, named by its row. */
export function Switch({
  label,
  checked,
  disabled,
  onChange,
  testId,
}: {
  readonly label: string;
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly onChange: (checked: boolean) => void;
  readonly testId?: string;
}) {
  return (
    <input
      type="checkbox"
      role="switch"
      className="g-switch settings-control"
      aria-label={label}
      aria-checked={checked}
      data-testid={testId}
      checked={checked}
      disabled={disabled}
      onChange={(event) => onChange(event.currentTarget.checked)}
    />
  );
}

/**
 * A list with nothing in it yet: a drawing, what the list holds in one line, and the one action
 * that fills it. The drawing boils while the pointer or the keyboard is on the slot.
 */
export function Empty({
  title,
  children,
  art,
  action,
  className,
  testId,
}: {
  readonly title: string;
  readonly children?: ReactNode;
  readonly art?: ReactNode;
  readonly action?: ReactNode;
  readonly className?: string;
  readonly testId?: string;
}) {
  return (
    <div
      className={className ? `g-empty settings-empty ${className}` : "g-empty settings-empty"}
      data-boil-host=""
      data-testid={testId}
    >
      {art}
      <strong className="g-empty-title">{title}</strong>
      {children ? <p>{children}</p> : null}
      {action}
    </div>
  );
}

/** Something to know before going on: quiet unless a tone says what kind. */
export function Notice({
  tone,
  icon,
  children,
  role,
  testId,
  className,
}: {
  readonly tone?: "warning" | "danger" | "done";
  readonly icon?: ReactNode;
  readonly children: ReactNode;
  readonly role?: "status" | "alert" | "note";
  readonly testId?: string;
  /** Places it: a page's spacing, or g-card-span to open under a row. */
  readonly className?: string;
}) {
  return (
    <div
      className={className ? `g-notice ${className}` : "g-notice"}
      data-tone={tone}
      role={role}
      data-testid={testId}
    >
      {icon}
      <div>{children}</div>
    </div>
  );
}

/**
 * What folds under one line until it is wanted: fine print, or with `rows` a card of the rows a
 * list leaves out (the agents not installed, the files in other folders).
 */
export function Fold({
  summary,
  children,
  className,
  rows,
}: {
  readonly summary: string;
  readonly children: ReactNode;
  readonly className?: string;
  readonly rows?: boolean;
}) {
  return (
    <details className={className ? `g-fold settings-more ${className}` : "g-fold settings-more"}>
      <summary>{summary}</summary>
      {rows ? children : <div className="g-fold-body">{children}</div>}
    </details>
  );
}
