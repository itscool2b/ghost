// The built site in owned headless browsers. Requests to anything but the local server are refused.
import assert from "node:assert/strict";
import { access, mkdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { chromium, webkit } from "playwright";

/** A download button goes through the site's counter (app/counted.ts). */
const counted = (url) =>
  url.replace(
    /^https:\/\/github\.com\/itscool2b\/(?:ghost|o7|auracode)\/releases\/download\//,
    "/get/",
  );

// Graphite settles a control's colours over 300ms when its state changes; audit the settled page.
const settled = (page) =>
  page.waitForFunction(() =>
    document.getAnimations().every((animation) => !(animation instanceof CSSTransition)),
  );

/** The page is always dark: Ghost's warm near-black (base.css, --s-bg), whatever the system asks for. */
const PAGE = "rgb(19, 18, 17)";
const pageColour = (page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

const audit = async (page, where, include) => {
  let builder = new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]);
  if (include) builder = builder.include(include);
  const axe = await builder.analyze();
  assert.deepEqual(
    axe.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })),
    [],
    where,
  );
};

/**
 * The agents Ghost runs (Agents.tsx): ten bands of colour, nine agents and any that speaks ACP,
 * each a disclosure with its agent's name on it. Every band is wholly inside the viewport and none
 * overlaps the next, side by side on a wide screen and one over another on a narrow one.
 */
const spectrum = (page) =>
  page.evaluate(() => {
    const strip = document.querySelector("ul.spectrum");
    const bands = strip ? [...strip.querySelectorAll(":scope > li.hue")] : [];
    const boxes = bands.map((band) => band.getBoundingClientRect());
    return {
      label: strip?.getAttribute("aria-label"),
      names: bands.map((band) => band.querySelector(".hue-name")?.textContent),
      open: bands
        .filter((band) => band.querySelector(":scope > details[open]"))
        .map((band) => band.getAttribute("data-stage")),
      shown: bands.every((band) => band.querySelector(".hue-name")?.getClientRects().length > 0),
      inView: boxes.every(
        (box) => box.left >= -0.5 && box.right <= document.documentElement.clientWidth + 0.5,
      ),
      apart: boxes.every((box, i) =>
        boxes.every(
          (other, j) =>
            i === j ||
            box.right <= other.left + 0.5 ||
            other.right <= box.left + 0.5 ||
            box.bottom <= other.top + 0.5 ||
            other.bottom <= box.top + 0.5,
        ),
      ),
      column: boxes.every((box, i) => i === 0 || box.top >= boxes[i - 1].bottom - 0.5),
      row: boxes.every((box, i) => i === 0 || box.left >= boxes[i - 1].right - 0.5),
    };
  });

const assertSpectrum = (strip, where) => {
  assert.equal(strip.label, "Agents Ghost runs", `${where}: the list is named`);
  assert.equal(strip.names.length, 10, `${where}: every agent and any ACP agent`);
  assert.equal(new Set(strip.names).size, 10, `${where}: each once`);
  assert.ok(strip.shown, `${where}: every band shows its name`);
  assert.ok(strip.inView, `${where}: the bands fit the page`);
  assert.ok(strip.apart, `${where}: no two bands overlap`);
};

/** Waits until exactly this agent's band is the open one. */
const bandOpen = (page, id) =>
  page.waitForFunction(
    (id) => {
      const open = [...document.querySelectorAll("ul.spectrum > li.hue")].filter((band) =>
        band.querySelector(":scope > details[open]"),
      );
      return open.length === 1 && open[0].getAttribute("data-stage") === id;
    },
    id,
    { timeout: 5000 },
  );

const sideways = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

/** Start near the top of the phone, with a tall disclosure open above the one being pressed. */
const chooseSecond = async (page, selector) => {
  const rows = page.locator(selector);
  if (!(await rows.first().evaluate((row) => row.open))) {
    await rows.first().locator("summary").click();
    await settled(page);
  }
  const second = rows.nth(1).locator("summary");
  await second.evaluate((head) =>
    window.scrollBy({ top: head.getBoundingClientRect().top - 170, behavior: "instant" }),
  );
  await second.click();
  await page.waitForFunction(
    (selector) => {
      const [first, second] = document.querySelectorAll(selector);
      const head = second.querySelector("summary");
      const box = head.getBoundingClientRect();
      return (
        !first.open &&
        second.open &&
        document.activeElement === head &&
        box.top >= document.querySelector(".site-nav").getBoundingClientRect().bottom &&
        box.bottom <= window.innerHeight
      );
    },
    selector,
    { timeout: 3000 },
  );
};

/**
 * Scrolls the whole page through the window, so every lazy picture loads and every block arrives.
 * A block arrives once enough of it is inside the window less its last 8% (enhance.tsx), so the
 * steps are half a window: at a whole one, a small block in that last strip is above the window
 * by the next step and never arrives. Each step jumps, where the page's own scrolling glides (a
 * glide cut short by the next step skips whatever a slow machine had no frame for), and is drawn
 * before the next: the observer sees only what a frame has shown it.
 */
const travel = async (page) => {
  const step = await page.evaluate(() => Math.round(window.innerHeight / 2));
  for (
    let top = 0;
    top < (await page.evaluate(() => document.documentElement.scrollHeight));
    top += step
  ) {
    await page.evaluate(
      (y) =>
        new Promise((done) => {
          window.scrollTo({ top: y, behavior: "instant" });
          requestAnimationFrame(() => requestAnimationFrame(done));
        }),
      top,
    );
    await page.waitForTimeout(60);
  }
  await page.evaluate(() =>
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }),
  );
};

/**
 * Brings a part to the middle of the window, or the page back to its top, at once. The page's own
 * scrolling glides, and no check here rides that glide: a check wants its part in the window now,
 * not after a journey whose length depends on the machine. What a glide itself owes, that it
 * reaches its part, has a check of its own (glideTo).
 */
const bring = (page, selector) =>
  page.evaluate(
    (part) => document.querySelector(part).scrollIntoView({ block: "center", behavior: "instant" }),
    selector,
  );
const toTop = (page) => page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));

/**
 * Glides to a part the way the page's own scrolling does, and says where the page came to rest:
 * where it stands once no scroll has ended for a second and a half (an arrival lasts 900ms).
 */
const glideTo = (page, selector) =>
  page.evaluate(
    (part) =>
      new Promise((done) => {
        let rest;
        const stop = () => {
          document.removeEventListener("scrollend", ended);
          done(Math.round(window.scrollY));
        };
        const ended = () => {
          clearTimeout(rest);
          rest = setTimeout(stop, 1500);
        };
        document.addEventListener("scrollend", ended);
        rest = setTimeout(stop, 10000);
        document.querySelector(part).scrollIntoView({ block: "center" });
      }),
    selector,
  );

