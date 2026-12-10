/**
 * The device beside the chat (`?preview=device`, docs/superpowers/plans/2026-11-21-mobile.md):
 * setting Android up (the offer, Google's licence, the download, a failure), choosing a device,
 * a device starting, live and stopped, a phone and the question about its agent, the pane's own
 * input (a click, a drag, keys, text), the header's button and its shortcut, a narrow window, and
 * Mobile under Settings (`?preview=customize`), in both appearances, with axe. There is no device
 * here: the screen's drawing is measured against a made-up stream (`checkDrawing`), and the
 * numbers against a real emulator come from `measure-device.mjs` (docs/mobile.md).
 */
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { measureScreen, median } from "./device-stream.mjs";

async function axe(page, label, scope = "aside[aria-label=Device]") {
  const result = await new AxeBuilder({ page }).include(scope).analyze();
  assert.deepEqual(
    result.violations.map(
      (violation) => `${violation.id}: ${violation.nodes.map((node) => node.target).join(" ")}`,
    ),
    [],
    `${label}: axe`,
  );
}

async function until(fn, label, ms = 5000) {
  const deadline = Date.now() + ms;
  for (;;) {
    if (await fn()) return;
    if (Date.now() > deadline) throw new Error(`${label}: timed out`);
    await new Promise((done) => setTimeout(done, 50));
  }
}

const calls = (page) => page.evaluate(() => [...window.deviceFixture.calls]);
const called = (page, call, label) =>
  until(async () => (await calls(page)).includes(call), `${label}: ${call}`);

/**
 * The pane's drawing, measured against a made-up stream (`device-stream.mjs`): an Android phone's
 * H.264 where the engine has WebCodecs, and an iPhone's pictures everywhere. The floors are loose
 * enough for a slow runner and tight enough that a drawing path which falls behind its stream (as
 * painting every frame in turn did) or stalls fails. Fixture numbers, never a device's.
 */
async function checkDrawing(page, engine, open) {
  const kinds = [["iphone", "jpeg", [12, 30], 30]];
  if (await page.evaluate(() => typeof VideoEncoder !== "undefined"))
    // A window refreshing under 45 a second is a runner without a GPU, which decodes H.264 in
    // software at about 40 frames a second (GitHub's macOS runner): at 120 a second the frames
    // queue in its decoder and answers come seconds late. Inputs are measured at 30 there.
    kinds.unshift([
      "live",
      "h264",
      [30, 120],
      (runs) => (Math.min(...runs.map((run) => run.refresh)) >= 45 ? 120 : 30),
    ]);
  for (const [state, kind, rates, answerRate] of kinds) {
    const label = `${engine} ${kind}`;
    await open(state);
    await called(page, "watch", label);
    const canvas = page.getByTestId("device-panel").getByTestId("device-canvas");
    const { runs, answer } = await measureScreen(page, {
      chat: "device-fixture-chat",
      kind,
      rates,
      answerRate,
      inputs: 10,
      input: async (index) => {
        if (index % 2 === 0) {
          const box = await canvas.boundingBox();
          await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        } else {
          await canvas.focus();
          await page.keyboard.press("x");
        }
      },
    });
    // A runner's window can refresh far below 60 a second (GitHub's macOS runner: 19 to 28): the
    // timing bounds grow with its frame time there and are the plain ones at 60. Painting every
    // frame in turn still fails by far (884 ms from arrival to paint).
    // Under 45 a second (no GPU), WebKit's software decoder pauses once now and then (499 ms at
    // 20 a second), so a stall there is 20 frames; falling behind still shows in arrival to paint.
    const refresh = Math.min(...runs.map((run) => run.refresh));
    const frameMs = 1000 / refresh;
    const stallMs = Math.max(250, (refresh < 45 ? 20 : 10) * frameMs);
    for (const run of runs) {
      // Half the stream or the window: a runner without a GPU decodes H.264 in software and
      // paints fewer (GitHub's macOS runner: 18.7 a second at 30). Falling behind the stream shows
      // in arrival to paint and in stalls, which stay strict.
      const floor = 0.5 * Math.min(run.rate, run.refresh);
      console.log(
        `${label}: ${run.sent} frames sent at ${run.rate}/s, window ${run.refresh.toFixed(0)}/s: ` +
          `${run.fps.toFixed(1)} painted/s, ${run.decoded} decoded, ${run.skipped} skipped, ` +
          `longest gap ${run.longestGapMs.toFixed(0)} ms, ` +
          `arrival to paint median ${median(run.inPaneMs).toFixed(1)} ms`,
      );
      assert.ok(run.fps >= floor, `${label} at ${run.rate}/s: ${run.fps} painted/s < ${floor}`);
      assert.ok(
        run.longestGapMs < stallMs,
        `${label} at ${run.rate}/s: a ${run.longestGapMs} ms stall`,
      );
      // Decoding and waiting for the next paint: a frame decoded or drawn on the page's own
      // thread, or held for more than a paint or two, shows here.
      assert.ok(
        median(run.inPaneMs) < Math.max(60, 3 * frameMs),
        `${label} at ${run.rate}/s: ${median(run.inPaneMs)} ms from arrival to paint`,
      );
    }
    const delays = answer.delays;
    console.log(
      `${label}: input to changed frame at ${answer.rate}/s: median ${median(delays).toFixed(1)} ms, ` +
        `worst ${Math.max(...delays).toFixed(1)} ms, ${answer.unanswered} unanswered`,
    );
    assert.equal(delays.length, 10, `${label}: every input answered: ${JSON.stringify(answer)}`);
    assert.equal(answer.unanswered, 0, `${label}: no input left unanswered`);
    assert.ok(
      median(delays) < Math.max(100, 4 * frameMs),
      `${label}: median input delay ${median(delays)} ms`,
    );
    assert.ok(
      Math.max(...delays) < stallMs,
      `${label}: worst input delay ${Math.max(...delays)} ms`,
    );
  }
}

