/**
 * The browser beside the chat (`?preview=browser`, docs/superpowers/plans/2026-11-09-browser.md):
 * its page placed over the panel and hidden under anything that opens over it, tabs and the start
 * page, Annotate's note (its picture, marks, Send and Add to chat), the notices for downloads,
 * other programs' links and blocked pop-ups, history, and Browser use under Universal plugins
 * (`?preview=customize`), in both appearances, with axe. The native page is a frame here; the
 * native checks are recorded in the plan.
 */
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import AxeBuilder from "@axe-core/playwright";

async function axe(page, label, scope = "aside[aria-label=Browser]") {
  const result = await new AxeBuilder({ page }).include(scope).analyze();
  assert.deepEqual(
    result.violations.map(
      (violation) => `${violation.id}: ${violation.nodes.map((node) => node.target).join(" ")}`,
    ),
    [],
    `${label}: axe`,
  );
}

const frameShown = (page) =>
  page.evaluate(() => {
    const frames = [...document.querySelectorAll("iframe[data-fixture-page]")];
    return frames.some((frame) => frame.style.display === "block");
  });

async function until(fn, label, ms = 5000) {
  const deadline = Date.now() + ms;
  for (;;) {
    if (await fn()) return;
    if (Date.now() > deadline) throw new Error(`${label}: timed out`);
    await new Promise((done) => setTimeout(done, 50));
  }
}

// Exercise the script used by the native picker as well as the simulated panel.
async function checkPicker(browser) {
  const page = await browser.newPage();
  try {
    await page.setContent(
      '<form style="padding:32px"><input type="hidden" value="hidden-data"><textarea>field-data</textarea><button>Continue</button></form>',
    );
    await page.evaluate(() => {
      window.picks = [];
      window.ipc = {
        postMessage: (message) => {
          const event = JSON.parse(message);
          if (event.kind === "pick") window.picks.push(event);
        },
      };
    });
    await page.addScriptTag({
      path: fileURLToPath(new URL("../src-tauri/src/browser/page.js", import.meta.url)),
    });
    await page.evaluate(() => window.__auraBrowser.annotate(true));
    await page.locator("button").click();
    await page.locator("textarea").click();
    await page.locator("form").click({ position: { x: 10, y: 10 } });
    await page.waitForFunction(() => window.picks.length === 3);
    const picks = await page.evaluate(() => window.picks.map((pick) => pick.elements[0]));
    assert.deepEqual(
      picks.map((element) => element.tag),
      ["button", "textarea", "form"],
    );
    assert.match(picks[0].html, /Continue/);
    assert.doesNotMatch(JSON.stringify(picks), /hidden-data|field-data/);
  } finally {
    await page.close();
  }
}

async function checkAnnotateMode(browser, url) {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "no-preference",
  });
  try {
    await page.goto(`${url}/?preview=browser`);
    await until(() => frameShown(page), "The browser is ready for Annotate");
    const toggle = page.getByTestId("browser-annotate");
    const help = page.locator(".browser-pick-help");
    const viewport = page.getByTestId("browser-page");
    const before = await viewport.boundingBox();
    // Record actual transitions so a slow machine cannot miss the first frame.
    await page.evaluate(() => {
      window.transitions = [];
      document.addEventListener("transitionrun", (event) => {
        if (event.propertyName !== "transform") return;
        if (event.target.matches(".browser-pick-help")) window.transitions.push("hint");
        if (event.target.matches(".browser-annotate-icon svg")) window.transitions.push("icon");
      });
    });
    for (const active of [true, false]) {
      await page.evaluate(() => {
        window.transitions = [];
      });
      await toggle.click();
      await page.waitForFunction(() =>
        ["icon", "hint"].every((item) => window.transitions.includes(item)),
      );
      await help.evaluate((el) =>
        Promise.all(el.getAnimations().map((animation) => animation.finished)),
      );
      assert.equal(await toggle.getAttribute("aria-pressed"), String(active));
      assert.equal(await help.evaluate((el) => getComputedStyle(el).opacity), active ? "1" : "0");
      assert.deepEqual(await viewport.boundingBox(), before);
    }
    await page.evaluate(() => {
      document.documentElement.dataset.motion = "off";
    });
    await toggle.click();
    await page.getByTestId("browser-annotate-hint").waitFor();
    assert.equal(await help.evaluate((el) => el.getAnimations().length), 0);
    assert.deepEqual(await viewport.boundingBox(), before);
  } finally {
    await page.close();
  }
}

