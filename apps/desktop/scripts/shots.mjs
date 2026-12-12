/**
 * Pictures of every preview surface, for looking at a change before it is called done
 * (docs/developing-in-ghost.md, "Looks"). It asserts nothing. Each run writes
 * target/shots/<label>/<surface>-<theme>.png and then target/shots/index.html, a sheet that sets
 * every label found there side by side, so a "before" and an "after" can be read as pairs.
 *
 *   node apps/desktop/scripts/shots.mjs --label before
 *   node apps/desktop/scripts/shots.mjs --label after --only settings,remote
 *   node apps/desktop/scripts/shots.mjs --label obsidian --palette obsidian --themes dark
 *
 * `--only` takes surface names or their beginnings. `--palette` is a theme id (lib/appearance.ts).
 */
import { spawn } from "node:child_process";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at === -1 ? fallback : args[at + 1];
};
const label = flag("label", "now");
const only = (flag("only", "") || "").split(",").filter(Boolean);
const themes = flag("themes", "dark,light").split(",").filter(Boolean);
const palette = flag("palette", "");
const port = Number(flag("port", "1481"));
const workers = Number(flag("workers", "4"));

const WIDE = { width: 1440, height: 900 };
const TALL = { width: 1440, height: 1700 };

const press = (name) => async (page) => {
  await page.getByRole("button", { name, exact: true }).first().click();
  await page.getByRole("dialog").first().waitFor();
};

/** One step after another. */
const then =
  (...steps) =>
  async (page) => {
    for (const step of steps) await step(page);
  };

/** A tab of Remote access (Devices, Bots, Automations), by its name. */
const tab = (name) => (page) => page.getByRole("tab", { name: new RegExp(`^${name}`) }).click();

/** A button inside the open dialog, by its name. */
const inDialog = (name) => (page) =>
  page.getByRole("dialog").getByRole("button", { name, exact: true }).click();

/** A row that opens, by the name it wears. */
const open = (name) => (page) =>
  page
    .getByRole("button", { name: new RegExp(`^${name}`), expanded: false })
    .first()
    .click();

/** A picker or menu of the chat, opened by the name its button wears (or the name's end). */
const picker = (name) => (page) =>
  page
    .locator(`summary[aria-label="${name}"], summary[aria-label$="${name}"]`)
    .locator("visible=true")
    .first()
    .click();

/** A key in the shape Anthropic gives them, put together here so no file holds one whole. */
const pastedKey = ["sk", "ant", "api03", "Q".repeat(44) + "w".repeat(44)].join("-");