/** Every block has arrived. One that has not is named, with where it stands on the page. */
const arrived = (page) =>
  page
    .waitForFunction(
      () => document.querySelectorAll("[data-reveal]:not([data-revealed])").length === 0,
    )
    .catch(async () =>
      assert.deepEqual(
        await page.evaluate(() =>
          [...document.querySelectorAll("[data-reveal]:not([data-revealed])")].map(
            (block) =>
              `${block.tagName.toLowerCase()}.${[...block.classList].join(".")} at ${Math.round(
                block.getBoundingClientRect().top + window.scrollY,
              )}px`,
          ),
        ),
        [],
        "blocks that never arrived",
      ),
    );

/** Every picture on the page has loaded and has words for those who cannot see it. */
const picturesLoaded = (page) =>
  page.waitForFunction(() =>
    [...document.querySelectorAll("main img")].every(
      (image) => image.complete && image.naturalWidth > 0 && image.alt.length > 40,
    ),
  );

const root = resolve(fileURLToPath(new URL("../build/client/", import.meta.url)));
const headerText = await readFile(join(root, "_headers"), "utf8");
const csp = headerText.match(/Content-Security-Policy: ([^\n]+)/)[1];
const mime = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".json": "application/json",
  ".txt": "text/plain",
  ".xml": "application/xml",
};
const exists = (path) =>
  access(path).then(
    () => true,
    () => false,
  );
/**
 * The built folder served as the site's Worker serves it (apps/web-worker/src/lib.rs): a page it
 * does not have, and /404 itself, is the prerendered 404 page with status 404; a file it does not
 * have is one line.
 */
