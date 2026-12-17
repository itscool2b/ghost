/**
 * Regenerates the website's pictures of the app (apps/web/public/product) from the desktop app
 * itself: its development previews (fixtures only, no agent, no prompt, nothing fetched), in the
 * dark themes at 3x or higher for published views, encoded through Chromium's canvas into WebP. Nothing is drawn by hand:
 * every picture is the app as it renders. The previews' fixture project is called "auracode", the
 * app's first name; the pictures show it as "ghost", the repository's name.
 *
 * - handoff, factory, team and report: a change of agent and three stages of one experiment.
 * - appearance: Ghost’s six colorways. gruvbox: its own theme preview. remote: the web client’s pending permission.
 * - window and terminal: a full desktop reference and the chat with its terminal for the gallery.
 * - sidebar: the Projects list, with one open chat.
 * - changes: the full diff card, with a comment on one line.
 * - browser: the browser beside a chat, a part of the page picked to send to the agent.
 * - project: a project's page, its overview.
 * - environment: the same page's variables, a secret among them.
 * - dashboard: the board over every chat.
 *
 * Each picture's size goes into app/product-images.json, which the site reads for width and height.
 * Then the link-preview card (public/og.jpg, 1200x630): the home page's opening in miniature, the
 * statement over the handoff, with the hand-drawn wing beside it.
 *
 * Usage: node apps/web/scripts/product-images.mjs [--server http://127.0.0.1:1427] [--only name]
 *   [--png folder]   (--only og makes the card alone, from the existing handoff picture)
 * Without --server it starts the desktop's Vite on 127.0.0.1:1427 (strictPort) and stops it after.
 * Run the web dev server on localhost:1429 for remote. Use --only to recapture a subset.
 * --png also writes each capture as PNG into a folder of your choice, to look at.
 */
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import {
  LOGO_EYE_PATHS,
  LOGO_OUTLINE_PATH,
  LOGO_PATH,
  LOGO_VIEWBOX,
} from "../../../packages/ui/src/graphite/logoPaths.ts";
import { contours, flight, shading, tracks } from "../app/home/flight.ts";
import { cadence } from "./cadence.mjs";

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
/** The Ghost theme (saved as "aura", its palette's first name) in dark. */
const DEFAULT_PALETTE = "aura";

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
const desktopSize = { width: 1440, height: 1180 };

async function handoff(page) {
  await open(page, "preview=settled&agents=lineup&connection=claude-stream", {
    palette: "gruvbox",
  });
}

async function chooseAgent(page) {
  await handoff(page);
  await page.locator(".chat-composer .chat-agent-pill summary").click();
  await page.getByTestId("agent-pill-choice").first().waitFor();
}

async function switchAgent(page) {
  await chooseAgent(page);
  await page.getByTestId("agent-pill-choice").filter({ hasText: "Codex" }).first().click();
  await page.getByTestId("pending-handoff").waitFor();
  await page.getByTestId("composer-input").fill("Fix the last layout check, then run it again.");
}

async function board(page) {
  await open(page, "preview=factory", { composer: false, palette: "obsidian" });
  await page.getByTestId("project-board").waitFor();
}

async function terminal(page) {
  await open(page, "preview=terminal-panel&agent=1&tabs=0&height=260&agents=lineup&roles=1");
  await page.locator(".terminal-panel-tab", { hasText: "pnpm dev" }).first().click();
  await page.waitForTimeout(600);
}

async function coordinator(page, report) {
  await board(page);
  await page.getByTestId("project-tab-agents").click();
  await page.getByRole("button", { name: "Open Coordinator's chat" }).click();
  const team = page.getByTestId("coordinator-team");
  await team.getByTestId("team-worker").first().waitFor();
  if (report) {
    await team
      .getByTestId("team-worker")
      .filter({ hasText: "runbook" })
      .locator(".g-card-open")
      .click();
    await team.getByText(/Rewrote docs/).waitFor();
    await team
      .getByText("View transcript")
      .evaluate((link) => link.scrollIntoView({ block: "end" }));
  }
}

// Clip the actual team card. Its intrinsic height keeps the unrelated test transcript out.
const teamPictures = ["team", "report"].flatMap((name) =>
  [false, true].map((compact) => ({
    name: compact ? `${name}-detail` : name,
    viewport: compact ? { width: 765, height: 1180 } : desktopSize,
    stage: (page) => coordinator(page, name === "report"),
    target:
      name === "report"
        ? '[data-testid="team-worker"]:has-text("runbook")'
        : '[data-testid="coordinator-team"]',
    scale: compact ? 4 : 3,
  })),
);

