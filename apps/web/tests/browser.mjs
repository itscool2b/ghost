// The built site in owned headless browsers. Requests to anything but the local server are refused.
import assert from "node:assert/strict";
import { access, mkdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { chromium, webkit } from "playwright";
import { LOGO_PATH } from "../../../packages/ui/src/graphite/logoPaths.ts";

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

async function roster(page, selected) {
  const group = page.getByRole("radiogroup", { name: "Agents Ghost runs" });
  assert.equal(await group.getByRole("radio").count(), 10);
  assert.equal(await group.locator(".sample:visible").count(), 1);
  if (selected) assert.equal(await group.locator("input:checked").getAttribute("value"), selected);
  assert.ok(
    await group.locator("label").evaluateAll((labels) => {
      const boxes = labels.map((l) => l.getBoundingClientRect());
      return boxes.every(
        (b, i) =>
          b.left >= 0 &&
          b.right <= innerWidth + 0.5 &&
          b.height >= 44 &&
          boxes.every(
            (a, j) =>
              i === j ||
              a.right <= b.left ||
              a.left >= b.right ||
              a.bottom <= b.top ||
              a.top >= b.bottom,
          ),
      );
    }),
    "Every agent is reachable without overlap",
  );
}

async function workspace(page) {
  assert.equal(await page.locator(".chapter").count(), 4);
  assert.equal(await page.locator(".index summary").count(), 3);
  for (const summary of await page.locator(".index summary").all()) await summary.click();
  assert.equal(await page.locator(".more-item:visible").count(), 8);
  assert.equal(await page.locator(".more-glyph:visible").count(), 8);
  assert.equal(await page.locator(".project-drawings .detail:visible").count(), 2);
  const photos = page.locator(".features .shot img");
  assert.equal(await photos.count(), 7);
  for (const img of await photos.all()) {
    await img.scrollIntoViewIfNeeded();
    await img.evaluate((el) => el.decode());
    assert.ok(
      await img.evaluate((el) => el.alt && el.naturalWidth === Number(el.getAttribute("width"))),
    );
    assert.ok(
      await img.evaluate((el) => {
        const frame = el.closest("figure").getBoundingClientRect();
        const photo = el.getBoundingClientRect();
        return ["left", "top", "right", "bottom"].every(
          (edge) => Math.abs(frame[edge] - photo[edge]) < 1,
        );
      }),
      `the complete pane fits its frame: ${await img.getAttribute("src")}`,
    );
  }
}

// A moving picture used to overflow the left gutter, then a clip on its parent hid the
// bottom border while reserving the space. Check the painted bounds as well as layout.
async function checkOpening(page) {
  const metrics = await page.locator(".handoff-window").evaluate(async (frame) => {
    const image = frame.querySelector("img");
    await image.decode();
    const stage = frame.closest(".hero-stage");
    const box = frame.getBoundingClientRect();
    const photo = image.getBoundingClientRect();
    const next = document.querySelector("#agents .section-head").getBoundingClientRect();
    return {
      width: innerWidth,
      gutters: [box.left, innerWidth - box.right],
      inset: [
        photo.left - box.left,
        photo.top - box.top,
        box.right - photo.right,
        box.bottom - photo.bottom,
      ],
      clip: [stage, frame].map((el) => getComputedStyle(el).clipPath),
      gap: next.top - box.bottom,
    };
  });
  const label = JSON.stringify(metrics);
  assert.ok(
    metrics.gutters.every((gap) => gap >= 32),
    label,
  );
  assert.ok(
    metrics.inset.every((edge) => Math.abs(edge - 1) < 0.5),
    label,
  );
  assert.deepEqual(metrics.clip, ["none", "none"], label);
  assert.ok(metrics.gap >= 48 && metrics.gap <= 96, label);
}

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

/** Responsive alternatives with display:none have no viewport in which to arrive. */
const arrived = (page) =>
  page
    .waitForFunction(() =>
      [...document.querySelectorAll("[data-reveal]:not([data-revealed])")].every(
        (block) => block.matches(".sheet") && !block.getClientRects().length,
      ),
    )
    .catch(async () =>
      assert.deepEqual(
        await page.evaluate(() =>
          [...document.querySelectorAll("[data-reveal]:not([data-revealed])")]
            .filter((block) => !block.matches(".sheet") || block.getClientRects().length)
            .map(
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
async function picturesLoaded(page) {
  const photos = page.locator("main img");
  for (const photo of await photos.all()) {
    if (!(await photo.isVisible())) {
      assert.equal(await photo.evaluate((img) => img.closest(".phone-request") !== null), true);
      assert.equal(await photo.getAttribute("src"), "/product/remote.webp");
      continue;
    }
    await photo.scrollIntoViewIfNeeded();
    await photo.evaluate((el) => el.decode());
    assert.ok(
      await photo.evaluate(
        (img) =>
          img.complete &&
          img.naturalWidth > 0 &&
          (img.alt.length > 30 || (img.alt === "" && !!img.closest('[aria-hidden="true"]'))),
      ),
    );
  }
}
async function inspectFrame(page) {
  const frames = page.locator(".reel input");
  assert.equal(await frames.count(), 4);
  await frames.first().focus();
  await page.keyboard.press("ArrowRight");
  assert.ok(await frames.nth(1).isChecked());
  await page.locator(".reel label").last().click();
  assert.ok(await frames.last().isChecked());
  assert.ok(
    await page
      .locator(".reel label")
      .evaluateAll((labels) => labels.every((label) => label.getBoundingClientRect().height >= 44)),
  );
}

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
      const handoff = page.locator(".handoff-window img");
      assert.ok(await handoff.isVisible());
      assert.match(await handoff.getAttribute("alt"), /Codex.*Preview.*undo/);
      assert.equal(await page.locator("#factory .shot").count(), 3);
      // The site is always dark: pinned on the root, with no switch and nothing read from
      // storage (the stored value above asks for light and changes nothing).
      assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
      assert.equal(await page.getByLabel("Appearance").count(), 0);
      assert.equal(await pageColour(page), PAGE);
      await page.waitForFunction(() => document.documentElement.hasAttribute("data-ready"));
      await roster(page, "claude-code");
      // The bar stays at the top as the page scrolls, opaque.
      const main = page.getByRole("navigation", { name: "Main" });
      assert.deepEqual(await main.getByRole("link").allTextContents(), [
        "Agents",
        "Factory",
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
      await page.locator(".nav-cta.btn-primary").waitFor();
      // The longest platform suffix used to overlap GitHub just above 820px.
      for (const width of [768, 821, 880, 920, 1024]) {
        await page.setViewportSize({ width, height: 1000 });
        const room = await page.locator(".nav-cta").evaluate((action) => {
          const links = document.querySelector(".nav-links").getBoundingClientRect();
          return action.getBoundingClientRect().left - links.right;
        });
        assert.ok(room >= 8, `Download has ${room}px of clearance at ${width}px`);
      }
      await page.setViewportSize({ width: 1440, height: 1000 });
      await travel(page);

      await page.evaluate(() => window.scrollTo(0, 0));
      await settled(page);
      await page.screenshot({ path: join(artifacts, `${name}-home-dark.png`), fullPage: true });
      await page.reload();
      // One statement opens the page, its words in the markup.
      await page.getByRole("heading", { level: 1, name: "Many agents. One window." }).waitFor();
      await page.evaluate(() => window.scrollTo(0, 0));
      await settled(page);
      await page.locator(".site-nav[data-body-action]").waitFor();
      assert.equal(await page.locator(".nav-cta.btn-quiet").isVisible(), false);
      assert.equal(await page.locator(".hero-actions a:visible").count(), 1);
      assert.equal(
        await page.locator(".hero-actions .btn-primary").getAttribute("href"),
        "/download",
      );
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
      // Every chapter uses real pictures, with a description or a decorative copy.
      assert.equal(await page.locator("main img").count(), 14);
      const annotation = page.locator('.chapter img[src="/product/browser.webp"]');
      assert.match(await annotation.getAttribute("alt"), /Annotate.*Skyhop.*Play now.*hover/);
      assert.match(
        await page.locator('.chapter[data-id="browser"] .caption').textContent(),
        /Click Annotate/,
      );
      await annotation.scrollIntoViewIfNeeded();
      await annotation.evaluate((picture) => picture.decode());
      assert.ok(await annotation.evaluate((picture) => picture.naturalWidth >= picture.width * 2));
      assert.equal(await page.locator("canvas").count(), 0);
      assert.equal(await page.getByRole("button", { name: /pause|play/i }).count(), 0);
      assert.equal(await page.locator('.handoff-window[aria-hidden="true"]').count(), 0);
      assert.match(await handoff.evaluate((img) => img.currentSrc), /\/handoff\.webp$/);
      await inspectFrame(page);
      const agent = (id) => page.locator(`.choice input[value="${id}"]`);
      await agent("claude-code").focus();
      await page.keyboard.press("ArrowRight");
      await roster(page, "codex");
      await agent("generic").click();
      await agent("hermes").hover();
      await roster(page, "generic");
      await agent("claude-code").click();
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
      await workspace(page);
      await picturesLoaded(page);
      await settled(page);
      await audit(page, "expanded workspace", ".features");
      // Under reduced motion both diagrams and every take rest whole.
      const still = await page.evaluate(() => ({
        details: document.querySelectorAll(
          ".project-drawings :is(.ledger,.fork) .boil-take:first-of-type",
        ).length,
        hidden: [...document.querySelectorAll("[data-reveal], .word-in, .boil-take, .boil .dot")]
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
      assert.equal(still.details, 2);
      assert.deepEqual(still.hidden, [], "nothing waits unseen");
      assert.equal(still.undrawn, 0, "every drawing is drawn whole");
      assert.equal(await page.locator(".transfer article:visible").count(), 2);
      // The wing, diagrams and desktop rest on the page.
      assert.equal(await page.locator(".plate, .plate-flood").count(), 0);
      assert.equal(await page.locator(".hero-perch .boil-wing").isVisible(), true);
      assert.equal(
        await page.locator(".hero").evaluate((hero) => hero.style.getPropertyValue("--opening")),
        "",
      );
      assert.equal(await page.locator(".thread-sketch:visible").count(), 2);
      assert.equal(await page.locator(".replay").isVisible(), false);
      assert.equal(await page.locator(".chapter .notation path").count(), 4);
      assert.equal(await page.locator(".scene-art .scene-drawing:visible").count(), 2);
      assert.equal(await page.locator(".trust-art:visible").count(), 3);
      assert.equal(await page.locator(".faq-sketch").isVisible(), true);
      assert.equal(await page.locator(".close .boil-wing").isVisible(), true);
      // Both the line drawings and the main wing use the original Ghost paths.
      for (const selector of ["#wing-line", ".hero .sculpture .boil-take", ".close .boil-take"]) {
        const paths = page.locator(selector).first().locator(".wing-outline, .wing-eye");
        assert.equal(
          await paths.evaluateAll((parts) => parts.map((part) => part.getAttribute("d")).join("")),
          LOGO_PATH,
        );
      }
      const players = page.locator('use[href="#skyhop-player"]');
      assert.ok((await players.count()) > 0);
      assert.ok(await players.evaluateAll((uses) => uses.every((use) => use.closest("#games"))));
      const flock = await page
        .locator(".close .boil-take:first-of-type .dot")
        .evaluateAll((all) => all.map((spot) => getComputedStyle(spot).fill));
      assert.equal(flock.length, 9, "the nine agents fly after the wing");
      assert.equal(new Set(flock).size, 9, "each in its own colour");
      await page.locator(".handoff-window").scrollIntoViewIfNeeded();
      await checkOpening(page);
      await page
        .locator(".handoff-window")
        .screenshot({ path: join(artifacts, `${name}-handoff.png`) });
      await page.evaluate(() => document.activeElement?.blur());
      await page.setViewportSize({ width: 390, height: 844 });
      await page.locator(".handoff-window").scrollIntoViewIfNeeded();
      await page.waitForFunction(() =>
        document.querySelector(".handoff-window img").currentSrc.endsWith("handoff-detail.webp"),
      );
      await page
        .locator(".handoff-window")
        .screenshot({ path: join(artifacts, `${name}-handoff-mobile.png`) });
      await page.screenshot({ path: join(artifacts, `${name}-mobile.png`), fullPage: true });
      assert.ok(await sideways(page));
      await settled(page);
      // A measure in ch used to change by a line when Geist arrived on a slow phone.
      const stable = await page.locator(".hero-lead").evaluate((lead) => {
        const frame = document.querySelector(".handoff-window");
        const top = () => frame.getBoundingClientRect().top + window.scrollY;
        const loaded = top();
        lead.style.fontFamily = "system-ui";
        const fallback = top();
        lead.style.removeProperty("font-family");
        return Math.abs(loaded - fallback) < 1;
      });
      assert.ok(stable, "the display stays in place when the lead changes font at 390px");
      await roster(page, "claude-code");
      await agent("cursor").click();
      await roster(page, "cursor");
      for (const part of await page.locator(".chapter").all()) {
        const text = await part.locator(".caption").boundingBox();
        const box = await part.locator(".stack").boundingBox();
        assert.ok(text.y >= box.y + box.height - 1 && box.x >= 0 && box.x + box.width <= 390);
      }
      await chooseSecond(page, ".faq-item");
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
        const features = document.querySelector("#features");
        window.scrollTo(0, features.getBoundingClientRect().top + window.scrollY + 400);
      });
      await page.locator(".nav-menu-button").click();
      await page.getByRole("navigation", { name: "Menu" }).waitFor();
      // The menu holds the site's places, the public repository and nothing else: there is no
      // account to sign in to on the site.
      assert.deepEqual(
        await page.getByRole("navigation", { name: "Menu" }).getByRole("link").allTextContents(),
        ["Agents", "Factory", "Features", "FAQ", "Changelog", "GitHub"],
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
      await roster(page);
      await settled(page);
      await audit(page, "the home page at 320px");
      // Word arrivals must still allow a long word to wrap at twice the text size.
      for (const title of await page.locator(".hero-title, .close-title, #agents-title").all()) {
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
      await page.getByRole("heading", { name: "Changelog.", level: 1, exact: true }).waitFor();
      const changes = await page.locator(".change").count();
      assert.ok(changes > 100, "the changelog lists its changes");
      assert.equal(await page.locator(".change a.change-pull").count(), changes);
      assert.match(await page.locator(".release-month h2").first().textContent(), /20\d\d/);
      assert.ok(await sideways(page), "the changelog scrolls sideways at 320px");
      await settled(page);
      await audit(page, "the changelog page");
      // A different fragment was visited on home. It must not restore that scroll position
      // over this jump. Choose by keyboard, then return and jump again.
      await page.locator(".month-menu summary").click();
      const monthLink = page.locator(".month-menu a").nth(1);
      // The URL changes first. Wait for the router to finish positioning its destination.
      const belowBar = () =>
        page.waitForFunction(
          () => {
            const top = document
              .getElementById(location.hash.slice(1))
              ?.getBoundingClientRect().top;
            return top >= 56 && top < 260;
          },
          null,
          { timeout: 3000 },
        );
      await monthLink.press("Enter");
      await page.waitForURL(/#month-\d{4}-\d{2}$/);
      await belowBar();
      const month = page.locator(".release-month h2").nth(1);
      assert.ok(
        await month.evaluate((heading) => document.activeElement === heading),
        "month focus",
      );
      await page.locator(".month-return").nth(1).click();
      await page.waitForURL(/#months$/);
      await belowBar();
      await monthLink.click();
      await page.waitForURL(/#month-\d{4}-\d{2}$/);
      await belowBar();
      // The Ghost Plus pages, which the Worker serves only where accounts are on: the two plans,
      // and where Stripe's Checkout comes back to. Both hold at the narrowest width.
      await page.goto(`${base}/plus`);
      await page.getByRole("heading", { name: "Ghost Plus.", exact: true }).waitFor();
      assert.equal(await page.locator(".plans thead th").count(), 2);
      assert.equal(await page.locator(".plans tbody tr:last-child td").count(), 2);
      assert.ok(await sideways(page), "the Ghost Plus page scrolls sideways at 320px");
      await settled(page);
      await audit(page, "the Ghost Plus page");
      await page.setViewportSize({ width: 768, height: 900 });
      const prices = await page
        .locator(".plans tbody tr:last-child td")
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
        assert.ok((await page.locator(".installer .btn-primary").count()) <= 1);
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
      // sharpen in, the paper feeds and the wing draws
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
      // The opening's words rise as the page loads and have landed a second later, which a slow
      // machine can be too late to see. So the page itself notes each one as it starts.
      await motion.addInitScript(() => {
        window.boils = [];
        window.wordsFlipped = [];
        document.addEventListener(
          "animationstart",
          (event) => {
            if (
              event.animationName === "boil" &&
              event.target.matches(".get .boil-wing .boil-take")
            )
              window.boils.push(event.animationName);
            if (event.target instanceof Element && event.target.matches(".hero-title .word-in"))
              window.wordsFlipped.push(event.animationName);
          },
          true,
        );
        // Observe the studio's own context. Creating a second one can evict the
        // first, and WebKit can return an object with no usable drawing buffer.
        const getContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (...args) {
          const context = getContext.apply(this, args);
          if (args[0] === "webgl2")
            window.studioContext = !context
              ? "missing"
              : context.isContextLost()
                ? "lost"
                : "ready";
          return context;
        };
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
      await motion.waitForFunction(() => window.studioContext);
      const contextState = await motion.evaluate(() => window.studioContext);
      const webgl = contextState === "ready";
      if (webgl) {
        await motion.locator('[data-model="opening"][data-painted]').waitFor({ state: "attached" });
        assert.equal(await motion.locator('canvas.studio[aria-hidden="true"]').count(), 1);
      } else {
        assert.equal(await motion.locator("[data-painted],canvas.studio").count(), 0);
        assert.equal(await motion.locator(".sculpture .boil-wing").isVisible(), true);
        assert.equal(await motion.locator(".replay").isVisible(), false);
        // WebKit reports the loss at creation as a console error. Allow only that one.
        const loss = motionFailures.indexOf("WebGL: context lost.");
        if (name === "webkit" && contextState === "lost" && loss !== -1)
          motionFailures.splice(loss, 1);
      }
      assert.equal(await pageColour(motion), PAGE);
      assert.equal(await motion.locator("html").getAttribute("data-theme"), "dark");
      // The paper unwinds locally. Reversing scroll returns to the first pose without
      // changing the visible portion of the picture.
      for (const width of [1024, 1132, 1280, 1366, 1440]) {
        await motion.setViewportSize({ width, height: 900 });
        await checkOpening(motion);
        await motion.evaluate(() => window.scrollTo({ top: 260, behavior: "instant" }));
        await motion.waitForFunction(
          () => Number(document.querySelector(".hero").style.getPropertyValue("--opening")) > 0.1,
        );
        await checkOpening(motion);
        await toTop(motion);
        await motion.waitForFunction(
          () => document.querySelector(".hero").style.getPropertyValue("--opening") === "0.0000",
        );
        await checkOpening(motion);
      }
      await bring(motion, ".factory-steps article:last-child");
      await motion.waitForFunction(
        () =>
          Number(document.querySelector(".factory-story").style.getPropertyValue("--run")) > 0.55,
      );
      await roster(motion, "claude-code");
      await motion.locator('.choice input[value="pi"]').click();
      await roster(motion, "pi");
      assert.ok((await motion.locator("canvas").count()) <= 1);
      await bring(motion, ".chapter:first-child");
      await motion.waitForFunction(
        () => document.querySelector(".chapter").style.getPropertyValue("--p") !== "",
      );
      await roster(motion, "pi");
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
        await roster(motion);
        assert.ok(await sideways(motion), `the moving home page scrolls sideways at ${width}px`);
      }
      await motion.setViewportSize({ width: 1440, height: 900 });
      await workspace(motion);
      if (webgl) {
        await bring(motion, '[data-model="game"]');
        const replay = motion.getByRole("button", { name: "Replay jump" });
        await motion.locator('[data-model="game"][data-painted]').waitFor({ state: "attached" });
        await inspectFrame(motion);
        await replay.click();
        assert.equal(await motion.locator(".reel input:checked").count(), 0);
        await bring(motion, '[data-model="devices"]');
        await motion.locator('[data-model="devices"][data-painted]').waitFor({ state: "attached" });
        assert.equal(await motion.locator("canvas.studio").count(), 1);
      }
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
      await motion.waitForFunction(() =>
        [
          ...document.querySelectorAll(
            ".trust-art .boil-take path[pathLength],.project-drawings .boil-take path[pathLength]",
          ),
        ].every((line) => Number.parseFloat(getComputedStyle(line).strokeDashoffset) === 0),
      );
      // The nine agents have come in after it, each spot in place.
      await motion.waitForFunction(() =>
        [...document.querySelectorAll(".get .boil-wing .dot")].every(
          (spot) => getComputedStyle(spot).opacity === "1",
        ),
      );
      // Each of the three takes starts and settles. A reading page never loops indefinitely.
      await motion.waitForFunction(() => window.boils.length >= 3);
      await motion.evaluate(() => {
        Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
        document.dispatchEvent(new Event("visibilitychange"));
      });
      assert.ok(await motion.evaluate(() => document.documentElement.hasAttribute("data-hidden")));
      await motion.evaluate(() => {
        delete document.hidden;
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await motion.waitForFunction(
        () =>
          !document.documentElement.hasAttribute("data-hidden") &&
          document
            .getAnimations()
            .every(
              (animation) =>
                animation.playState !== "running" ||
                !(animation instanceof CSSAnimation) ||
                (animation.animationName !== "boil" &&
                  animation.effect.getComputedTiming().iterations !== Infinity),
            ),
        null,
        { timeout: 6000 },
      );
      await roster(motion, "pi");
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
      if (webgl) {
        await motion
          .locator("canvas.studio")
          .evaluate((canvas) => canvas.dispatchEvent(new Event("webglcontextlost")));
        assert.equal(await motion.locator("[data-painted],canvas.studio").count(), 0);
        assert.equal(await motion.locator(".replay").isVisible(), false);
        assert.equal(await motion.locator(".sculpture .boil-wing").isVisible(), true);
      }
      await motion.locator(".choice").first().hover();
      await motion.emulateMedia({ reducedMotion: "reduce" });
      await motion.waitForFunction(
        () => !document.getAnimations().some((effect) => effect.playState === "running"),
        null,
        { timeout: 1500 },
      );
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
      const rested = await glideTo(gliding, ".chapters");
      await toTop(gliding);
      await bring(gliding, ".chapters");
      const chapterAt = await gliding.evaluate(() => Math.round(window.scrollY));
      assert.ok(Math.abs(chapterAt - rested) <= 2, "the glide lands on the chapters");
      await moving.close();
      const nojs = await browser.newContext({ javaScriptEnabled: false, colorScheme: "light" });
      const staticPage = await nojs.newPage();
      // Native agent selection and feature groups also work without scripts.
      await staticPage.goto(base);
      for (const width of [1440, 390]) {
        await staticPage.setViewportSize({ width, height: 900 });
        await roster(staticPage, "claude-code");
      }
      await staticPage.setViewportSize({ width: 1440, height: 900 });
      await checkOpening(staticPage);
      await staticPage.locator('.choice input[value="grok"]').click();
      await roster(staticPage, "grok");
      await workspace(staticPage);
      assert.equal(await staticPage.locator("canvas").count(), 0);
      assert.equal(
        await staticPage.evaluate(
          () =>
            [
              ...document.querySelectorAll(
                "[data-reveal], .word-in, .boil-take:first-of-type, .boil .dot",
              ),
            ].filter((element) => getComputedStyle(element).opacity !== "1").length,
        ),
        0,
        "nothing waits for a script to arrive",
      );
      assert.equal(await staticPage.locator(".transfer .thread-sketch:visible").count(), 2);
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
      await inspectFrame(staticPage);
      const sheet = await staticPage.locator(".nav-sheet").boundingBox();
      assert.ok(sheet.y + sheet.height < 0, "the open menu has scrolled away");
      for (const path of ["admin", "remote"]) {
        await staticPage.goto(`${base}/${path}`);
        await staticPage.getByText(/This page needs JavaScript/).waitFor();
        assert.equal(await staticPage.locator(".script-loading").isVisible(), false, path);
        if (path === "remote") {
          assert.equal(
            await staticPage
              .locator(".remote")
              .evaluate((el) => getComputedStyle(el).backgroundColor),
            PAGE,
            "the unpaired recovery screen stays dark under a light system",
          );
        }
      }
      await staticPage.goto(`${base}/download`);
      // Without scripts the page names every system, and every installer once one is published.
      for (const name of ["Windows", "macOS", "Linux"])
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
        `${name}: dark, responsive, motion and stillness, no-JS, agents, 404, keyboard and accessibility passed`,
      );
    } finally {
      await browser.close();
    }
  }
} finally {
  await new Promise((resolve) => server.close(resolve));
}