export async function checkDevice(browser, url, out, engine) {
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
      const open = async (state) => {
        await page.goto(`${url}/?preview=device&theme=${theme}&state=${state}`);
        await page.getByTestId("device-panel").waitFor();
      };
      const shot = (name) =>
        page.screenshot({ path: resolve(out, `${engine}-${theme}-${name}.png`) });
      const panel = page.getByTestId("device-panel");

      // Nothing installed: the pane says what it will fetch before it fetches anything.
      await open("setup");
      await panel.getByRole("heading", { name: "Set up Android" }).waitFor();
      assert.equal(
        await panel.getByTestId("device-start").count(),
        0,
        `${label}: no phone to start`,
      );
      await axe(page, `${label} setup`);
      await shot("setup");
      await panel.getByTestId("device-setup").click();
      await panel.getByTestId("device-offer").waitFor();
      await called(page, "fetchOffer", label);
      assert.equal(
        await panel.locator(".device-offer .device-row").count(),
        3,
        `${label}: three packages`,
      );
      assert.match(await panel.getByTestId("device-license").textContent(), /License Agreement/);
      assert.match(
        await panel.locator(".device-offer").textContent(),
        /2\.2 GB in all, from dl\.google\.com/,
      );
      // The licence scrolls, and the keyboard reaches it.
      await panel.getByTestId("device-license").focus();
      assert.equal(
        await page.evaluate(() => document.activeElement?.dataset.testid),
        "device-license",
        `${label}: the licence takes focus`,
      );
      await axe(page, `${label} offer`);
      await shot("offer");
      assert.ok(
        !(await calls(page)).includes("fetchStart"),
        `${label}: nothing fetched before accepting`,
      );
      await panel.getByTestId("device-accept").click();
      await panel.getByTestId("device-fetching").waitFor();
      await called(page, "fetchStart", label);
      assert.match(
        await panel.getByTestId("device-fetching").textContent(),
        /Downloading Android Emulator\. 212 MB of 2\.2 GB\./,
      );
      await axe(page, `${label} downloading`);
      await shot("downloading");
      await panel.getByRole("button", { name: "Stop", exact: true }).click();
      await called(page, "fetchCancel", label);
      await panel.getByTestId("device-setup").waitFor();

      await open("failed");
      await panel.getByRole("heading", { name: "Android was not downloaded" }).waitFor();
      assert.match(await panel.getByRole("alert").textContent(), /did not match the checksum/);
      await axe(page, `${label} failed`);
      await panel.getByRole("button", { name: "Try again" }).click();
      await panel.getByTestId("device-offer").waitFor();

      // The emulator is there but cannot run fast: the pane says the one thing to do.
      await open("slow");
      assert.match(
        await panel.getByRole("alert").textContent(),
        /Windows Hypervisor Platform, then restart/,
      );
      assert.equal(
        await panel.getByTestId("device-start").count(),
        0,
        `${label}: no start while slow`,
      );
      assert.ok(
        await panel.getByRole("button", { name: "Use" }).isDisabled(),
        `${label}: nor by its row`,
      );
      await axe(page, `${label} slow`);

      // Choosing: a free emulator, one another chat holds, a phone, and a phone not yet allowed.
      await open("chooser");
      const rows = panel.getByTestId("device-row");
      assert.equal(await rows.count(), 4, `${label}: four devices`);
      assert.match(await rows.nth(1).textContent(), /Phone 2\s*In use by another chat/);
      assert.ok(await rows.nth(1).getByRole("button", { name: "Use" }).isDisabled());
      assert.match(await rows.nth(3).textContent(), /Galaxy S25\s*Unlock the phone and accept/);
      assert.ok(await rows.nth(3).getByRole("button", { name: "Use" }).isDisabled());
      await axe(page, `${label} chooser`);
      await shot("chooser");
      await panel.getByTestId("device-start").click();
      await called(page, "attach:any", label);
      await panel.getByTestId("device-starting").waitFor();
      assert.match(await panel.getByTestId("device-title").textContent(), /Phone 1/);
      await axe(page, `${label} starting`);
      await shot("starting");
      // Change lets go of it and comes back to the list.
      await panel.getByTestId("device-change").click();
      await called(page, "detach", label);
      await panel.getByTestId("device-chooser").waitFor();

      await open("stopped");
      await panel.getByRole("heading", { name: "Phone 1 is not running" }).waitFor();
      assert.match(await panel.getByTestId("device-stopped").textContent(), /disk is too full/);
      await panel.getByRole("button", { name: "Start it again" }).click();
      await called(page, "attach:o7_phone_1", label);

      // Live: the screen takes the pointer and the keyboard, and the device's buttons work.
      await open("live");
      const canvas = panel.getByTestId("device-canvas");
      await called(page, "watch", label);
      // An engine that cannot decode video says so, and the device's buttons still work.
      if (await page.evaluate(() => typeof VideoDecoder === "undefined")) {
        // The stream's first packets: its size, then its codec's setup, which this engine cannot
        // decode. (An iPhone's pictures need no decoder, so the pane waits for the video to say.)
        await page.evaluate(() => {
          const push = window.deviceFixture.watching.get("device-fixture-chat");
          push(new Uint8Array([1, 2, 208, 6, 64]));
          push(new Uint8Array([2, 0, 0, 0, 1, 103]));
        });
        await panel.getByRole("heading", { name: "The screen cannot be shown here" }).waitFor();
        assert.ok(await canvas.isHidden(), `${label}: no empty canvas`);
      } else {
        await canvas.waitFor();
        // The video's size, as the stream's first packet says it: 720 by 1600.
        await page.evaluate(() =>
          window.deviceFixture.watching.get("device-fixture-chat")(
            new Uint8Array([1, 2, 208, 6, 64]),
          ),
        );
        const box = await canvas.boundingBox();
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await until(
          async () => (await calls(page)).filter((call) => call.startsWith("touch:")).length >= 2,
          `${label}: a click is a touch down and up`,
        );
        const touches = (await calls(page)).filter((call) => call.startsWith("touch:"));
        assert.match(
          touches[0],
          /^touch:down:3[56]\d,(79\d|80\d)$/,
          `${label}: at the middle of the video: ${touches[0]}`,
        );
        assert.match(touches.at(-1), /^touch:up:3[56]\d,(79\d|80\d)$/);
        await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.8);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.5, { steps: 4 });
        // Past the picture's edge the finger stays on its edge.
        await page.mouse.move(box.x + box.width / 2, box.y - 200, { steps: 4 });
        await page.mouse.up();
        await until(
          async () => (await calls(page)).at(-1)?.startsWith("touch:up:"),
          `${label}: the drag ends`,
        );
        const drag = (await calls(page)).filter((call) => call.startsWith("touch:"));
        assert.ok(
          drag.some((call) => call.startsWith("touch:move:")),
          `${label}: a drag moves`,
        );
        assert.match(
          drag.at(-1),
          /^touch:up:3[56]\d,0$/,
          `${label}: clamped to the top edge: ${drag.at(-1)}`,
        );
        // The keyboard goes to the device while its screen has focus.
        await canvas.focus();
        await page.keyboard.type("hi");
        await page.keyboard.press("Enter");
        await page.keyboard.press("Backspace");
        await page.keyboard.press("Escape");
        for (const call of ["text:h", "text:i", "key:enter", "key:delete", "key:back"])
          await called(page, call, label);
      }
      for (const [name, call] of [
        ["Back", "key:back"],
        ["Home", "key:home"],
        ["Recent apps", "key:recents"],
        ["Turn the device", "rotate"],
      ]) {
        await panel.getByRole("button", { name, exact: true }).click();
        await called(page, call, `${label} ${name}`);
      }
      // Nothing that comes and goes moves the screen (owner, 24 November 2026: it "jitters up
      // and down"): not a saved picture's notice, not what the agent is doing.
      const stage = panel.locator(".device-stage");
      const stageTop = async () => (await stage.boundingBox()).y;
      const stageHeight = async () => (await stage.boundingBox()).height;
      const top = await stageTop();
      const height = await stageHeight();
      const unmoved = async (when) => {
        assert.equal(await stageTop(), top, `${label}: the screen stays put ${when}`);
        assert.equal(await stageHeight(), height, `${label}: the screen keeps its size ${when}`);
      };
      await panel.getByTestId("device-screenshot").click();
      await panel.getByTestId("device-saved").waitFor();
      assert.match(
        await panel.getByTestId("device-saved").textContent(),
        /Saved to .*ghost-device-\d+\.png/,
      );
      await unmoved("with a notice");
      // What the agent is doing shows in the header while it does it, with no word of what it
      // types, and stays a moment after each call so a run of calls reads as one line.
      const doing = (agent) =>
        page.evaluate((agent) => {
          const fake = window.deviceFixture;
          fake.change({ chats: fake.current().chats.map((chat) => ({ ...chat, agent })) });
        }, agent);
      await doing("Typing");
      assert.equal(await panel.getByTestId("device-agent").textContent(), "Claude Code · Typing");
      await unmoved("while the agent works");
      await doing(null);
      assert.equal(
        await panel.getByTestId("device-agent").count(),
        1,
        `${label}: the line stays a moment after the call`,
      );
      await panel.getByTestId("device-agent").waitFor({ state: "detached", timeout: 4000 });
      await unmoved("after the agent's call");
      await doing("Typing");
      await axe(page, `${label} live`);
      await shot("live");

      // The agent calls on the device with nothing set up and the pane closed: the pane opens by
      // itself with Google's offer, and accepting it stays the person's.
      const summon = (seq) =>
        page.evaluate(
          (seq) =>
            window.deviceFixture.change({ summons: [{ chat_id: "device-fixture-chat", seq }] }),
          seq,
        );
      await page.goto(`${url}/?preview=device&theme=${theme}&state=setup&closed`);
      await page.getByTestId("chat-device").waitFor();
      assert.equal(await panel.count(), 0, `${label}: the pane starts closed`);
      await summon(1);
      await panel.getByTestId("device-offer").waitFor();
      await called(page, "fetchOffer", `${label} summoned`);
      assert.ok(
        !(await calls(page)).includes("fetchStart"),
        `${label}: the licence is the person's to accept`,
      );
      await axe(page, `${label} summoned`);
      await shot("summoned");
      // Closed by the person while the agent works, the agent's next call leaves it closed.
      await panel.getByRole("button", { name: "Close the device" }).click();
      await summon(2);
      await page.waitForTimeout(300);
      assert.equal(await panel.count(), 0, `${label}: closed stays closed`);

      // The agent works on a device whose pane is closed: the phone button says so.
      await page.goto(`${url}/?preview=device&theme=${theme}&state=live&closed`);
      const phoneButton = page.getByTestId("chat-device");
      await phoneButton.waitFor();
      assert.equal(await phoneButton.getAttribute("data-agent"), null);
      await doing("Tapping d3");
      await until(
        async () => (await phoneButton.getAttribute("data-agent")) === "",
        `${label}: the phone button marks the agent's work`,
      );
      assert.equal(await phoneButton.getAttribute("aria-label"), "Device: Claude Code is using it");
      await axe(page, `${label} agent on a closed device`, "[data-testid=chat-device]");

      // A phone: the agent may not use it until the person says so, here.
      await open("phone");
      const consent = panel.getByTestId("device-consent");
      await consent.waitFor();
      const allow = consent.getByRole("switch");
      assert.equal(
        await allow.isChecked(),
        false,
        `${label}: a phone starts as the person's alone`,
      );
      await allow.check();
      await called(page, "allowAgent:true", label);
      assert.equal(await allow.isChecked(), true);
      await allow.uncheck();
      await called(page, "allowAgent:false", label);
      await axe(page, `${label} phone`);
      await shot("phone");

      // On a Mac: an Android phone and an iPhone, each started from its own row.
      await open("mac");
      const kinds = panel.getByTestId("device-kinds");
      await kinds.waitFor();
      assert.equal(await kinds.locator(".device-row").count(), 2, `${label}: two kinds of phone`);
      assert.match(
        await panel.getByTestId("device-iphone-state").textContent(),
        /Xcode 26\.1, iPhone 17 Pro, iOS 26\.1/,
      );
      assert.match(
        await panel.getByTestId("device-row").nth(1).textContent(),
        /iPhone 1\s*Running/,
      );
      await axe(page, `${label} mac`);
      await shot("mac");
      await panel.getByTestId("device-start-iphone").click();
      await called(page, "attach:ios", label);
      await panel.getByTestId("device-starting").waitFor();
      assert.match(await panel.getByTestId("device-title").textContent(), /iPhone 1/);
      await panel.getByTestId("device-change").click();
      await called(page, "detach", label);
      await panel.getByTestId("device-start").click();
      await called(page, "attach:android", label);

      // No Xcode: the row says what to install, and offers no start.
      await open("mac-missing");
      assert.match(
        await panel.getByTestId("device-iphone-state").textContent(),
        /Install Xcode from the App Store/,
      );
      assert.equal(
        await panel.getByTestId("device-start-iphone").count(),
        0,
        `${label}: no iPhone without Xcode`,
      );
      await axe(page, `${label} mac without Xcode`);

      // An iPhone's first start fetches AXe, and the pane says so.
      await open("iphone-starting");
      assert.match(
        await panel.getByTestId("device-tool").textContent(),
        /Downloading AXe, which Ghost drives the simulator with: 4 MB of 16 MB\./,
      );
      await axe(page, `${label} iPhone starting`);
      await shot("iphone-starting");

      // A live iPhone: its pictures draw in every engine (no video decoder is needed), and it has
      // Home and the app switcher but no Back button and no turning.
      await open("iphone");
      const screen = panel.getByTestId("device-canvas");
      await called(page, "watch", label);
      await page.evaluate(async () => {
        const drawn = document.createElement("canvas");
        drawn.width = 120;
        drawn.height = 260;
        const context = drawn.getContext("2d");
        context.fillStyle = "#1e6cff";
        context.fillRect(0, 0, 120, 260);
        context.fillStyle = "#ffffff";
        context.fillRect(20, 100, 80, 40);
        const blob = await new Promise((done) => drawn.toBlob(done, "image/jpeg", 0.9));
        const jpeg = new Uint8Array(await blob.arrayBuffer());
        const packet = new Uint8Array(jpeg.length + 1);
        packet[0] = 6;
        packet.set(jpeg, 1);
        window.deviceFixture.watching.get("device-fixture-chat")(packet);
      });
      await until(
        async () => (await screen.getAttribute("width")) === "120",
        `${label}: the iPhone's picture is drawn`,
      );
      assert.equal(await screen.getAttribute("height"), "260");
      assert.equal(
        await panel.getByRole("button", { name: "Back", exact: true }).count(),
        0,
        `${label}: no Back button on an iPhone`,
      );
      assert.equal(
        await panel.getByRole("button", { name: "Turn the device", exact: true }).count(),
        0,
        `${label}: no turning an iPhone`,
      );
      const picture = await screen.boundingBox();
      await page.mouse.click(picture.x + picture.width / 2, picture.y + picture.height / 2);
      await until(
        async () =>
          (await calls(page)).some((call) => /^touch:up:(5\d|6\d),(12\d|13\d)$/.test(call)),
        `${label}: a click on the picture is a touch at its middle`,
      );
      for (const [name, call] of [
        ["Home", "key:home"],
        ["Recent apps", "key:recents"],
      ]) {
        await panel.getByRole("button", { name, exact: true }).click();
        await called(page, call, `${label} iPhone ${name}`);
      }
      await axe(page, `${label} iPhone`);
      await shot("iphone");

      // How the pane draws a stream it is given, once per engine (the appearance does not change
      // it): frames painted a second, and the delay from an input to the first changed frame.
      if (theme === "light") await checkDrawing(page, engine, open);

      // The header's button and Ctrl+Shift+D close and open the pane; the browser takes its side.
      await open("chooser");
      const toggle = page.getByTestId("chat-device");
      assert.equal(await toggle.getAttribute("aria-expanded"), "true");
      await toggle.click();
      await panel.waitFor({ state: "detached" });
      assert.equal(await toggle.getAttribute("aria-expanded"), "false");
      await page.keyboard.press("Control+Shift+D");
      await panel.waitFor();
      await panel.getByRole("button", { name: "Close the device" }).click();
      await panel.waitFor({ state: "detached" });

      // A narrow window: the pane covers the chat's work area instead of sitting beside it.
      await page.setViewportSize({ width: 900, height: 800 });
      await toggle.click();
      await panel.waitFor();
      assert.equal(await panel.getAttribute("data-full"), "", `${label}: full on a narrow window`);
      await axe(page, `${label} narrow`);
      await shot("narrow");
      await page.setViewportSize({ width: 1440, height: 900 });

      // Mobile turned off: no button and no pane.
      await page.goto(`${url}/?preview=device&theme=${theme}&state=off`);
      await page.getByTestId("chat-view").waitFor();
      assert.equal(
        await page.getByTestId("chat-device").count(),
        0,
        `${label}: no button when off`,
      );
      assert.equal(await page.getByTestId("device-panel").count(), 0, `${label}: no pane when off`);

      // Settings > Mobile: the switch, what agents get, and what is installed.
      await page.goto(`${url}/?preview=customize&theme=${theme}`);
      await page.getByRole("button", { name: "Mobile", exact: true }).click();
      const settings = page.getByTestId("mobile-settings");
      await settings.waitFor();
      assert.equal(await settings.getByRole("switch", { name: "Mobile" }).isChecked(), true);
      assert.equal(
        await settings
          .getByRole("list", { name: "Device tools agents get" })
          .getByRole("listitem")
          .count(),
        16,
        `${label}: sixteen tools`,
      );
      assert.match(await settings.getByTestId("mobile-android").textContent(), /^Set up\./);
      // It comes with Ghost: nothing to add or remove, only the switch.
      assert.equal(
        await settings.getByRole("button", { name: /^(Add|Remove|Install|Uninstall)/ }).count(),
        0,
        `${label}: no add or remove`,
      );
      await axe(page, `${label} settings`, "[data-testid=mobile-settings]");
      await settings.getByRole("switch", { name: "Mobile" }).uncheck();
      await until(
        async () => /Off for every agent/.test(await settings.textContent()),
        `${label}: off says what stops`,
      );
      assert.equal(
        await settings.getByRole("list", { name: "Device tools agents get" }).count(),
        0,
      );
      await page.screenshot({ path: resolve(out, `${engine}-${theme}-settings-off.png`) });

      assert.deepEqual(errors, [], `${label}: page errors`);
    } finally {
      await context.close();
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { chromium, webkit } = await import("playwright");
  const out = fileURLToPath(new URL("../../../target/device-panel/", import.meta.url));
  await mkdir(out, { recursive: true });
  for (const [engine, browserType] of Object.entries({ chromium, webkit })) {
    const browser = await browserType.launch();
    try {
      await checkDevice(browser, process.env.CHECK_URL ?? "http://localhost:1476", out, engine);
      console.log(
        `${engine}: the Device pane's setup, chooser, live input, phone consent and Settings > Mobile passed in both appearances`,
      );
    } finally {
      await browser.close();
    }
  }
}
