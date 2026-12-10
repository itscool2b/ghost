/**
 * Scripted checks of Settings > Terminal (`?preview=settings&page=terminal`). The agent terminal
 * comes on and says so; on, the page lists what agents can do with it and offers "Show the agent's
 * commands". Off, it says what stopped and shows neither, while how terminals draw their text (the
 * font and size, this device's choice) stays on the page and survives a reload. Axe passes on and
 * off, in both appearances.
 * Usage: node scripts/check-terminal-settings.mjs (CHECK_URL defaults to http://localhost:1426).
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { choose, chosen, labels } from "./choose.mjs";

/** What agents can do with the terminal, as the page says it, in its order. */
const TOOLS = [
  "Run a command and read its output",
  "Start a dev server or a watcher",
  "Read what a command printed since",
  "Answer a command's question",
  "Stop a command",
  "List the chat's commands",
  "See the project's variable names",
];

// A switch settles its colours; audit once every finite transition has ended.
const settled = (page) =>
  page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity),
  );

export async function checkTerminalSettings(browser, url, engine) {
  for (const appearance of ["light", "dark"]) {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      colorScheme: appearance,
      reducedMotion: "reduce",
    });
    try {
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      const audit = async (label) => {
        await settled(page);
        const { violations } = await new AxeBuilder({ page }).analyze();
        assert.deepEqual(
          violations.map(
            (violation) =>
              `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`,
          ),
          [],
          `${engine} ${appearance} ${label}`,
        );
      };

      await page.goto(`${url}/?preview=settings&theme=system&page=terminal`);
      const tool = page.getByTestId("terminal-settings");
      const terminal = tool.getByRole("switch", { name: "Terminal", exact: true });
      // Loaded: the switch waits until the saved preferences arrive.
      await page.waitForFunction(
        () => document.querySelector('[data-testid="plugins-terminal"]')?.disabled === false,
      );
      const tools = tool.getByRole("list", { name: "Terminal tools agents get" });
      const opens = tool.getByRole("switch", { name: "Show the agent's commands", exact: true });
      const font = tool.getByTestId("settings-terminal-font");
      const size = tool.getByTestId("settings-terminal-size");

      // On, as it comes: how it stands, what agents get, and the one row that goes with it.
      assert.equal(await terminal.isChecked(), true);
      await tool.getByText("On for every agent", { exact: true }).waitFor();
      assert.deepEqual(await tools.getByRole("listitem").allTextContents(), TOOLS);
      assert.equal(await opens.isChecked(), true);
      await opens.click();
      await page.waitForFunction(
        () => document.querySelector('[data-testid="plugins-terminal-opens"]')?.checked === false,
      );
      await audit("terminal on");

      // The terminals' own text: the person's terminal app by default, or Ghost's, at a size.
      assert.deepEqual(await labels(font), ["Your terminal", "Ghost's"]);
      assert.equal(await chosen(font), "system");
      assert.deepEqual(await labels(size), [
        "Same as the font",
        "11",
        "12",
        "13",
        "14",
        "15",
        "16",
        "18",
      ]);
      assert.equal(await chosen(size), "auto");
      await choose(font, { label: "Ghost's" });
      await tool.getByText("Terminals use Ghost's Geist Mono.", { exact: true }).waitFor();
      assert.equal(await chosen(font), "auracode");
      // With Ghost's font there is no font of the person's to follow: the first size is "Default".
      assert.equal((await labels(size))[0], "Default");
      await choose(size, "14");
      assert.equal(await chosen(size), "14");

      // Off: it says what stopped, and shows nothing that no longer applies.
      await terminal.click();
      await tool.getByText("Off", { exact: true }).waitFor();
      await tool.getByText(/^Off for every agent: agents get no terminal from Ghost/).waitFor();
      assert.equal(await terminal.isChecked(), false);
      assert.equal(await tools.count(), 0);
      assert.equal(await opens.count(), 0);
      assert.equal(await tool.getByRole("heading", { name: "Tools for agents" }).count(), 0);
      // The person's own terminals are not the agent's: their text stays on the page.
      await tool.getByRole("heading", { name: "Text", exact: true }).waitFor();
      assert.equal(await chosen(font), "auracode");
      assert.equal(await chosen(size), "14");
      await audit("terminal off");

      // The font and size are this device's: a reload keeps them.
      await page.reload();
      await page.waitForFunction(
        () => document.querySelector('[data-testid="plugins-terminal"]')?.disabled === false,
      );
      assert.equal(await chosen(font), "auracode");
      assert.equal(await chosen(size), "14");
      await choose(font, { label: "Your terminal" });
      await choose(size, "auto");
      assert.equal(await chosen(font), "system");
      assert.equal(await chosen(size), "auto");
      assert.deepEqual(errors, [], `${engine} ${appearance} page errors`);
    } finally {
      await context.close();
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { chromium, webkit } = await import("playwright");
  for (const [engine, browserType] of Object.entries({ chromium, webkit })) {
    const browser = await browserType.launch();
    try {
      await checkTerminalSettings(
        browser,
        process.env.CHECK_URL ?? "http://localhost:1426",
        engine,
      );
      console.log(
        `${engine}: the Terminal page on and off, its tools, its text and accessibility passed`,
      );
    } finally {
      await browser.close();
    }
  }
}
