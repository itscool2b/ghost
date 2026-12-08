/**
 * Customize in Chromium and WebKit, on synthetic fixtures (?preview=plugins, plugins-update,
 * plugins-failed, plugins-pi). Each agent is one row with one press that opens its own program
 * in the home folder, where it manages its plugins and MCP servers; the page draws none of them. No agent, CLI or vendor command runs, and no real configuration is read.
 * Every view's axe audit must be clean.
 * Usage: node scripts/check-plugin-library.mjs [--server URL]
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { chromium, webkit } from "playwright";
import { checkEngines } from "./engines.mjs";
import { collectPageErrors } from "./page-errors.mjs";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = resolve(app, "../../target/plugin-library-browser");
const given = process.argv.indexOf("--server");
const url = given > 0 ? process.argv[given + 1] : "http://127.0.0.1:1426";
const require = createRequire(import.meta.url);

/** Audits once every finite animation has ended, as the other checks do. */
async function audit(page, what) {
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity),
  );
  assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations, [], what);
}

const calls = (page) => page.evaluate(() => window.pluginsFixture.calls);

/** The programs started since `before` calls were recorded, once the terminal has started one. */
async function started(page, before) {
  await page.waitForFunction(
    (count) => window.pluginsFixture.calls.slice(count).some((call) => call.startsWith("open:")),
    before,
  );
  return (await calls(page)).slice(before).filter((call) => call.startsWith("open:"));
}

/** An agent's row in Customize. */
const row = (page, agentId) =>
  page.locator(`[data-testid="customize-agent"][data-agent="${agentId}"]`);

/** Every agent shows as soon as it is known: nothing waits on reading its settings. */
async function checkProgressive(page) {
  await page.goto(`${url}/?preview=plugins-progressive`);
  await manage(row(page, "claude"), "Claude Code").waitFor();
  assert.equal(await page.getByText("Looking for your agents…").count(), 0);
}

/** An agent's one press. */
const manage = (agentRow, name) =>
  agentRow.getByRole("button", { name: `Manage plugins and MCP servers for ${name}`, exact: true });

