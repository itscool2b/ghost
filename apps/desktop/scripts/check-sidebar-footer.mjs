/**
 * The production sidebar footer on a synthetic page: the logo and one Settings button, with no
 * agent dock, no profile row and no status text. With remote access on, its light stands beside
 * Settings, says how this computer can be reached and who is connected as that changes, opens
 * Remote access, and goes again when remote access is turned off.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { chromium, webkit } from "playwright";

// Sheets fade in and controls settle their colours; audit only once every finite animation ends.
const settled = (page) =>
  page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity),
  );

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const origin = "http://127.0.0.1:1470";
const out = resolve(app, "../../target/sidebar-footer-browser");
const server = spawn(
  process.execPath,
  [
    resolve(dirname(require.resolve("vite/package.json")), "bin/vite.js"),
    "--host",
    "127.0.0.1",
    "--port",
    "1470",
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
  for (const [engine, launcher] of Object.entries({ chromium, webkit })) {
    const browser = await launcher.launch({ headless: true });
    try {
      const context = await browser.newContext({ viewport: { width: 1000, height: 700 } });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.route("**/*", (route) =>
        new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort(),
      );
      await page.goto(`${origin}/scripts/fixtures/sidebar-footer.html`);
      const sidebar = page.getByRole("complementary", { name: "Sidebar" });
      const settings = sidebar.getByTestId("sidebar-settings");
      await settings.waitFor();
      assert.equal(await settings.getAttribute("aria-label"), "Open settings");
      const calls = () => page.evaluate(() => window.sidebarFooterFixture.calls());
      assert.deepEqual(await calls(), []);
      // Only the logo and Settings: no agent tiles, no profile row, no status text.
      assert.equal(await sidebar.locator(".g-agent-mark").count(), 0);
      assert.equal(await sidebar.getByRole("status").count(), 0);
      assert.equal(await sidebar.locator(".chat-sidebar-footer-logo").count(), 1);
      assert.equal(await sidebar.locator("button, summary, a").count(), 1);
      assert.equal(await settings.getAttribute("aria-keyshortcuts"), "Control+, Meta+,");
      await settled(page);
      assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations, []);
      await sidebar.screenshot({ path: resolve(out, `${engine}-footer.png`) });
      await settings.click();
      assert.deepEqual(await calls(), ["settings"]);
      await page.setViewportSize({ width: 390, height: 700 });
      assert.equal(
        await sidebar
          .locator(".chat-sidebar-footer")
          .evaluate((node) => node.scrollWidth <= node.clientWidth),
        true,
      );
      await settled(page);
      assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations, []);
      await page.screenshot({ path: resolve(out, `${engine}-narrow.png`) });

      // Remote access on: its light, in the words its tooltip shows.
      await page.setViewportSize({ width: 1000, height: 700 });
      await page.goto(`${origin}/scripts/fixtures/sidebar-footer.html?remote=on`);
      const light = sidebar.getByTestId("remote-light");
      await light.waitFor();
      const says = (words, tone) =>
        page.waitForFunction(
          ([words, tone]) => {
            const node = document.querySelector('[data-testid="remote-light"]');
            return (
              node?.getAttribute("aria-label") === words &&
              node.getAttribute("data-tip") === words &&
              node.getAttribute("data-tone") === tone
            );
          },
          [words, tone],
        );
      await says("Remote access is on, Travel connected", "green");
      assert.equal(await light.getAttribute("data-connected"), "");
      assert.equal(await sidebar.locator("button, summary, a").count(), 2);
      await settled(page);
      assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations, []);
      await sidebar.screenshot({ path: resolve(out, `${engine}-remote.png`) });
      // The phone closes its session: the glyph goes quiet.
      await page.evaluate(() => window.remoteFixture.connected("device-app", false));
      await says("Remote access is on", "green");
      assert.equal(await light.getAttribute("data-connected"), null);
      // The relay goes away, is tried again, and answers.
      await page.evaluate(() => window.remoteFixture.offline("The relay did not answer."));
      await says("Remote access: not reachable, trying again", "amber");
      await page.evaluate(() => window.remoteFixture.connecting());
      await says("Remote access: connecting", "amber");
      await page.evaluate(() => window.remoteFixture.online());
      await says("Remote access is on", "green");
      // Two devices at once are counted, not named.
      await page.evaluate(() => {
        window.remoteFixture.connected("device-app", true);
        window.remoteFixture.connected("device-phone", true);
      });
      await says("Remote access is on, 2 devices connected", "green");
      await light.click();
      assert.deepEqual(await calls(), ["remote"]);
      // Turned off in Settings: the light goes, and Settings stands alone again.
      await page.evaluate(() => window.sidebarFooterFixture.remoteOff());
      await light.waitFor({ state: "detached" });
      assert.equal(await sidebar.locator("button, summary, a").count(), 1);
      assert.deepEqual(errors, []);
      console.log(
        `${engine}: logo and Settings only, the Settings action, a narrow sidebar, the remote access light and accessibility passed`,
      );
    } finally {
      await browser.close();
    }
  }
} finally {
  server.kill();
}
