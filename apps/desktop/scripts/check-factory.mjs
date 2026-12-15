/**
 * Software Factory (an experiment) on the real sidebar and over the window, with a synthetic
 * project (`?preview=factory`, src/dev/coordinatorFixture.ts): nothing of it shows while the
 * experiment is off; its sidebar row opens it over the window and focus goes back to the row when
 * it closes; a task starts the coordinator, and the next goes to it; the mode changes what each
 * kind of work runs on; Escape in a dialog inside it closes only that dialog, and Escape with a
 * task typed asks before anything is lost; tasks are added, edited, moved by drag and by the
 * dialog, and deleted; the agents list says what each chat runs on and why, and opens it; the
 * brief and a Context file are edited, a save over an agent's newer write is refused, an earlier
 * version is restored; decisions are recorded and taken back; routines are added, switched off
 * and removed; Pause and Resume say what they do; what Ghost sent a chat folds by who sent it, so
 * a message the person typed with the marker stays theirs; a project to switch to, no project at
 * all, and a narrow window; accessible in both appearances.
 *
 * Usage: node scripts/check-factory.mjs [--engines chromium,webkit]
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import AxeBuilder from "@axe-core/playwright";
import { chromium, webkit } from "playwright";
import { choose, chosen } from "./choose.mjs";

const { values } = parseArgs({
  options: { engines: { type: "string", default: "chromium,webkit" } },
});

const settled = (page) =>
  page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity),
  );

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const origin = "http://127.0.0.1:1482";
const out = resolve(app, "../../target/factory-browser");
const server = spawn(
  process.execPath,
  [
    resolve(dirname(require.resolve("vite/package.json")), "bin/vite.js"),
    "--host",
    "127.0.0.1",
    "--port",
    "1482",
    "--strictPort",
  ],
  { cwd: app, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
);
let output = "";
for (const stream of [server.stdout, server.stderr])
  stream.on("data", (part) => {
    output = (output + part).slice(-8192);
  });
const calls = (page) => page.evaluate(() => window.coordinatorFixture.calls());
const given = (page) => page.evaluate(() => window.coordinatorFixture.tasks());
const state = (page) => page.evaluate(() => window.coordinatorFixture.snapshot());
const axe = async (page, what) =>
  assert.deepEqual(
    (
      await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()
    ).violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => n.target),
    })),
    [],
    what,
  );
const lane = (page, status) =>
  page.locator(`[data-testid="project-lane"][data-test-status="${status}"]`);
const tasksIn = (page, status) =>
  lane(page, status)
    .getByTestId("project-task")
    .evaluateAll((cards) => cards.map((card) => Number(card.dataset.testTask)));
const words = async (locator) => (await locator.textContent()).replace(/\s+/g, " ").trim();
/** The test id of what has focus, or its tag. */
const focused = (page) =>
  page.evaluate(() => {
    const active = document.activeElement;
    return active?.getAttribute("data-testid") ?? active?.tagName ?? "";
  });

/** Waits until a column shows exactly these tasks, in order: the page follows the saved state. */
const shows = async (page, status, numbers) => {
  for (let i = 0; i < 100; i++) {
    if (JSON.stringify(await tasksIn(page, status)) === JSON.stringify(numbers)) return;
    await page.waitForTimeout(50);
  }
  assert.deepEqual(await tasksIn(page, status), numbers, `the ${status} column`);
};

