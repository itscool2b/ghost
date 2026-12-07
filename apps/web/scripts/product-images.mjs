/**
 * Regenerates the website's pictures of the app (apps/web/public/product) from the desktop app
 * itself: its development previews (fixtures only, no agent, no prompt, nothing fetched), in the
 * Main theme, dark, at 2x, encoded through Chromium's canvas into WebP. Nothing is drawn by hand:
 * every picture is the app as it renders. The previews' fixture project is called "auracode", the
 * app's first name; the pictures show it as "ghost", the repository's name.
 *
 * - window: a chat at work, its worked turn open, with the agent's terminal docked under it.
 * - changes: a turn's changes beside the chat, with a comment on one line.
 * - browser: the browser beside a chat, a part of the page picked to send to the agent.
 * - terminal: the agent's own commands in the terminal panel, its dev server still running.
 * - project: a project's page, its overview.
 * - environment: the same page's variables, a secret among them.
 * - dashboard: the board over every chat.
 *
 * Each picture's size goes into app/product-images.json, which the site reads for width and height.
 * Then the link-preview card (public/og.jpg, 1200x630): the home page's opening in miniature, the
 * statement over the window picture.
 *
 * Usage: node apps/web/scripts/product-images.mjs [--server http://127.0.0.1:1427] [--only name]
 *   [--png folder]   (--only og makes the card alone, from the window picture already there)
 * Without --server it starts the desktop's Vite on 127.0.0.1:1427 (strictPort) and stops it after.
 * --png also writes each capture as PNG into a folder of your choice, to look at.
 */
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import { LOGO_PATH, LOGO_VIEWBOX } from "../../../packages/ui/src/graphite/logoPaths.ts";

const { values } = parseArgs({
  options: {
    server: { type: "string" },
    only: { type: "string", multiple: true },
    png: { type: "string" },
  },
});
const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(web, "../..");
const desktop = resolve(root, "apps/desktop");
const out = resolve(web, "public/product");
const sizesFile = resolve(web, "app/product-images.json");
const url = values.server ?? "http://127.0.0.1:1427";
/** The Main theme (saved as "aura", its palette's first name) in dark. */
const LOOK = "theme=dark&palette=aura";

const wanted = (name) => !values.only || values.only.includes(name);
/** Whether any picture of the app is wanted, rather than only the card made from one. */
const shooting = !values.only || values.only.some((name) => name !== "og");

