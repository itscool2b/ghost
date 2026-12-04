/**
 * Customize in Chromium and WebKit, on synthetic fixtures (?preview=plugins, plugins-update,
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
  await row(page, "claude")
    .getByRole("button", { name: "Open Claude Code", exact: true })
    .waitFor();
  assert.equal(await page.getByText("Looking for your agents…").count(), 0);
}

/**
 * Where the agents open: Home or a project's folder. Opened from a project it starts on that
 * project; Home and Project switch, the folder is chosen among the projects' own folders (never
 * a worktree Ghost made), and each opening asks for the folder by its ID. Without projects there
 * is nothing to choose.
 */
async function checkScope(page, engine) {
  await page.goto(`${url}/?preview=plugins`);
  const scope = page.getByTestId("customize-scope");
  await scope.waitFor();
  const home = scope.getByRole("button", { name: "Home", exact: true });
  const project = scope.getByRole("button", { name: "Project", exact: true });
  const folder = scope.getByRole("combobox", { name: "Project folder" });
  assert.equal(await project.getAttribute("aria-pressed"), "true");
  assert.equal(await folder.getAttribute("data-value"), "aura-folder");
  await scope
    .getByText("Agents open in Aura project, for what they keep for this project only.")
    .waitFor();
  for (const scheme of ["dark", "light"]) {
    await page.emulateMedia({ colorScheme: scheme });
    await audit(page, `${engine} ${scheme} Customize scope`);
    await page.screenshot({
      path: resolve(out, `${engine}-${scheme}-customize-scope.png`),
      clip: { x: 0, y: 0, width: 1440, height: 520 },
    });
  }
  await page.emulateMedia({ colorScheme: "dark" });

  // Home: the agent opens in the home folder, and the project folder waits for Project.
  await home.click();
  assert.equal(await home.getAttribute("aria-pressed"), "true");
  assert.equal(await folder.count(), 0);
  await scope
    .getByText("Agents open in your home folder, for what they keep for every project.")
    .waitFor();
  let before = (await calls(page)).length;
  const claude = row(page, "claude");
  await claude.getByRole("button", { name: "Open Claude Code", exact: true }).click();
  await claude.getByText("Opened in your home folder.", { exact: false }).waitFor();
  assert.deepEqual(await started(page, before), ["open:claude"]);
  await claude.getByRole("button", { name: "Close Claude Code", exact: true }).click();
  await claude.getByTestId("agent-terminal").waitFor({ state: "detached" });

  // Project goes back to its folder; another project's folder is one choice away. A project with
  // several folders names each after it; a worktree Ghost made is not listed at all.
  await project.click();
  assert.equal(await folder.getAttribute("data-value"), "aura-folder");
  await folder.click();
  const options = await page.getByRole("option").allTextContents();
  assert.deepEqual(
    options.map((text) => text.trim()),
    ["Aura project", "Site / web", "Site / api"],
  );
  await page.getByRole("option", { name: "Site / api", exact: true }).click();
  await audit(page, `${engine} a project folder chosen`);
  assert.equal(await folder.getAttribute("data-value"), "site-api");
  await scope
    .getByText("Agents open in Site / api, for what they keep for this project only.")
    .waitFor();
  before = (await calls(page)).length;
  await claude.getByRole("button", { name: "Open Claude Code", exact: true }).click();
  await claude.getByText("Opened in Site / api.", { exact: false }).waitFor();
  assert.deepEqual(await started(page, before), ["open:claude@site-api"]);
  await page.screenshot({ path: resolve(out, `${engine}-customize-scope-project.png`) });
  await claude.getByRole("button", { name: "Close Claude Code", exact: true }).click();
  await claude.getByTestId("agent-terminal").waitFor({ state: "detached" });
  // Home and back keeps the folder chosen.
  await home.click();
  await project.click();
  assert.equal(await folder.getAttribute("data-value"), "site-api");

  // No projects yet: no choice, and the agents open at home.
  await page.goto(`${url}/?preview=plugins&delayedProjects`);
  await row(page, "claude")
    .getByRole("button", { name: "Open Claude Code", exact: true })
    .waitFor();
  assert.equal(await page.getByTestId("customize-scope").count(), 0);
  before = (await calls(page)).length;
  await row(page, "claude").getByRole("button", { name: "Open Claude Code", exact: true }).click();
  await row(page, "claude").getByText("Opened in your home folder.", { exact: false }).waitFor();
  assert.deepEqual(await started(page, before), ["open:claude"]);
  await page.goto(`${url}/?preview=plugins`);
  await row(page, "claude")
    .getByRole("button", { name: "Open Claude Code", exact: true })
    .waitFor();
}

