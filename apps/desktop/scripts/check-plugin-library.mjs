/**
 * Plugins & MCP in Chromium and WebKit, on synthetic fixtures (?preview=plugins, plugins-update,
 * plugins-failed, plugins-pi). The page opens each agent's own program for its own settings and
 * draws none of them. No agent, CLI or vendor command runs, and no real configuration is read.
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
const AGENTS = [
  "Claude Code",
  "Codex",
  "Pi",
  "OpenCode",
  "Hermes",
  "Grok Build",
  "Cursor",
  "Antigravity",
  "oh-my-pi",
];

/** Every agent is there to choose as soon as it is known: nothing waits on reading its settings. */
async function checkProgressive(page) {
  await page.goto(`${url}/?preview=plugins-progressive`);
  const agents = page.getByRole("navigation", { name: "Agents" });
  for (const name of AGENTS) await agents.getByRole("button", { name, exact: true }).waitFor();
  await agents.getByRole("button", { name: "Claude Code", exact: true }).click();
  await page.getByRole("button", { name: "Open Claude Code", exact: true }).waitFor();
  assert.equal(await page.getByText("Looking for your agents…").count(), 0);
}

async function checkLibrary(page, engine) {
  await checkProgressive(page);
  await page.goto(`${url}/?preview=plugins`);
  await page.getByRole("heading", { name: "Plugins & MCP", exact: true }).waitFor();
  await page
    .getByText("The MCP servers your agents share, and each agent's own settings.", { exact: true })
    .waitFor();
  const agents = page.getByRole("navigation", { name: "Agents" });
  // An agent: its own program one press away, and the commands to type there. None of what the
  // page used to read from the agent's files and listings is drawn.
  await agents.getByRole("button", { name: "Claude Code", exact: true }).click();
  const claude = page.getByTestId("customize-agent");
  await claude.getByRole("heading", { name: "Claude Code", exact: true }).waitFor();
  const tip = claude.getByTestId("customize-tip");
  assert.deepEqual(await tip.locator("kbd").allTextContents(), ["/mcp", "/plugin"]);
  assert.deepEqual(await tip.locator("dd").allTextContents(), [
    "to add, change or remove MCP servers",
    "to install, update or remove plugins",
  ]);
  for (const gone of [
    "Available from your marketplaces",
    "Add marketplace",
    "Refresh listings",
    "Copy history",
    "review-changes",
  ])
    assert.equal(await page.getByText(gone, { exact: false }).count(), 0, gone);
  assert.equal(await claude.locator(".g-button-primary").count(), 1);
  await audit(page, `${engine} an agent in Customize`);
  await page.screenshot({ path: resolve(out, `${engine}-customize-claude.png`) });

  // Open: the agent's own program starts at once in a terminal, with the same commands above it.
  const before = (await calls(page)).length;
  await claude.getByRole("button", { name: "Open Claude Code", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Claude Code", exact: true });
  await sheet.waitFor();
  await page.locator('dialog[data-state="running"]').waitFor();
  assert.equal(await sheet.getByRole("button", { name: /^(Open|Start)/ }).count(), 0);
  assert.deepEqual(await sheet.getByTestId("customize-tip").locator("kbd").allTextContents(), [
    "/mcp",
    "/plugin",
  ]);
  await sheet.getByText("Type a command below. Closing this window stops it.").waitFor();
  // What the keyboard types goes to the program.
  assert.equal(
    await page.evaluate(
      () => document.activeElement?.closest(".terminal-sheet__viewport") !== null,
    ),
    true,
    "the terminal did not take the keyboard",
  );
  await audit(page, `${engine} an agent's own program`);
  await page.screenshot({ path: resolve(out, `${engine}-customize-open.png`) });
  // Opening it read nothing of the agent's again.
  assert.deepEqual((await calls(page)).slice(before), []);
  await sheet.getByRole("button", { name: "Close", exact: true }).click();
  await sheet.waitFor({ state: "detached" });
  await claude.getByText("Claude Code closed. New chats use what you changed.").waitFor();

  // An agent whose commands were not checked gets no command named for it, only how to find them.
  await agents.getByRole("button", { name: "Grok Build", exact: true }).click();
  const grok = page.getByTestId("customize-agent");
  await grok.getByRole("heading", { name: "Grok Build", exact: true }).waitFor();
  assert.equal(await grok.locator("kbd").count(), 0);
  await grok
    .getByText(
      "Type / in Grok Build to see its commands. The one for MCP servers is usually /mcp, and the one for plugins /plugin or /plugins.",
      { exact: true },
    )
    .waitFor();

  // Every agent has a page, and each says one of three things: open it, it is not installed, or
  // Ghost cannot open it here.
  for (const name of AGENTS) {
    await agents.getByRole("button", { name, exact: true }).click();
    const view = page.getByTestId("customize-agent");
    await view.getByRole("heading", { name, exact: true }).waitFor();
    const opens = await view.getByRole("button", { name: `Open ${name}`, exact: true }).count();
    const missing = await view.getByText(`${name} is not installed on this computer.`).count();
    const cannot = await view
      .getByText(`Ghost cannot open ${name} here yet.`, { exact: false })
      .count();
    assert.equal(opens + missing + cannot, 1, `${name}: ${opens} ${missing} ${cannot}`);
    if (missing) {
      await view.getByRole("button", { name: "Open Agents", exact: true }).click();
      assert.ok((await calls(page)).includes("agents"), `${name}: Open Agents`);
    }
  }
  await audit(page, `${engine} the last agent`);

  // The shared servers are still here, and Refresh reads the agents again.
  await agents.getByRole("button", { name: "MCP servers" }).click();
  await page.getByRole("button", { name: "Refresh Plugins & MCP" }).click();
  await page.waitForFunction(() => window.pluginsFixture.calls.includes("snapshot:true"));

  // A listing that failed, or an update that waits, no longer shows on this page: the page draws
  // no listing, and updates are the Agents page's.
  for (const mode of ["plugins-failed", "plugins-pi", "plugins-update"]) {
    await page.goto(`${url}/?preview=${mode}`);
    await page.getByRole("heading", { name: "Plugins & MCP", exact: true }).waitFor();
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
  for (const [engine, launcher] of Object.entries({ chromium, webkit })) {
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
      page.on("pageerror", (error) => errors.push(error.message));
      await checkLibrary(page, engine);
      assert.deepEqual(errors, []);
      console.log(
        `${engine}: each agent's own program with its commands, agents that cannot be opened, and the shared servers passed with clean axe audits`,
      );
    } finally {
      await browser.close();
    }
  }
} finally {
  server?.kill();
}