let server = null;
let output = "";
if (shooting && !values.server) {
  const require = createRequire(resolve(desktop, "package.json"));
  const vite = resolve(dirname(require.resolve("vite/package.json")), "bin/vite.js");
  server = spawn(
    process.execPath,
    [vite, "--host", "127.0.0.1", "--port", "1427", "--strictPort"],
    { cwd: desktop, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
  );
  for (const stream of [server.stdout, server.stderr])
    stream.on("data", (data) => {
      output = (output + data).slice(-8192);
    });
}

/**
 * Each picture: the window's size, how to bring the app to the state, and what to keep. `target`
 * is the element kept (the whole window without one). `width` is the WebP's width in pixels.
 */
const SHOTS = [
  {
    name: "window",
    viewport: { width: 1440, height: 900 },
    width: 2400,
    async stage(page) {
      await open(page, "preview=terminal-panel&agent=1&tabs=0&height=260&agents=lineup&roles=1");
      await page.locator(".terminal-panel-tab", { hasText: "pnpm dev" }).first().click();
      await page.waitForTimeout(600);
    },
  },
  {
    name: "changes",
    viewport: { width: 1280, height: 800 },
    width: 2560,
    async stage(page) {
      await open(page, "preview=settled");
      await page.getByRole("button", { name: "Changes", exact: true }).click();
      await page.getByRole("table", { name: "File line changes" }).waitFor();
      await page.getByRole("button", { name: "Comment on line 4" }).click();
      await page.keyboard.type("Keep the active chat in view when the list scrolls.");
      await page.keyboard.press("Enter");
      await page.getByTestId("diff-comment").first().waitFor();
      await page.waitForTimeout(400);
    },
  },
  {
    name: "browser",
    viewport: { width: 1280, height: 800 },
    width: 2560,
    async stage(page) {
      await open(page, "preview=browser&turn=1");
      await page.waitForFunction(() => window.browserFixture?.page()?.querySelector(".card"));
      await page.evaluate(() => window.browserFixture?.pick(".card:nth-child(2)"));
      await page
        .getByPlaceholder("What should change about this?")
        .fill("Make this the plan that stands out: most teams pick it.");
      await page.waitForTimeout(800);
    },
  },
  {
    name: "terminal",
    // Wide enough that the strip, shown across the page, is drawn near the size the window above
    // it is, not as a close-up.
    viewport: { width: 1600, height: 900 },
    width: 2560,
    async stage(page) {
      await open(page, "preview=terminal-panel&agent=1&tabs=1&height=320");
      await page.locator(".terminal-panel-tab", { hasText: "pnpm test" }).first().click();
      await page.waitForTimeout(600);
    },
    // The message box and the panel under it: what the agent ran, beside the chat.
    async clip(page) {
      const box = await page.locator(".chat-composer").first().boundingBox();
      const panel = await page.locator(".terminal-panel").first().boundingBox();
      const top = box.y - 24;
      return { x: panel.x, y: top, width: panel.width, height: panel.y + panel.height - top };
    },
  },
  {
    name: "project",
    viewport: { width: 1280, height: 800 },
    target: ".dashboard-panel",
    async stage(page) {
      await open(page, "preview=project", { composer: false });
      await page.locator(".dashboard-panel").waitFor();
      await page.waitForTimeout(600);
    },
  },
  {
    name: "environment",
    viewport: { width: 1280, height: 800 },
    target: ".dashboard-panel",
    async stage(page) {
      await open(page, "preview=project&tab=environment", { composer: false });
      await page.locator(".dashboard-panel").waitFor();
      await page.waitForTimeout(600);
    },
  },
  {
    name: "dashboard",
    // Tall enough that the board and its year of line edits fit whole.
    viewport: { width: 1440, height: 1120 },
    target: ".dashboard-panel",
    async stage(page) {
      await open(page, "preview=dashboard", { composer: false });
      await page.locator(".dashboard-panel").waitFor();
      await page.waitForTimeout(600);
    },
  },
];

await mkdir(out, { recursive: true });
if (values.png) await mkdir(values.png, { recursive: true });
// Under 2x emulation, headless Chromium's software WebGL draws xterm's glyphs at several times
// their size; without WebGL the terminal keeps its DOM renderer, which draws them as the app does.
const browser = await chromium.launch({
  headless: true,
  args: ["--disable-webgl", "--disable-webgl2"],
});
try {
  for (let attempt = 0; shooting; attempt++) {
    if (server && server.exitCode !== null) throw new Error(output);
    if (attempt > 150) throw new Error(`The desktop preview did not start at ${url}.\n${output}`);
    const ok = await fetch(`${url}/?preview=settled`).then(
      (response) => response.ok && (!server || /ready in/i.test(output)),
      () => false,
    );
    if (ok) break;
    await new Promise((done) => setTimeout(done, 100));
  }
  const sizes = {};
  for (const shot of SHOTS) {
    if (!wanted(shot.name)) continue;
    const context = await browser.newContext({
      viewport: shot.viewport,
      deviceScaleFactor: 2,
      reducedMotion: "reduce",
      colorScheme: "dark",
    });
    const page = await context.newPage();
    await shot.stage(page);
    await rename(page);
    await rest(page);
    const target = shot.target ? page.locator(shot.target).first() : null;
    const clip = shot.clip ? await shot.clip(page) : null;
    const capture = target
      ? await target.screenshot()
      : await page.screenshot(clip ? { clip } : {});
    // A kept element keeps its own corners; the whole window gets the site's one radius.
    const cssWidth = target
      ? await target.evaluate((node) => node.getBoundingClientRect().width)
      : (clip?.width ?? shot.viewport.width);
    const radius = target
      ? await target.evaluate((node) =>
          Number.parseFloat(getComputedStyle(node).borderTopLeftRadius),
        )
      : 12;
    const width = clip ? Math.round(clip.width * 2) : (shot.width ?? Math.round(cssWidth * 2));
    if (values.png) await writeFile(resolve(values.png, `${shot.name}.png`), capture);
    sizes[shot.name] = await encode(
      context,
      capture,
      `${shot.name}.webp`,
      width,
      (radius * width) / cssWidth,
    );
    await context.close();
  }
  if (Object.keys(sizes).length > 0) await record(sizes);
  if (wanted("og")) await socialCard();
} finally {
  await browser.close();
  server?.kill();
}

/** Opens a preview in the Main theme, dark, and waits until it has joined and its fonts are in. */
async function open(page, query, { composer = true } = {}) {
  await page.goto(`${url}/?${query}&${LOOK}`);
  if (composer) await page.getByTestId("composer-input").waitFor({ state: "attached" });
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(2, 2);
  await page.waitForTimeout(1200);
}

/** Nothing under the hand or focused: no hover fill, no focus ring, no tooltip. */
async function rest(page) {
  const { width, height } = page.viewportSize();
  await page.mouse.move(width - 1, height - 1);
  await page.evaluate(() =>
    document.activeElement instanceof HTMLElement ? document.activeElement.blur() : null,
  );
  await page.waitForTimeout(400);
}

/** The fixture project's old name, as the app is called now. */
async function rename(page) {
  await page.evaluate(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode())
      if (node.nodeValue?.includes("auracode"))
        node.nodeValue = node.nodeValue.replaceAll("auracode", "ghost");
  });
}

