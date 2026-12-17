/**
 * A project in the sidebar, on its page, in a chat's header and in its message box, on synthetic
 * fixtures (nothing is stored and no agent runs):
 *
 * - The sidebar heading (`?preview=factory`): the folder folds and unfolds, the name opens the
 *   project's page and folds with Left and Right, "+" starts a chat in it, and the arrow (also on a
 *   right-click) opens each part of the page, Software Factory while the experiment is on, and
 *   removal; the archived view offers only the page and its settings.
 * - The page (`?preview=project`): its colour, its tabs, a variable added, its value replaced and
 *   deleted, a .env pasted, the settings saved and discarded, nothing typed lost unasked, Software
 *   Factory on the Overview, a project with no secure storage, one filled button at a time.
 * - A chat (`?preview=header-labels`): its project's name opens the page; "Project variables" in
 *   its menu opens the Variables tab.
 * - The message box (`?preview=composer-variables`): "+" adds a variable or secret; a key pasted
 *   into it is offered a place among the project's secrets, and saving it puts the variable's name
 *   where the key was. Fake keys are put together here, never written whole (GitGuardian).
 *
 * Both appearances, Chromium and WebKit, axe on every view.
 *
 * Usage: node scripts/check-project.mjs [--engines chromium,webkit]
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import AxeBuilder from "@axe-core/playwright";
import { chromium, webkit } from "playwright";

const { values } = parseArgs({
  options: { engines: { type: "string", default: "chromium,webkit" } },
});

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const origin = "http://127.0.0.1:1490";
const out = resolve(app, "../../target/project-browser");
const server = spawn(
  process.execPath,
  [
    resolve(dirname(require.resolve("vite/package.json")), "bin/vite.js"),
    "--host",
    "127.0.0.1",
    "--port",
    "1490",
    "--strictPort",
  ],
  { cwd: app, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
);
let output = "";
for (const stream of [server.stdout, server.stderr])
  stream.on("data", (part) => {
    output = (output + part).slice(-8192);
  });

const settled = (page) =>
  page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity),
  );
// Contrast is read on what has finished drawing: a page still rolling up is part transparent.
const axe = async (page, what) => {
  await settled(page);
  assert.deepEqual(
    (
      await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()
    ).violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })),
    [],
    what,
  );
};
const words = async (locator) => (await locator.textContent()).replace(/\s+/g, " ").trim();
const dataset = (page, key) => page.evaluate((name) => document.body.dataset[name] ?? null, key);
/** The test id of what has focus, or its tag. */
const focused = (page) =>
  page.evaluate(() => {
    const active = document.activeElement;
    return active?.getAttribute("data-testid") ?? active?.tagName ?? "";
  });
/** Waits until a locator matches exactly `count` elements. */
const counts = async (locator, count, what) => {
  for (let i = 0; i < 100; i++) {
    if ((await locator.count()) === count) return;
    await new Promise((done) => setTimeout(done, 50));
  }
  assert.equal(await locator.count(), count, what);
};
/** Waits until a locator's text is exactly `text`. */
const reads = async (locator, text, what) => {
  for (let i = 0; i < 100; i++) {
    if ((await locator.count()) > 0 && (await words(locator)) === text) return;
    await new Promise((done) => setTimeout(done, 50));
  }
  assert.equal(await words(locator), text, what);
};
/** The filled buttons a person can see in the page: the Ghost standard allows one per view. */
const filled = (page) =>
  page
    .locator(".g-button-primary")
    .evaluateAll(
      (buttons) => buttons.filter((button) => button.getClientRects().length > 0).length,
    );
const menuItems = async (page) =>
  (await page.getByRole("menuitem").allTextContents()).map((text) => text.trim());

// Keys in the shapes vendors give them, put together here so no file holds one whole.
const anthropicKey = ["sk", "ant", "api03", "Q".repeat(44) + "w".repeat(44)].join("-");
const githubToken = ["ghp", "R".repeat(36)].join("_");

