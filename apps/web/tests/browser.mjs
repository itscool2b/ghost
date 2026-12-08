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
 * The agents Ghost runs, without scripts (Agents.tsx): a list of nine agents and any that speaks
 * ACP, the pills wrapping so each is wholly inside the viewport and none overlaps the next.
 */
const agentList = (page) =>
  page.evaluate(() => {
    const shown = [...document.querySelectorAll("ul.rail > .rail-pill")].filter(
      (item) => item.getClientRects().length > 0,
    );
    const boxes = shown.map((item) => item.getBoundingClientRect());
    return {
      names: shown.map((item) => item.querySelector(".rail-name")?.textContent),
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

const assertList = (list, where) => {
  assert.equal(list.names.length, 10, `${where}: every agent and any ACP agent`);
  assert.equal(new Set(list.names).size, 10, `${where}: each once`);
  assert.ok(list.inView, `${where}: the pills fit the page`);
  assert.ok(list.apart, `${where}: no two pills overlap`);
};

/**
 * The same agents once scripts are in: one row of tabs that scrolls by itself, never the page. Each
 * agent is a tab, once; exactly one is chosen, and it stands wholly inside the row and the window.
 */
const agentRail = (page) =>
  page.evaluate(() => {
    const rail = document.querySelector('.rail[role="tablist"]');
    const tabs = rail ? [...rail.querySelectorAll(':scope > [role="tab"]')] : [];
    const chosen = tabs.filter((tab) => tab.getAttribute("aria-selected") === "true");
    const box = chosen[0]?.getBoundingClientRect();
    const row = rail?.getBoundingClientRect();
    return {
      label: rail?.getAttribute("aria-label"),
      names: tabs.map((tab) => tab.querySelector(".rail-name")?.textContent),
      chosen: chosen.length,
      inView:
        !!box &&
        box.left >= row.left - 0.5 &&
        box.right <= row.right + 0.5 &&
        box.left >= -0.5 &&
        box.right <= document.documentElement.clientWidth + 0.5,
    };
  });

const assertRail = (rail, where) => {
  assert.equal(rail.label, "Agents Ghost runs", `${where}: the tabs are named`);
  assert.equal(rail.names.length, 10, `${where}: every agent and any ACP agent`);
  assert.equal(new Set(rail.names).size, 10, `${where}: each once`);
  assert.equal(rail.chosen, 1, `${where}: one agent is on the stage`);
  assert.ok(rail.inView, `${where}: the chosen pill is in view`);
};

/**
 * Waits until the chosen pill stands in the middle of the row, to the pixel. Any pill past the first
 * can; the first may stop a pixel or two short, as the row's padding gives it only so much room.
 */
const railCentred = (page) =>
  page.waitForFunction(
    () => {
      const rail = document.querySelector('.rail[role="tablist"]');
      const tab = rail?.querySelector('[aria-selected="true"]');
      if (!tab) return false;
      const box = tab.getBoundingClientRect();
      const row = rail.getBoundingClientRect();
      return Math.abs(box.left + box.width / 2 - (row.left + rail.clientWidth / 2)) <= 1;
    },
    null,
    { timeout: 5000 },
  );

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
      // The agents, once the page has come to life: a row of tabs, every agent once, the first on
      // the stage in its own theme.
      await page.waitForFunction(() => document.documentElement.hasAttribute("data-ready"));
      assertRail(await agentRail(page), "1440px");
      assert.equal(await page.getByRole("tablist", { name: "Agents Ghost runs" }).count(), 1);
      assert.equal(await page.locator(".stage").getAttribute("data-stage"), "claude-code");
      assert.equal(
        await page.getByRole("tabpanel").getAttribute("aria-labelledby"),
        "agent-tab-claude-code",
      );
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
      // The app is shown as itself: six real pictures, each with its words; the drawings are
      // decoration. Nothing plays that would need a Pause button, and nothing is a canvas.
      assert.equal(await page.locator("main img").count(), 6);
      assert.equal(await page.locator("canvas").count(), 0);
      assert.equal(await page.getByRole("button", { name: /pause|play/i }).count(), 0);
      assert.equal(await page.locator('.handoff-window[aria-hidden="true"]').count(), 1);
      // The rail is a row of tabs: the arrows move along it, wrapping at the ends, Home and End go
      // to them, and the stage follows in the chosen agent's theme, the chosen pill in the middle.
      const tab = (id) => page.locator(`#agent-tab-${id}`);
      const onStage = async (id, where) => {
        await page.waitForFunction(
          (id) => document.querySelector(".stage")?.getAttribute("data-stage") === id,
          id,
        );
        assert.equal(await tab(id).getAttribute("aria-selected"), "true", where);
        assert.equal(await tab(id).getAttribute("tabindex"), "0", `${where}: one tab stop`);
        assert.equal(
          await page.evaluate(() => document.activeElement?.id),
          `agent-tab-${id}`,
          `${where}: focus follows`,
        );
        assert.equal(await page.locator(".stage").getAttribute("data-stage"), id, where);
        assert.equal(
          await page.getByRole("tabpanel").getAttribute("aria-labelledby"),
          `agent-tab-${id}`,
          where,
        );
      };
      await tab("claude-code").focus();
      await page.keyboard.press("ArrowRight");
      await onStage("codex", "ArrowRight");
      await railCentred(page);
      await page.keyboard.press("End");
      await onStage("generic", "End");
      await railCentred(page);
      await page.keyboard.press("ArrowRight");
      await onStage("claude-code", "ArrowRight past the end");
      await page.keyboard.press("ArrowLeft");
      await onStage("generic", "ArrowLeft past the start");
      await page.keyboard.press("Home");
      await onStage("claude-code", "Home");
      assertRail(await agentRail(page), "after the keys");
      assert.equal(
        await page.locator('.rail [role="tab"][tabindex="0"]').count(),
        1,
        "one tab stop in the row",
      );
      await page.evaluate(() => document.activeElement?.blur());
      // The FAQ opens on its first answer and keeps one open at a time.
      assert.equal(await page.locator("details.faq-item[open]").count(), 1);
      assert.equal(await page.locator("details.faq-item").first().getAttribute("open"), "");
      await page.locator("details.faq-item summary").nth(1).click();
      await page.waitForFunction(
        () => document.querySelectorAll("details.faq-item[open]").length === 1,
      );
      assert.equal(await page.locator("details.faq-item").nth(1).getAttribute("open"), "");
      // What the app does: eight cards, each its name, its words and its frame, all shown, five of
      // the frames real pictures; then the rest of the workspace in eight entries.
      const cards = page.locator("article.card");
      assert.equal(await cards.count(), 8);
      for (const card of await cards.all()) {
        assert.equal(await card.locator(":scope > h3").isVisible(), true);
        assert.equal(await card.locator(":scope > p").isVisible(), true);
        assert.equal(await card.locator(".vignette").isVisible(), true);
      }
      assert.equal(await page.locator("article.card .vignette img").count(), 5);
      assert.equal(await page.locator(".more-item").count(), 8);
      // Where motion is not welcome every drawing rests whole: the terminal has printed its run,
      // the note has its new line and who added it, each story's chat has played out, and nothing
      // waits unseen for an arrival.
      const still = await page.evaluate(() => ({
        terminal: document.querySelector(".term")?.textContent ?? "",
        added: document.querySelector(".memo-new")?.textContent,
        by: document.querySelector(".memo-by")?.hasAttribute("data-shown"),
        hidden: [...document.querySelectorAll("[data-reveal], .word-in, .story-beat, .tree")]
          .filter((element) => getComputedStyle(element).opacity !== "1")
          .map((element) => element.className.baseVal ?? element.className),
      }));
      assert.match(still.terminal, /Tests {2}29 passed \(29\)/, "the test run has printed");
      assert.match(still.terminal, /Local: http:\/\/localhost:5173\//, "the dev server is up");
      assert.equal(still.added, "Frames over 16.7 ms turn the overlay red.");
      assert.ok(still.by, "the note names who added its line");
      assert.deepEqual(still.hidden, [], "nothing waits unseen");
      for (const line of [
        "Built as planned. Focus stays on the open chat.",
        "Picked up where the last turn stopped. Both sidebar tests pass.",
      ])
        assert.equal(await page.locator(".story-chat").getByText(line).isVisible(), true, line);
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
      assertRail(await agentRail(page), "390px");
      // On a phone the cards stand one under another, each frame under its words.
      const stacked = await page.evaluate(() => {
        const cards = [...document.querySelectorAll("article.card")];
        const boxes = cards.map((card) => card.getBoundingClientRect());
        return {
          column: boxes.every((box, i) => i === 0 || box.top >= boxes[i - 1].bottom - 0.5),
          under: cards.every((card) => {
            const text = card.querySelector(":scope > p").getBoundingClientRect();
            const frame = card.querySelector(".vignette").getBoundingClientRect();
            return text.bottom <= frame.top + 0.5;
          }),
        };
      });
      assert.ok(stacked.column, "the cards stand one under another on a phone");
      assert.ok(stacked.under, "each card's frame stands under its words on a phone");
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
      assertRail(await agentRail(page), "320px");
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
      // sharpen in, the handoff loop runs, the agents' row moves on by itself, the wing draws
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
      // In view, the agents' row moves on from the first by itself, and the stage follows.
      await motion.locator(".stage").scrollIntoViewIfNeeded();
      await motion.waitForFunction(
        () => document.querySelector(".stage")?.getAttribute("data-stage") !== "claude-code",
        null,
        { timeout: 10000 },
      );
      assertRail(await agentRail(motion), "the row moving on");
      await motion.evaluate(() => window.scrollTo(0, 0));
      await motion.waitForTimeout(1200);
      await motion.screenshot({ path: join(artifacts, `${name}-motion-hero.png`) });
      for (const width of [1440, 2560, 1024, 768, 390, 320]) {
        await motion.setViewportSize({ width, height: 900 });
        await motion.evaluate(() => window.scrollTo(0, 0));
        // The row may be gliding to its next pill as the window changes; the chosen one settles
        // in view.
        await motion
          .waitForFunction(
            () => {
              const rail = document.querySelector('.rail[role="tablist"]');
              const box = rail?.querySelector('[aria-selected="true"]')?.getBoundingClientRect();
              const row = rail?.getBoundingClientRect();
              return !!box && box.left >= row.left - 0.5 && box.right <= row.right + 0.5;
            },
            null,
            { timeout: 5000 },
          )
          .catch(() => {});
        assertRail(await agentRail(motion), `${width}px with motion`);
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
      // Without scripts the page is whole: the agents as a list over the first one's stage, the
      // eight cards with their words, pictures and drawings, the eight entries, the stories played
      // out, the wing drawn in one tracing, the first answer open.
      await staticPage.goto(base);
      for (const width of [1440, 390]) {
        await staticPage.setViewportSize({ width, height: 900 });
        assertList(await agentList(staticPage), `${width}px without scripts`);
      }
      assert.equal(
        await staticPage.getByRole("list", { name: "Agents Ghost runs" }).count(),
        1,
        "the agents are a list without scripts",
      );
      assert.equal(await staticPage.getByRole("tab").count(), 0);
      assert.equal(await staticPage.locator(".stage").getAttribute("data-stage"), "claude-code");
      assert.equal(await staticPage.locator("article.card h3:visible").count(), 8);
      assert.equal(await staticPage.locator("article.card .vignette img:visible").count(), 5);
      assert.equal(await staticPage.locator(".more-item:visible").count(), 8);
      assert.equal(
        await staticPage.evaluate(
          () =>
            [...document.querySelectorAll("[data-reveal], .word-in, .story-beat, .tree")].filter(
              (element) => getComputedStyle(element).opacity !== "1",
            ).length,
        ),
        0,
        "nothing waits for a script to arrive",
      );
      assert.match(
        await staticPage.locator(".term").textContent(),
        /Tests {2}29 passed \(29\)/,
        "the terminal has printed its run",
      );
      assert.deepEqual(
        await staticPage
          .locator(".line-wing-outline")
          .evaluateAll((paths) =>
            paths.map((path) => [
              getComputedStyle(path).strokeDasharray,
              getComputedStyle(path.parentElement).opacity,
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
        `${name}: always dark, desktop/mobile, motion and stillness, no-JS, the agents' tabs, 404, keyboard and accessibility passed`,
      );
    } finally {
      await browser.close();
    }
  }
} finally {
  await new Promise((resolve) => server.close(resolve));
}
