// How the admin page writes its numbers, and the keys its tabs and pill rows answer to.
import assert from "node:assert/strict";
import { test } from "node:test";
import { axis, count, nextIndex, plural, shortDay, size } from "../app/admin/figures.ts";

test("a count's axis is whole numbers that reach its largest value", () => {
  // Nothing counted yet, or a day of one: 0, 1, 2, never a half.
  assert.deepEqual(axis(0), { top: 2, ticks: [0, 1, 2] });
  assert.deepEqual(axis(1), { top: 2, ticks: [0, 1, 2] });
  assert.deepEqual(axis(2), { top: 2, ticks: [0, 1, 2] });
  assert.deepEqual(axis(3), { top: 4, ticks: [0, 2, 4] });
  assert.deepEqual(axis(21), { top: 40, ticks: [0, 20, 40] });
  assert.deepEqual(axis(100), { top: 100, ticks: [0, 50, 100] });
  assert.deepEqual(axis(101), { top: 200, ticks: [0, 100, 200] });
  assert.deepEqual(axis(12_345), { top: 20_000, ticks: [0, 10_000, 20_000] });
  for (let largest = 0; largest <= 5000; largest += 7) {
    const { top, ticks } = axis(largest);
    assert.ok(top >= largest, `${top} reaches ${largest}`);
    assert.ok(top < Math.max(2, largest) * 5, `${top} is not far past ${largest}`);
    for (const tick of ticks) assert.ok(Number.isInteger(tick), `${tick} is whole`);
  }
  // A value that is not a number draws an empty chart instead of never returning.
  assert.deepEqual(axis(Number.NaN), { top: 2, ticks: [0, 1, 2] });
  assert.deepEqual(axis(Number.POSITIVE_INFINITY), { top: 2, ticks: [0, 1, 2] });
});

test("numbers are said as people say them", () => {
  assert.equal(plural(1, ["new copy", "new copies"]), "1 new copy");
  assert.equal(plural(0, ["new copy", "new copies"]), "0 new copies");
  assert.equal(plural(2, ["download", "downloads"]), "2 downloads");
  assert.equal(count(9_999), "9,999");
  assert.equal(count(12_900), "12.9K");
  assert.equal(size(999), "999 B");
  assert.equal(size(1_400_000_000), "1.4 GB");
  assert.equal(shortDay("2026-11-30"), "30 Nov");
  assert.equal(shortDay("2027-01-01"), "1 Jan");
});

test("the arrow keys, Home and End walk a row and wrap at its ends", () => {
  assert.equal(nextIndex("ArrowRight", 0, 3), 1);
  assert.equal(nextIndex("ArrowRight", 2, 3), 0);
  assert.equal(nextIndex("ArrowLeft", 0, 3), 2);
  assert.equal(nextIndex("ArrowDown", 1, 3), 2);
  assert.equal(nextIndex("ArrowUp", 1, 3), 0);
  assert.equal(nextIndex("Home", 2, 3), 0);
  assert.equal(nextIndex("End", 0, 3), 2);
  assert.equal(nextIndex("Enter", 0, 3), null);
  assert.equal(nextIndex("ArrowRight", 0, 0), null);
});