/** Pastes text into the focused field as a person would: the paste event, then the text. */
const paste = async (page, field, before, pasted) => {
  await field.focus();
  await page.evaluate((text) => {
    const data = new DataTransfer();
    data.setData("text/plain", text);
    document.activeElement?.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, pasted);
  await field.fill(`${before}${pasted}`);
};

try {
  await mkdir(out, { recursive: true });
  let ready = false;
  for (let i = 0; i < 150; i++) {
    if (server.exitCode !== null) throw new Error(output);
    try {
      ready = (await fetch(origin)).ok;
    } catch {}
    if (ready) break;
    await new Promise((done) => setTimeout(done, 100));
  }
  assert.ok(ready, output);
  const launchers = { chromium, webkit };
  for (const engine of values.engines.split(",")) {
    const launcher = launchers[engine];
    assert.ok(launcher, `Unsupported engine: ${engine}`);
    const browser = await launcher.launch({ headless: true });
    try {
      for (const scheme of ["dark", "light"]) {
        const context = await browser.newContext({
          viewport: { width: 1280, height: 800 },
          colorScheme: scheme,
        });
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", (error) => errors.push(error.message));
        await page.route("**/*", (route) =>
          new URL(route.request().url()).hostname === "127.0.0.1"
            ? route.continue()
            : route.abort(),
        );
        const shot = (name) =>
          page.screenshot({ path: resolve(out, `${engine}-${scheme}-${name}.png`) });

        // Create from a folded section and from Search at the bottom of a long list.
        await page.goto(`${origin}/?preview=tour&sidebar&long&theme=${scheme}`);
        const sidebar = page.getByTestId("chat-list");
        const heading = sidebar.getByTestId("project-open").first();
        await heading.waitFor();
        const manage = sidebar.getByRole("button", { name: "Manage storefront" });
        assert.equal(await words(manage), "");
        assert.equal(await manage.getAttribute("title"), "Manage storefront");
        assert.ok(await manage.locator("svg").isVisible());
        const titleBox = await heading.boundingBox();
        const arrowBox = await manage.boundingBox();
        assert.ok(titleBox && arrowBox && Math.abs(titleBox.x + titleBox.width - arrowBox.x) < 1);
        assert.equal(await manage.evaluate((node) => getComputedStyle(node).opacity), "1");
        await manage.focus();
        await page.keyboard.press("ArrowDown");
        await page.getByTestId("project-menu-open").waitFor();
        assert.equal(await focused(page), "project-menu-open");
        // Ghost's browser can resize as its controls appear. Keep the selection in place.
        await page.keyboard.press("ArrowDown");
        await page.setViewportSize({ width: 1132, height: 1 });
        await page.setViewportSize({ width: 1132, height: 762 });
        await settled(page);
        await page.locator("main").dispatchEvent("scroll");
        assert.equal(await focused(page), "project-menu-variables");
        const menuBox = await page.getByRole("menu", { name: "Manage storefront" }).boundingBox();
        const group = await sidebar.locator(".chat-project-heading").first().boundingBox();
        assert.ok(
          menuBox &&
            group &&
            Math.abs(menuBox.x - group.x) < 1 &&
            Math.abs(menuBox.width - group.width) < 1,
        );
        await page.keyboard.press("Escape");
        assert.equal(await focused(page), "project-menu");
        await page.setViewportSize({ width: 1280, height: 800 });
        await heading.press("Alt+ArrowDown");
        await page.getByTestId("project-menu-open").waitFor();
        await page.keyboard.press("Escape");
        const createProject = async (title) => {
          const dialog = page.getByRole("dialog", { name: "New project" });
          await dialog.getByLabel("Project name").fill(title);
          await dialog.getByRole("button", { name: "Choose folder" }).click();
          await dialog.getByRole("button", { name: "Create project" }).click();
          await dialog.waitFor({ state: "hidden" });
          await heading.waitFor();
          assert.equal(await words(heading), title);
          assert.equal(
            await sidebar.locator(".chat-project-scroll").evaluate((el) => el.scrollTop),
            0,
          );
        };
        await sidebar.getByRole("button", { name: "Projects", exact: true }).click();
        await sidebar.getByRole("button", { name: "New project", exact: true }).click();
        await createProject("Zebra");
        const offset = await sidebar.locator(".chat-project-scroll").evaluate((el) => {
          el.scrollTop = el.scrollHeight;
          return el.scrollTop;
        });
        assert.ok(offset > 0);
        await sidebar.getByRole("button", { name: "Search", exact: true }).click();
        await page.getByRole("combobox", { name: "Search and commands" }).fill("New project");
        await page.getByRole("option", { name: /^New project/ }).click();
        await createProject("Z");
        await heading.click();
        await page.getByTestId("project-empty").waitFor();
        assert.equal(await words(page.locator(".project-panel-name")), "Z");
        await page.keyboard.press("Escape");
        await page.getByTestId("project-panel").waitFor({ state: "hidden" });
        await shot("projects");

        // ---- The sidebar heading ----
        await page.goto(`${origin}/?preview=factory&closed&theme=${scheme}`);
        await page.getByTestId("chat-list").waitFor();
        const fold = page.getByTestId("project-fold");
        const name = page.getByTestId("project-open");
        const rows = page.getByTestId("chat-row");
        assert.equal(await fold.getAttribute("aria-label"), "Chats in billing");
        assert.equal(await fold.getAttribute("aria-expanded"), "true");
        assert.equal(await name.getAttribute("title"), "Open billing", "the name opens the page");
        assert.equal(await words(name), "billing");
        await counts(rows, 2, "the coordinator and the ordinary chat show");
        assert.equal(await rows.first().getAttribute("data-test-role"), "coordinator");
        assert.equal(
          await rows.first().getAttribute("data-running"),
          "",
          "worker activity reaches its coordinator",
        );
        // The folder folds. A folded project says a chat of it is working.
        await fold.click();
        assert.equal(await fold.getAttribute("aria-expanded"), "false");
        await counts(rows, 0, "folded");
        assert.equal(await name.locator(".chat-project-state").count(), 1);
        await fold.click();
        await counts(rows, 2, "unfolded");
        // Left and Right on the name fold and unfold; Enter opens the page.
        await name.focus();
        await page.keyboard.press("ArrowLeft");
        assert.equal(await fold.getAttribute("aria-expanded"), "false");
        await page.keyboard.press("ArrowRight");
        assert.equal(await fold.getAttribute("aria-expanded"), "true");
        await page.keyboard.press("Enter");
        assert.equal(await dataset(page, "projectOpened"), "project-1:Overview");
        // "+" starts a chat in the project.
        const plus = page.getByTestId("project-new-chat");
        assert.equal(await plus.getAttribute("aria-label"), "New chat in billing");
        await plus.click();
        assert.equal(await dataset(page, "projectNewChat"), "project-1");
        // The menu names each part of the page.
        const menu = page.getByTestId("project-menu");
        assert.equal(await menu.getAttribute("aria-label"), "Manage billing");
        await menu.click();
        assert.deepEqual(await menuItems(page), [
          "Open project",
          "Variables and secrets",
          "Software Factory",
          "Project settings",
          "Remove project…",
        ]);
        await settled(page);
        await axe(page, `${engine} ${scheme}: the heading's menu`);
        await shot("heading-menu");
        await page.getByTestId("project-menu-variables").click();
        assert.equal(await dataset(page, "projectOpened"), "project-1:Variables");
        assert.equal(await page.getByRole("menu").count(), 0, "the menu closes");
        await menu.click();
        await page.getByTestId("project-menu-settings").click();
        assert.equal(await dataset(page, "projectOpened"), "project-1:Settings");
        await menu.click();
        await page.getByTestId("project-menu-open").click();
        assert.equal(await dataset(page, "projectOpened"), "project-1:Overview");
        await menu.click();
        await page.getByTestId("project-menu-remove").click();
        assert.equal(await dataset(page, "projectRemoved"), "project-1");
        // A right-click on the heading opens the same menu; Escape closes it.
        await page.locator(".chat-project-heading").first().click({ button: "right" });
        await page.getByTestId("project-menu-open").waitFor();
        await page.keyboard.press("Escape");
        await counts(page.getByRole("menu"), 0, "Escape closes the menu");
        await page.getByTestId("project-menu").click();
        await page.getByTestId("project-menu-factory").click();
        await page.getByTestId("factory").waitFor();
        await page.keyboard.press("Escape");
        await counts(page.getByTestId("factory"), 0, "the factory closes");
        await axe(page, `${engine} ${scheme}: the sidebar`);

        // The experiment off: no Software Factory in the menu.
        await page.goto(`${origin}/?preview=factory&off&theme=${scheme}`);
        await page.getByTestId("project-menu").click();
        assert.deepEqual(await menuItems(page), [
          "Open project",
          "Variables and secrets",
          "Project settings",
          "Remove project…",
        ]);
        await page.keyboard.press("Escape");
        // The archived view: the page and its settings, nothing to add or remove.
        await page.goto(`${origin}/?preview=factory&closed&archived&theme=${scheme}`);
        await page.getByTestId("project-menu").click();
        assert.deepEqual(await menuItems(page), ["Open project", "Project settings"]);
        await page.keyboard.press("Escape");
        assert.equal(await page.getByTestId("project-new-chat").count(), 0);
        assert.equal(await page.locator(".chat-project-heading").getAttribute("data-tour"), null);

        // ---- The project's page ----
        await page.goto(`${origin}/?preview=project&theme=${scheme}`);
        const panel = page.getByTestId("project-panel");
        await panel.waitFor();
        assert.equal(await words(panel.locator(".overlay-head h2")), "ghost");
        assert.equal(
          await panel.locator(".overlay-head .overlay-spot").count(),
          1,
          "the project's colour",
        );
        await page.getByTestId("project-overview").waitFor();
        assert.equal(
          await page.getByTestId("project-tab-overview").getAttribute("aria-selected"),
          "true",
        );
        assert.equal(await page.getByTestId("project-factory").count(), 0, "experiment off");
        await settled(page);
        await axe(page, `${engine} ${scheme}: the overview`);
        await shot("page-overview");
        await page.getByTestId("project-tab-chats").click();
        await page.getByTestId("project-chats").waitFor();
        assert.ok((await page.getByTestId("project-chat").count()) > 0);
        await axe(page, `${engine} ${scheme}: the chats`);

        // Variables: three rows, the tab counts them, Add variable is the one filled button.
        await page.getByTestId("project-tab-variables").click();
        const variables = page.getByTestId("project-env-row");
        await counts(variables, 3, "the project's variables");
        assert.match(await words(page.getByTestId("project-tab-variables")), /Variables\s*3/);
        assert.equal(await filled(page), 1, "one filled button on Variables");
        const secretRow = variables.filter({ hasText: "GITHUB_TOKEN" });
        assert.equal(await secretRow.locator(".project-env-dots").count(), 1, "a secret is hidden");
        await settled(page);
        await axe(page, `${engine} ${scheme}: the variables`);
        await shot("page-variables");

        // Add a variable: a name with TOKEN in it is a secret, its value is typed unseen.
        const message = page.locator(".project-env-message");
        await page.getByTestId("project-env-add").click();
        await page.getByTestId("project-env-form").waitFor();
        assert.equal(await page.getByTestId("project-env-add").count(), 0);
        assert.equal(await filled(page), 1, "the form's Add is the one filled button");
        assert.equal(await focused(page), "project-env-name");
        await page.getByTestId("project-env-name").fill("SENTRY_AUTH_TOKEN");
        assert.equal(await page.getByTestId("project-env-secret").isChecked(), true);
        assert.equal(await page.getByTestId("project-env-value").getAttribute("type"), "password");
        await page.getByTestId("project-env-value").fill("a-value-made-up-for-this-check-0001");
        // Escape with it typed asks before it is lost; Keep editing keeps it.
        await page.keyboard.press("Escape");
        await reads(
          page.locator(".overlay-held p"),
          "The variable you were adding is not saved.",
          "the page asks",
        );
        await axe(page, `${engine} ${scheme}: the question before closing`);
        await page.getByTestId("overlay-keep").click();
        assert.equal(await page.getByTestId("project-env-name").inputValue(), "SENTRY_AUTH_TOKEN");
        await page.getByTestId("project-env-save").click();
        await counts(variables, 4, "added");
        await reads(message, "Added SENTRY_AUTH_TOKEN. Agents in ghost get it.", "added");
        assert.equal(await page.getByTestId("project-env-form").count(), 0);

        // Replace a value: the name stays, the value is the one field.
        const nodeEnv = variables.filter({ hasText: "NODE_ENV" });
        await nodeEnv.getByTestId("project-env-menu").click();
        assert.deepEqual(await menuItems(page), ["Replace value", "Delete"]);
        await page.getByTestId("project-env-replace").click();
        assert.equal(await page.getByTestId("project-env-name").getAttribute("readonly"), "");
        assert.equal(await focused(page), "project-env-value");
        await page.getByTestId("project-env-value").fill("production");
        assert.equal(await words(page.getByTestId("project-env-save")), "Replace");
        await page.getByTestId("project-env-save").click();
        await reads(message, "Replaced NODE_ENV. Agents in ghost get the new value.", "replaced");
        assert.match(await words(nodeEnv), /production/);

        // Delete one, after asking.
        const database = variables.filter({ hasText: "DATABASE_URL" });
        await database.getByTestId("project-env-menu").click();
        await page.getByTestId("project-env-delete").click();
        assert.match(await words(database), /Delete DATABASE_URL\?/);
        await page.getByTestId("project-env-delete-confirm").click();
        await counts(variables, 3, "deleted");
        await reads(message, "Deleted DATABASE_URL. Agents in ghost no longer get it.", "deleted");

        // Paste a .env: two lines become two variables, the SECRET one hidden.
        await page.getByText("Paste a .env file", { exact: true }).click();
        const pasted = page.getByTestId("project-env-paste");
        await pasted.fill("API_URL=https://example.test\nWEBHOOK_SECRET=made-up-for-this-check");
        assert.equal(await words(page.getByTestId("project-env-paste-add")), "Add 2 variables");
        assert.equal(await filled(page), 1, "pasting adds no second filled button");
        await page.getByTestId("project-env-paste-add").click();
        await counts(variables, 5, "pasted");
        await reads(
          message,
          "Added 2 variables. Names with KEY, TOKEN, SECRET or PASSWORD in them are kept as secrets.",
          "pasted",
        );
        assert.equal(await pasted.inputValue(), "");
        assert.equal(
          await variables
            .filter({ hasText: "WEBHOOK_SECRET" })
            .locator(".project-env-dots")
            .count(),
          1,
        );
        await settled(page);
        await axe(page, `${engine} ${scheme}: the variables after changes`);

        // Settings: a change is said to be unsaved, Discard undoes it, Save keeps it.
        await page.getByTestId("project-tab-settings").click();
        await page.getByTestId("project-settings").waitFor();
        const save = page.getByTestId("project-settings-save");
        const nameField = page.getByTestId("project-settings-name");
        assert.equal(await save.isDisabled(), true, "nothing to save yet");
        await nameField.fill("ghost app");
        await reads(page.getByTestId("project-settings-message"), "Not saved yet.", "unsaved");
        assert.equal(await save.isDisabled(), false);
        assert.equal(await filled(page), 1, "Save is the one filled button");
        await page.getByTestId("project-settings-discard").click();
        assert.equal(await nameField.inputValue(), "ghost");
        await nameField.fill("ghost app");
        // Closing with it unsaved asks, on the Settings tab.
        await page.getByTestId("project-tab-chats").click();
        await page.getByRole("button", { name: "Close ghost" }).click();
        await reads(
          page.locator(".overlay-held p"),
          "Your changes to this project's settings are not saved.",
          "the page asks about settings",
        );
        assert.equal(
          await page.getByTestId("project-tab-settings").getAttribute("aria-selected"),
          "true",
          "the question is asked where the edit is",
        );
        await page.getByTestId("overlay-keep").click();
        await save.click();
        await reads(page.getByTestId("project-settings-message"), "Saved.", "saved");
        await reads(panel.locator(".overlay-head h2"), "ghost app", "the title follows the name");
        await settled(page);
        await axe(page, `${engine} ${scheme}: the settings`);
        await shot("page-settings");
        // Nothing unsaved now: Escape closes the page.
        await page.keyboard.press("Escape");
        await counts(panel, 0, "the page closes");

        // On a short screen the folder actions start below the fold.
        await page.setViewportSize({ width: 960, height: 640 });
        await page.goto(`${origin}/?preview=project&tab=settings&theme=${scheme}`);
        const folders = page.getByTestId("project-settings-folders");
        const missing = folders.getByRole("button", { name: "ghost-docs: more" });
        await missing.waitFor();
        await settled(page);
        // A scroll event delivered after the click must not close a newly opened menu.
        await missing.evaluate((button) => {
          button.scrollIntoView({ block: "center", behavior: "instant" });
          button.click();
        });
        await page.getByRole("menu").waitFor();
        await settled(page);
        assert.equal(await focused(page), "project-folder-remove");
        await counts(page.getByTestId("project-folder-instructions"), 0, "missing folder");
        await page.keyboard.press("Escape");
        assert.ok(await missing.evaluate((button) => document.activeElement === button));
        // Moving the button after opening still dismisses the menu.
        await missing.click();
        await page.getByRole("menu").waitFor();
        await page.getByTestId("project-settings-name").scrollIntoViewIfNeeded();
        await counts(page.getByRole("menu"), 0, "scrolling the folder out of view");
        await folders.getByRole("button", { name: "ghost: more" }).click();
        await page.getByTestId("project-folder-instructions").click();
        await page.waitForFunction(() => document.body.dataset.instructionsFor !== undefined);
        assert.equal(await dataset(page, "instructionsFor"), "folder-ghost");
        await page.setViewportSize({ width: 1280, height: 800 });

        // Software Factory on the Overview, while the experiment is on.
        await page.goto(`${origin}/?preview=project&factory&theme=${scheme}`);
        await page.getByTestId("project-factory").waitFor();
        assert.equal(
          await words(page.getByTestId("project-factory-open")),
          "Open coordinator chat",
        );
        await page.getByTestId("project-factory-open").click();
        // Return directly to the one existing coordinator.
        await page.waitForFunction(() => document.body.dataset.openedChat !== undefined);
        assert.equal(await dataset(page, "openedChat"), "chat-review");
        assert.equal(await dataset(page, "factoryFor"), null);
        // No secure storage: the Variables tab says so and offers nothing to add.
        await page.goto(
          `${origin}/?preview=project&case=unavailable&tab=variables&theme=${scheme}`,
        );
        await page.getByTestId("project-env").waitFor();
        await page.getByText("no secure storage", { exact: false }).first().waitFor();
        assert.equal(await page.getByTestId("project-env-add").count(), 0);
        assert.equal(await page.getByText("Paste a .env file").count(), 0);
        await axe(page, `${engine} ${scheme}: variables without secure storage`);
        // A project with no colour and no folders.
        await page.goto(`${origin}/?preview=project&case=bare&tab=settings&theme=${scheme}`);
        await page.getByTestId("project-settings").waitFor();
        // No spot by the title (the colour choices below are spots too).
        assert.equal(await page.locator(".overlay-head .overlay-spot").count(), 0);
        await page.getByTestId("project-settings-no-folders").waitFor();
        await axe(page, `${engine} ${scheme}: a bare project's settings`);

        // ---- A chat's header ----
        await page.goto(`${origin}/?preview=header-labels&theme=${scheme}`);
        await page.locator('[data-testid="chat-view"][data-test-phase="live"]').waitFor();
        const project = page.getByTestId("chat-header-project");
        await project.waitFor();
        assert.match(await words(project), /^Client portal/);
        const [path, line] = (await project.getAttribute("title")).split("\n");
        assert.equal(
          path,
          "C:/Users/Example/AppData/Local/auracode/profiles/local/worktrees/9d6cd062e86e",
        );
        assert.equal(line, "Open Client portal: its chats, variables and settings");
        await project.click();
        const chatPanel = page.getByTestId("project-panel");
        await chatPanel.waitFor();
        assert.equal(await words(chatPanel.locator(".overlay-head h2")), "Client portal");
        await page.keyboard.press("Escape");
        await counts(chatPanel, 0, "the page closes");
        assert.equal(await focused(page), "chat-header-project", "focus goes back to the name");
        await page.locator(".chat-header-menu summary").click();
        await page.getByTestId("chat-project-variables").click();
        await chatPanel.waitFor();
        assert.equal(
          await page.getByTestId("project-tab-variables").getAttribute("aria-selected"),
          "true",
        );
        await page.keyboard.press("Escape");
        await counts(chatPanel, 0, "closed again");

        // ---- The message box ----
        await page.goto(`${origin}/?preview=composer-variables&theme=${scheme}`);
        const box = page.getByTestId("composer-input");
        await box.waitFor();
        const fixture = () => page.evaluate(() => window.composerFixture.variables());
        // "+" adds a variable to the chat's project.
        await page.locator('summary[aria-label="Add to message"]').click();
        await page.getByTestId("composer-variable").waitFor();
        await axe(page, `${engine} ${scheme}: the message box's + menu`);
        await page.getByTestId("composer-variable").click();
        const dialog = page.getByTestId("variable-dialog");
        await dialog.waitFor();
        await page.getByTestId("project-env-form").waitFor();
        assert.equal(await focused(page), "project-env-name");
        await page.getByTestId("project-env-name").fill("FEATURE_FLAGS");
        assert.equal(await page.getByTestId("project-env-secret").isChecked(), false);
        await page.getByTestId("project-env-value").fill("beta");
        await settled(page);
        await axe(page, `${engine} ${scheme}: the variable dialog`);
        await shot("composer-dialog");
        await page.getByTestId("project-env-save").click();
        await counts(dialog, 0, "the dialog closes once saved");
        assert.deepEqual(
          (await fixture()).find((entry) => entry.name === "FEATURE_FLAGS"),
          { name: "FEATURE_FLAGS", secret: false, value: "beta" },
        );
        assert.equal(await focused(page), "composer-input", "back in the message box");

        // A key pasted into the box is offered a place among the project's secrets.
        await paste(page, box, "Use this key: ", anthropicKey);
        const offer = page.getByTestId("composer-secret");
        await offer.waitFor();
        assert.equal(
          await words(offer.locator("p")),
          "That looks like an Anthropic API key. Keep it as a billing secret instead: agents get it in their shells, and it stays out of the chat.",
        );
        await settled(page);
        await axe(page, `${engine} ${scheme}: the pasted key's offer`);
        await shot("composer-key");
        await page.getByTestId("composer-secret-save").click();
        await dialog.waitFor();
        assert.equal(await page.getByTestId("project-env-name").inputValue(), "ANTHROPIC_API_KEY");
        assert.equal(await page.getByTestId("project-env-value").inputValue(), anthropicKey);
        assert.equal(await page.getByTestId("project-env-value").getAttribute("type"), "password");
        assert.equal(await page.getByTestId("project-env-secret").isChecked(), true);
        await page.getByTestId("project-env-save").click();
        await counts(dialog, 0, "saved");
        assert.equal(await box.inputValue(), "Use this key: $ANTHROPIC_API_KEY");
        assert.equal(await offer.count(), 0);
        assert.deepEqual(
          (await fixture()).find((entry) => entry.name === "ANTHROPIC_API_KEY"),
          { name: "ANTHROPIC_API_KEY", secret: true, value: anthropicKey },
        );
        // Keep in message leaves the key where it is.
        await box.fill("");
        await paste(page, box, "Token ", githubToken);
        await offer.waitFor();
        assert.match(await words(offer.locator("p")), /^That looks like a GitHub token\./);
        await page.getByTestId("composer-secret-keep").click();
        await counts(offer, 0, "kept in the message");
        assert.equal(await box.inputValue(), `Token ${githubToken}`);
        // Taking the key out of the draft takes the offer with it; ordinary text is never asked.
        await box.fill("");
        await paste(page, box, "", githubToken);
        await offer.waitFor();
        await box.fill("");
        await counts(offer, 0, "the key left the draft");
        await paste(page, box, "", "sk-not-a-key and a sentence");
        assert.equal(await offer.count(), 0, "a sentence is not a key");

        assert.deepEqual(errors, [], `${engine} ${scheme}: page errors`);
        await context.close();
      }
      console.log(
        `${engine}: the project heading, its menu and archived view, the project page's tabs, variables and settings, the chat header's ways in, and the message box's variables and pasted keys passed in both appearances`,
      );
    } finally {
      await browser.close();
    }
  }
} finally {
  server.kill();
}