async function checkLibrary(page, engine) {
  await checkProgressive(page);
  for (const scheme of ["dark", "light"]) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(`${url}/?preview=plugins`);
    await page.getByRole("heading", { name: "Customize", exact: true }).waitFor();
    await page.getByRole("heading", { name: "Your agents", exact: true }).waitFor();
    await page.getByRole("heading", { name: "Servers for every agent", exact: true }).waitFor();
    // Each installed agent is a row with the presses for what it has: no tip to read, no
    // command to remember. Nothing the page used to read from the agents' files is drawn.
    const claude = row(page, "claude");
    for (const name of ["Claude Code MCP servers", "Claude Code plugins", "Open Claude Code"])
      await claude.getByRole("button", { name, exact: true }).waitFor();
    for (const gone of ["Available from your marketplaces", "Add marketplace", "Copy history"])
      assert.equal(await page.getByText(gone, { exact: false }).count(), 0, gone);
    assert.equal(await page.locator("kbd").count(), 0, "no commands to read");
    await audit(page, `${engine} ${scheme} Customize`);
    await page.screenshot({ path: resolve(out, `${engine}-${scheme}-customize.png`) });
  }
  await page.emulateMedia({ colorScheme: "dark" });

  // MCP servers: the agent's own program opens under its row, in the page, and /mcp is typed
  // into it once it has drawn its prompt. Opening it reads nothing of the agent's.
  const claude = row(page, "claude");
  const before = (await calls(page)).length;
  await claude.getByRole("button", { name: "Claude Code MCP servers", exact: true }).click();
  const terminal = claude.getByTestId("agent-terminal");
  await terminal.waitFor();
  await page.locator('[data-testid="agent-terminal"][data-state="running"]').waitFor();
  assert.equal(await page.getByRole("dialog").count(), 0, "the terminal is in the page");
  await page.waitForFunction(() => window.pluginsFixture.typed?.claude === "/mcp\r", null, {
    timeout: 15_000,
  });
  // Opened from a project, Customize opens the agents in that project's folder, named by its ID.
  assert.deepEqual((await calls(page)).slice(before), ["open:claude@aura-folder"]);
  await terminal.getByText("Opened in Aura project.", { exact: false }).waitFor();
  // What the keyboard types goes to the program.
  assert.equal(
    await page.evaluate(() => document.activeElement?.closest(".agent-terminal-view") !== null),
    true,
    "the terminal did not take the keyboard",
  );
  await terminal.getByText("Changes here are Claude Code's own.", { exact: false }).waitFor();
  await audit(page, `${engine} an agent's own program`);
  await page.screenshot({ path: resolve(out, `${engine}-customize-open.png`) });

  // An agent that asks something first (Claude Code's folder trust) is never answered for the
  // person: nothing is typed until they answer, then the command goes in.
  await page.goto(`${url}/?preview=plugins&asks`);
  const asked = row(page, "claude");
  await asked.getByRole("button", { name: "Claude Code MCP servers", exact: true }).click();
  await asked.getByText("Claude Code asks something first.", { exact: false }).waitFor();
  await page.waitForTimeout(2500);
  assert.equal(await page.evaluate(() => window.pluginsFixture.typed?.claude), "");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => window.pluginsFixture.typed?.claude === "\r/mcp\r", null, {
    timeout: 15_000,
  });
  await page.goto(`${url}/?preview=plugins`);
  await row(page, "claude")
    .getByRole("button", { name: "Open Claude Code", exact: true })
    .waitFor();

  // Plugins on another agent: one terminal at a time, the first closes.
  const grok = row(page, "grok");
  if (await grok.count()) {
    await grok.getByRole("button", { name: "Grok Build plugins", exact: true }).click();
    await grok.getByTestId("agent-terminal").waitFor();
    await claude.getByTestId("agent-terminal").waitFor({ state: "detached" });
    await page.waitForFunction(() => window.pluginsFixture.typed?.grok === "/plugins\r", null, {
      timeout: 15_000,
    });
    await grok.getByRole("button", { name: "Close Grok Build", exact: true }).click();
    await grok.getByTestId("agent-terminal").waitFor({ state: "detached" });
  }

  await checkScope(page, engine);

  // Open just opens: nothing is typed.
  await claude.getByRole("button", { name: "Open Claude Code", exact: true }).click();
  await page.locator('[data-testid="agent-terminal"][data-state="running"]').waitFor();
  await page.waitForTimeout(1200);
  assert.equal(await page.evaluate(() => window.pluginsFixture.typed?.claude), "");
  await claude.getByRole("button", { name: "Close Claude Code", exact: true }).click();
  await claude.getByTestId("agent-terminal").waitFor({ state: "detached" });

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
