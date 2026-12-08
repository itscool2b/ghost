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

/** The page is always dark: black, whatever the system asks for. */
const PAGE = "rgb(0, 0, 0)";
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
 * The agents Ghost runs (Agents.tsx): nine agents and any that speaks ACP, each pill wholly inside
 * the viewport and none overlapping the next.
 */
const agentWall = (page) =>
  page.evaluate(() => {
    const shown = [...document.querySelectorAll(".agent-chips > .agent-chip")].filter(
      (item) => item.getClientRects().length > 0,
    );
    const boxes = shown.map((item) => item.getBoundingClientRect());
    return {
      names: shown.map((item) => item.querySelector(".agent-name")?.textContent),
      inView: boxes.every(
        (box) => box.left >= 0 && box.right <= document.documentElement.clientWidth,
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
    };
  });

const assertWall = (wall, where) => {
  assert.equal(wall.names.length, 10, `${where}: every agent and any ACP agent`);
  assert.equal(new Set(wall.names).size, 10, `${where}: each once`);
  assert.ok(wall.inView, `${where}: the pills fit the page`);
  assert.ok(wall.apart, `${where}: no two pills overlap`);
};

const sideways = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

/** Scrolls the whole page through the window, so every lazy picture loads and every block arrives. */
const travel = async (page) => {
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  const step = await page.evaluate(() => window.innerHeight);
  for (let top = 0; top < height; top += step) {
    await page.evaluate((y) => window.scrollTo(0, y), top);
    await page.waitForTimeout(150);
  }
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
};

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
    // CI runs Chromium on Linux and WebKit on macOS, as the desktop checks (CHECK_ENGINES).
    if (process.env.CHECK_ENGINES && !process.env.CHECK_ENGINES.split(",").includes(name)) continue;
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
      // The agents: every one once, in view.
      assertWall(await agentWall(page), "1440px");
      assert.equal(await page.getByRole("list", { name: "Agents Ghost runs" }).count(), 1);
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
        .getByRole("heading", { level: 1, name: "Every coding agent, in one window." })
        .waitFor();
      await page.evaluate(() => window.scrollTo(0, 0));
      await settled(page);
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
      // The app is shown as itself: seven real pictures, each with its words; the drawings are
      // decoration. Nothing plays that would need a Pause button, and nothing is a canvas.
      assert.equal(await page.locator("main img").count(), 7);
      assert.equal(await page.locator("canvas").count(), 0);
      assert.equal(await page.getByRole("button", { name: /pause|play/i }).count(), 0);
      assert.equal(await page.locator('.handoff-window[aria-hidden="true"]').count(), 1);
      // The FAQ opens on its first answer and keeps one open at a time.
      assert.equal(await page.locator("details.faq-item[open]").count(), 1);
      assert.equal(await page.locator("details.faq-item").first().getAttribute("open"), "");
      await page.locator("details.faq-item summary").nth(1).click();
      await page.waitForFunction(
        () => document.querySelectorAll("details.faq-item[open]").length === 1,
      );
      assert.equal(await page.locator("details.faq-item").nth(1).getAttribute("open"), "");
      // What the app does: six parts, each its name, its words and its picture, all shown; then
      // the rest of the workspace in twelve entries.
      const parts = page.locator("article.feature");
      assert.equal(await parts.count(), 6);
      for (const part of await parts.all()) {
        assert.equal(await part.locator(".feature-text h3").isVisible(), true);
        assert.equal(await part.locator(".feature-body p").isVisible(), true);
        assert.equal(await part.locator("img").isVisible(), true);
      }
      assert.equal(await page.locator(".more-item").count(), 12);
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
      assertWall(await agentWall(page), "390px");
      // In one column a part's picture stands under its words.
      const stacked = await page.evaluate(() =>
        [...document.querySelectorAll("article.feature")].every((part) => {
          const text = part.querySelector(".feature-text").getBoundingClientRect();
          const picture = part.querySelector(".feature-picture").getBoundingClientRect();
          return text.bottom <= picture.top + 0.5;
        }),
      );
      assert.ok(stacked, "each part's picture stands under its words on a phone");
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
      await page.keyboard.press("Escape");
      await page.getByRole("navigation", { name: "Menu" }).waitFor({ state: "hidden" });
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
      assertWall(await agentWall(page), "320px");
      await settled(page);
      await audit(page, "the home page at 320px");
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
      // flip in, the handoff loop runs, the wing draws itself, and nothing errors or scrolls
      // sideways.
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
      await motion.goto(base);
      assert.ok(
        await motion.evaluate(() =>
          [...document.querySelectorAll(".word-in")].some((word) => word.getAnimations().length),
        ),
        "the opening's words flip in",
      );
      assert.equal(await pageColour(motion), PAGE);
      assert.equal(await motion.locator("html").getAttribute("data-theme"), "dark");
      // In view, the handoff moves on from its first frame by itself.
      await motion.locator(".handoff-window").scrollIntoViewIfNeeded();
      await motion.waitForFunction(
        () => !document.querySelector(".hw")?.hasAttribute("data-settled"),
        null,
        { timeout: 10000 },
      );
      await motion.evaluate(() => window.scrollTo(0, 0));
      await motion.waitForTimeout(1200);
      await motion.screenshot({ path: join(artifacts, `${name}-motion-hero.png`) });
      for (const width of [1440, 2560, 1024, 768, 390, 320]) {
        await motion.setViewportSize({ width, height: 900 });
        await motion.evaluate(() => window.scrollTo(0, 0));
        assertWall(await agentWall(motion), `${width}px with motion`);
        assert.ok(await sideways(motion), `the moving home page scrolls sideways at ${width}px`);
      }
      await motion.setViewportSize({ width: 1440, height: 900 });
      await travel(motion);
      assert.ok(await sideways(motion), "the moving home page scrolls sideways at its foot");
      // Every block has arrived by now, so the page can be audited whole; the wing has drawn
      // itself.
      await motion.waitForFunction(
        () => document.querySelectorAll("[data-reveal]:not([data-revealed])").length === 0,
      );
      await motion.locator(".line-wing").scrollIntoViewIfNeeded();
      await motion.waitForFunction(
        () =>
          Number.parseFloat(
            getComputedStyle(document.querySelector(".line-wing-outline")).strokeDashoffset,
          ) === 0,
        null,
        { timeout: 8000 },
      );
      await motion.waitForTimeout(1200);
      await audit(motion, "the home page with motion, under a light system");
      await motion.screenshot({ path: join(artifacts, `${name}-motion-end.png`) });
      await motion.setViewportSize({ width: 390, height: 844 });
      await motion.evaluate(() => window.scrollTo(0, 0));
      await motion.waitForTimeout(600);
      await motion.screenshot({ path: join(artifacts, `${name}-motion-mobile.png`) });
      assert.ok(await sideways(motion), "the moving home page scrolls sideways at 390px");
      assert.deepEqual(motionFailures, []);
      await moving.close();
      const nojs = await browser.newContext({ javaScriptEnabled: false, colorScheme: "light" });
      const staticPage = await nojs.newPage();
      // Without scripts the page is whole: the agents, the six parts of the app with their words
      // and pictures, the twelve entries, the wing drawn, the first answer open.
      await staticPage.goto(base);
      for (const width of [1440, 390]) {
        await staticPage.setViewportSize({ width, height: 900 });
        assertWall(await agentWall(staticPage), `${width}px without scripts`);
      }
      assert.equal(await staticPage.locator(".feature-text:visible").count(), 6);
      assert.equal(await staticPage.locator(".feature-picture img:visible").count(), 6);
      assert.equal(await staticPage.locator(".more-item:visible").count(), 12);
      assert.equal(
        await staticPage
          .locator(".line-wing-outline")
          .evaluate((path) => getComputedStyle(path).strokeDasharray),
        "none",
        "the wing is drawn whole",
      );
      assert.equal(await staticPage.locator("details.faq-item[open]").count(), 1);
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
        `${name}: always dark, desktop/mobile, motion and stillness, no-JS, 404, keyboard and accessibility passed`,
      );
    } finally {
      await browser.close();
    }
  }
} finally {
  await new Promise((resolve) => server.close(resolve));
}