/**
 * Writes `capture` (a PNG) as WebP `width` px wide, its corners rounded to `radius` output px on a
 * transparent ground, so the page behind shows round them.
 */
async function encode(context, capture, name, width, radius) {
  const encoder = await context.newPage();
  const dataUrl = await encoder.evaluate(
    async ({ source, width, radius }) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = Math.round((width * image.height) / image.width);
      const context = canvas.getContext("2d");
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.beginPath();
      context.roundRect(0, 0, canvas.width, canvas.height, radius);
      context.clip();
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/webp", 0.9);
    },
    { source: `data:image/png;base64,${capture.toString("base64")}`, width, radius },
  );
  const bytes = Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
  await writeFile(resolve(out, name), bytes);
  const [w, h] = [width, Math.round((width * capture.readUInt32BE(20)) / capture.readUInt32BE(16))];
  console.log(`${name}: ${w}x${h}, ${bytes.length} bytes`);
  await encoder.close();
  return { width: w, height: h };
}

/** Writes the pictures' sizes into app/product-images.json, keeping those not taken this time. */
async function record(sizes) {
  const before = JSON.parse(await readFile(sizesFile, "utf8").catch(() => "{}"));
  const all = { ...before, ...sizes };
  const ordered = Object.fromEntries(
    SHOTS.filter((shot) => all[shot.name]).map((shot) => [shot.name, all[shot.name]]),
  );
  await writeFile(sizesFile, `${JSON.stringify(ordered, null, 2)}\n`);
}

/**
 * The link-preview card, 1200x630: the wing, the home page's statement in its two tones, and the
 * window picture under them, cut off by the card's foot, on the site's black. Geist comes from the
 * fonts package; nothing is fetched.
 */
async function socialCard() {
  const fonts = createRequire(resolve(root, "packages/ui/package.json"));
  const geist = await readFile(
    resolve(
      dirname(fonts.resolve("@fontsource-variable/geist/package.json")),
      "files/geist-latin-wght-normal.woff2",
    ),
  );
  const picture = await readFile(resolve(out, "window.webp"));
  const [vw, vh] = LOGO_VIEWBOX;
  // The wing's height from its width, set outright: a flex column leaves an SVG sized by its
  // viewBox alone with no height.
  const wing = { width: 64, height: Math.round((64 * vh) / vw) };
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    @font-face { font-family: Geist; font-weight: 100 900; src: url(data:font/woff2;base64,${geist.toString("base64")}) format("woff2"); }
    html, body { margin: 0; }
    body { box-sizing: border-box; width: 1200px; height: 630px; overflow: hidden; display: flex; flex-direction: column; align-items: center; padding-top: 56px; background: #000; color: #fff; font-family: Geist, sans-serif; -webkit-font-smoothing: antialiased; }
    svg { flex: none; width: ${wing.width}px; height: ${wing.height}px; }
    h1 { margin: 28px 0 0; font-size: 52px; line-height: 56px; font-weight: 500; letter-spacing: -0.045em; text-align: center; }
    h1 span { display: block; color: rgb(255 255 255 / 0.62); }
    figure { position: relative; margin: 44px 0 0; width: 1040px; border-radius: 12px; }
    figure img { display: block; width: 100%; height: auto; border-radius: inherit; }
    figure::after { content: ""; position: absolute; inset: 0; border-radius: inherit; box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.1); }
  </style></head><body>
    <svg viewBox="0 0 ${vw} ${vh}" aria-hidden="true"><path fill="#fff" fill-rule="evenodd" d="${LOGO_PATH}"/></svg>
    <h1>Every coding agent,<span>in one window.</span></h1>
    <figure><img src="data:image/webp;base64,${picture.toString("base64")}" alt=""></figure>
  </body></html>`;
  const context = await browser.newContext({
    viewport: { width: 1200, height: 630 },
    deviceScaleFactor: 1,
    colorScheme: "dark",
  });
  const page = await context.newPage();
  await page.setContent(html);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await document.querySelector("img").decode();
  });
  const bytes = await page.screenshot({ type: "jpeg", quality: 90 });
  await writeFile(resolve(web, "public/og.jpg"), bytes);
  if (values.png) await writeFile(resolve(values.png, "og.png"), await page.screenshot());
  console.log(`og.jpg: 1200x630, ${bytes.length} bytes`);
  await context.close();
}