/** The message box's "+" menu, its variable dialog, and a key pasted into the box. */
const composerMenu = picker("Add to message");
const composerDialog = then(composerMenu, async (page) => {
  await page.getByTestId("composer-variable").click();
  await page.getByTestId("variable-dialog").waitFor();
});
const composerKey = async (page) => {
  const box = page.getByTestId("composer-input");
  await box.focus();
  await page.evaluate((text) => {
    const data = new DataTransfer();
    data.setData("text/plain", text);
    document.activeElement?.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, pastedKey);
  await box.fill(`Use this key: ${pastedKey}`);
  await page.getByTestId("composer-secret").waitFor();
};

/** Onboarding, walked to the step whose heading starts with `heading`. */
const ONBOARDING = [
  ["Get started", /^Found 3 agents\./],
  ["Continue", /^Bring your assistant\./],
  ["Continue", /^Build phone apps\./],
  ["Continue", /^Add a first project\./],
];
const onboarding = (count) => async (page) => {
  await page.getByRole("button", { name: "Get started" }).waitFor();
  for (const [button, heading] of ONBOARDING.slice(0, count)) {
    await page.getByRole("button", { name: button, exact: true }).click();
    await page.getByRole("heading", { name: heading }).waitFor();
  }
};

const SETTINGS_PAGES = [
  "general",
  "appearance",
  "chats",
  "voice",
  "shortcuts",
  "agents",
  "plugins",
  "browser",
  "mobile",
  "game",
  "terminal",
  "instructions",
  "memory",
  "experiments",
  "remote",
  "privacy",
  "about",
];

const CHAT_MODES = [
  "settled",
  "streaming",
  "thinking",
  "permission",
  "plan",
  "error",
  "new",
  "diff",
  "recorded-thinking",
  "recorded-tools",
  "terminal-panel",
  "missing-worktree",
  "tasks",
  "tasks-many",
  "working-long",
  "tool-details",
  "rich-answer",
  "file-links",
  "long-output",
  "long-prompt",
  "memory-prompt",
  "memory-notes",
  "focus-group",
  "new-worktree",
  "new-offline",
  "new-setup",
  "new-unavailable",
  "new-plain",
  "queue-starting",
  "queue-working",
  "queue-stalled",
  "queue-finishing",
  "queue-answer",
  "queue-held",
  "queue-failed",
  "queue-missing",
];

const OTHER_MODES = [
  "project-chat",
  "customize",
  "project-memory",
  "header-labels",
  "setup-recovery",
  "plugins",
  "plugins-pi",
  "plugins-update",
  "plugins-failed",
  "plugins-progressive",
  "tour",
  "agent-marks",
  "accounts",
  "images",
  "questions",
  "factory",
  "dashboard",
  "project",
  "opening",
  "agent-updates",
  "browser",
  "device",
  "game",
  "canvas",
  "terminal-chat",
  "dictation",
  "steering",
  "worktree-setup",
  "profiles",
  "chat-dialogs",
  "project-tools",
  "git",
  "git-missing",
  "git-conflict",
  "chat-options",
  "instructions",
  "delete-data",
  "setup",
  "agents",
  "agents-installing",
  "new-project",
  "project-settings",
  "clone",
  "clone-running",
  "clone-error",
];

const REMOTE = "preview=settings&page=remote&remote=on";

/** name, query, and optionally: tall (also taken at full height) and steps (run before the picture). */
const SURFACES = [
  ...CHAT_MODES.map((mode) => ({ name: `chat-${mode}`, query: `preview=${mode}` })),
  {
    name: "chat-tools-open",
    query: "preview=tool-details",
    // Every call of the turn opened, so each kind (a read, a search, a fetch, an edit, a command,
    // an MCP call) is seen as it reads when someone looks inside.
    steps: async (page) => {
      await page.getByTestId("tool-group").filter({ hasText: "browsed 2 pages" }).click();
      await page.evaluate(() => {
        for (const summary of document.querySelectorAll(".chat-tool-head")) {
          const details = summary.parentElement;
          if (details && !details.open) summary.click();
        }
      });
    },
    tall: true,
  },
  { name: "menu-chat", query: "preview=settled", steps: picker("Chat details and controls") },
  { name: "menu-add", query: "preview=settled", steps: picker("Add to message") },
  { name: "menu-access", query: "preview=settled", steps: picker("Access level") },
  { name: "menu-mode", query: "preview=settled", steps: picker("Working mode") },
  {
    name: "menu-agent",
    query: "preview=settled",
    // Its name is its own text, with the state for a screen reader: no aria-label to go by.
    steps: (page) =>
      page
        .locator("summary")
        .filter({ hasText: /Agent$/ })
        .first()
        .click(),
  },
  {
    name: "menu-account",
    query: "preview=settled",
    steps: (page) => page.locator('summary[aria-label^="Account"]').first().click(),
  },
  {
    name: "menu-model",
    query: "preview=settled",
    steps: (page) => page.locator('summary[aria-label*="Model and"]').first().click(),
  },
  {
    name: "search",
    query: "preview=settled",
    steps: (page) => page.getByRole("button", { name: "Search", exact: true }).click(),
  },
  {
    name: "changes",
    query: "preview=diff",
    steps: (page) => page.getByRole("button", { name: "Changes", exact: true }).click(),
  },
  {
    name: "sidebar-collapsed",
    query: "preview=settled",
    steps: (page) => page.getByRole("button", { name: "Collapse sidebar", exact: true }).click(),
  },
  {
    name: "browser-history",
    query: "preview=browser",
    steps: async (page) => {
      await page.locator(".browser-menu > summary").click();
      await page.locator(".browser-menu").getByRole("button", { name: "History" }).click();
      await page.getByTestId("browser-history").waitFor();
    },
  },
  {
    name: "browser-start",
    query: "preview=browser",
    steps: async (page) => {
      await page.getByRole("button", { name: "New tab", exact: true }).click();
      await page.getByTestId("browser-start").waitFor();
    },
  },
  {
    name: "browser-suggest",
    query: "preview=browser",
    steps: async (page) => {
      await page.getByRole("button", { name: "New tab", exact: true }).click();
      await page.getByTestId("browser-start").waitFor();
      await page.getByRole("combobox", { name: "Address and search" }).pressSequentially("lo");
    },
  },
  { name: "whats-new", query: "preview=settled&whats-new=update" },
  { name: "quit", query: "preview=settled&quit" },
  { name: "setup-welcome", query: "preview=setup", steps: onboarding(0) },
  { name: "setup-agents", query: "preview=setup", steps: onboarding(1) },
  { name: "setup-assistant", query: "preview=setup", steps: onboarding(2) },
  { name: "setup-phone", query: "preview=setup", steps: onboarding(3) },
  { name: "setup-project", query: "preview=setup", steps: onboarding(4) },
  ...OTHER_MODES.map((mode) => ({ name: mode, query: `preview=${mode}` })),
  // The lists with nothing in them yet, each with its drawing.
  { name: "project-memory-empty", query: "preview=project-memory&notes=0", tall: true },
  { name: "customize-empty", query: "preview=customize&agents=0" },
  ...SETTINGS_PAGES.map((page) => ({
    name: `settings-${page}`,
    query: `preview=settings&page=${page}`,
    tall: true,
  })),
  // A project: its heading's menu, each tab of its page, and Software Factory over the window.
  {
    name: "project-heading-menu",
    query: "preview=factory&closed",
    steps: (page) => page.getByTestId("project-menu").click(),
  },
  { name: "project-chats", query: "preview=project&tab=chats" },
  { name: "project-variables", query: "preview=project&tab=variables" },
  {
    name: "project-variables-unavailable",
    query: "preview=project&case=unavailable&tab=variables",
  },
  { name: "project-factory-section", query: "preview=project&factory" },
  { name: "factory-empty", query: "preview=factory&case=empty" },
  { name: "factory-paused", query: "preview=factory&case=paused" },
  { name: "factory-task", query: "preview=factory&task" },
  ...["Agents", "Context", "Decisions", "Routines"].map((name) => ({
    name: `factory-${name.toLowerCase()}`,
    query: "preview=factory",
    steps: tab(name),
  })),
  { name: "factory-off", query: "preview=factory&off" },
  { name: "settings-factory", query: "preview=settings&factory&page=factory", tall: true },
  { name: "composer-variables", query: "preview=composer-variables", steps: composerMenu },
  { name: "composer-variables-dialog", query: "preview=composer-variables", steps: composerDialog },
  { name: "composer-variables-key", query: "preview=composer-variables", steps: composerKey },
  // The account a chat runs on, near its limit and past it.
  { name: "chat-usage-near", query: "preview=settled&usage=near" },
  {
    name: "menu-account-near",
    query: "preview=settled&usage=near",
    steps: (page) => page.locator('summary[aria-label^="Account"]').first().click(),
  },
  { name: "queue-limited", query: "preview=queue-limited&agents=lineup" },
  { name: "remote-signed-out", query: `${REMOTE}&account=out`, tall: true },
  { name: "remote-free", query: `${REMOTE}&account=free`, tall: true },
  { name: "remote-plus", query: `${REMOTE}&account=plus`, tall: true },
  { name: "remote-late", query: `${REMOTE}&account=late`, tall: true },
  { name: "remote-full", query: `${REMOTE}&account=full&plan=full`, tall: true },
  { name: "remote-over", query: `${REMOTE}&account=free&plan=over`, tall: true },
  { name: "remote-paywall-later", query: `${REMOTE}&account=free&paywall=later`, tall: true },
  { name: "remote-billing-off", query: `${REMOTE}&account=free&billing=off`, tall: true },
  { name: "remote-off", query: "preview=settings&page=remote&account=plus", tall: true },
  { name: "remote-bots", query: `${REMOTE}&account=plus`, steps: tab("Bots"), tall: true },
  {
    name: "remote-bots-none",
    query: "preview=settings&page=remote&account=plus",
    steps: tab("Bots"),
    tall: true,
  },
  {
    name: "remote-automations",
    query: `${REMOTE}&account=plus`,
    steps: tab("Automations"),
    tall: true,
  },
  {
    name: "remote-automations-none",
    query: "preview=settings&page=remote&account=plus",
    steps: tab("Automations"),
    tall: true,
  },
  { name: "remote-device-open", query: `${REMOTE}&account=plus`, steps: open("Travel") },
  {
    name: "remote-bot-open",
    query: `${REMOTE}&account=plus`,
    steps: then(tab("Bots"), open("Grok Bot")),
  },
  {
    name: "remote-automation-open",
    query: `${REMOTE}&account=plus`,
    steps: then(tab("Automations"), open("CI failures")),
  },
  {
    name: "remote-link-a-bot",
    query: `${REMOTE}&account=plus`,
    steps: then(tab("Bots"), press("Link a bot")),
  },
  {
    name: "remote-link-a-bot-2",
    query: `${REMOTE}&account=plus`,
    steps: then(tab("Bots"), press("Link a bot"), inDialog("Next")),
  },
  {
    name: "remote-link-a-bot-3",
    query: `${REMOTE}&account=plus`,
    steps: then(tab("Bots"), press("Link a bot"), inDialog("Next"), inDialog("Next")),
  },
  {
    name: "remote-link-a-bot-4",
    query: `${REMOTE}&account=plus`,
    steps: then(
      tab("Bots"),
      press("Link a bot"),
      inDialog("Next"),
      inDialog("Next"),
      inDialog("Create link"),
      (page) => page.getByRole("textbox", { name: "Bot address" }).waitFor(),
    ),
  },
  {
    name: "remote-link-hermes",
    query: `${REMOTE}&account=plus`,
    steps: then(
      tab("Bots"),
      press("Link a bot"),
      (page) => page.getByRole("dialog").getByRole("radio", { name: "Hermes" }).check(),
      inDialog("Next"),
      inDialog("Next"),
      inDialog("Create link"),
      (page) => page.getByRole("textbox", { name: "Command for Hermes" }).waitFor(),
    ),
  },
  {
    name: "remote-call-back",
    query: `${REMOTE}&account=plus`,
    steps: then(tab("Bots"), open("Grok Bot"), (page) =>
      page.getByTestId("remote-bot-callback").click(),
    ),
  },
  { name: "remote-pair-a-device", query: `${REMOTE}&account=plus`, steps: press("Pair a device") },
  {
    name: "remote-paired",
    query: `${REMOTE}&account=plus`,
    steps: then(press("Pair a device"), (page) =>
      page.evaluate(() => window.remoteFixture.pairDevice("Pixel (Chrome)")),
    ),
  },
  {
    name: "remote-new-automation",
    query: `${REMOTE}&account=plus`,
    steps: then(tab("Automations"), press("New automation")),
  },
  {
    name: "remote-ghost-plus",
    query: `${REMOTE}&account=free`,
    steps: (page) => page.getByTestId("account-upgrade").click(),
  },
];

const wanted = SURFACES.filter(
  (surface) => only.length === 0 || only.some((part) => surface.name.startsWith(part)),
);
if (wanted.length === 0) {
  console.error(`No surface matches --only ${only.join(",")}`);
  process.exit(1);
}

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const origin = `http://127.0.0.1:${port}`;
const root = resolve(app, "../../target/shots");
const out = resolve(root, label);
const server = spawn(
  process.execPath,
  [
    resolve(dirname(require.resolve("vite/package.json")), "bin/vite.js"),
    "--host",
    "127.0.0.1",
    "--port",
    String(port),
    "--strictPort",
  ],
  { cwd: app, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
);
let output = "";
for (const stream of [server.stdout, server.stderr])
  stream.on("data", (part) => {
    output = (output + part).slice(-8192);
  });

// Sheets fade in and controls settle their colours: wait for every finite animation, but never
// for long, since a surface that keeps one running is still worth a picture.
const settle = async (page) => {
  await page.evaluate(() => document.fonts.ready);
  await page
    .waitForFunction(
      () =>
        document
          .getAnimations()
          .every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity),
      null,
      { timeout: 4000 },
    )
    .catch(() => {});
  await page.waitForTimeout(250);
};

const failures = [];
async function take(context, surface, theme) {
  const page = await context.newPage();
  try {
    await page.route("**/*", (route) =>
      new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort(),
    );
    const address = `${origin}/?${surface.query}&theme=${theme}${palette ? `&palette=${palette}` : ""}`;
    await page.goto(address, { waitUntil: "load", timeout: 60_000 });
    await page.waitForFunction(() => (document.getElementById("root")?.childElementCount ?? 0) > 0);
    await settle(page);
    if (surface.steps) {
      await surface.steps(page);
      // A click leaves the pointer where it was, over whatever the next view puts there.
      await page.mouse.move(0, 0);
      await settle(page);
    }
    await page.screenshot({ path: resolve(out, `${surface.name}-${theme}.png`) });
    if (surface.tall) {
      await page.setViewportSize(TALL);
      await settle(page);
      await page.screenshot({ path: resolve(out, `${surface.name}-tall-${theme}.png`) });
    }
  } catch (error) {
    failures.push(`${surface.name} (${theme}): ${String(error.message ?? error).split("\n")[0]}`);
  } finally {
    await page.close();
  }
}

/** One sheet over every label in target/shots: a row per picture, a column per label. */
async function sheet() {
  const labels = [];
  const names = new Set();
  const held = new Map();
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const files = (await readdir(resolve(root, entry.name))).filter((file) =>
      file.endsWith(".png"),
    );
    if (files.length === 0) continue;
    labels.push(entry.name);
    held.set(entry.name, new Set(files));
    for (const file of files) names.add(file);
  }
  labels.sort((a, b) => (a === "before" ? -1 : b === "before" ? 1 : a.localeCompare(b)));
  const rows = [...names]
    .sort()
    .map(
      (file) =>
        `<section id="${file}"><h2>${file.replace(/\.png$/, "")}</h2><div>${labels
          .map((name) =>
            held.get(name).has(file)
              ? `<figure><figcaption>${name}</figcaption><a href="${name}/${file}"><img loading="lazy" src="${name}/${file}" alt=""></a></figure>`
              : `<figure><figcaption>${name}</figcaption><p>none</p></figure>`,
          )
          .join("")}</div></section>`,
    )
    .join("\n");
  await writeFile(
    resolve(root, "index.html"),
    `<!doctype html><meta charset="utf-8"><title>Ghost shots</title><style>
body{margin:24px;background:#222;color:#ddd;font:13px system-ui}
h2{font-size:13px;font-weight:500;margin:28px 0 8px}
section>div{display:flex;gap:12px;align-items:flex-start}
figure{margin:0;flex:1;min-width:0}
figcaption{color:#999;margin-bottom:4px}
img{display:block;width:100%;border:1px solid #444}
</style>
${rows}
`,
  );
}

try {
  await mkdir(out, { recursive: true });
  let ready = false;
  for (let i = 0; i < 300; i++) {
    if (server.exitCode !== null) throw new Error(output);
    try {
      ready = (await fetch(origin)).ok;
    } catch {}
    if (ready) break;
    await new Promise((done) => setTimeout(done, 100));
  }
  if (!ready) throw new Error(output || "vite did not start");
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: WIDE, reducedMotion: "no-preference" });
    const queue = wanted.flatMap((surface) => themes.map((theme) => [surface, theme]));
    let done = 0;
    await Promise.all(
      Array.from({ length: workers }, async () => {
        for (let job = queue.shift(); job; job = queue.shift()) {
          await take(context, job[0], job[1]);
          done += 1;
          if (done % 20 === 0) console.log(`${done} taken`);
        }
      }),
    );
    console.log(`${done} surfaces taken into ${out}`);
  } finally {
    await browser.close();
  }
  await sheet();
  if (failures.length > 0) {
    console.log(`${failures.length} could not be taken:`);
    for (const line of failures) console.log(`  ${line}`);
  }
} finally {
  server.kill();
}
