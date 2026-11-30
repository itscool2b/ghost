import { type KeyboardEvent, useId, useState } from "react";
import type { Share } from "./api";
import { axis, count, full, shortDay, sum, type Unit } from "./figures";

/**
 * The admin page's figures, in the site's one ink: a stat tile per headline number, one column
 * chart per measure (never two scales on one chart), and ranked bars for a split. Each chart
 * reads out the day under the pointer or the keyboard in its own head, and carries its numbers as
 * a table under a disclosure, so no value hides behind a hover.
 */

/** A headline number, with a line under it: the same span before, or what it counts. */
export function StatTile({
  label,
  value,
  note,
}: {
  readonly label: string;
  readonly value: number;
  readonly note?: string | null;
}) {
  return (
    <div className="stat">
      <p className="stat-label">{label}</p>
      <p className="stat-value">{count(value)}</p>
      {note ? <p className="stat-note">{note}</p> : null}
    </div>
  );
}

/**
 * A measure a day as columns: at most 24px wide with a 2px gap, rounded at the top, square on
 * the baseline, three hairlines with round values. The head gives the span's total, or the day
 * under the pointer or the arrow keys.
 */
export function Columns({
  title,
  days,
  values,
  unit,
}: {
  readonly title: string;
  readonly days: readonly string[];
  readonly values: readonly number[];
  /** What one is called, for the readout of a day: `["download", "downloads"]`. */
  readonly unit: Unit;
}) {
  const [active, setActive] = useState<number | null>(null);
  const heading = useId();
  const { top, ticks } = axis(Math.max(0, ...values));
  const total = sum(values);
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = values.length - 1;
    const at = active ?? last;
    const next =
      event.key === "ArrowLeft"
        ? Math.max(0, at - 1)
        : event.key === "ArrowRight"
          ? Math.min(last, at + 1)
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (next === null || last < 0) return;
    event.preventDefault();
    setActive(next);
  };
  const shown = active === null ? null : { day: days[active] ?? "", value: values[active] ?? 0 };
  return (
    <figure className="chart" aria-labelledby={heading}>
      <figcaption className="chart-head">
        <h3 id={heading} className="chart-title">
          {title}
        </h3>
        <p className="chart-readout" aria-live="polite">
          {shown === null ? (
            <>
              <strong>{count(total)}</strong> in {values.length} days
            </>
          ) : (
            <>
              <strong>{count(shown.value)}</strong> {shown.value === 1 ? unit[0] : unit[1]} on{" "}
              {shortDay(shown.day)}
            </>
          )}
        </p>
      </figcaption>
      <div className="chart-plot">
        <div className="chart-grid" aria-hidden="true">
          {ticks.map((tick) => (
            <div key={tick} className="chart-tick" style={{ bottom: `${(tick / top) * 100}%` }}>
              <span>{count(tick)}</span>
            </div>
          ))}
        </div>
        {/* biome-ignore lint/a11y/useSemanticElements: a chart's days are not a form group. */}
        <div
          className="chart-columns"
          role="group"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys walk the days.
          tabIndex={0}
          aria-label={`${title}, a column a day. Use the arrow keys to read each day.`}
          onKeyDown={move}
          onBlur={() => setActive(null)}
          onPointerLeave={() => setActive(null)}
        >
          {values.map((value, index) => (
            <div
              key={days[index]}
              className="chart-column"
              data-active={active === index ? "" : undefined}
              onPointerEnter={() => setActive(index)}
            >
              <div
                className="chart-bar"
                style={{ height: value > 0 ? `max(2px, ${(value / top) * 100}%)` : "0" }}
              />
            </div>
          ))}
        </div>
      </div>
      <div className="chart-axis" aria-hidden="true">
        <span>{shortDay(days[0] ?? "")}</span>
        <span>{shortDay(days.at(-1) ?? "")}</span>
      </div>
      <details className="chart-table">
        <summary>Table</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">{title}</th>
            </tr>
          </thead>
          <tbody>
            {days
              .map((day, index) => ({ day, value: values[index] ?? 0 }))
              .reverse()
              .map(({ day, value }) => (
                <tr key={day}>
                  <td>{shortDay(day)}</td>
                  <td>{full(value)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

/** Parts of a whole, largest first, one bar each against the largest. */
export function Ranking({
  title,
  shares,
  name = (value) => value,
  empty = "Nothing counted yet.",
}: {
  readonly title: string;
  readonly shares: readonly Share[];
  readonly name?: (value: string) => string;
  readonly empty?: string;
}) {
  const heading = useId();
  const largest = Math.max(1, ...shares.map((share) => share.n));
  const total = sum(shares.map((share) => share.n));
  return (
    <section className="ranking" aria-labelledby={heading}>
      <h3 id={heading} className="chart-title">
        {title}
      </h3>
      {shares.length === 0 ? (
        <p className="ranking-empty">{empty}</p>
      ) : (
        <ul className="ranking-rows">
          {shares.map((share) => (
            <li key={share.name} className="ranking-row">
              <span className="ranking-name" title={name(share.name)}>
                {name(share.name)}
              </span>
              <span className="ranking-track" aria-hidden="true">
                <span className="ranking-bar" style={{ width: `${(share.n / largest) * 100}%` }} />
              </span>
              <span className="ranking-value">
                {full(share.n)}
                <span className="ranking-share"> · {Math.round((share.n / total) * 100)}%</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Short enough for a ranking's name column: the installers by file, copies by system. */
const SYSTEMS: Record<string, string> = {
  macos: "macOS",
  "macos-arm64": "Mac, Apple silicon",
  "macos-x64": "Mac, Intel",
  "windows-x64": "Windows x64",
  "windows-arm64": "Windows ARM64",
  "linux-x64": "Linux x64",
  "linux-arm64": "Linux ARM64",
  "linux-appimage": "Linux AppImage",
  "linux-deb": "Linux .deb",
  "linux-rpm": "Linux .rpm",
};

/** A system as the site counts it, as people read it. */
export function systemName(platform: string): string {
  return SYSTEMS[platform] ?? platform;
}

/** A country's name for its two-letter code, where the browser knows it. */
export function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}