try {
  await mkdir(out, { recursive: true });
  let ready = false;
  for (let i = 0; i < 150; i++) {
    if (server.exitCode !== null) throw new Error(output);
    try {
      ready = (await fetch(origin)).ok;
    } catch {}
    if (ready) break;
    await new Promise((done) => setTimeout(done, 100));
  }
  assert.ok(ready, output);
  const launchers = { chromium, webkit };
  for (const engine of values.engines.split(",")) {
    const launcher = launchers[engine];
    assert.ok(launcher, `Unsupported engine: ${engine}`);
    const browser = await launcher.launch({ headless: true });
    try {
      for (const scheme of ["dark", "light"]) {
        const context = await browser.newContext({
          viewport: { width: 1280, height: 800 },
          colorScheme: scheme,
        });
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", (error) => errors.push(error.message));
        await page.route("**/*", (route) =>
          new URL(route.request().url()).hostname === "127.0.0.1"
            ? route.continue()
            : route.abort(),
        );
        const open = (extra = "") =>
          page.goto(`${origin}/?preview=factory&theme=${scheme}${extra}`);
        const tab = (name) => page.getByTestId(`project-tab-${name}`).click();
        const factory = page.getByTestId("factory");
        const summary = page.getByTestId("factory-summary");
        const row = page.getByTestId("factory-button");
        const taskText = page.getByTestId("factory-task-text");
        const send = page.getByTestId("factory-task-send");

        // The experiment off: the sidebar is as it always was.
        await open("&off");
        await page.getByTestId("chat-list").waitFor();
        assert.equal(await row.count(), 0);
        assert.equal(await page.getByTestId("project-menu-factory").count(), 0);
        assert.equal(await page.locator(".chat-row-role").count(), 0);
        assert.equal(await factory.count(), 0);

        // On: it opens over the window on the project, and member chats wear their part's mark.
        await open();
        await page.getByTestId("project-board").waitFor();
        assert.equal(await row.getAttribute("aria-expanded"), "true");
        assert.equal(await row.getAttribute("aria-label"), "Software Factory, 1 working");
        assert.equal(
          await page.locator('[data-testid="chat-row"][data-test-role="coordinator"]').count(),
          1,
        );
        assert.equal(
          await page.locator('[data-testid="chat-row"][data-test-role="worker"]').count(),
          0,
        );
        assert.equal(
          await page.locator('[data-testid="chat-row"]:not([data-test-role])').count(),
          1,
        );
        assert.equal(
          await words(summary),
          "billing: Coordinator idle, 1 worker working, 4 open tasks",
        );
        assert.equal((await send.textContent()).trim(), "Send", "a coordinator exists");
        assert.equal(await send.isDisabled(), true, "nothing typed yet");
        assert.equal(await chosen(page.getByTestId("factory-mode")), "balanced");
        assert.deepEqual(await tasksIn(page, "todo"), [4, 5]);
        assert.deepEqual(await tasksIn(page, "doing"), [2]);
        await shows(page, "review", [3]);
        assert.deepEqual(await tasksIn(page, "done"), [1]);
        // A link shows as its site and opens in the browser, never in the window.
        const link = lane(page, "review").locator(".factory-card-link");
        assert.equal((await link.textContent()).trim(), "github.com");
        assert.equal(await link.getAttribute("rel"), "noreferrer noopener");
        await settled(page);
        await axe(page, `${engine} ${scheme}: the board`);
        await page.screenshot({ path: resolve(out, `${engine}-${scheme}-board.png`) });

        // A task is added from To do, edited in its dialog and moved by its Column.
        await page.getByTestId("project-task-add").click();
        const form = page.getByTestId("project-task-form");
        const save = page.getByTestId("project-task-save");
        assert.equal(await save.isDisabled(), true, "a task needs a title");
        // Escape in a dialog inside the factory closes that dialog, and the factory stays.
        await form.getByLabel("Title").press("Escape");
        await form.waitFor({ state: "detached" });
        assert.equal(await factory.isVisible(), true, "Escape in a task dialog leaves it open");
        await page.getByTestId("project-task-add").click();
        await form.getByLabel("Title").fill("Load test the new queue");
        await form.getByLabel("Tags").fill("perf, risky");
        await form.getByLabel("Link").fill("javascript:alert(1)");
        await save.click();
        // A link that is not http(s) is refused, and the dialog stays with what was typed.
        await form.getByRole("alert").waitFor();
        assert.match(await form.getByRole("alert").textContent(), /http or https address/);
        assert.equal((await state(page)).tasks.length, 5);
        await form.getByLabel("Link").fill("");
        await settled(page);
        await axe(page, `${engine} ${scheme}: the task dialog`);
        await save.click();
        await form.waitFor({ state: "detached" });
        await shows(page, "todo", [4, 5, 6]);
        await lane(page, "todo")
          .getByRole("button", { name: /Load test the new queue/ })
          .click();
        assert.equal(await chosen(form.getByLabel("Column")), "todo");
        await choose(form.getByLabel("Column"), "doing");
        await save.click();
        await form.waitFor({ state: "detached" });
        await shows(page, "doing", [2, 6]);

        // Dragging a card to another column moves it there, before the card it is dropped on.
        const dragged = lane(page, "doing").locator('[data-test-task="6"]');
        await dragged.dragTo(lane(page, "review").locator('[data-test-task="3"]'));
        await page.waitForFunction(
          () =>
            window.coordinatorFixture.snapshot().tasks.find((t) => t.number === 6)?.status ===
            "review",
        );
        await shows(page, "review", [6, 3]);
        assert.ok((await calls(page)).includes("task_move"));
        // Deleting asks nothing more: the dialog's Delete is the confirmation.
        await lane(page, "review")
          .getByRole("button", { name: /Load test the new queue/ })
          .click();
        await form.getByRole("button", { name: "Delete" }).click();
        await form.waitFor({ state: "detached" });
        assert.deepEqual(await tasksIn(page, "review"), [3]);

        // Agents: what each chat runs on, why, what it is doing now, its last report, and a
        // way into its chat; then what each kind of work runs on now.
        await tab("agents");
        const agents = page.getByTestId("project-agent");
        assert.deepEqual(
          await agents.evaluateAll((rows) => rows.map((row) => row.dataset.testName)),
          ["Coordinator", "api-tests", "docs"],
          "a dismissed worker stays off the list",
        );
        assert.match(
          await words(agents.nth(0)),
          /Coordinator.*Idle · Claude Code, Opus 5\.5, High.*Auto, balanced/,
          "the coordinator says what it runs on and why",
        );
        assert.match(
          await words(agents.nth(1)),
          /api-tests\s*Review and tests.*Working · Codex, GPT-6\.3 Sol, High · T-2 · 0 turns finished.*Auto, balanced/,
        );
        assert.match(
          await words(agents.nth(2)),
          /docs\s*Writing.*Idle · Grok Build · T-3 · 2 turns finished.*Your rule/,
        );
        await agents.nth(2).locator("summary").click();
        assert.match(await agents.nth(2).textContent(), /Rewrote docs\/queue\.md/);
        const routes = page.getByTestId("factory-route");
        await routes.first().waitFor();
        assert.deepEqual(
          await routes.evaluateAll((rows) => rows.map((row) => row.dataset.testKind)),
          [
            "coordinator",
            "logic",
            "implementation",
            "design",
            "infrastructure",
            "writing",
            "review",
            "research",
          ],
        );
        const design = page.locator('[data-testid="factory-route"][data-test-kind="design"]');
        assert.match(await words(design), /Design.*Codex, GPT-6\.3 Astra, High.*Your rule/);
        const logic = page.locator('[data-testid="factory-route"][data-test-kind="logic"]');
        assert.match(await words(logic), /Claude Code, Opus 5\.5, High.*Auto, balanced/);
        // The mode is the project's: Best quality moves logic to the best model at its highest.
        await choose(page.getByTestId("factory-mode"), "best_quality");
        await page.waitForFunction(
          () => window.coordinatorFixture.snapshot().mode === "best_quality",
        );
        await logic.getByText(/Fable 5\.2/).waitFor();
        assert.match(await words(logic), /Auto, best quality/);
        assert.match(await words(design), /Your rule/, "a rule holds in every mode");
        await choose(page.getByTestId("factory-mode"), "balanced");
        await logic.getByText(/Opus 5\.5/).waitFor();
        await page.getByRole("button", { name: "Show 1 dismissed" }).click();
        assert.equal(await agents.count(), 4);
        await agents.nth(2).getByRole("button", { name: "Dismiss" }).click();
        await page.waitForFunction(
          () => window.coordinatorFixture.snapshot().workers.filter((w) => w.closed).length === 2,
        );
        await settled(page);
        await axe(page, `${engine} ${scheme}: the agents`);
        await page.screenshot({ path: resolve(out, `${engine}-${scheme}-agents.png`) });

        // Context: the brief can be changed after the start, and Context files are edited.
        await tab("context");
        const brief = page.getByTestId("factory-brief-text");
        await brief.waitFor();
        assert.match(await brief.inputValue(), /^Move the billing service/);
        assert.equal(await page.getByTestId("factory-brief-save").isDisabled(), true);
        await brief.fill("Move billing to the new queue. Never touch payments.");
        await page.getByTestId("factory-brief-save").click();
        await page.waitForFunction(
          () =>
            window.coordinatorFixture.snapshot().brief ===
            "Move billing to the new queue. Never touch payments.",
        );
        const sheet = page.getByTestId("project-file-sheet");
        await sheet.waitFor();
        const filesList = page.getByTestId("project-file");
        assert.deepEqual(
          await filesList.evaluateAll((rows) =>
            rows.map((row) => row.querySelector(".factory-file-name").textContent),
          ),
          ["how-to-test.md", "preferences.md", "research/producers.md"],
        );
        const area = sheet.locator("textarea");
        assert.match(await area.inputValue(), /^# How to test/);
        const saveFile = page.getByTestId("project-file-save");
        assert.equal(await saveFile.isDisabled(), true, "nothing to save yet");
        await area.fill("# How to test\n\nRun pnpm test.\n");
        assert.equal(await filesList.nth(1).isDisabled(), true, "an open edit holds its file");
        await saveFile.click();
        await page.waitForFunction(() =>
          window.coordinatorFixture
            .snapshot()
            .files.some((f) => f.path === "how-to-test.md" && f.source === "you"),
        );
        await sheet.getByText(/Last written by you/).waitFor();
        // The person types; meanwhile an agent writes the same file. Saving is refused, the
        // person's text stays, and taking the newer text is their choice.
        await area.fill("# How to test\n\nMy unsaved edit.\n");
        await page.evaluate(() =>
          window.coordinatorFixture.agentWrites(
            "how-to-test.md",
            "# How to test\n\nThe agent's text.\n",
          ),
        );
        await sheet.getByText(/changed while you were editing/).waitFor();
        assert.match(await area.inputValue(), /My unsaved edit/);
        await saveFile.click();
        await page.getByTestId("project-error").waitFor();
        assert.match(
          await page.getByTestId("project-error").textContent(),
          /changed since revision/,
        );
        assert.match(await area.inputValue(), /My unsaved edit/, "a refused save loses nothing");
        await sheet.getByRole("button", { name: "Take the newer text" }).click();
        await page.waitForFunction(() =>
          document
            .querySelector('[data-testid="project-file-sheet"] textarea')
            .value.includes("The agent's text."),
        );
        // Every write kept what it replaced: an earlier version reads back and can be restored.
        const version = sheet.getByLabel("Version");
        await choose(version, { label: /^You, / });
        await page.waitForFunction(() =>
          document
            .querySelector('[data-testid="project-file-sheet"] textarea')
            .value.includes("Run pnpm test."),
        );
        assert.equal(await area.getAttribute("readonly"), "", "an earlier version is read-only");
        await sheet.getByRole("button", { name: "Restore this version" }).click();
        await page.waitForFunction(() =>
          window.coordinatorFixture
            .snapshot()
            .files.some((f) => f.path === "how-to-test.md" && f.source === "you"),
        );
        // A new file takes a plain name, and a path that climbs out is refused.
        await page.getByTestId("project-file-new").click();
        const name = page.getByLabel("New file's name");
        await name.fill("../secrets");
        await name.press("Enter");
        await page.getByTestId("project-error").waitFor();
        assert.match(
          await page.getByTestId("project-error").textContent(),
          /Name a Context file like/,
        );
        assert.equal((await state(page)).files.length, 3);
        await name.fill("decisions-archive");
        await name.press("Enter");
        await page.waitForFunction(() =>
          window.coordinatorFixture.snapshot().files.some((f) => f.path === "decisions-archive.md"),
        );
        await sheet.getByText("decisions-archive.md").waitFor();
        await settled(page);
        await axe(page, `${engine} ${scheme}: the Context files`);
        await page.screenshot({ path: resolve(out, `${engine}-${scheme}-context.png`) });
        await sheet.getByRole("button", { name: "Delete" }).click();
        await page.waitForFunction(() => window.coordinatorFixture.snapshot().files.length === 3);

        // Decisions: recorded by the person, and taken back without leaving the log.
        await tab("decisions");
        const decisions = page.getByTestId("project-decision");
        assert.equal(await decisions.count(), 3);
        const record = page.getByTestId("project-decision-add");
        assert.equal(await record.isDisabled(), true);
        await page.getByLabel("A decision").fill("Ship behind the flag on Tuesday, not Friday.");
        await record.click();
        await page.waitForFunction(
          () => window.coordinatorFixture.snapshot().decisions.length === 4,
        );
        await decisions.filter({ hasText: "Ship behind the flag" }).waitFor();
        assert.match(await decisions.first().textContent(), /D-4.*Ship behind the flag.*You/s);
        await page.getByRole("button", { name: "Take back D-3" }).click();
        await page.locator('[data-testid="project-decision"][data-retracted]').waitFor();
        assert.equal(await decisions.count(), 4, "a decision taken back stays in the log");
        assert.match(
          await page.locator('[data-testid="project-decision"][data-retracted]').textContent(),
          /taken back, agents are not shown it/,
        );
        assert.equal(await page.getByRole("button", { name: "Take back D-3" }).count(), 0);
        await settled(page);
        await axe(page, `${engine} ${scheme}: the decisions`);

        // Routines: added with a name, a prompt and an interval; switched off; removed.
        await tab("routines");
        const routines = page.getByTestId("project-routine");
        assert.match(
          await routines.first().textContent(),
          /Watch the pull requests.*every 15 minutes/s,
        );
        await page.getByTestId("project-routine-add").click();
        const routine = page.getByTestId("project-routine-form");
        assert.equal(await page.getByTestId("project-routine-save").isDisabled(), true);
        await routine.getByLabel("Name").fill("Daily tidy-up");
        await routine.getByLabel("Prompt").fill("Close finished tasks and trim the notes.");
        await choose(routine.getByLabel("How often"), { label: "Every day" });
        await settled(page);
        await axe(page, `${engine} ${scheme}: the routine dialog`);
        await page.getByTestId("project-routine-save").click();
        await routine.waitFor({ state: "detached" });
        assert.equal(await routines.count(), 2);
        assert.match(await routines.nth(1).textContent(), /Daily tidy-up.*every day/s);
        // The switch shows what is saved, so it turns once the change has landed.
        await routines.nth(1).getByRole("switch", { name: "Run Daily tidy-up" }).click();
        await page.waitForFunction(
          () => window.coordinatorFixture.snapshot().routines[1].enabled === false,
        );
        await routines
          .nth(1)
          .getByText(/every day · off/)
          .waitFor();
        await routines.nth(1).getByRole("button", { name: "Edit" }).click();
        await routine.getByRole("button", { name: "Remove" }).click();
        await routine.waitFor({ state: "detached" });
        assert.equal(await routines.count(), 1);

        // Pause says what it stops, and the line under the title says the factory is paused.
        const pause = page.getByTestId("project-pause");
        assert.equal((await pause.textContent()).trim(), "Pause");
        await pause.click();
        await page.locator('[data-testid="factory-summary"] [data-paused]').waitFor();
        assert.match(await words(summary), /^billing: Paused\. No worker starts/);
        assert.match(await routines.first().textContent(), /waits while the project is paused/);
        assert.equal((await pause.textContent()).trim(), "Resume");
        assert.match(
          await page.getByTestId("factory-task").textContent(),
          /Sending a task resumes the factory/,
        );
        await pause.click();
        await page.locator('[data-testid="factory-summary"] :not([data-paused])').waitFor();

        // A task typed and not sent: Escape asks first, and keeping it keeps every word.
        await taskText.fill("Add a dead-letter queue.");
        assert.equal(await send.isDisabled(), false);
        await taskText.press("Escape");
        await page.getByTestId("overlay-keep").waitFor();
        assert.match(
          await page.locator(".overlay-held").textContent(),
          /The task you wrote is not sent/,
        );
        await page.getByTestId("overlay-keep").click();
        assert.equal(await taskText.inputValue(), "Add a dead-letter queue.");
        assert.equal(await factory.isVisible(), true);
        // Sending gives it to the coordinator: the box empties, the task is recorded.
        await send.click();
        await page.waitForFunction(() => window.coordinatorFixture.tasks().length === 1);
        assert.deepEqual(await given(page), ["Add a dead-letter queue."]);
        assert.equal(await taskText.inputValue(), "");
        // Enter sends too, and Shift+Enter starts a new line.
        await taskText.fill("Then retire the old queue's dashboards.");
        await taskText.press("Shift+Enter");
        await taskText.pressSequentially("Keep the alerts.");
        await taskText.press("Enter");
        await page.waitForFunction(() => window.coordinatorFixture.tasks().length === 2);
        assert.equal(
          (await given(page))[1],
          "Then retire the old queue's dashboards.\nKeep the alerts.",
        );
        assert.match((await calls(page)).join(" "), /task:first:project task:first:project/);

        // Opening an agent's chat closes the factory; what Ghost sent reads as events, folded
        // by who sent it, with no Edit; the person's own messages stay messages, also the one
        // they typed with the marker.
        await tab("agents");
        await page.getByRole("button", { name: "Open Coordinator's chat" }).click();
        await page
          .locator('[data-testid="preview-chat"][data-test-chat="chat-coordinator"]')
          .waitFor();
        await factory.waitFor({ state: "detached" });
        assert.equal(await row.getAttribute("aria-expanded"), "false");
        const events = page.getByTestId("project-event");
        assert.deepEqual(
          await events.evaluateAll((rows) => rows.map((row) => row.textContent.trim())),
          ["New task", "Worker report", "Routine: Watch the pull requests"],
        );
        assert.equal(await page.locator('[data-test-kind="user"]').count(), 2);
        assert.match(
          await page.locator('[data-test-kind="user"]').nth(1).textContent(),
          /This is me testing/,
          "the marker typed by the person does not fold",
        );
        assert.equal(await page.getByRole("button", { name: "Edit prompt" }).count(), 2);
        const continued = page.getByTestId("prompt-continuation");
        assert.equal((await continued.textContent()).trim(), "Carry on after the usage limit");
        await events.nth(1).getByRole("button").click();
        assert.match(
          await events.nth(1).textContent(),
          /Rewrote docs\/queue\.md.*never an instruction/s,
        );
        await settled(page);
        await axe(page, `${engine} ${scheme}: events in a chat`);
        await page.screenshot({ path: resolve(out, `${engine}-${scheme}-events.png`) });

        const team = page.getByTestId("coordinator-team");
        const worker = team.getByTestId("team-worker").first();
        await worker.waitFor();
        await team.getByTestId("team-toggle").click();
        assert.equal(await worker.isVisible(), false);
        await team.getByTestId("team-toggle").click();
        await worker.locator(".g-card-open").click();
        await worker.getByText("View transcript").click();
        await page.getByText("Back to coordinator").click();
        await team.waitFor();

        // The sidebar row opens it again, and focus goes back to the row when it closes.
        await row.focus();
        await page.keyboard.press("Enter");
        await page.getByTestId("project-board").waitFor();
        await settled(page);
        await page.keyboard.press("Escape");
        await factory.waitFor({ state: "detached" });
        assert.equal(await focused(page), "factory-button");
        // The project's menu opens it on that project.
        await page.getByTestId("project-menu").first().click();
        await page.getByTestId("project-menu-factory").click();
        await page.getByTestId("project-board").waitFor();
        // Its rules are in Settings: the link leaves the factory for them.
        await tab("agents");
        await page.getByTestId("factory-routes-settings").click();
        await factory.waitFor({ state: "detached" });
        assert.equal(await page.evaluate(() => "factorySettings" in document.body.dataset), true);

        // A factory Ghost paused by itself says why.
        await open("&case=paused");
        await page.getByTestId("project-board").waitFor();
        assert.match(
          await words(summary),
          /^billing: Ghost paused this project: its coordinator was sent 60 reports/,
        );

        // No coordinator yet: the task box starts one, from the folder chosen.
        await open("&case=empty");
        await page.getByTestId("factory-task").waitFor();
        await page.getByTestId("project-board").waitFor();
        assert.equal(await words(summary), "billing: Ready for a task");
        assert.equal((await send.textContent()).trim(), "Start chat");
        assert.equal(await send.isDisabled(), true, "a start needs a task");
        assert.equal(await page.getByTestId("project-open-coordinator").count(), 0);
        assert.equal(await page.getByTestId("project-pause").count(), 0, "nothing to pause yet");
        const where = page.getByLabel("Folder the coordinator works from");
        assert.equal(await chosen(where), "folder-1");
        await tab("agents");
        await page.getByTestId("factory-agents-empty").waitFor();
        await settled(page);
        await axe(page, `${engine} ${scheme}: starting the factory`);
        await page.screenshot({ path: resolve(out, `${engine}-${scheme}-start.png`) });
        await taskText.fill("Rewrite the importer in TypeScript.");
        await choose(where, "folder-2");
        await send.click();
        await factory.waitFor({ state: "detached" });
        await page.getByTestId("coordinator-team").waitFor();
        assert.equal(
          await page.getByTestId("preview-chat").getAttribute("data-test-chat"),
          "chat-coordinator",
        );
        await row.click();
        await page.getByTestId("project-open-coordinator").waitFor();
        assert.deepEqual(await calls(page), ["task:folder-2:project"]);
        assert.deepEqual(await given(page), ["Rewrite the importer in TypeScript."]);
        assert.equal((await send.textContent()).trim(), "Send");
        assert.equal(await where.count(), 0, "the folder is asked only for the first start");

        // Opened to give a task, the box has focus.
        await open("&case=empty&task");
        await page.getByTestId("project-board").waitFor();
        await page.waitForFunction(
          () => document.activeElement?.getAttribute("data-testid") === "factory-task-text",
        );

        // Two projects: the switcher holds while a task is typed.
        await open("&two");
        await page.getByTestId("project-board").waitFor();
        const switcher = page.getByTestId("factory-project");
        assert.equal(await chosen(switcher), "project-1");
        assert.match(await words(summary), /^Coordinator idle/, "the switcher names the project");
        await taskText.fill("Half a thought");
        assert.equal(await switcher.isDisabled(), true, "typed text is not switched away from");
        await taskText.fill("");
        assert.equal(await taskText.inputValue(), "", "the task box is cleared");
        await page
          .waitForFunction(
            () => document.querySelector('[data-testid="factory-project"]')?.disabled === false,
            null,
            { timeout: 5000 },
          )
          .catch(() => {});
        assert.equal(await switcher.isDisabled(), false, "a cleared task lets the project change");
        await choose(switcher, "project-site");
        assert.equal(await chosen(switcher), "project-site");

        // No project at all: it says so and offers to make one.
        await open("&case=none");
        await page.getByTestId("factory-no-project").waitFor();
        await settled(page);
        await axe(page, `${engine} ${scheme}: no project`);
        await page.getByTestId("factory-no-project").getByRole("button").click();
        await factory.waitFor({ state: "detached" });
        assert.equal(await page.evaluate(() => "newProject" in document.body.dataset), true);

        // A narrow window: the lanes stack and nothing runs off the side.
        await page.setViewportSize({ width: 960, height: 640 });
        await open();
        await page.getByTestId("project-board").waitFor();
        await settled(page);
        const overflow = await page.evaluate(() => {
          const scroll = document.querySelector('[data-testid="factory"] .overlay-page');
          return scroll.scrollWidth - scroll.clientWidth;
        });
        assert.ok(overflow <= 0, `the factory overflows by ${overflow}px at 960px`);
        await axe(page, `${engine} ${scheme}: a narrow window`);
        await page.screenshot({ path: resolve(out, `${engine}-${scheme}-narrow.png`) });
        assert.deepEqual(errors, []);
        await context.close();
      }
      console.log(
        `${engine}: off by default, the row and focus, tasks given and started, modes and routes, Escape in dialogs, the unsaved task, the board and drag, agents, the brief, Context edits and conflicts, versions, decisions, routines, pause, events folded by origin, two projects, no project, a narrow window and accessibility in both appearances passed`,
      );
    } finally {
      await browser.close();
    }
  }
} finally {
  server.kill();
}