export async function checkBrowser(browser, url, out, engine) {
  await checkPicker(browser);
  await checkAnnotateMode(browser, url);
  for (const theme of ["light", "dark"]) {
    const label = `${engine} ${theme}`;
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      colorScheme: theme,
      reducedMotion: "reduce",
    });
    try {
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(`${url}/?preview=browser&theme=${theme}`);
      const panel = page.getByTestId("browser-panel");
      await panel.waitFor();
      await until(() => frameShown(page), `${label}: the page shows over the panel`);
      const address = page.getByRole("combobox", { name: "Address and search" });
      assert.match(await address.inputValue(), /localhost:3104/, `${label}: the address shows`);
      await axe(page, `${label} page`);
      await page.screenshot({ path: resolve(out, `${engine}-${theme}-page.png`) });

      // Anything over the page hides it; its picture stands in until it closes.
      await page.locator(".browser-menu > summary").click();
      await until(async () => !(await frameShown(page)), `${label}: the menu hides the page`);
      assert.equal(
        await panel.locator(".browser-picture img").count(),
        1,
        `${label}: the picture stands in`,
      );
      await page.keyboard.press("Escape");
      await until(() => frameShown(page), `${label}: the page shows again`);

      // A new tab opens on the start page; an address loads in it; closing it comes back.
      await page.getByRole("button", { name: "New tab", exact: true }).click();
      await page.getByTestId("browser-start").waitFor();
      await axe(page, `${label} start page`);
      await address.fill("example.com");
      await address.press("Enter");
      await until(
        async () => (await panel.locator(".browser-tab").count()) === 2 && (await frameShown(page)),
        `${label}: the typed address loads`,
      );
      await panel.locator(".browser-tab[data-active] .browser-tab-close").click();
      await until(
        async () => (await panel.locator(".browser-tab").count()) === 1,
        `${label}: the tab closes`,
      );

      // Entering Annotate must not move the page under the pointer, even for a frame.
      const viewport = page.getByTestId("browser-page");
      const bounds = await viewport.boundingBox();
      const annotate = page.getByTestId("browser-annotate");
      await annotate.click();
      const help = page.getByTestId("browser-annotate-hint");
      await help.waitFor();
      assert.equal(await annotate.getAttribute("aria-pressed"), "true");
      assert.equal(await help.evaluate((el) => el.getAnimations().length), 0, "reduced motion");
      assert.deepEqual(await viewport.boundingBox(), bounds);
      // Where the element is on screen as the page shows, before the note freezes it.
      await until(() => frameShown(page), "The selected tab is visible");
      const element = await page.evaluate(() => {
        const frame = window.browserFixture.page()?.defaultView?.frameElement;
        const box = frame?.contentDocument?.querySelector(".hero .cta")?.getBoundingClientRect();
        const at = frame?.getBoundingClientRect();
        return box && at ? { x: at.x + box.x, y: at.y + box.y, width: box.width } : null;
      });
      await page.frameLocator("iframe[data-fixture-page]:visible").locator(".hero .cta").click();
      const note = page.getByTestId("browser-note");
      await note.waitFor();
      assert.equal(await panel.locator(".browser-mark").count(), 1, `${label}: one mark`);
      assert.equal(
        await panel.locator(".browser-picture-frame img").count(),
        1,
        `${label}: the picture is the page's`,
      );
      assert.ok(await page.getByTestId("browser-note-hint").isVisible(), `${label}: its hint`);
      assert.deepEqual(await viewport.boundingBox(), bounds);
      const mark = await panel.locator(".browser-mark").boundingBox();
      assert.ok(
        mark && element && Math.abs(mark.x - element.x) < 3 && Math.abs(mark.y - element.y) < 3,
        `${label}: the mark sits on the element (${JSON.stringify({ mark, element })})`,
      );
      await axe(page, `${label} note`);
      await page.screenshot({ path: resolve(out, `${engine}-${theme}-note.png`) });
      const field = note.getByRole("textbox");
      await field.fill("Make the button match the brand");
      await note.getByRole("button", { name: /^Send to / }).click();
      await note.waitFor({ state: "detached" });
      const sent = await page.evaluate(() => window.browserFixture.sent.at(-1));
      assert.equal(sent.text, "");
      assert.equal(sent.annotations[0].note, "Make the button match the brand");
      assert.match(sent.annotations[0].label, /Start free · Button/);
      assert.match(sent.annotations[0].details, /HTML: <button/);
      assert.ok(sent.annotations[0].image);
      assert.deepEqual(sent.attachments, []);
      const sentMessage = page
        .locator(".chat-user-wrap")
        .filter({ hasText: sent.annotations[0].note })
        .first();
      await sentMessage.locator(".annotation-card img").waitFor();
      assert.equal(await sentMessage.getByTestId("prompt-text").count(), 0);
      assert.equal(
        await sentMessage.locator(".annotation-note").textContent(),
        sent.annotations[0].note,
      );
      assert.doesNotMatch(await sentMessage.textContent(), /Selector:|<button/);
      assert.equal(await sentMessage.locator(".chat-image-gallery").count(), 0);
      await until(() => frameShown(page), `${label}: the page shows after sending`);

      // A note belongs to its selection. Existing prose stays separate throughout.
      const composer = page.getByTestId("composer-input");
      const ownText = "Keep the current spacing.";
      await composer.fill(ownText);
      await page.evaluate(() => window.browserFixture.pick(".card h2"));
      await note.waitFor();
      await page.evaluate(() => window.browserFixture.pick(".hero .cta", true));
      await note.getByText("2 elements").waitFor();
      await note.getByRole("button", { name: /Take Start free/ }).click();
      await note.getByRole("button", { name: "Details" }).click();
      await note.locator("pre").waitFor();
      await note.getByRole("button", { name: "Details" }).click();
      await field.fill("Larger headings");
      await note.getByRole("button", { name: "Add to chat" }).click();
      await note.waitFor({ state: "detached" });
      assert.equal(await composer.inputValue(), ownText);
      const cards = page.locator(".chat-composer .annotation-card");
      const first = cards.first();
      await first.locator("img").waitFor();
      assert.equal(await first.locator(".annotation-note").textContent(), "Larger headings");
      await axe(page, label, ".chat-composer .annotation-card");
      await first.getByRole("button", { name: /View selection/ }).click();
      const selectionDialog = page
        .getByRole("dialog")
        .filter({ has: page.locator(".annotation-description") });
      await selectionDialog.locator("img").waitFor();
      await selectionDialog.getByText("Details", { exact: true }).click();
      await selectionDialog.getByText("Selector", { exact: true }).waitFor();
      assert.match(await selectionDialog.locator("pre").textContent(), /<h2/);
      assert.equal(await selectionDialog.locator("pre h2").count(), 0);
      await page.keyboard.press("Escape");
      await first.getByRole("button", { name: /Edit note/ }).click();
      const edit = selectionDialog.getByRole("textbox");
      await edit.fill("Discard this");
      await page.keyboard.press("Escape");
      assert.equal(await first.locator(".annotation-note").textContent(), "Larger headings");
      await first.getByRole("button", { name: /Edit note/ }).click();
      const revised = "Increase the font size.\nKeep the weight.";
      await edit.fill(revised);
      await selectionDialog.getByRole("button", { name: "Save note" }).click();
      assert.equal(await first.locator(".annotation-note").textContent(), revised);
      await until(() => frameShown(page), "The page returns after editing");
      await page.evaluate(() => window.browserFixture.pick(".hero .cta"));
      await field.fill("Change the button");
      await note.getByRole("button", { name: "Add to chat" }).click();
      await note.waitFor({ state: "detached" });
      assert.equal(await cards.count(), 2);
      await cards
        .last()
        .getByRole("button", { name: /Remove selection/ })
        .click();
      assert.equal(await cards.count(), 1);
      assert.equal(await composer.inputValue(), ownText);
      await page.evaluate(() => window.browserFixture.pick(".hero .cta"));
      await field.fill("Keep this one green");
      await note.getByRole("button", { name: "Add to chat" }).click();
      await note.waitFor({ state: "detached" });
      await composer.press("Enter");
      const message = page.locator(".chat-user-wrap").filter({ hasText: ownText });
      await message.locator(".annotation-card img").nth(1).waitFor();
      assert.equal(await message.getByTestId("prompt-text").textContent(), ownText);
      assert.deepEqual(await message.locator(".annotation-note").allTextContents(), [
        revised,
        "Keep this one green",
      ]);
      assert.equal(await message.locator(".chat-image-gallery").count(), 0);
      assert.equal(await cards.count(), 0);
      const submitted = await page.evaluate(() => window.browserFixture.sent.at(-1));
      assert.equal(submitted.text, ownText);
      assert.deepEqual(
        submitted.annotations.map((a) => a.note),
        [revised, "Keep this one green"],
      );
      assert.match(submitted.annotations[0].details, /<h2/);
      assert.match(submitted.annotations[1].details, /<button/);
      assert.notEqual(submitted.annotations[0].image, submitted.annotations[1].image);
      await message
        .getByRole("button", { name: /HTML and details/ })
        .last()
        .click();
      await selectionDialog.locator("pre").waitFor();
      assert.match(await selectionDialog.locator("pre").textContent(), /<button/);
      await page.keyboard.press("Escape");
      await page.getByTestId("browser-annotate").click();
      await page.getByTestId("browser-annotate-hint").waitFor({ state: "detached" });
      assert.deepEqual(await viewport.boundingBox(), bounds);

      // Notices: a download, another program's link, a blocked pop-up that opens as a tab.
      const emit = (event) => page.evaluate((value) => window.browserFixture.emit(value), event);
      const tab = await page.evaluate(
        () => document.querySelector("iframe[data-fixture-page]")?.dataset.fixturePage,
      );
      await emit({
        type: "download",
        chat_id: "browser-chat",
        tab_id: tab,
        url: "http://localhost:3104/report.pdf",
        file: "C:/Users/me/Downloads/report.pdf",
        state: "done",
      });
      await page.getByText("Downloaded report.pdf to your Downloads folder.").waitFor();
      await emit({
        type: "outside",
        chat_id: "browser-chat",
        tab_id: tab,
        url: "mailto:team@acme.test",
      });
      await page.getByText("This page wants to open mailto", { exact: false }).waitFor();
      await emit({
        type: "blocked",
        chat_id: "browser-chat",
        tab_id: tab,
        url: "https://ads.example.com/",
      });
      const blocked = page.locator(".browser-notice");
      await blocked.getByText("This page tried to open a window", { exact: false }).waitFor();
      await axe(page, `${label} notice`);
      await blocked.getByRole("button", { name: "Open as a tab" }).click();
      await until(
        async () => (await panel.locator(".browser-tab").count()) === 2,
        `${label}: the blocked window opens as a tab`,
      );
      await panel.locator(".browser-tab[data-active] .browser-tab-close").click();

      // An agent at work shows in the panel.
      await page.evaluate(() => window.browserFixture.agent("Clicking e3", true));
      await page.getByTestId("browser-agent").waitFor();
      await page.evaluate(() => window.browserFixture.agent(null));
      await page.getByTestId("browser-agent").waitFor({ state: "detached" });

      // History, from the menu: searchable, each page removable.
      await page.locator(".browser-menu > summary").click();
      await page.locator(".browser-menu").getByRole("button", { name: "History" }).click();
      const history = page.getByTestId("browser-history");
      await history.waitFor();
      await axe(page, `${label} history`);
      const rows = () => history.locator(".browser-history-row").count();
      const before = await rows();
      assert.ok(before > 0, `${label}: history lists pages`);
      await history.locator(".browser-history-remove").first().click();
      await until(async () => (await rows()) === before - 1, `${label}: a page comes off`);
      await page.getByRole("button", { name: "Close history" }).click();
      assert.deepEqual(errors, [], `${label}: no page errors`);

      // Browser use on its own Settings page, with what agents get said outright.
      await page.goto(`${url}/?preview=customize&theme=${theme}`);
      await page
        .getByRole("navigation", { name: "Settings sections" })
        .getByRole("button", { name: "Browser", exact: true })
        .click();
      const card = page.getByTestId("plugins-universal");
      await card.waitFor();
      await card.getByRole("heading", { name: "Tools for agents", exact: true }).waitFor();
      await card.getByText("Exposed to every AI agent", { exact: false }).waitFor();
      await card.getByText("On for every agent", { exact: true }).waitFor();
      assert.equal(
        await card
          .getByRole("list", { name: "Browser tools agents get" })
          .getByRole("listitem")
          .count(),
        14,
        `${label}: every browser tool is listed`,
      );
      await axe(page, `${label} universal plugins`, "[data-testid=plugins-universal]");
      await page.screenshot({ path: resolve(out, `${engine}-${theme}-universal.png`) });
      const toggle = page.getByTestId("plugins-browser");
      assert.ok(await toggle.isChecked(), `${label}: Browser use is on`);
      await toggle.click();
      await card.getByText("Off for every agent:", { exact: false }).waitFor();
      assert.equal(await card.getByText("Browsing history").count(), 0, `${label}: settings go`);
      assert.equal(
        await card.getByRole("list", { name: "Browser tools agents get" }).count(),
        0,
        `${label}: tools go`,
      );
      await toggle.click();
      await card.getByText("Browsing history").waitFor();
      await card.getByRole("button", { name: "Open browsing history" }).click();
      await page.getByTestId("browser-history").waitFor();
      await page.keyboard.press("Escape");
      await card.getByRole("button", { name: "Clear browsing data" }).click();
      const dialog = page.getByRole("dialog", { name: "Clear browsing data" });
      await dialog.getByRole("button", { name: "Clear data" }).click();
      await card.getByText("Cleared.", { exact: false }).waitFor();
      assert.deepEqual(errors, [], `${label}: no page errors in Settings`);
    } finally {
      await context.close();
    }
  }
  const plain = await browser.newPage({
    viewport: { width: 960, height: 640 },
    reducedMotion: "reduce",
  });
  try {
    await plain.goto(`${url}/?preview=browser&textOnly`);
    const annotate = plain.getByTestId("browser-annotate");
    await annotate.waitFor();
    const label = annotate.locator(".browser-annotate-label");
    assert.equal(await label.textContent(), "Annotate");
    assert.ok((await label.boundingBox()).width > 1);
    await annotate.click();
    await until(() => frameShown(plain), "The page is ready to pick");
    await plain.evaluate(() => window.browserFixture.pick(".hero .cta"));
    const note = plain.getByTestId("browser-note");
    await note.getByText(/cannot see images/).waitFor();
    await note.getByRole("button", { name: "Add to chat" }).click();
    const card = plain.locator(".chat-composer .annotation-card");
    await card.waitFor();
    await plain.getByTestId("browser-panel").waitFor({ state: "detached" });
    assert.equal(await card.locator("img").count(), 0);
    await card.getByRole("button", { name: /Add note/ }).click();
    const editor = plain.getByRole("textbox", { name: "Annotation note" });
    await editor.fill("Change the button text");
    await editor.press("Control+Enter");
    await editor.waitFor({ state: "detached" });
    assert.equal(await card.locator(".annotation-note").textContent(), "Change the button text");
    const input = plain.getByTestId("composer-input");
    assert.equal(await input.inputValue(), "");
    await input.fill("Try a shorter label");
    await input.press("Enter");
    await plain.locator(".chat-user-wrap .annotation-card").waitFor();
    const sent = await plain.evaluate(() => window.browserFixture.sent.at(-1));
    assert.equal(sent.text, "Try a shorter label");
    assert.equal(sent.annotations[0].image, null);
    assert.equal(sent.annotations[0].note, "Change the button text");
    assert.doesNotMatch(sent.annotations[0].details, /attached image/);
  } finally {
    await plain.close();
  }
  await checkBrowserMedia(browser, url, out, engine);
}

