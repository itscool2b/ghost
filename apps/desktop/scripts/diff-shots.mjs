/**
 * Sets two runs of shots.mjs against each other, pixel by pixel, to show that a change meant to
 * move nothing moved nothing (docs/developing-in-ghost.md, "Looks"). It asserts nothing: it prints
 * each pair that differs, how many pixels differ and the box they lie in.
 *
 *   node apps/desktop/scripts/shots.mjs --label before --themes dark
 *   (make the change)
 *   node apps/desktop/scripts/shots.mjs --label after --themes dark
 *   node apps/desktop/scripts/diff-shots.mjs before after
 *
 * Some surfaces move on their own (a loader's frame, a clock, a caret). Take the second set twice
 * and compare the two takes to learn which: a pair that differs there by about as much is noise. A
 * row that changed height differs by thousands of pixels, in a box as wide as the row.
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const [first, second] = process.argv.slice(2);
if (!first || !second) {
  console.error("Usage: node apps/desktop/scripts/diff-shots.mjs <label> <label>");
  process.exit(2);
}
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../target/shots");
const names = readdirSync(resolve(root, first))
  .filter((name) => name.endsWith(".png"))
  .sort();
const sha = (path) => createHash("sha1").update(readFileSync(path)).digest("hex");

/** In the page: the pixels that differ between two pictures, and the box around them. */
async function compare([one, two]) {
  const load = (data) =>
    new Promise((done, fail) => {
      const image = new Image();
      image.onload = () => done(image);
      image.onerror = fail;
      image.src = `data:image/png;base64,${data}`;
    });
  const [a, b] = await Promise.all([load(one), load(two)]);
  if (a.width !== b.width || a.height !== b.height)
    return { size: `${a.width}x${a.height} and ${b.width}x${b.height}` };
  const pixels = (image) => {
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    return context.getImageData(0, 0, image.width, image.height).data;
  };
  const [p, q] = [pixels(a), pixels(b)];
  let count = 0;
  let [left, top, right, bottom] = [a.width, a.height, -1, -1];
  for (let at = 0; at < p.length; at += 4) {
    if (p[at] === q[at] && p[at + 1] === q[at + 1] && p[at + 2] === q[at + 2]) continue;
    count++;
    const column = (at / 4) % a.width;
    const row = Math.floor(at / 4 / a.width);
    left = Math.min(left, column);
    right = Math.max(right, column);
    top = Math.min(top, row);
    bottom = Math.max(bottom, row);
  }
  return { count, box: [left, top, right, bottom] };
}

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  let same = 0;
  let differ = 0;
  for (const name of names) {
    const one = resolve(root, first, name);
    const two = resolve(root, second, name);
    if (!existsSync(two)) {
      console.log(`${name}: only in ${first}`);
      continue;
    }
    if (sha(one) === sha(two)) {
      same++;
      continue;
    }
    differ++;
    const { count, box, size } = await page.evaluate(compare, [
      readFileSync(one).toString("base64"),
      readFileSync(two).toString("base64"),
    ]);
    console.log(
      size
        ? `${name}: sizes differ (${size})`
        : `${name}: ${count} px differ, in x ${box[0]} to ${box[2]}, y ${box[1]} to ${box[3]}`,
    );
  }
  console.log(`${same} identical, ${differ} differ, of ${names.length}`);
} finally {
  await browser.close();
}