const SHOTS = [
  { name: "handoff", viewport: { width: 1020, height: 630 }, stage: handoff },
  {
    name: "picker",
    viewport: { width: 1020, height: 630 },
    stage: chooseAgent,
    target: ".chat-popover-panel:has(.chat-agent-menu)",
    scale: 4,
  },
  {
    name: "handoff-detail",
    viewport: { width: 796, height: 560 },
    async stage(page) {
      await switchAgent(page);
      // Narrow the real window after choosing, keeping both handoff actions in view.
      await page.setViewportSize({ width: 668, height: 580 });
    },
    scale: 4,
    clip: async () => ({ x: 263, y: 158, width: 390, height: 350 }),
  },
  {
    name: "factory",
    viewport: { width: 1120, height: 740 },
    async stage(page) {
      await board(page);
      await page.getByTestId("project-tab-agents").click();
      await page.getByRole("button", { name: "Open Coordinator's chat" }).waitFor();
    },
    target: ".overlay-panel",
  },
  {
    name: "factory-detail",
    viewport: desktopSize,
    scale: 5,
    stage: board,
    async clip(page) {
      const { x, y } = await page.getByTestId("project-board").boundingBox();
      return { x: x + 284, y: y - 8, width: 266, height: 190 };
    },
  },
  ...teamPictures,
  {
    name: "sidebar",
    viewport: { width: 1120, height: 800 },
    scale: 4,
    async stage(page) {
      await open(page, "preview=tour&sidebar&open", { palette: "gruvbox" });
      await page.getByTestId("project-menu").first().waitFor();
    },
    async clip(page) {
      const { y } = await page.locator(".chat-project-section").boundingBox();
      const { x, width } = await page.locator(".chat-sidebar").boundingBox();
      return { x, y: Math.floor(y) - 8, width, height: 256 };
    },
  },
  {
    name: "plan",
    viewport: desktopSize,
    async stage(page) {
      await open(page, "preview=plan", { composer: false });
      await page.getByRole("button", { name: "Accept plan" }).waitFor();
    },
    target: '[data-kind="plan-approval"][data-resolved="false"]',
  },
  {
    name: "gruvbox",
    viewport: { width: 1440, height: 1200 },
    async stage(page) {
      await open(page, "preview=settings&page=appearance", { composer: false, palette: "gruvbox" });
      await page
        .locator(".theme-stage-name")
        .filter({ hasText: "Gruvbox" })
        .waitFor({ timeout: 5000 });
    },
    target: ".theme-stage",
  },
  {
    name: "appearance",
    scale: 4,
    viewport: { width: 1440, height: 1200 },
    async stage(page) {
      await open(page, "preview=settings&page=appearance", { composer: false });
      await page.getByText("Obsidian", { exact: true }).first().waitFor();
    },
    async clip(page) {
      const { y } = await page.getByText("Obsidian", { exact: true }).first().boundingBox();
      return { x: 484, y: Math.round(y) - 425, width: 720, height: 475 };
    },
  },
  {
    name: "remote",
    viewport: { width: 390, height: 844 },
    async stage(page) {
      await page.goto("http://localhost:1429/remote?fixture&view=chat&theme=aura&appearance=dark");
      await page.getByRole("button", { name: "Allow once", exact: true }).waitFor();
      await page.evaluate(() => document.fonts.ready);
    },
  },
  {
    name: "window",
    scale: 2,
    viewport: { width: 1440, height: 900 },
    width: 2400,
    stage: terminal,
  },
  {
    name: "terminal",
    viewport: { width: 1152, height: 584 },
    target: ".chat-main",
    stage: terminal,
  },
  {
    name: "changes",
    viewport: { width: 1280, height: 800 },
    target: ".chat-diff",
    scale: 6,
    async stage(page) {
      await open(page, "preview=settled");
      await page.getByRole("button", { name: "Changes", exact: true }).click();
      await page.getByRole("table", { name: "File line changes" }).waitFor();
      await page.getByRole("button", { name: "Comment on line 4" }).click();
      await page.keyboard.type("Keep the active chat in view when the list scrolls.");
      await page.keyboard.press("Enter");
      await page.getByTestId("diff-comment").first().waitFor();
      // Widen the actual pane until the changed line fits, then take the card on its own.
      const grip = await page
        .getByRole("separator", { name: "Resize Changes panel" })
        .boundingBox();
      if (!grip) throw new Error("Changes panel resize handle is missing");
      const x = grip.x + grip.width / 2;
      const y = grip.y + grip.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x - 72, y, { steps: 8 });
      await page.mouse.up();
      await page.waitForTimeout(400);
      if (
        await page
          .locator(".chat-diff-scroll")
          .first()
          .evaluate((el) => el.scrollWidth > el.clientWidth)
      )
        throw new Error("The changed line would be clipped in the photograph");
    },
  },
  {
    name: "browser",
    scale: 4,
    viewport: { width: 1480, height: 900 },
    async stage(page) {
      await open(page, "preview=browser");
      const address = page.getByRole("combobox", { name: "Address and search" });
      await address.click();
      await address.fill("localhost:3104/cadence");
      await address.press("Enter");
      await page.getByRole("button", { name: "Reload", exact: true }).waitFor();
      if ((await address.inputValue()) !== "localhost:3104/cadence")
        throw new Error("The browser did not open the Cadence example.");
      await page.getByTestId("browser-annotate").click();
      await page.getByTestId("browser-annotate-hint").waitFor();
      const frame = page.locator("iframe[data-fixture-page]");
      await frame.waitFor();
      await page.waitForTimeout(250);
      // Load the example inside the preview's page, before Ghost freezes the selection.
      await frame.evaluate((el, html) => {
        el.srcdoc = html;
      }, cadence);
      await page.waitForFunction(() =>
        window.browserFixture?.page()?.querySelector("button.download"),
      );
      await page.evaluate(() => window.browserFixture.pick("button.download"));
      await page
        .getByTestId("browser-note")
        .getByRole("textbox")
        .fill("Show the file size on hover.");
      await page.waitForTimeout(800);
    },
    async clip(page) {
      const box = await page.locator(".browser-picture-frame img").boundingBox();
      const width = Math.floor(box.width),
        height = Math.round(width / 1.56);
      const toolbar = await page.locator(".browser-toolbar").boundingBox();
      const clip = { x: Math.round(box.x), y: Math.round(toolbar.y), width, height };
      for (const el of [
        page.locator(".browser-annotate-label"),
        page.locator(".browser-mark"),
        page.getByTestId("browser-note"),
      ]) {
        const bounds = await el.boundingBox();
        if (
          !bounds ||
          bounds.width <= 1 ||
          bounds.y < clip.y - 1 ||
          bounds.y + bounds.height > clip.y + height + 1 ||
          bounds.x < clip.x - 1 ||
          bounds.x + bounds.width > clip.x + width + 1
        )
          throw new Error(
            `Annotation falls outside the browser picture: ${JSON.stringify({ bounds, clip })}`,
          );
      }
      return clip;
    },
  },
  {
    name: "project",
    viewport: { width: 1152, height: 652 },
    target: ".overlay-panel",
    async stage(page) {
      await open(page, "preview=project", { composer: false });
      await page.locator(".overlay-panel").waitFor();
      await page.waitForTimeout(600);
    },
  },
  {
    name: "environment",
    viewport: { width: 1280, height: 800 },
    target: ".overlay-panel",
    async stage(page) {
      await open(page, "preview=project&tab=variables", { composer: false });
      await page.locator(".overlay-panel").waitFor();
      await page.waitForTimeout(600);
    },
  },
  {
    name: "dashboard",
    // Tall enough that the board and its year of line edits fit whole.
    viewport: { width: 1440, height: 1120 },
    target: ".overlay-panel",
    async stage(page) {
      await open(page, "preview=dashboard", { composer: false });
      await page.locator(".overlay-panel").waitFor();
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
    const scale = shot.scale ?? 3;
    const context = await browser.newContext({
      viewport: shot.viewport,
      deviceScaleFactor: scale,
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
    const width = shot.width ?? capture.readUInt32BE(16);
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

/** Opens a preview in dark mode and waits until it has joined and its fonts are in. */
async function open(page, query, { composer = true, palette = DEFAULT_PALETTE } = {}) {
  await page.goto(`${url}/?${query}&theme=dark&palette=${palette}`);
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
      return canvas.toDataURL("image/webp", 0.94);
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
 * The link-preview card, 1200x630: the home page's opening in miniature. The wordmark, the
 * headline in Geist, and under them the window picture standing on the site's
 * black inside its hairline, cut off by the card's foot, with the wing beside the headline. The faces come from the fonts packages; nothing is fetched.
 */
async function socialCard() {
  const face = async (from, name, file) => {
    const fonts = createRequire(resolve(from, "package.json"));
    const bytes = await readFile(
      resolve(dirname(fonts.resolve(`${name}/package.json`)), "files", file),
    );
    return bytes.toString("base64");
  };
  const geist = await face(
    resolve(root, "packages/ui"),
    "@fontsource-variable/geist",
    "geist-latin-wght-normal.woff2",
  );
  const picture = await readFile(resolve(out, "handoff.webp"));
  const [vw, vh] = LOGO_VIEWBOX;
  // The wing's height from its width, set outright: a flex row leaves an SVG sized by its viewBox
  // alone with no height.
  const wing = { width: 46, height: Math.round((46 * vh) / vw) };
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    @font-face { font-family: Geist; font-weight: 100 900; src: url(data:font/woff2;base64,${geist}) format("woff2"); }
    html, body { margin: 0; }
    body { box-sizing: border-box; width: 1200px; height: 630px; overflow: hidden; padding: 48px 72px 0; background: #000; color: #ededed; font-family: Geist, sans-serif; -webkit-font-smoothing: antialiased; }
    header { display: flex; align-items: center; gap: 12px; font-size: 26px; line-height: 28px; font-weight: 500; letter-spacing: -0.02em; }
    header svg { flex: none; width: ${wing.width}px; height: ${wing.height}px; }
    h1 { margin: 46px 0 0; font-size: 88px; line-height: 87px; font-weight: 400; letter-spacing: -0.06em; }
    figure { position: relative; margin: 42px 0 0; }
    figure img { display: block; width: 100%; height: auto; border-radius: 16px 16px 0 0; box-shadow: 0 0 0 1px rgb(255 255 255 / 0.09); }
    .flight { overflow: visible; position: absolute; top: 26px; right: 50px; width: 455px; transform: rotate(-4deg); }
  </style></head><body>
    <header><svg viewBox="0 0 ${vw} ${vh}" aria-hidden="true"><path fill="#fff" fill-rule="evenodd" d="${LOGO_PATH}"/></svg>Ghost</header>
    <h1>Many agents.<br>One window.</h1>
    <svg class="flight" viewBox="${flight.bounds}" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
      <filter id="pencil" x="-15%" y="-15%" height="130%" width="130%">
        <feTurbulence type="fractalNoise" baseFrequency=".012" numOctaves="2" seed="7" result="noise"/>
        <feDisplacementMap in="SourceGraphic" in2="noise" scale="7" xChannelSelector="R" yChannelSelector="G"/>
      </filter>
      <g transform="translate(522 220) scale(1.3)" stroke="white" stroke-width="1.6" opacity=".17">
        ${tracks.map(({ rx, ry, angle, opacity }) => `<ellipse rx="${rx}" ry="${ry}" transform="rotate(${angle})" opacity="${opacity}"/>`).join("")}
      </g>
      <path d="${flight.orbit + flight.guide}" stroke="#3c5e95" stroke-width="3"/>
      <g filter="url(#pencil)">
        <path d="${LOGO_OUTLINE_PATH}" stroke-width="7" fill="#000"/>
        <path d="${LOGO_EYE_PATHS.join("")}" fill="currentColor"/>
        <path d="${flight.crease + shading}" stroke-width="4"/>
        <path d="${contours}" stroke-width="3" opacity=".65"/>
      </g>
    </svg><figure>
      <img src="data:image/webp;base64,${picture.toString("base64")}" alt="">
    </figure>
  </body></html>`;
  const context = await browser.newContext({
    viewport: { width: 1200, height: 630 },
    deviceScaleFactor: 1,
    colorScheme: "dark",
  });
  try {
    const page = await context.newPage();
    await page.setContent(html);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await document.querySelector("img").decode();
    });
    const bytes = await page.screenshot({ type: "jpeg", quality: 95 });
    await writeFile(resolve(web, "public/og.jpg"), bytes);
    if (values.png) await writeFile(resolve(values.png, "og.png"), await page.screenshot());
    console.log(`og.jpg: 1200x630, ${bytes.length} bytes`);
  } finally {
    await context.close();
  }
}
