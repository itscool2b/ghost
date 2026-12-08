/** Runs only synthetic reviewed workspace metadata controls in both browser engines. */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { chromium, webkit } from "playwright";
import { checkEngines } from "./engines.mjs";

// Sheets fade in and controls settle their colours; audit only once every finite animation ends.
const settled = (page) =>
  page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity),
  );

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const origin = "http://127.0.0.1:1467";
const out = resolve(app, "../../target/workspace-removal-browser");
const server = spawn(
  process.execPath,
  [
    resolve(dirname(require.resolve("vite/package.json")), "bin/vite.js"),
    "--host",
    "127.0.0.1",
    "--port",
    "1467",
    "--strictPort",
  ],
  { cwd: app, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
);
let output = "";
for (const stream of [server.stdout, server.stderr])
  stream.on("data", (part) => {
    output = (output + part).slice(-8192);
  });
try {
  await mkdir(out, { recursive: true });
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error(output);
    try {
      ready = (await fetch(origin)).ok;
    } catch {
      /* Wait for owned preview. */
    }
    if (ready) break;
    await new Promise((done) => setTimeout(done, 100));
  }
  assert.ok(ready, output);
  for (const [engine, launcher] of checkEngines({ chromium, webkit })) {
    const browser = await launcher.launch({ headless: true });
    try {
      const context = await browser.newContext({ viewport: { width: 1000, height: 800 } });
      const page = await context.newPage();
      await page.route("**/*", (route) =>
        new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort(),
      );
      const calls = () => page.evaluate(() => window.workspaceRemovalFixture.calls());
      await page.goto(`${origin}/scripts/fixtures/workspace-removal.html?case=cancel`);
      // The question is the title, what happens is said in lines, and Cancel sits beside the
      // answer.
      const dialog = page.getByRole("dialog", { name: "Remove Saved project?" });
      await dialog.waitFor();
      await dialog.getByRole("button", { name: "Remove project", exact: true }).waitFor();
      assert.deepEqual(await calls(), ["review:remove"]);
      assert.deepEqual(await dialog.locator(".workspace-removal-facts > li").allTextContents(), [
        "Saved project has 2 saved chats.",
        "Files on disk are unchanged.",
        "Saved chats will be hidden until this item is restored.",
      ]);
      assert.deepEqual(await dialog.locator("footer > button").allTextContents(), [
        "Cancel",
        "Remove project",
      ]);
      await settled(page);
      assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations, []);
      await page.screenshot({ path: resolve(out, `${engine}-review.png`) });
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await page.getByText("Dialog closed.", { exact: true }).waitFor();
      assert.deepEqual(await calls(), ["review:remove"]);
      await page.goto(`${origin}/scripts/fixtures/workspace-removal.html?case=stale`);
      await page.getByRole("button", { name: "Remove project", exact: true }).click();
      await page.getByRole("alert").waitFor();
      assert.equal(
        await page.getByRole("alert").textContent(),
        "The project or its chats changed. Review removal again.",
      );
      await page
        .getByText("Nothing was changed. Close this and try again.", { exact: true })
        .waitFor();
      assert.equal(
        await page.getByRole("button", { name: "Remove project", exact: true }).count(),
        0,
      );
      assert.deepEqual(await calls(), ["review:remove", "apply"]);
      await page.goto(`${origin}/scripts/fixtures/workspace-removal.html?case=restore`);
      // Each removed item is a row that says what it is and how many chats it holds; one that
      // cannot come back yet says why and its button waits.
      const rows = page.locator(".workspace-removal-list > li");
      await rows.first().waitFor();
      assert.deepEqual(await rows.locator("small").allTextContents(), [
        "Project · 2 saved chats",
        "Folder in Saved project · 1 saved chat",
        "Restore this folder's project first.",
      ]);
      const restore = page.getByRole("button", { name: /^Restore /u });
      assert.equal(await restore.nth(1).isDisabled(), true);
      await settled(page);
      assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations, []);
      await restore.first().click();
      await page.getByRole("dialog", { name: "Restore Saved project?" }).waitFor();
      assert.deepEqual(await calls(), ["list", "review:restore"]);
      await page.setViewportSize({ width: 390, height: 800 });
      assert.equal(
        await page.locator(".g-dialog").evaluate((node) => node.scrollWidth <= node.clientWidth),
        true,
      );
      await page.screenshot({ path: resolve(out, `${engine}-restore-mobile.png`) });
      await page.getByRole("button", { name: "Restore", exact: true }).click();
      await page.getByText("Dialog closed.", { exact: true }).waitFor();
      assert.deepEqual(await calls(), ["list", "review:restore", "apply", "refresh"]);
      // Nothing removed yet: the list says so and what it is for, in place of a bare line.
      await page.goto(`${origin}/scripts/fixtures/workspace-removal.html?case=empty`);
      const empty = page.getByTestId("removed-empty");
      await empty.waitFor();
      assert.equal(await empty.locator("strong").textContent(), "Nothing has been removed");
      assert.equal(await page.locator(".workspace-removal-list").count(), 0);
      await settled(page);
      assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations, []);
      await page.screenshot({ path: resolve(out, `${engine}-empty.png`) });
      console.log(
        `${engine}: review, cancel, one-use stale failure, restore, the empty list and narrow dialog passed`,
      );
    } finally {
      await browser.close();
    }
  }
} finally {
  server.kill();
}
