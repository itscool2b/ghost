import { type KeyboardEvent, useId, useState } from "react";
import type { Share } from "./api";

/**
 * The admin page's figures, in the site's one ink: a stat tile per headline number, one column
 * chart per measure (never two scales on one chart), and ranked bars for a split. Each chart
 * reads out the day under the pointer or the keyboard in its own head, and carries its numbers as
 * a table under a disclosure, so no value hides behind a hover.
 */

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat("en-US");

/** 1,284 in full, then 12.9K and 4.2M. */
export function count(n: number): string {
  return n < 10_000 ? whole.format(n) : compact.format(n);
}

/** 12 MB, 1.4 GB. */
export function size(bytes: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return `${value >= 100 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "30 Nov" for `2026-11-30`. */
export function shortDay(day: string): string {
  const [, month, date] = day.split("-").map(Number);
  return `${date} ${MONTHS[(month ?? 1) - 1] ?? ""}`;
}

export function sum(values: readonly number[]): number {
  return values.reduce((total, n) => total + n, 0);
}

/** A clean top for an axis: 1, 2 or 5 times a power of ten, at or above `max`. */
function niceMax(max: number): number {
  if (max <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(max));
  for (const step of [1, 2, 5, 10]) if (step * power >= max) return step * power;
  return 10 * power;
}

/** A headline number, and how it moved against the same span before, when that is known. */
export function StatTile({
  label,
  value,
  previous,
  note,
}: {
  readonly label: string;
  readonly value: number;
  /** The same measure over the span before; none when the data does not reach back. */
  readonly previous?: number | null;
  readonly note?: string;
}) {
  const change =
    previous === undefined || previous === null
      ? null
      : previous === 0
        ? value === 0
          ? "No change"
          : "New"
        : `${value >= previous ? "+" : "−"}${Math.abs(Math.round(((value - previous) / previous) * 100))}%`;
  return (
    <div className="stat">
      <p className="stat-label">{label}</p>
      <p className="stat-value">{count(value)}</p>
      {change !== null || note ? (
        <p className="stat-note">{change !== null ? `${change} against the span before` : note}</p>
      ) : null}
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
  format = count,
}: {
  readonly title: string;
  readonly days: readonly string[];
  readonly values: readonly number[];
  /** What one is called, for the readout: "downloads". */
  readonly unit: string;
  readonly format?: (n: number) => string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const heading = useId();
  const top = niceMax(Math.max(0, ...values));
  const ticks = [0, top / 2, top];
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
    if (next === null) return;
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
              <strong>{format(total)}</strong> in {values.length} days
            </>
          ) : (
            <>
              <strong>{format(shown.value)}</strong> {unit} on {shortDay(shown.day)}
            </>
          )}
        </p>
      </figcaption>
      <div className="chart-plot">
        <div className="chart-grid" aria-hidden="true">
          {ticks.map((tick) => (
            <div key={tick} className="chart-tick" style={{ bottom: `${(tick / top) * 100}%` }}>
              <span>{format(tick)}</span>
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
                  <td>{whole.format(value)}</td>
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
              <span className="ranking-name">{name(share.name)}</span>
              <span className="ranking-track" aria-hidden="true">
                <span className="ranking-bar" style={{ width: `${(share.n / largest) * 100}%` }} />
              </span>
              <span className="ranking-value">
                {whole.format(share.n)}
                <span className="ranking-share"> · {Math.round((share.n / total) * 100)}%</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const SYSTEMS: Record<string, string> = {
  macos: "macOS",
  "macos-arm64": "macOS, Apple silicon",
  "macos-x64": "macOS, Intel",
  "windows-x64": "Windows x64",
  "windows-arm64": "Windows ARM64",
  "linux-x64": "Linux x64",
  "linux-arm64": "Linux ARM64",
  "linux-appimage": "Linux, AppImage",
  "linux-deb": "Linux, Debian and Ubuntu",
  "linux-rpm": "Linux, Fedora and RPM",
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
