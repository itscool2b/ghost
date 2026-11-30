/**
 * How the admin page writes its numbers, and the keys its pill rows answer to. Nothing here
 * imports anything, so `tests/admin.test.ts` reads it as it is.
 */

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat("en-US");

/** 1,284 in full, then 12.9K and 4.2M. */
export function count(n: number): string {
  return n < 10_000 ? whole.format(n) : compact.format(n);
}

/** Every digit: 12,904. */
export function full(n: number): string {
  return whole.format(n);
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

/** What one of a measure is called, and what more than one are: `["copy", "copies"]`. */
export type Unit = readonly [one: string, other: string];

/** "1 copy", "2 copies". */
export function plural(n: number, [one, other]: Unit): string {
  return `${count(n)} ${n === 1 ? one : other}`;
}

/**
 * A count's axis: three hairlines at whole numbers, 0, a step and two steps, where the step is 1,
 * 2 or 5 times a power of ten and two steps reach the largest value.
 */
export function axis(largest: number): { readonly top: number; readonly ticks: readonly number[] } {
  const reach = Number.isFinite(largest) ? largest : 0;
  for (let power = 1; ; power *= 10)
    for (const multiple of [1, 2, 5]) {
      const step = multiple * power;
      if (step * 2 >= reach) return { top: step * 2, ticks: [0, step, step * 2] };
    }
}

/**
 * Where the arrow keys, Home and End move in a row of `length` choices from `at`, wrapping at
 * either end as tabs and radio groups do; null for any other key.
 */
export function nextIndex(key: string, at: number, length: number): number | null {
  if (length <= 0) return null;
  switch (key) {
    case "ArrowLeft":
    case "ArrowUp":
      return (at - 1 + length) % length;
    case "ArrowRight":
    case "ArrowDown":
      return (at + 1) % length;
    case "Home":
      return 0;
    case "End":
      return length - 1;
    default:
      return null;
  }
}
