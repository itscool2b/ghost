/**
 * Measures the Device pane against a real Android device (docs/mobile.md "Measuring the pane"):
 * the pane's own code (the fixture page, `?preview=device&state=live`) draws the device's real
 * video, and its input goes to the real device. The device shows a page of this script's own in
 * its Chrome (reached through `adb reverse`): with a bar that moves every frame, for frames
 * painted a second, then a still page that flips from dark to light the moment a finger lands or
 * a key arrives, for the delay from a tap or a key in the pane to the first frame showing it.
 * Chrome must be past its first-run screens on the device.
 *
 * The stream is the one Ghost uses: the same pinned scrcpy server, started with the same options
 * as `ghost_devices::scrcpy::start`, its packets turned into the pane's packets as
 * `ghost_devices::manager::Viewer` does. Two things differ from the app, and the numbers say so:
 * adb's own `forward` carries the sockets (Ghost opens them inside adb's transport), and the
 * packets reach the page over a local HTTP stream instead of Tauri's channel, in Edge (the engine
 * of Windows' web view) driven by Playwright.
 *
 * Usage: node scripts/measure-device.mjs --serial emulator-5584 [--adb PATH] [--server URL]
 *   [--channel msedge] [--taps 20] [--seconds 5] [--headed]
 * `--server` is a running fixture server (`vite`), by default http://127.0.0.1:1476.
 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { connect } from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { median } from "./device-stream.mjs";

const { values } = parseArgs({
  options: {
    serial: { type: "string" },
    adb: { type: "string", default: "adb" },
    server: { type: "string", default: "http://127.0.0.1:1476" },
    channel: { type: "string", default: "msedge" },
    taps: { type: "string", default: "20" },
    seconds: { type: "string", default: "5" },
    headed: { type: "boolean", default: false },
  },
});
if (!values.serial) throw new Error("--serial is the device to measure (adb devices lists them)");
const serial = values.serial;
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const SERVER = resolve(root, "crates/ghost-devices/resources/scrcpy-server-v5.0.1");
const REMOTE = "/data/local/tmp/ghost-scrcpy-server.jar";
const CHAT = "device-fixture-chat";

function adb(...args) {
  return new Promise((done, fail) => {
    const child = spawn(values.adb, ["-s", serial, ...args], { windowsHide: true });
    let out = "";
    child.stdout.on("data", (data) => {
      out += data;
    });
    child.stderr.on("data", (data) => {
      out += data;
    });
    child.once("error", fail);
    child.once("exit", (code) =>
      code === 0 ? done(out.trim()) : fail(new Error(`adb ${args.join(" ")}: ${out}`)),
    );
  });
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** Reads exactly `length` bytes from a socket, in order. */
function reader(socket) {
  let buffered = Buffer.alloc(0);
  let wanted = null;
  socket.on("data", (data) => {
    buffered = Buffer.concat([buffered, data]);
    if (wanted && buffered.length >= wanted.length) {
      const { length, done } = wanted;
      wanted = null;
      const out = buffered.subarray(0, length);
      buffered = buffered.subarray(length);
      done(out);
    }
  });
  const ended = new Promise((_, fail) => socket.once("close", () => fail(new Error("closed"))));
  ended.catch(() => {});
  return (length) =>
    Promise.race([
      new Promise((done) => {
        if (buffered.length >= length) {
          const out = buffered.subarray(0, length);
          buffered = buffered.subarray(length);
          done(out);
        } else wanted = { length, done };
      }),
      ended,
    ]);
}

function open(port) {
  return new Promise((done, fail) => {
    const socket = connect(port, "127.0.0.1", () => done(socket));
    socket.once("error", fail);
  });
}