const server = createServer(async (request, response) => {
  try {
    const path = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    const page = !extname(path) || path.endsWith(".html");
    let target = resolve(
      root,
      `.${extname(path) ? path : `${path.replace(/\/$/, "")}/index.html`}`,
    );
    if (target !== root && !target.startsWith(root + sep)) throw new Error("path");
    let status = 200;
    if (/^\/404(?:\/|\/index\.html)?$/.test(path) || !(await exists(target))) {
      if (!page) throw new Error("missing");
      target = join(root, "404", "index.html");
      status = 404;
    }
    const body = await readFile(target);
    response.writeHead(status, {
      "Content-Type": mime[extname(target)] ?? "application/octet-stream",
      "Content-Security-Policy": csp,
    });
    response.end(body);
  } catch {
    response.writeHead(404, { "Content-Type": "text/plain" });
    response.end("Not found\n");
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const artifacts = fileURLToPath(new URL("../../../target/web-checks/", import.meta.url));
await mkdir(artifacts, { recursive: true });
try {
  for (const [name, engine] of [
    ["chromium", chromium],
    ["webkit", webkit],
  ]) {
    if (process.argv[2] && process.argv[2] !== name) continue;
    const browser = await engine.launch({ headless: true });
    try {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 1000 },
        reducedMotion: "reduce",
        colorScheme: "dark",
      });
      const page = await context.newPage();
      const failures = [];
      page.on("pageerror", (error) => failures.push(error.message));
      // Any error counts, a failed hydration's included; the 404 page's own status is not one.
      page.on("console", (message) => {
        if (message.type() === "error" && !/status of 404/.test(message.text()))
          failures.push(message.text());
      });
      await page.route("**/*", (route) => {
        const url = route.request().url();
        if (!url.startsWith(base)) return route.abort();
        return route.continue();
      });
      await page.addInitScript(() => localStorage.setItem("auracode-appearance", "light"));
      await page.goto(base);
      // The handoff, live: the chat before the switch and the next agent's turn, both shown.
      const stage = page.locator(".handoff-window .handoff-stage");
      assert.equal(await stage.locator(".handoff-prior").isVisible(), true);
      assert.equal(await stage.locator(".handoff-next").isVisible(), true);
      // The site is always dark: pinned on the root, with no switch and nothing read from
      // storage (the stored value above asks for light and changes nothing).
      assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
      assert.equal(await page.getByLabel("Appearance").count(), 0);
      assert.equal(await pageColour(page), PAGE);
      // The agents, once the page has come to life: a list of ten bands side by side, every agent
      // once, the first one open on the app's chat in its own theme.
      await page.waitForFunction(() => document.documentElement.hasAttribute("data-ready"));
      const wideStrip = await spectrum(page);
      assertSpectrum(wideStrip, "1440px");
      assert.ok(wideStrip.row, "the bands stand side by side on a wide screen");
      assert.deepEqual(wideStrip.open, ["claude-code"]);
      assert.equal(await page.getByRole("list", { name: "Agents Ghost runs" }).count(), 1);
      assert.equal(await page.getByRole("tab").count(), 0);
      assert.equal(
        await page.locator('.hue[data-stage="claude-code"] .hue-art .hw').isVisible(),
        true,
        "the open band shows the chat",
      );
      assert.equal(await page.locator(".hue-art .hw:visible").count(), 1, "and only that one");
      // The top bar: the wing and the name, three of the site's places and the repository, and
      // Download. It stays at the top as the page scrolls, opaque.
      const main = page.getByRole("navigation", { name: "Main" });
      assert.deepEqual(await main.getByRole("link").allTextContents(), [
        "Agents",
        "Features",
        "Changelog",
        "GitHub",
      ]);
      const bar = await page.locator(".site-nav").evaluate((nav) => {
        const box = nav.getBoundingClientRect();
        return {
          top: box.top,
          height: box.height,
          position: getComputedStyle(nav).position,
          colour: getComputedStyle(nav).backgroundColor,
        };
      });
      assert.equal(bar.position, "sticky", "the bar stays at the top");
      assert.equal(bar.top, 0);
      assert.equal(bar.height, 56);
      assert.equal(bar.colour, PAGE, "the bar is opaque");
      await page.evaluate(() => window.scrollTo(0, 2400));
      assert.equal(
        await page.locator(".site-nav").evaluate((nav) => nav.getBoundingClientRect().top),
        0,
        "the bar is still at the top after a scroll",
      );
      await travel(page);
      await picturesLoaded(page);
      await page.evaluate(() => window.scrollTo(0, 0));
      await settled(page);
      await page.screenshot({ path: join(artifacts, `${name}-home-dark.png`), fullPage: true });
      await page.reload();
      // One statement opens the page, its words in the markup.
      await page
        .getByRole("heading", { level: 1, name: "Every coding agent, one ecosystem." })
        .waitFor();
      await page.evaluate(() => window.scrollTo(0, 0));
      await settled(page);
      await page.locator(".nav-cta.btn-quiet").waitFor();
      assert.equal(await page.locator(".get .btn-primary").count(), 1);
      await audit(page, "the home page");
      // This Windows WebKit harness does not expose OS full-keyboard-access settings.
      // Chromium verifies Tab order; WebKit verifies the same link's explicit focus and activation.
      if (name === "webkit") await page.getByRole("link", { name: "Skip to content" }).focus();
      else await page.keyboard.press("Tab");
      assert.equal(
        await page.evaluate(() => document.activeElement?.textContent),
        "Skip to content",
      );
      await page.keyboard.press("Enter");
      assert.equal(new URL(page.url()).hash, "#main");
      await page.evaluate(() => document.activeElement?.blur());
      // The app is shown as itself: six real pictures in the viewer, each with its words; the
      // drawings are decoration. Nothing plays that would need a Pause button, and nothing is a canvas.
      assert.equal(await page.locator("main img").count(), 6);
      assert.equal(await page.locator("canvas").count(), 0);
      assert.equal(await page.getByRole("button", { name: /pause|play/i }).count(), 0);
      assert.equal(await page.locator('.handoff-window[aria-hidden="true"]').count(), 1);
      // The bands are disclosures that keep one open: Enter on a closed band's name opens it and
      // closes the one that was open, the open one stays open when pressed again, a click does
      // the same, and the band under the pointer opens.
      const band = (id) => page.locator(`.hue[data-stage="${id}"] summary`);
      await band("codex").focus();
      await page.keyboard.press("Enter");
      await bandOpen(page, "codex");
      assert.equal(
        await page.locator('.hue[data-stage="codex"] .hue-art .hw').isVisible(),
        true,
        "the opened band shows the chat in its own theme",
      );
      await page.keyboard.press("Enter");
      await page.waitForTimeout(200);
      await bandOpen(page, "codex");
      await band("generic").click();
      await bandOpen(page, "generic");
      await band("generic").click();
      await page.waitForTimeout(200);
      await bandOpen(page, "generic");
      await band("hermes").hover();
      await bandOpen(page, "hermes");
      await band("claude-code").click();
      await bandOpen(page, "claude-code");
      assertSpectrum(await spectrum(page), "after choosing bands");
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.activeElement?.blur());
      // The FAQ opens on its first answer and keeps one open at a time.
      assert.equal(await page.locator("details.faq-item[open]").count(), 1);
      assert.equal(await page.locator("details.faq-item").first().getAttribute("open"), "");
      await page.locator("details.faq-item summary").nth(1).click();
      await page.waitForFunction(
        () => document.querySelectorAll("details.faq-item[open]").length === 1,
      );
      assert.equal(await page.locator("details.faq-item").nth(1).getAttribute("open"), "");
      // What the app does: a viewer of eight parts, every name shown, one part open with its words
      // and its frame; six of the frames are real pictures. Choosing a part opens it and closes
      // the one that was open, and the open one stays open when pressed again.
      const parts = page.locator("details.feat");
      assert.equal(await parts.count(), 8);
      assert.equal(await page.locator("details.feat img").count(), 6);
      assert.equal(await page.locator("details.feat[open]").count(), 1);
      assert.equal(await parts.first().getAttribute("open"), "");
      for (const part of await parts.all()) {
        assert.equal(await part.locator("summary").isVisible(), true);
        await part.locator("summary").click();
        const id = await part.getAttribute("data-id");
        await page.waitForFunction((id) => {
          const open = [...document.querySelectorAll("details.feat[open]")];
          return open.length === 1 && open[0].getAttribute("data-id") === id;
        }, id);
        assert.equal(await part.locator(".feat-text").isVisible(), true, `${id}: its words`);
        assert.equal(await part.locator(".feat-shot").isVisible(), true, `${id}: its frame`);
        // The frame stands beside the list, inside the viewer's card.
        const placed = await part.evaluate((node) => {
          const shot = node.querySelector(".feat-shot").getBoundingClientRect();
          const card = node.parentElement.querySelector(".viewer-frame").getBoundingClientRect();
          const name = node.querySelector("summary").getBoundingClientRect();
          return (
            shot.left >= card.left - 0.5 &&
            shot.right <= card.right + 0.5 &&
            shot.top >= card.top - 0.5 &&
            shot.bottom <= card.bottom + 0.5 &&
            name.right <= card.left + 0.5
          );
        });
        assert.ok(placed, `${id}: the frame stands in the viewer's card, beside the list`);
      }
      await parts.last().locator("summary").click();
      await page.waitForTimeout(200);
      assert.equal(await parts.last().getAttribute("open"), "", "the open part stays open");
      // The note in the memory part has its new line and who added it; the two drawn parts hold
      // up to an audit as the pictures' part does further down.
      await page.locator('details.feat[data-id="memory"] summary').click();
      assert.equal(await page.locator(".memo-new").isVisible(), true);
      await settled(page);
      await audit(page, "the viewer on its memory part", ".viewer");
      await page.locator('details.feat[data-id="worktrees"] summary').click();
      await settled(page);
      await audit(page, "the viewer on its worktrees part", ".viewer");
      await parts.first().locator("summary").click();
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.activeElement?.blur());
      // Then the rest of the workspace in eight tiles, each with its glyph drawn by hand.
      assert.equal(await page.locator(".more-item").count(), 8);
      assert.equal(await page.locator(".more-item .more-glyph:visible").count(), 8);
      // Where motion is not welcome every drawing rests whole: the note has its new line and who
      // added it, each part of the thread has played out, and nothing waits unseen for an
      // arrival.
      const still = await page.evaluate(() => ({
        added: document.querySelector(".memo-new")?.textContent,
        by: document.querySelector(".memo-by")?.hasAttribute("data-shown"),
        hidden: [
          ...document.querySelectorAll(
            "[data-reveal], .word-in, .beat, .tree, .boil-take, .boil .dot",
          ),
        ]
          .filter(
            (element) =>
              getComputedStyle(element).opacity !== "1" &&
              !element.matches(".boil-take + .boil-take"),
          )
          .map((element) => element.className.baseVal ?? element.className),
        // A drawing rests on its first take, whole: no line is still waiting to be drawn.
        undrawn: [...document.querySelectorAll(".boil-take:first-of-type :is(path, use)")].filter(
          (line) => Number.parseFloat(getComputedStyle(line).strokeDashoffset) !== 0,
        ).length,
      }));
      assert.equal(still.added, "Frames over 16.7 ms turn the overlay red.");
      assert.ok(still.by, "the note names who added its line");
      assert.deepEqual(still.hidden, [], "nothing waits unseen");
      assert.equal(still.undrawn, 0, "every drawing is drawn whole");
      for (const line of [
        "Built as planned. Focus stays on the open chat.",
        "Picked up where the last turn stopped. Both sidebar tests pass.",
      ])
        assert.equal(await page.locator(".beats").getByText(line).isVisible(), true, line);
      // Nothing stands on a field of colour. The wing drawn by hand rests on the opening's
      // window, and where motion is not welcome it neither hops nor looks about; each part of the
      // handoff is the app's chat with a drawing under its words; the two drawings and the three
      // small ones stand on the page; the questions have a drawing of their own.
      assert.equal(await page.locator(".plate, .plate-flood").count(), 0);
      assert.equal(await page.locator(".hero-perch .boil-wing").isVisible(), true);
      assert.deepEqual(
        await page
          .locator(".hero-perch")
          .evaluate((perch) => [
            perch.hasAttribute("data-hop"),
            perch.style.getPropertyValue("--look-x"),
          ]),
        [false, ""],
        "the wing on the window rests",
      );
      assert.equal(await page.locator(".thread-stage:visible").count(), 2);
      assert.equal(await page.locator(".thread-sketch:visible").count(), 2);
      assert.equal(await page.locator(".scene-art .scene-drawing:visible").count(), 2);
      assert.equal(await page.locator(".trust-art:visible").count(), 3);
      assert.equal(await page.locator(".faq-sketch").isVisible(), true);
      // Colour is small, and each agent's own: the spot at the foot of every closed band and the
      // one beside the open band's words, and at the close the nine agents flying after the wing.
      const spots = await page
        .locator("ul.spectrum .spot:visible")
        .evaluateAll((all) =>
          all.map((spot) => [
            spot.closest(".hue").getAttribute("data-stage"),
            getComputedStyle(spot).backgroundColor,
          ]),
        );
      assert.equal(spots.length, 10, "a spot on every band");
      assert.equal(new Set(spots.map(([agent]) => agent)).size, 10, "one on each");
      assert.equal(new Set(spots.map(([, colour]) => colour)).size, 10, "each its own colour");
      assert.equal(await page.locator(".close .boil-wing").isVisible(), true);
      const flock = await page
        .locator(".close .boil-take:first-of-type .dot")
        .evaluateAll((all) => all.map((spot) => getComputedStyle(spot).fill));
      assert.equal(flock.length, 9, "the nine agents fly after the wing");
      assert.equal(new Set(flock).size, 9, "each in its own colour");
      assert.deepEqual(
        [...flock].sort(),
        spots
          .filter(([agent]) => agent !== "generic")
          .map(([, colour]) => colour)
          .sort(),
        "the same colours as on their bands",
      );
      await page.locator(".handoff-window").scrollIntoViewIfNeeded();
      await page
        .locator(".handoff-window")
        .screenshot({ path: join(artifacts, `${name}-handoff.png`) });
      await page.evaluate(() => document.activeElement?.blur());
      await page.setViewportSize({ width: 390, height: 844 });
      await page.locator(".handoff-window").scrollIntoViewIfNeeded();
      await page
        .locator(".handoff-window")
        .screenshot({ path: join(artifacts, `${name}-handoff-mobile.png`) });
      await page.screenshot({ path: join(artifacts, `${name}-mobile.png`), fullPage: true });
      assert.ok(await sideways(page));
      await settled(page);
      // On a phone the bands lie one over another, an accordion: one open, and a press on another
      // opens that one instead; the open one closes when pressed, and opens again.
      const phoneStrip = await spectrum(page);
      assertSpectrum(phoneStrip, "390px");
      assert.ok(phoneStrip.column, "the bands lie one over another on a phone");
      assert.deepEqual(phoneStrip.open, ["claude-code"]);
      await band("cursor").click();
      await bandOpen(page, "cursor");
      assert.equal(
        await page.locator('.hue[data-stage="cursor"] .hue-art .hw').isVisible(),
        true,
        "the opened band shows the chat on a phone",
      );
      assert.ok(await sideways(page), "an open band scrolls the page sideways at 390px");
      await band("cursor").click();
      await page.waitForFunction(
        () => document.querySelectorAll("ul.spectrum details[open]").length === 0,
      );
      assertSpectrum(await spectrum(page), "390px, every band closed");
      await band("claude-code").click();
      await bandOpen(page, "claude-code");
      // On a phone the viewer is an accordion too: the parts one under another, the open one's
      // frame under its words, inside the page.
      const stacked = await page.evaluate(() => {
        const parts = [...document.querySelectorAll("details.feat")];
        const boxes = parts.map((part) => part.getBoundingClientRect());
        const open = document.querySelector("details.feat[open]");
        const text = open.querySelector(".feat-text").getBoundingClientRect();
        const frame = open.querySelector(".feat-shot").getBoundingClientRect();
        return {
          column: boxes.every((box, i) => i === 0 || box.top >= boxes[i - 1].bottom - 0.5),
          under: text.bottom <= frame.top + 0.5 && frame.height > 120,
          inside: frame.left >= 0 && frame.right <= document.documentElement.clientWidth + 0.5,
        };
      });
      assert.ok(stacked.column, "the parts stand one under another on a phone");
      assert.ok(stacked.under, "the open part's frame stands under its words on a phone");
      assert.ok(stacked.inside, "the open part's frame fits the phone");
      for (const selector of [".hue details", "details.feat", ".faq-item"])
        await chooseSecond(page, selector);
      await page.evaluate(() => document.activeElement?.blur());
      // On a phone the bar's Download waits while the opening's own is in view, and comes back
      // once that has scrolled away.
      const barAction = () =>
        page.evaluate(() => getComputedStyle(document.querySelector(".nav-cta")).visibility);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForFunction(
        () => getComputedStyle(document.querySelector(".nav-cta")).visibility === "hidden",
      );
      await page.evaluate(() => window.scrollTo(0, 1600));
      await page.waitForFunction(
        () => getComputedStyle(document.querySelector(".nav-cta")).visibility === "visible",
      );
      assert.equal(await barAction(), "visible");
      await bring(page, ".close-actions");
      await page.locator(".nav-cta").waitFor({ state: "hidden" });
      // The phone menu is a solid sheet under the bar, over whatever the page shows behind it.
      await page.evaluate(() => {
        const band = document.querySelector("#features");
        window.scrollTo(0, band.getBoundingClientRect().top + window.scrollY + 400);
      });
      await page.locator(".nav-menu-button").click();
      await page.getByRole("navigation", { name: "Menu" }).waitFor();
      // The menu holds the site's places, the public repository and nothing else: there is no
      // account to sign in to on the site.
      assert.deepEqual(
        await page.getByRole("navigation", { name: "Menu" }).getByRole("link").allTextContents(),
        ["Agents", "Features", "FAQ", "Changelog", "Download", "GitHub"],
      );
      await page.waitForFunction(() =>
        document
          .querySelector(".nav-sheet")
          .getAnimations()
          .every((animation) => animation.playState === "finished"),
      );
      await settled(page);
      await audit(page, "the phone menu", ".nav-sheet");
      assert.equal(
        await page
          .locator(".nav-sheet")
          .evaluate((sheet) => getComputedStyle(sheet).backgroundColor),
        PAGE,
        "the phone menu is solid",
      );
      // And it covers the page from under the bar to the screen's foot.
      const cover = await page.locator(".nav-sheet").evaluate((sheet) => {
        const box = sheet.getBoundingClientRect();
        const hit = document.elementFromPoint(window.innerWidth / 2, window.innerHeight - 140);
        return { bottom: box.bottom, height: window.innerHeight, covers: sheet.contains(hit) };
      });
      assert.ok(cover.bottom >= cover.height - 1, "the phone menu reaches the screen's foot");
      assert.ok(cover.covers, "the phone menu covers the page");
      assert.equal(await barAction(), "hidden");
      await page.keyboard.press("Escape");
      await page.getByRole("navigation", { name: "Menu" }).waitFor({ state: "hidden" });
      assert.equal(await page.locator(".nav-menu-button:focus").count(), 1);
      // Focus beyond the sheet must reveal the page underneath. WebKit here skips links on Tab.
      await page.locator(".nav-menu-button").click();
      await page.locator(".nav-sheet > .btn").focus();
      if (name === "webkit") await page.locator(".hero-actions .btn-primary").focus();
      else await page.keyboard.press("Tab");
      assert.equal(await page.locator(".nav-menu[open]").count(), 0);
      assert.equal(await page.locator("main :focus").count(), 1);
      // A link to a part of this page closes the menu and goes there.
      await page.locator(".nav-menu-button").click();
      await page
        .getByRole("navigation", { name: "Menu" })
        .getByRole("link", { name: "FAQ" })
        .click();
      await page.getByRole("navigation", { name: "Menu" }).waitFor({ state: "hidden" });
      assert.equal(new URL(page.url()).hash, "#faq");
      await page.evaluate(() => window.scrollTo(0, 0));
      // The narrowest phones still in use: nothing may scroll sideways at 320px either.
      await page.setViewportSize({ width: 320, height: 640 });
      assert.ok(await sideways(page), "the home page scrolls sideways at 320px");
      for (const line of await page.locator(".hero-line, .close-line").all()) {
        assert.ok(
          await line.evaluate(
            (line) => line.offsetHeight <= parseFloat(getComputedStyle(line).lineHeight) + 1,
          ),
          `one line at 320px: ${await line.textContent()}`,
        );
      }
      assertSpectrum(await spectrum(page), "320px");
      await settled(page);
      await audit(page, "the home page at 320px");
      // Word arrivals must still allow a long word to wrap at twice the text size.
      for (const title of await page.locator(".hero-title, .close-title, #handoff-title").all()) {
        const fits = await title.evaluate((element) => {
          const style = getComputedStyle(element);
          const size = parseFloat(style.fontSize);
          const line = parseFloat(style.lineHeight);
          element.style.fontSize = `${size * 2}px`;
          element.style.lineHeight = `${line * 2}px`;
          const column = element.closest(".wrap");
          return (
            element.scrollWidth <= column.clientWidth &&
            [...element.querySelectorAll(".hero-line .word-in")].every(
              (word) => word.offsetHeight <= line * 2 + 1,
            )
          );
        });
        assert.ok(fits, `fits with enlarged text: ${await title.textContent()}`);
      }
      // The changelog page is built from CHANGELOG.md: by month, newest first, every change with
      // a link to its pull request, and it holds at the narrowest width.
      await page.goto(`${base}/changelog`);
      await page.getByRole("heading", { name: "Changelog. Every change, as it lands." }).waitFor();
      const changes = await page.locator(".change").count();
      assert.ok(changes > 100, "the changelog lists its changes");
      assert.equal(await page.locator(".change a.change-pull").count(), changes);
      assert.match(await page.locator(".release-month h2").first().textContent(), /20\d\d/);
      assert.ok(await sideways(page), "the changelog scrolls sideways at 320px");
      await settled(page);
      await audit(page, "the changelog page");
      // The Ghost Plus pages, which the Worker serves only where accounts are on: the two plans,
      // and where Stripe's Checkout comes back to. Both hold at the narrowest width.
      await page.goto(`${base}/plus`);
      await page.getByRole("heading", { name: "Ghost Plus. More remote connections." }).waitFor();
      assert.equal(await page.locator(".download-cell").count(), 2);
      assert.equal(await page.locator(".plan-price").count(), 2);
      assert.ok(await sideways(page), "the Ghost Plus page scrolls sideways at 320px");
      await settled(page);
      await audit(page, "the Ghost Plus page");
      await page.setViewportSize({ width: 768, height: 900 });
      const prices = await page
        .locator(".plan-price strong")
        .evaluateAll((prices) => prices.map((price) => price.getBoundingClientRect().top));
      assert.equal(prices[0], prices[1], "plan prices line up");
      await page.setViewportSize({ width: 320, height: 640 });
      await page.goto(`${base}/plus/done`);
      await page.getByRole("heading", { name: "Thank you. Now go back to Ghost." }).waitFor();
      assert.ok(await sideways(page), "the page after Checkout scrolls sideways at 320px");
      await settled(page);
      await audit(page, "the page after Checkout");
      await page.goto(`${base}/download`);
      // The download page follows the committed catalog: its installers once one is published,
      // and three disabled buttons until then.
      const { release } = JSON.parse(
        await readFile(new URL("../app/release-catalog.json", import.meta.url), "utf8"),
      );
      const waiting = page.getByRole("button", { name: "Installer coming soon" });
      if (release) {
        assert.ok((await page.locator(".download-action .btn-primary").count()) <= 1);
        for (const download of release.downloads)
          assert.equal(
            await page
              .getByRole("link", { name: `Download ${download.label}`, exact: true })
              .getAttribute("href"),
            counted(download.url),
          );
        assert.equal(await waiting.count(), 0);
        assert.ok(await sideways(page), "the download page scrolls sideways at 320px");
        await settled(page);
        await audit(page, "the download page");
      } else {
        assert.equal(await waiting.count(), 3);
      }
      for (const path of ["privacy", "terms", "third-party-notices"]) {
        await page.goto(`${base}/${path}`);
        await page.getByRole("heading", { level: 1 }).waitFor();
        assert.equal(await pageColour(page), PAGE, path);
        assert.ok(await sideways(page), `the ${path} page scrolls sideways at 320px`);
        await settled(page);
        await audit(page, `the ${path} page`);
      }
      // A page that is not there: the site's page saying so, served with status 404, which comes
      // to life as what the router finds at that address (nothing), without an error.
      for (const width of [1440, 320]) {
        await page.setViewportSize({ width, height: 900 });
        const missing = await page.goto(`${base}/no-such-page`);
        assert.equal(missing.status(), 404);
        await page
          .getByRole("heading", { level: 1, name: "This page does not exist. It may have moved." })
          .waitFor();
        await page.waitForFunction(() => document.documentElement.hasAttribute("data-ready"));
        assert.equal(await page.title(), "Page not found · Ghost");
        assert.equal(await page.getByRole("link", { name: "Go home" }).getAttribute("href"), "/");
        assert.ok(await sideways(page), `the 404 page scrolls sideways at ${width}px`);
        await settled(page);
        await audit(page, `the 404 page at ${width}px`);
        await page.screenshot({ path: join(artifacts, `${name}-404-${width}.png`) });
      }
      // The stored value is left as it was: the site keeps no appearance of its own.
      assert.equal(await page.evaluate(() => localStorage.getItem("auracode-appearance")), "light");
      assert.deepEqual(failures, []);
      // Full motion, under a system that asks for light: the page is dark all the same, the words
      // sharpen in, the handoff loop runs, the agents' strip and the viewer move on by themselves, the wing draws
      // itself, and nothing errors or scrolls sideways.
      const moving = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        reducedMotion: "no-preference",
        colorScheme: "light",
      });
      const motion = await moving.newPage();
      const motionFailures = [];
      motion.on("pageerror", (error) => motionFailures.push(error.message));
      motion.on("console", (message) => {
        if (message.type() === "error") motionFailures.push(message.text());
      });
      await motion.route("**/*", (route) =>
        route.request().url().startsWith(base) ? route.continue() : route.abort(),
      );
      // The opening's words flip in as the page loads and have landed a second later, which a slow
      // machine can be too late to see. So the page itself notes each one as it starts.
      await motion.addInitScript(() => {
        window.wordsFlipped = [];
        document.addEventListener(
          "animationstart",
          (event) => {
            if (event.target instanceof Element && event.target.matches(".hero-title .word-in"))
              window.wordsFlipped.push(event.animationName);
          },
          true,
        );
      });
      await motion.goto(base);
      // A page whose scripts have not come alive four seconds after its first one ran gives up its
      // motion (the root loses "js") and shows everything whole. A starved machine can do that to
      // one load, and this pass is about the motion: it loads again until the page has kept it. A
      // page that is late three times running is late for its readers too, and fails here.
      let kept = false;
      for (let load = 0; load < 3 && !kept; load += 1) {
        if (load > 0) await motion.reload();
        await motion.waitForFunction(() => document.documentElement.hasAttribute("data-ready"));
        kept = await motion.evaluate(() => document.documentElement.classList.contains("js"));
      }
      assert.ok(kept, "the page's scripts come alive in time for it to keep its motion");
      await motion.waitForFunction(() => window.wordsFlipped.includes("word-in"));
      assert.equal(await pageColour(motion), PAGE);
      assert.equal(await motion.locator("html").getAttribute("data-theme"), "dark");
      // In view, the handoff moves on from its first frame by itself.
      await motion.locator(".handoff-window").scrollIntoViewIfNeeded();
      await motion.waitForFunction(
        () => !document.querySelector(".hw")?.hasAttribute("data-settled"),
        null,
        { timeout: 10000 },
      );
      // The wing resting on the window hops when the chat changes hands.
      await bring(motion, ".hero-perch");
      await motion.waitForFunction(
        () => document.querySelector(".hero-perch")?.hasAttribute("data-hop"),
        null,
        { timeout: 20000 },
      );
      // Its eyes follow the pointer, as the app's own wing's do: far to the left, they look left.
      // (Where nothing hovers, they stay as drawn.)
      const look = () =>
        motion.evaluate(() =>
          document.querySelector(".hero-perch").style.getPropertyValue("--look-x"),
        );
      await motion.mouse.move(40, 450);
      if (await motion.evaluate(() => matchMedia("(hover: hover)").matches))
        await motion.waitForFunction(
          () =>
            Number.parseFloat(
              document.querySelector(".hero-perch").style.getPropertyValue("--look-x"),
            ) < -0.5,
        );
      else assert.equal(await look(), "", "the wing looks ahead where nothing hovers");
      await motion.mouse.move(0, 0);
      // In view, the strip opens the next agent's band by itself, one at a time.
      await bring(motion, "ul.spectrum");
      // (The strip and the viewer keep their own time, 3.4 to 7 seconds a turn: the waits on them
      // take the usual cap, which a slow machine needs.)
      await motion.waitForFunction(() => {
        const open = [...document.querySelectorAll("ul.spectrum > li.hue")].filter((band) =>
          band.querySelector(":scope > details[open]"),
        );
        return open.length === 1 && open[0].getAttribute("data-stage") !== "claude-code";
      });
      assertSpectrum(await spectrum(motion), "the strip moving on");
      // And the viewer moves on to its next part by itself.
      await bring(motion, ".viewer");
      await motion.waitForFunction(
        () =>
          document.querySelector("details.feat[open]")?.getAttribute("data-id") !== "browser" &&
          document.querySelectorAll("details.feat[open]").length === 1,
      );
      // It holds its turn while the pointer is on it, and takes it up again when the pointer leaves.
      const running = () =>
        motion.evaluate(
          () =>
            getComputedStyle(document.querySelector("details.feat[open] .feat-progress"))
              .animationPlayState,
        );
      assert.equal(await running(), "running", "the viewer's time runs while nothing holds it");
      await motion.locator(".viewer").hover();
      await motion.waitForFunction(() =>
        document.querySelector(".viewer").hasAttribute("data-held"),
      );
      assert.equal(await running(), "paused", "the viewer holds while the pointer is on it");
      await motion.mouse.move(0, 0);
      await motion.waitForFunction(
        () => !document.querySelector(".viewer").hasAttribute("data-held"),
      );
      assert.equal(await running(), "running", "the viewer moves on again once the pointer leaves");
      // Focus holds it too, whatever the pointer does meanwhile.
      await motion.locator("details.feat[open] summary").focus();
      await motion.waitForFunction(() =>
        document.querySelector(".viewer").hasAttribute("data-held"),
      );
      await motion.locator(".viewer").hover();
      await motion.mouse.move(0, 0);
      await motion.waitForTimeout(200);
      assert.equal(await running(), "paused", "the viewer holds while focus is in it");
      await motion.evaluate(() => document.activeElement.blur());
      await motion.waitForFunction(
        () => !document.querySelector(".viewer").hasAttribute("data-held"),
      );
      assert.equal(await running(), "running", "the viewer moves on again once focus leaves");
      // Out of the window it waits, as every zone's loops do, and is found as it was left.
      await toTop(motion);
      await motion.waitForFunction(() =>
        document.querySelector(".viewer").hasAttribute("data-off"),
      );
      assert.equal(await running(), "paused", "the viewer holds while it is out of the window");
      // A block that takes focus arrives at once, however far from the window it is: the keyboard
      // gets to a control before the scroll has brought its block in, and the browser shows what
      // takes focus only just inside the window.
      const blocksOf = () =>
        motion.evaluate(() => {
          const arrivals = [];
          for (
            let block = document.querySelector(".close-actions a").closest("[data-reveal]");
            block;
            block = block.parentElement?.closest("[data-reveal]") ?? null
          )
            arrivals.push(block.hasAttribute("data-revealed"));
          return arrivals;
        });
      assert.deepEqual(await blocksOf(), [false], "the close waits below the window");
      await motion.evaluate(() =>
        document.querySelector(".close-actions a").focus({ preventScroll: true }),
      );
      assert.deepEqual(await blocksOf(), [true], "a block that takes focus arrives");
      await motion.evaluate(() => document.activeElement.blur());
      await motion.waitForTimeout(1200);
      await motion.screenshot({ path: join(artifacts, `${name}-motion-hero.png`) });
      for (const width of [1440, 2560, 1024, 768, 390, 320]) {
        await motion.setViewportSize({ width, height: 900 });
        await toTop(motion);
        // A band may be opening as the window changes: the strip is audited once it rests.
        await motion.waitForTimeout(700);
        assertSpectrum(await spectrum(motion), `${width}px with motion`);
        assert.ok(await sideways(motion), `the moving home page scrolls sideways at ${width}px`);
      }
      await motion.setViewportSize({ width: 1440, height: 900 });
      await travel(motion);
      assert.ok(await sideways(motion), "the moving home page scrolls sideways at its foot");
      // Every block has arrived by now, so the page can be audited whole; the wing has drawn
      // itself.
      await arrived(motion);
      await bring(motion, ".get .boil-wing");
      await motion.waitForFunction(
        () =>
          [...document.querySelectorAll(".get .boil-wing .wing-outline")].every(
            (line) => Number.parseFloat(getComputedStyle(line).strokeDashoffset) === 0,
          ),
        null,
        { timeout: 8000 },
      );
      // The nine agents have come in after it, each spot in place.
      await motion.waitForFunction(() =>
        [...document.querySelectorAll(".get .boil-wing .dot")].every(
          (spot) => getComputedStyle(spot).opacity === "1",
        ),
      );
      // Drawn, it boils: the three takes show one after another.
      assert.ok(
        await motion.evaluate(() =>
          [...document.querySelectorAll(".get .boil-wing .boil-take")].every((take) =>
            take.getAnimations().some((animation) => animation.animationName === "boil"),
          ),
        ),
        "the wing boils once drawn",
      );
      // A loop runs only where it can be seen: a zone out of the window holds its loops, and the
      // page holds them all while its tab is hidden.
      const loops = () =>
        motion.evaluate(() =>
          document
            .getAnimations()
            .filter(
              (animation) =>
                animation instanceof CSSAnimation &&
                animation.playState === "running" &&
                animation.effect.getComputedTiming().iterations === Number.POSITIVE_INFINITY,
            )
            .map((animation) => ({
              name: animation.animationName,
              off: !!animation.effect.target.closest("[data-off]"),
            })),
        );
      await motion.waitForFunction(
        () => !document.querySelector(".get .boil-wing").closest("[data-off]"),
      );
      const seen = await loops();
      assert.ok(
        seen.some((loop) => loop.name === "boil"),
        "the wing's line boils while it is in the window",
      );
      assert.deepEqual(
        seen.filter((loop) => loop.off),
        [],
        "a loop runs in a zone that is out of the window",
      );
      await motion.evaluate(() => {
        Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
        document.dispatchEvent(new Event("visibilitychange"));
      });
      assert.deepEqual(await loops(), [], "a loop runs while the tab is hidden");
      await motion.evaluate(() => {
        delete document.hidden;
        document.dispatchEvent(new Event("visibilitychange"));
      });
      assert.ok(
        (await loops()).some((loop) => loop.name === "boil"),
        "the loops take up again when the tab is shown",
      );
      // The strip and the viewer stop moving on once the visitor has chosen, so the page is
      // audited at rest and not halfway through an arrival.
      await motion.locator("ul.spectrum > li.hue details[open] > summary").click();
      await motion.locator("details.feat[open] > summary").click();
      await motion.mouse.move(0, 0);
      await motion.waitForTimeout(1600);
      await audit(motion, "the home page with motion, under a light system");
      await bring(motion, ".get .boil-wing");
      await motion.screenshot({ path: join(artifacts, `${name}-motion-end.png`) });
      await motion.setViewportSize({ width: 390, height: 844 });
      await toTop(motion);
      await motion.waitForTimeout(600);
      await motion.screenshot({ path: join(artifacts, `${name}-motion-mobile.png`) });
      assert.ok(await sideways(motion), "the moving home page scrolls sideways at 390px");
      assert.deepEqual(motionFailures, []);
      // A glide reaches the part it set out for, and the page then stands. On a page just opened
      // the blocks on the way arrive as the glide passes them, rising into place by transform.
      // WebKit's scroll anchoring followed such a block as if the layout had moved: it crept the
      // page after it stopped and ended a glide part of the way, until the page opted out of
      // anchoring (base.css). On macOS that needed a pointer in the page, so there is one.
      const gliding = await moving.newPage();
      await gliding.route("**/*", (route) =>
        route.request().url().startsWith(base) ? route.continue() : route.abort(),
      );
      await gliding.goto(base);
      await gliding.waitForFunction(() => document.documentElement.hasAttribute("data-ready"));
      await gliding.mouse.move(40, 450);
      await gliding.mouse.move(0, 0);
      const rested = await glideTo(gliding, ".viewer");
      await toTop(gliding);
      await bring(gliding, ".viewer");
      const viewerAt = await gliding.evaluate(() => Math.round(window.scrollY));
      assert.ok(
        Math.abs(viewerAt - rested) <= 2,
        `a glide to the viewer rests on it: the page stopped at ${rested}, the viewer is at ${viewerAt}`,
      );
      await moving.close();
      const nojs = await browser.newContext({ javaScriptEnabled: false, colorScheme: "light" });
      const staticPage = await nojs.newPage();
      // Without scripts the page is whole: the agents as a list of bands with the first one open,
      // the viewer with its first part open and the rest a press away, the eight tiles, the
      // thread played out, every drawing whole in one tracing, the first answer open.
      await staticPage.goto(base);
      for (const width of [1440, 390]) {
        await staticPage.setViewportSize({ width, height: 900 });
        const strip = await spectrum(staticPage);
        assertSpectrum(strip, `${width}px without scripts`);
        assert.deepEqual(strip.open, ["claude-code"], `${width}px without scripts`);
      }
      assert.equal(
        await staticPage.getByRole("list", { name: "Agents Ghost runs" }).count(),
        1,
        "the agents are a list without scripts",
      );
      assert.equal(await staticPage.getByRole("tab").count(), 0);
      // The browser itself keeps one band and one part open: no script is needed to choose.
      await staticPage.setViewportSize({ width: 1440, height: 900 });
      await staticPage.locator('.hue[data-stage="grok"] summary').click();
      await bandOpen(staticPage, "grok");
      assert.equal(
        await staticPage.locator('.hue[data-stage="grok"] .hue-art .hw').isVisible(),
        true,
        "a band opens on its chat without scripts",
      );
      assert.equal(await staticPage.locator("details.feat summary:visible").count(), 8);
      assert.equal(await staticPage.locator("details.feat[open]").count(), 1);
      assert.equal(
        await staticPage.locator("details.feat[open] .feat-shot img:visible").count(),
        1,
      );
      await staticPage.locator('details.feat[data-id="dashboard"] summary').click();
      await staticPage.waitForFunction(
        () =>
          document.querySelectorAll("details.feat[open]").length === 1 &&
          document.querySelector("details.feat[open]").getAttribute("data-id") === "dashboard",
      );
      await staticPage.waitForFunction(() => {
        const image = document.querySelector("details.feat[open] .feat-shot img");
        return !!image && image.complete && image.naturalWidth > 0;
      });
      assert.equal(await staticPage.locator(".more-item:visible").count(), 8);
      assert.equal(
        await staticPage.evaluate(
          () =>
            [
              ...document.querySelectorAll(
                "[data-reveal], .word-in, .beat, .tree, .boil-take:first-of-type, .boil .dot",
              ),
            ].filter((element) => getComputedStyle(element).opacity !== "1").length,
        ),
        0,
        "nothing waits for a script to arrive",
      );
      for (const line of [
        "Built as planned. Focus stays on the open chat.",
        "Picked up where the last turn stopped. Both sidebar tests pass.",
      ])
        assert.equal(
          await staticPage.locator(".beats").getByText(line).isVisible(),
          true,
          `without scripts: ${line}`,
        );
      assert.deepEqual(
        await staticPage
          .locator(".get .boil-wing .wing-outline")
          .evaluateAll((paths) =>
            paths.map((path) => [
              getComputedStyle(path).strokeDasharray,
              getComputedStyle(path.closest(".boil-take")).opacity,
            ]),
          ),
        [
          ["none", "1"],
          ["none", "0"],
          ["none", "0"],
        ],
        "the wing is drawn whole, in one tracing",
      );
      assert.equal(await staticPage.locator("details.faq-item[open]").count(), 1);
      await staticPage.locator("details.feat[open] summary").click();
      assert.equal(await staticPage.locator(".viewer-frame").isVisible(), false);
      await staticPage.setViewportSize({ width: 390, height: 844 });
      // Check the destination without depending on animation frames in a script-free context.
      await staticPage.emulateMedia({ reducedMotion: "reduce" });
      await toTop(staticPage);
      await staticPage.locator(".nav-menu-button").click();
      assert.equal(
        await staticPage.locator(".nav-sheet").evaluate((sheet) => sheet.offsetWidth),
        await staticPage.locator(".nav-bar").evaluate((bar) => bar.offsetWidth),
      );
      await staticPage.locator('.nav-sheet a[href="/#features"]').click();
      await staticPage.waitForURL("**/#features");
      const title = await staticPage.locator("#features-title").boundingBox();
      assert.ok(title.y >= 0 && title.y + title.height <= 844, "Features is in view");
      const sheet = await staticPage.locator(".nav-sheet").boundingBox();
      assert.ok(sheet.y + sheet.height < 0, "the open menu has scrolled away");
      for (const path of ["admin", "remote"]) {
        await staticPage.goto(`${base}/${path}`);
        await staticPage.getByText(/This page needs JavaScript/).waitFor();
        assert.equal(await staticPage.locator(".script-loading").isVisible(), false, path);
      }
      await staticPage.goto(`${base}/download`);
      // Without scripts the page names every system, and every installer once one is published.
      for (const name of release
        ? release.downloads.map((download) => download.label)
        : ["Windows", "macOS", "Linux"])
        await staticPage.getByRole("heading", { name, exact: true }).waitFor();
      if (release)
        for (const download of release.downloads)
          assert.equal(
            await staticPage
              .getByRole("link", { name: `Download ${download.label}`, exact: true })
              .getAttribute("href"),
            counted(download.url),
          );
      // The appearance needs no script: dark, under a system that asks for light.
      assert.equal(await pageColour(staticPage), PAGE);
      // And a page that is not there says so without one.
      await staticPage.goto(`${base}/no-such-page`);
      await staticPage
        .getByRole("heading", { level: 1, name: "This page does not exist. It may have moved." })
        .waitFor();
      await nojs.close();
      await context.close();
      console.log(
        `${name}: always dark, desktop/mobile, motion and stillness, no-JS, the agents' bands, 404, keyboard and accessibility passed`,
      );
    } finally {
      await browser.close();
    }
  }
} finally {
  await new Promise((resolve) => server.close(resolve));
}