async function checkLibrary(page, engine) {
  await checkProgressive(page);
  for (const scheme of ["dark", "light"]) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(`${url}/?preview=plugins`);
    await page.getByRole("heading", { name: "Customize", exact: true }).waitFor();
    // Each installed agent is a row with one press, and nothing else: no shared servers, no
    // Home or Project, nothing read from the agents' files.
    const claude = row(page, "claude");
    await manage(claude, "Claude Code").waitFor();
    assert.equal(await claude.getByRole("button").count(), 1, "one press a row");
    for (const gone of [
      "Servers for every agent",
      "Add server",
      "Home",
      "Project folder",
      "Available from your marketplaces",
    ])
      assert.equal(await page.getByText(gone, { exact: true }).count(), 0, gone);
    assert.equal(await page.getByTestId("customize-scope").count(), 0);
    assert.equal(await page.locator("kbd").count(), 0, "no commands to read");
    await audit(page, `${engine} ${scheme} Customize`);
    await page.screenshot({ path: resolve(out, `${engine}-${scheme}-customize.png`) });
  }
  await page.emulateMedia({ colorScheme: "dark" });

  // The agent's own program opens under its row, in the page, in the home folder. Ghost types
  // nothing into it; the head says what to type.
  const claude = row(page, "claude");
  const before = (await calls(page)).length;
  await manage(claude, "Claude Code").click();
  const terminal = claude.getByTestId("agent-terminal");
  await terminal.waitFor();
  await page.locator('[data-testid="agent-terminal"][data-state="running"]').waitFor();
  assert.equal(await page.getByRole("dialog").count(), 0, "the terminal is in the page");
  assert.deepEqual(await started(page, before), ["open:claude"]);
  await terminal
    .getByText("Type /mcp for MCP servers or /plugin for plugins.", { exact: false })
    .waitFor();
  await terminal.getByText("Changes here are Claude Code's own.", { exact: false }).waitFor();
  // What the keyboard types goes to the program, and only that.
  assert.equal(
    await page.evaluate(() => document.activeElement?.closest(".agent-terminal-view") !== null),
    true,
    "the terminal did not take the keyboard",
  );
  await page.waitForTimeout(1200);
  assert.equal(await page.evaluate(() => window.pluginsFixture.typed?.claude), "");
  await page.keyboard.type("/mcp");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => window.pluginsFixture.typed?.claude === "/mcp\r");
  for (const scheme of ["dark", "light"]) {
    await page.emulateMedia({ colorScheme: scheme });
    await audit(page, `${engine} ${scheme} an agent's own program`);
    await page.screenshot({ path: resolve(out, `${engine}-${scheme}-customize-open.png`) });
  }
  await page.emulateMedia({ colorScheme: "dark" });

  // Another agent: one terminal at a time, the first closes. One with no known command is told
  // where its commands are.
  const hermes = row(page, "hermes");
  const other = (await hermes.count()) ? hermes : row(page, "codex");
  await other.getByRole("button").click();
  await other.getByTestId("agent-terminal").waitFor();
  await claude.getByTestId("agent-terminal").waitFor({ state: "detached" });
  await other.getByRole("button", { name: /^Close / }).click();
  await other.getByTestId("agent-terminal").waitFor({ state: "detached" });

  // Agents that are not here are one line, with where to get them.
  const missing = page.getByTestId("customize-missing");
  if (await missing.count()) {
    await missing.getByRole("button", { name: "Install from Agents", exact: true }).click();
    assert.ok((await calls(page)).includes("agents"), "Install from Agents");
  }

  // Looking for agents again reads them again.
  await page.getByRole("button", { name: "Look for agents again" }).click();
  await page.waitForFunction(() => window.pluginsFixture.calls.includes("snapshot:true"));

  // A listing that failed, or an update that waits, does not show on this page.
  for (const mode of ["plugins-failed", "plugins-pi", "plugins-update"]) {
    await page.goto(`${url}/?preview=${mode}`);
    await page.getByRole("heading", { name: "Customize", exact: true }).waitFor();
    await audit(page, `${engine} ${mode}`);
    await page.screenshot({ path: resolve(out, `${engine}-${mode}.png`) });
  }
}

let server;
let output = "";
try {
  await mkdir(out, { recursive: true });
  if (given < 0) {
    const vite = resolve(dirname(require.resolve("vite/package.json")), "bin/vite.js");
    server = spawn(
      process.execPath,
      [vite, "--host", "127.0.0.1", "--port", "1426", "--strictPort"],
      {
        cwd: app,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    for (const stream of [server.stdout, server.stderr])
      stream.on("data", (data) => {
        output = (output + data).slice(-8192);
      });
    let ready = false;
    for (let attempt = 0; attempt < 150 && !ready; attempt++) {
      if (server.exitCode !== null) throw new Error(output);
      ready = await fetch(`${url}/?preview=plugins`).then(
        (response) => response.ok,
        () => false,
      );
      if (!ready) await new Promise((done) => setTimeout(done, 100));
    }
    assert.ok(ready, output);
  }
  for (const [engine, launcher] of checkEngines({ chromium, webkit })) {
    const browser = await launcher.launch({ headless: true });
    try {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        reducedMotion: "reduce",
        colorScheme: "dark",
      });
      await context.route("**/*", (route) =>
        new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort(),
      );
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      // The first page from a new dev server compiles the app, which takes over 10 s on CI's macOS.
      page.setDefaultNavigationTimeout(60000);
      const errors = [];
      collectPageErrors(page, errors);
      await checkLibrary(page, engine);
      assert.deepEqual(errors, []);
      console.log(
        `${engine}: one press a row, each agent's own program at home with nothing typed, and agents that cannot be opened passed with clean axe audits`,
      );
    } finally {
      await browser.close();
    }
  }
} finally {
  server?.kill();
}