// Ghost's options (`scrcpy::Options::default`) and command line.
const scid = (Math.floor(Math.random() * 0x7fffffff) >>> 0).toString(16).padStart(8, "0");
await adb("push", SERVER, REMOTE);
const port = 27183 + Math.floor(Math.random() * 1000);
await adb("forward", `tcp:${port}`, `localabstract:scrcpy_${scid}`);
const server = spawn(
  values.adb,
  [
    "-s",
    serial,
    "shell",
    `CLASSPATH=${REMOTE} app_process / com.genymobile.scrcpy.Server 5.0.1 scid=${scid} ` +
      "log_level=warn audio=false tunnel_forward=true max_size=1280 video_bit_rate=6000000 " +
      "max_fps=60 clipboard_autosync=false",
  ],
  { windowsHide: true, stdio: ["ignore", "inherit", "inherit"] },
);

// In forward mode the server's first socket gets one byte once it accepted; until it listens,
// adb's forward accepts and closes at once.
let video;
let read;
for (let tries = 0; ; tries += 1) {
  const socket = await open(port);
  const next = reader(socket);
  try {
    await next(1);
    video = socket;
    read = next;
    break;
  } catch {
    socket.destroy();
    if (tries > 100) throw new Error("the scrcpy server never answered");
    await sleep(100);
  }
}
const control = await open(port);
control.on("data", () => {});
const name = (await read(64)).toString("utf8").replace(/\0.*$/s, "");
const codec = (await read(4)).toString("latin1");
if (codec !== "h264") throw new Error(`the device sends ${codec}, not h264`);

// The stream, as the pane's packets (`Viewer`), to every page that asks for it.
let size = null;
let received = 0;
const listeners = new Set();
(async () => {
  for (;;) {
    let head;
    try {
      head = await read(12);
    } catch {
      return;
    }
    const first = head.readBigUInt64BE(0);
    const second = head.readUInt32BE(8);
    let packet;
    if (first >> 63n === 1n) {
      size = { width: Number(first & 0xffffffffn), height: second };
      packet = Buffer.alloc(5);
      packet[0] = 1;
      packet.writeUInt16BE(size.width, 1);
      packet.writeUInt16BE(size.height, 3);
    } else {
      const data = await read(second);
      if (first & (1n << 62n)) packet = Buffer.concat([Buffer.from([2]), data]);
      else {
        received += 1;
        packet = Buffer.alloc(9 + data.length);
        packet[0] = first & (1n << 61n) ? 3 : 4;
        packet.writeBigUInt64BE(first & ((1n << 61n) - 1n), 1);
        data.copy(packet, 9);
      }
    }
    const framed = Buffer.alloc(4 + packet.length);
    framed.writeUInt32BE(packet.length, 0);
    packet.copy(framed, 4);
    for (const listener of listeners) listener.write(framed);
  }
})();

// scrcpy's control messages, as `scrcpy.rs` writes them.
const FINGER = 0xfffffffffffffffen;
function touch(phase, x, y) {
  if (!size) return;
  const out = Buffer.alloc(32);
  out[0] = 2;
  out[1] = { down: 0, up: 1, move: 2 }[phase];
  out.writeBigUInt64BE(FINGER, 2);
  out.writeUInt32BE(x, 10);
  out.writeUInt32BE(y, 14);
  out.writeUInt16BE(size.width, 18);
  out.writeUInt16BE(size.height, 20);
  out.writeUInt16BE(phase === "up" ? 0 : 0xffff, 22);
  control.write(out);
}
const KEYS = { home: 3, back: 4, recents: 187, enter: 66, delete: 67 };
function key(name) {
  const code = KEYS[name];
  if (code === undefined) return;
  for (const up of [0, 1]) {
    const out = Buffer.alloc(14);
    out[0] = 0;
    out[1] = up;
    out.writeUInt32BE(code, 2);
    control.write(out);
  }
}
function text(value) {
  const bytes = Buffer.from(value, "utf8");
  const out = Buffer.alloc(5 + bytes.length);
  out[0] = 1;
  out.writeUInt32BE(bytes.length, 1);
  bytes.copy(out, 5);
  control.write(out);
}

