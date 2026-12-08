/** Real chat recovery and terminal components, synthetic native IO only. */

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

// Sheets fade in and controls settle their colours; audit only once every finite animation ends.
const settled = (page) =>
  page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity),
  );

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const origin = "http://127.0.0.1:1471";
const out = resolve(app, "../../target/chat-auth-browser");
const server = spawn(
  process.execPath,
  [
    resolve(dirname(require.resolve("vite/package.json")), "bin/vite.js"),
    "--host",
    "127.0.0.1",
    "--port",
    "1471",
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
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw new Error(output);
    try {
      ready = (await fetch(origin)).ok;
    } catch {}
    if (ready) break;
    await new Promise((done) => setTimeout(done, 100));
  }
  assert.ok(ready, output);
  for (const [engine, launcher] of checkEngines({ chromium, webkit })) {
    const browser = await launcher.launch({ headless: true });
    try {
      const context = await browser.newContext({ viewport: { width: 1000, height: 760 } });
      const page = await context.newPage();
      const errors = [];
      collectPageErrors(page, errors);
      await page.route("**/*", (route) =>
        new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort(),
      );
      await page.goto(`${origin}/scripts/fixtures/chat-auth.html`);
      const calls = () => page.evaluate(() => window.chatAuthFixture.calls());
      const signIn = page.getByRole("button", { name: "Sign in", exact: true });
      await signIn.waitFor();
      assert.deepEqual(await calls(), ["maintenance:claude"]);
      assert.equal(
        await page.getByTestId("auth-command").textContent(),
        "vendor-display-only login",
      );
      await page.screenshot({ path: resolve(out, `${engine}-card.png`) });
      await settled(page);
      assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations, []);
      await signIn.click();
      const sheet = page.getByRole("dialog", { name: "Sign in to Claude Code" });
      await sheet.waitFor();
      // Sign in is the request: the sheet starts the agent's sign-in without a second press.
      await page.locator('dialog[data-state="finished"]').waitFor();
      assert.equal(await page.getByRole("button", { name: "Start sign-in" }).count(), 0);
      assert.equal((await calls()).filter((value) => value === "start:claude").length, 1);
      assert.ok(!(await calls()).includes("retry"), "Nothing carries on until the sheet closes");
      assert.ok((await calls()).includes("close"));
      // No status command here: the sheet reports how the sign-in ended, and Done is focused.
      await page.getByText("The sign-in finished.", { exact: true }).waitFor();
      const done = page.getByRole("button", { name: "Done", exact: true });
      await page.waitForFunction(() => document.activeElement?.textContent === "Done");
      await settled(page);
      assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations, []);
      await page.screenshot({ path: resolve(out, `${engine}-terminal.png`) });
      // Closing after a clean sign-in carries on by itself: nobody is asked to press Retry.
      await done.click();
      await page.waitForFunction(
        () => window.chatAuthFixture.calls().filter((value) => value === "retry").length === 1,
      );
      assert.equal(await page.getByRole("status").count(), 0);

      // A sign-in that failed carries nothing on, and says to try again.
      await page.evaluate(() => window.chatAuthFixture.exitCode(1));
      await page.waitForFunction(
        () => !document.querySelector('[data-testid="auth-retry"]')?.disabled,
        undefined,
        { timeout: 12_000 },
      );
      await signIn.click();
      await page.locator('dialog[data-outcome="failed"]').waitFor();
      await page
        .getByText("The sign-in ended with code 1. Its output below says why.", { exact: true })
        .waitFor();
      // Try again is a second sign-in in the same sheet.
      await page.getByRole("button", { name: "Try again", exact: true }).click();
      await page.waitForFunction(
        () =>
          window.chatAuthFixture.calls().filter((value) => value === "start:claude").length === 3,
      );
      await page.locator('dialog[data-outcome="failed"]').waitFor();
      await page.getByRole("button", { name: "Close", exact: true }).click();
      await page
        .getByRole("status")
        .filter({ hasText: "The sign-in did not finish. Choose Sign in to try again." })
        .waitFor();
      assert.equal((await calls()).filter((value) => value === "retry").length, 1);
      // Retry stays for someone who signed in elsewhere.
      await page.getByRole("button", { name: "Retry", exact: true }).click();
      assert.equal((await calls()).filter((value) => value === "retry").length, 2);

      await page.getByRole("button", { name: "unsupported", exact: true }).click();
      assert.equal(await signIn.count(), 0);
      assert.equal(await page.getByRole("button", { name: "Copy", exact: true }).count(), 1);
      assert.equal(await page.getByRole("button", { name: "Retry", exact: true }).count(), 1);
      await page.getByRole("button", { name: "failed", exact: true }).click();
      await page
        .getByRole("status")
        .filter({ hasText: "Ghost cannot open this agent's sign-in here" })
        .waitFor();
      assert.equal(await signIn.count(), 0);
      await page.getByRole("button", { name: "delayed", exact: true }).click();
      await page.getByRole("button", { name: "unsupported", exact: true }).click();
      await page.evaluate(() => window.chatAuthFixture.resolveDelayed());
      assert.equal(await signIn.count(), 0);
      assert.equal((await calls()).filter((value) => value.startsWith("start:")).length, 3);

      // The complaint of 1 December 2026: the browser signs in, and the agent's command sits at
      // "Paste code here" for ever. With the agent's status command the sheet notices by itself,
      // stops the command, says so and, once closed, carries the chat on.
      await page.goto(`${origin}/scripts/fixtures/chat-auth.html?status&waits`);
      await signIn.click();
      await page
        .getByText(
          "Finish signing in in your browser. Ghost notices by itself when you are done.",
          { exact: true },
        )
        .waitFor();
      await page
        .getByText("If the page gives you a code, paste it below and press Enter.", { exact: true })
        .waitFor();
      await page.screenshot({ path: resolve(out, `${engine}-waiting.png`) });
      await page.locator('dialog[data-outcome="passed"]').waitFor({ timeout: 15_000 });
      await page.getByText("You are signed in to Claude Code.", { exact: true }).waitFor();
      assert.ok((await calls()).includes("close"), "The waiting command is stopped");
      assert.ok(!(await calls()).includes("retry"));
      await settled(page);
      assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations, []);
      await page.screenshot({ path: resolve(out, `${engine}-signed-in.png`) });
      await page.getByRole("button", { name: "Done", exact: true }).click();
      await page.waitForFunction(
        () => window.chatAuthFixture.calls().filter((value) => value === "retry").length === 1,
      );
      // A command that ends cleanly while the agent still says "signed out" is not a success.
      await page.goto(`${origin}/scripts/fixtures/chat-auth.html?status&refused`);
      await signIn.click();
      await page.locator('dialog[data-outcome="failed"]').waitFor();
      await page
        .getByText("The sign-in ended, but Claude Code is still signed out.", { exact: true })
        .waitFor();
      await page.getByRole("button", { name: "Close", exact: true }).click();
      assert.ok(!(await calls()).includes("retry"));
      await page.goto(`${origin}/scripts/fixtures/chat-auth.html`);

      await page.getByRole("button", { name: "claude", exact: true }).click();
      await signIn.waitFor();
      await page.setViewportSize({ width: 390, height: 760 });
      await settled(page);
      assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations, []);
      await page.screenshot({ path: resolve(out, `${engine}-narrow.png`) });
      assert.equal(
        await page
          .getByTestId("auth-card")
          .evaluate((node) => node.scrollWidth <= node.clientWidth),
        true,
      );
      assert.deepEqual(errors, []);
      console.log(
        `${engine}: explicit sign-in, cancellation, success/failure, Retry, unsupported fallback, stale lookup and accessibility passed`,
      );
    } finally {
      await browser.close();
    }
  }
} finally {
  server.kill();
}