/**
 * Linux without GStreamer's plugins (`?media=off`): the panel says once, calmly, why pages play no
 * sound or video, and not again on this device. A page that stopped working twice says it reloads
 * without them.
 */
export async function checkBrowserMedia(browser, url, out, engine) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`${url}/?preview=browser&media=off`);
    const notice = page.getByTestId("browser-media-notice");
    await notice.waitFor();
    assert.match(
      await notice.textContent(),
      /^Audio and video are off here: GStreamer's base and good plugins are missing\. Install gst-plugins-base and gst-plugins-good, then restart Ghost\.$/,
      `${engine}: the notice names the packages`,
    );
    assert.equal(await notice.getAttribute("role"), "status", `${engine}: calm, not an alert`);
    await axe(page, `${engine} media notice`);
    await page.screenshot({ path: resolve(out, `${engine}-media-notice.png`) });
    await notice.getByRole("button", { name: "Dismiss" }).click();
    await notice.waitFor({ state: "detached" });
    await page.reload();
    await page.getByTestId("browser-panel").waitFor();
    await until(() => frameShown(page), `${engine}: the page shows again`);
    assert.equal(await notice.count(), 0, `${engine}: said once on this device`);

    // A page whose process ended: Reload, and when it ended twice, that media goes off.
    const crash = async (media) => {
      const chat = await page.evaluate(() => {
        const frame = document.querySelector("iframe[data-fixture-page]");
        return frame?.dataset.fixturePage ?? null;
      });
      await page.evaluate(
        ({ tabId, media }) =>
          window.browserFixture.emit({
            type: "chat",
            browser: {
              chat_id: "browser-chat",
              active: tabId,
              tabs: [
                {
                  id: tabId,
                  url: "http://localhost:3104/",
                  title: "Acme dev",
                  loading: false,
                  can_go_back: false,
                  can_go_forward: false,
                  crashed: true,
                  error: null,
                  zoom: 1,
                  asleep: true,
                  annotating: false,
                  media,
                },
              ],
            },
          }),
        { tabId: chat, media },
      );
      const card = page.getByRole("alert").filter({ hasText: "This page stopped working" });
      await card.waitFor();
      return card;
    };
    const twice = await crash(false);
    // This system has no media at all: the panel's own line said why, the card adds nothing.
    assert.equal(await twice.getByText("It stopped twice", { exact: false }).count(), 0);
    assert.deepEqual(errors, [], `${engine}: no page errors with media off`);
  } finally {
    await context.close();
  }

  const playing = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const page = await playing.newPage();
    await page.goto(`${url}/?preview=browser`);
    await page.getByTestId("browser-panel").waitFor();
    await until(() => frameShown(page), `${engine}: the page shows`);
    assert.equal(await page.getByTestId("browser-media-notice").count(), 0, `${engine}: no notice`);
    const tabId = await page.evaluate(
      () => document.querySelector("iframe[data-fixture-page]")?.dataset.fixturePage,
    );
    for (const media of [true, false]) {
      await page.evaluate(
        ({ tabId, media }) =>
          window.browserFixture.emit({
            type: "chat",
            browser: {
              chat_id: "browser-chat",
              active: tabId,
              tabs: [
                {
                  id: tabId,
                  url: "http://localhost:3104/",
                  title: "Acme dev",
                  loading: false,
                  can_go_back: false,
                  can_go_forward: false,
                  crashed: true,
                  error: null,
                  zoom: 1,
                  asleep: true,
                  annotating: false,
                  media,
                },
              ],
            },
          }),
        { tabId, media },
      );
      const card = page.getByRole("alert").filter({ hasText: "This page stopped working" });
      await card.waitFor();
      const second = card.getByText(
        "It stopped twice in a short time, so it reloads with audio and video off.",
      );
      if (media) assert.equal(await second.count(), 0, `${engine}: one end says nothing more`);
      else await second.waitFor();
      await card.getByRole("button", { name: "Reload" }).waitFor();
    }
    await axe(page, `${engine} crashed page`);
    await page.screenshot({ path: resolve(out, `${engine}-crashed-twice.png`) });
  } finally {
    await playing.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { chromium, webkit } = await import("playwright");
  const out = fileURLToPath(new URL("../../../target/browser-panel/", import.meta.url));
  await mkdir(out, { recursive: true });
  for (const [engine, browserType] of Object.entries({ chromium, webkit })) {
    const browser = await browserType.launch();
    try {
      await checkBrowser(browser, process.env.CHECK_URL ?? "http://localhost:1476", out, engine);
      console.log(
        `${engine}: the browser panel, its notices, Annotate's note, history and Universal plugins passed in both appearances`,
      );
    } finally {
      await browser.close();
    }
  }
}