/**
 * The page the device shows, in its own Chrome: a dark screen that turns light (and back) the
 * moment a finger lands or a key arrives, and with `?animate` a bar that moves every frame.
 */
const DEVICE_PAGE = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;background:#111;touch-action:none;overflow:hidden}
#bar{position:fixed;left:0;right:0;top:0;height:120px;background:#eee;will-change:transform}</style>
<body><script>
let light = false;
const flip = () => { light = !light; document.body.style.background = light ? "#eee" : "#111"; };
addEventListener("pointerdown", flip);
addEventListener("keydown", flip);
if (location.pathname.includes("animate")) {
  const bar = document.createElement("div");
  bar.id = "bar";
  document.body.append(bar);
  const step = (now) => {
    bar.style.transform = "translateY(" + ((now / 3) % (innerHeight - 120)) + "px)";
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
</script>`;

const http = createServer((request, response) => {
  response.setHeader("access-control-allow-origin", "*");
  if (request.url?.startsWith("/device")) {
    response.writeHead(200, { "content-type": "text/html", "cache-control": "no-store" });
    response.end(DEVICE_PAGE);
    return;
  }
  if (request.url === "/stream") {
    response.writeHead(200, { "content-type": "application/octet-stream" });
    listeners.add(response);
    request.on("close", () => listeners.delete(response));
    // A viewer that has just arrived needs a configuration and a key frame (RESET_VIDEO).
    control.write(Buffer.from([17]));
    return;
  }
  response.writeHead(404).end();
});
await new Promise((done) => http.listen(0, "127.0.0.1", done));
const httpPort = http.address().port;
const streamUrl = `http://127.0.0.1:${httpPort}/stream`;
// The device reaches the page on its own localhost.
await adb("reverse", `tcp:${httpPort}`, `tcp:${httpPort}`);
const showOnDevice = async (query) => {
  await adb(
    "shell",
    "am",
    "start",
    "-W",
    "-n",
    "com.android.chrome/com.google.android.apps.chrome.Main",
    "-a",
    "android.intent.action.VIEW",
    "-d",
    `http://127.0.0.1:${httpPort}/device${query}`,
  );
  await sleep(2500);
};

const { chromium } = await import("playwright");
// Headless, the window paints as often as it can (about 240 a second here); a real window keeps
// to the display's refresh, so `--headed` opens one, off the screen's edge.
const browser = await chromium.launch({
  channel: values.channel === "chromium" ? undefined : values.channel,
  headless: !values.headed,
  // A window off the screen would count as hidden and paint less, so that is turned off.
  args: values.headed
    ? [
        "--window-position=-3000,0",
        "--disable-features=CalculateNativeWinOcclusion",
        "--disable-backgrounding-occluded-windows",
      ]
    : [],
});
const results = { device: name, serial, channel: values.channel, headed: values.headed };
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.exposeBinding("deviceInput", (_source, call) => {
    if (call.kind === "touch") touch(call.phase, call.x, call.y);
    else if (call.kind === "key") key(call.key);
    else if (call.kind === "text") text(call.text);
  });
  await page.goto(`${values.server}/?preview=device&state=live&theme=dark`);
  await page.waitForFunction((chat) => window.deviceFixture?.watching.has(chat), CHAT);
  results.renderer = await page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl");
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "unknown";
  });
  // The fixture's input goes to the device as well.
  await page.evaluate(() => {
    const fixture = window.deviceFixture;
    const touch = fixture.touch.bind(fixture);
    const key = fixture.key.bind(fixture);
    const text = fixture.text.bind(fixture);
    fixture.touch = (chat, phase, x, y) => {
      window.deviceInput({ kind: "touch", phase, x, y });
      return touch(chat, phase, x, y);
    };
    fixture.key = (chat, value) => {
      window.deviceInput({ kind: "key", key: value });
      return key(chat, value);
    };
    fixture.text = (chat, value) => {
      window.deviceInput({ kind: "text", text: value });
      return text(chat, value);
    };
  });
  await page.evaluate(
    async ({ url, chat }) => {
      const push = window.deviceFixture.watching.get(chat);
      const body = (await fetch(url)).body.getReader();
      let buffered = new Uint8Array(0);
      (async () => {
        for (;;) {
          const { value, done } = await body.read();
          if (done) return;
          const joined = new Uint8Array(buffered.length + value.length);
          joined.set(buffered);
          joined.set(value, buffered.length);
          buffered = joined;
          let at = 0;
          while (buffered.length - at >= 4) {
            const length = new DataView(buffered.buffer, at).getUint32(0);
            if (buffered.length - at - 4 < length) break;
            push(buffered.slice(at + 4, at + 4 + length));
            at += 4 + length;
          }
          buffered = buffered.slice(at);
        }
      })();
    },
    { url: streamUrl, chat: CHAT },
  );
  const canvas = page.getByTestId("device-canvas");
  await page.waitForFunction(() => {
    const element = document.querySelector("[data-testid=device-canvas]");
    return element && element.width > 0;
  });
  results.video = size;

  // Frames painted a second while the device's page animates every frame.
  const seconds = Number(values.seconds);
  await showOnDevice("-animate");
  const before = received;
  const started = Date.now();
  await page.evaluate(() => window.ghostScreenProbe.start());
  await sleep(seconds * 1000);
  const [animated] = await page.evaluate(() => window.ghostScreenProbe.stop());
  const refresh = await page.evaluate(
    () =>
      new Promise((done) => {
        let frames = 0;
        let first = 0;
        const tick = (now) => {
          if (first === 0) first = now;
          else frames += 1;
          if (now - first < 1000) requestAnimationFrame(tick);
          else done((frames / (now - first)) * 1000);
        };
        requestAnimationFrame(tick);
      }),
  );
  const { delays: _, unanswered: __, inPaneMs, ...counts } = animated;
  results.animation = {
    ...counts,
    inPaneMedianMs: median(inPaneMs),
    inPaneWorstMs: Math.max(...inPaneMs),
    streamFps: ((received - before) * 1000) / (Date.now() - started),
    windowRefresh: refresh,
  };

  // Input to the first frame that shows the device's answer: the page flips from dark to light
  // the moment a finger lands or a key arrives. Taps through the pane's canvas, then keys.
  await showOnDevice("-still");
  const box = await canvas.boundingBox();
  const answer = async (send) => {
    await page.evaluate(() => window.ghostScreenProbe.start());
    const count = Number(values.taps);
    for (let index = 0; index < count; index += 1) {
      await send(index);
      await sleep(700);
    }
    const [reading] = await page.evaluate(() => window.ghostScreenProbe.stop());
    const delays = reading.delays;
    return {
      count,
      answered: delays.length,
      unanswered: reading.unanswered,
      medianMs: median(delays),
      bestMs: Math.min(...delays),
      worstMs: Math.max(...delays),
      delays: delays.map((delay) => Math.round(delay)),
      inPaneMedianMs: median(reading.inPaneMs),
    };
  };
  results.taps = await answer(async (index) => {
    await page.mouse.move(
      box.x + box.width * (0.3 + 0.04 * (index % 10)),
      box.y + box.height * 0.6,
    );
    await page.mouse.down();
    await sleep(80);
    await page.mouse.up();
  });
  await canvas.focus();
  results.keys = await answer(() => page.keyboard.press("x"));
} finally {
  await browser.close();
  http.close();
  control.destroy();
  video?.destroy();
  server.kill();
  await adb("forward", "--remove", `tcp:${port}`).catch(() => {});
  await adb("reverse", "--remove", `tcp:${httpPort}`).catch(() => {});
}
console.log(JSON.stringify(results, null, 2));
process.exit(0);
