/**
 * Typing while a turn streams must not move the transcript (`?preview=streaming`). The composer
 * measures itself collapsed on every keystroke; if what surrounds it collapsed too, a transcript
 * at its bottom would be clamped up for that moment and pulled back down by the next streamed
 * frame, a flicker. So: with the view at its bottom, no frame may move what the reader sees down
 * while the viewport keeps its size. That is read from the rows in view, not the scroll position:
 * a row above the view that settles to its measured height (the turn's steps folding into
 * "Worked for") moves the scroll position by as much and leaves every row in view where it was.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export async function checkComposerFollow(browser, url, engine) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  try {
    await page.goto(`${url}/?preview=streaming`);
    const field = page.getByRole("textbox", { name: "Message" });
    await field.waitFor();
    await page.locator(".chat-transcript").waitFor();
    // Only a transcript taller than its view, held at its bottom, can be clamped: wait for the
    // streamed answer to fill the view first, or a fast machine types before there is anything
    // to move and the check proves nothing.
    await page.waitForFunction(() => {
      const log = document.querySelector(".chat-transcript");
      return (
        log.scrollHeight > log.clientHeight + 120 &&
        log.scrollHeight - log.clientHeight - log.scrollTop < 2
      );
    });
    await page.evaluate(() => {
      const log = document.querySelector(".chat-transcript");
      window.__frames = [];
      const tick = () => {
        // Where each row in view stands from the view's top, by its key.
        const view = log.getBoundingClientRect();
        const rows = {};
        for (const row of log.querySelectorAll("[data-row-key]")) {
          const box = row.getBoundingClientRect();
          if (box.bottom > view.top && box.top < view.bottom)
            rows[row.dataset.rowKey] = box.top - view.top;
        }
        window.__frames.push({ top: log.scrollTop, height: log.clientHeight, rows });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await field.click();
    // Long enough to wrap onto more lines, so the box grows past its smallest height.
    const text =
      "This message wraps across several lines in the composer, so the box grows taller while the agent streams its answer above it, and keeps growing.";
    for (const character of text) await page.keyboard.type(character, { delay: 20 });
    await page.waitForTimeout(200);
    const frames = await page.evaluate(() => window.__frames);
    // A frame moved the transcript when, the view the same size, it scrolled up and a row in view
    // in both frames stands lower for it: what the reader was looking at slid down. Rows pushed
    // down by the answer growing above them, before the transcript fills its view, scroll nothing.
    const jumps = frames.flatMap((frame, index) => {
      const before = frames[index - 1];
      if (!before || frame.height !== before.height || frame.top >= before.top - 0.5) return [];
      return Object.entries(frame.rows)
        .filter(([key, at]) => key in before.rows && at > before.rows[key] + 0.5)
        .map(([key, at]) => [key, Math.round(before.rows[key]), Math.round(at)]);
    });
    assert.ok(frames.length > 30, `${engine}: frames were sampled`);
    assert.ok(
      (await field.evaluate((node) => node.offsetHeight)) > 48,
      `${engine}: the box grew past one line`,
    );
    assert.deepEqual(jumps, [], `${engine}: typing moved the transcript up`);
  } finally {
    await page.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { chromium, webkit } = await import("playwright");
  for (const [engine, browserType] of Object.entries({ chromium, webkit })) {
    const browser = await browserType.launch();
    try {
      await checkComposerFollow(browser, process.env.CHECK_URL ?? "http://localhost:1448", engine);
      console.log(`${engine}: typing while a turn streams keeps the transcript still`);
    } finally {
      await browser.close();
    }
  }
}
