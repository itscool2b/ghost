/**
 * Added agent accounts (docs/agent-accounts.md) in the production components, on synthetic commands
 * only: the composer's account picker, Add account with its automatic token pick-up and paste
 * fallback, the Accounts list in Claude Code's details with Use and Remove, and a chat's
 * usage-limit card in its states (an account at its limit, only the chat's model used up, the agent
 * starting again), the ring of a chat's account chip, a chat near its limit
 * (`?preview=settled&usage=near`: the ring and the meter of the window that limits it warn before
 * it is used up), and in a chat itself (`?preview=queue-limited` and `queue-held`): the held
 * message listed first, Continue with Codex taking it along at once, and a switch of agent with
 * messages queued (Take them to Codex, Remove them). Chromium and WebKit, light and dark. No native
 * call is made and no real token exists here.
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
const vite = resolve(dirname(require.resolve("vite/package.json")), "bin/vite.js");
const origin = "http://127.0.0.1:1479";
const images = resolve(app, "../../target/accounts-browser");
const server = spawn(
  process.execPath,
  [vite, "--host", "127.0.0.1", "--port", "1479", "--strictPort"],
  { cwd: app, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
);
let output = "";
for (const stream of [server.stdout, server.stderr])
  stream.on("data", (chunk) => {
    output = (output + chunk).slice(-8192);
  });

const axe = async (page, include) => {
  await settled(page);
  const builder = new AxeBuilder({ page });
  const { violations } = await (include ? builder.include(include) : builder).analyze();
  assert.deepEqual(
    violations.map((violation) => `${violation.id}: ${violation.nodes[0]?.target}`),
    [],
  );
};
/** Waits until the chat names this agent in its message box's agent pill. */
const agentIs = (page, name) =>
  page.waitForFunction(
    (expected) =>
      document.querySelector(".chat-composer .chat-pill-agent")?.textContent === expected,
    name,
  );
/** Waits until the chat's queue lists this many messages. */
const queueHolds = (page, count) =>
  page.waitForFunction(
    (expected) => document.querySelectorAll('[data-testid="queued-prompt"]').length === expected,
    count,
  );

try {
  await mkdir(images, { recursive: true });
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
      for (const theme of ["light", "dark"]) {
        const context = await browser.newContext({
          viewport: { width: 1000, height: 900 },
          colorScheme: theme,
          reducedMotion: "reduce",
        });
        const page = await context.newPage();
        await page.route("**/*", (route) =>
          new URL(route.request().url()).hostname === "127.0.0.1"
            ? route.continue()
            : route.abort(),
        );
        const errors = [];
        page.on("pageerror", (error) => errors.push(error.message));
        const calls = () => page.evaluate(() => window.accountsFixture.calls());
        const shot = (name) =>
          page.screenshot({ path: resolve(images, `${engine}-${theme}-${name}.png`) });

        // A chat at its limit continues on the account with the most room, its one filled answer;
        // another agent and a new account are there too. The switch names the chat and account.
        await page.goto(`${origin}/?preview=accounts`);
        const card = page.getByTestId("limit-account").getByTestId("usage-limit-card");
        const onWork = card.getByRole("button", { name: "Continue on Work" });
        await onWork.waitFor();
        assert.match(
          await card.getByTestId("usage-limit-message").textContent(),
          /hit your 5-hour limit/,
        );
        assert.equal(await card.getByText("Resets at").count(), 0, "the agent's words say it");
        assert.match(await onWork.getAttribute("class"), /g-button-primary/);
        assert.equal(await card.locator(".g-button-primary").count(), 1, "one filled answer");
        await card.getByRole("button", { name: "Continue with Codex" }).waitFor();
        await card.getByRole("button", { name: "Add account…" }).waitFor();
        await axe(page);
        await shot("accounts");
        // Only the chat's model used up: another model of the same account is the filled answer.
        const fable = page.getByTestId("limit-model").getByTestId("usage-limit-card");
        await fable.getByText("Only Fable's own allowance is used up.", { exact: false }).waitFor();
        const onOpus = fable.getByRole("button", { name: "Continue on Opus 5.5" });
        assert.match(await onOpus.getAttribute("class"), /g-button-primary/);
        assert.equal(await fable.locator(".g-button-primary").count(), 1, "one filled answer");
        await onOpus.click();
        await page.waitForFunction(() => window.accountsFixture.asked().includes("model:opus"));
        // While the agent starts again on the chosen account, the card is one live line.
        const starting = page.getByTestId("limit-switching");
        assert.equal(
          (await starting.getByTestId("usage-limit-switching").textContent()).trim(),
          "Starting Claude Code on Work…",
        );
        assert.equal(await starting.getByRole("button").count(), 0);
        await card.getByRole("button", { name: "Continue with Codex" }).click();
        assert.ok(
          (await page.evaluate(() => window.accountsFixture.asked())).includes("agent:codex"),
        );
        await onWork.click();
        await page.waitForFunction(() => window.accountsFixture.switched() === "fixture-1");
        assert.ok((await calls()).includes("switch:chat-limited:claude:fixture-1"));

        // A chat's account chip is ringed by the window that limits the chat's model. Work's Fable
        // week is used up: a chat on Fable reads full, one on Opus reads the week every model shares.
        await page.goto(`${origin}/?preview=accounts`);
        const chipOf = (testId) => page.getByTestId(testId).getByLabel("Account: Work");
        await page.waitForFunction(() =>
          document
            .querySelector('[data-testid="composer-work-opus"] summary')
            ?.getAttribute("data-tip")
            ?.includes("used"),
        );
        assert.equal(
          await chipOf("composer-work-opus").getAttribute("data-tip"),
          "Account: Work · This week, all models 18% used",
        );
        assert.equal(
          await page
            .getByTestId("composer-work-opus")
            .locator(".chat-account-avatar[data-full]")
            .count(),
          0,
          "Fable's week does not fill the ring of a chat on Opus",
        );
        await page.waitForFunction(() =>
          document
            .querySelector('[data-testid="composer-work-fable"] summary')
            ?.getAttribute("data-tip")
            ?.includes("used"),
        );
        assert.equal(
          await chipOf("composer-work-fable").getAttribute("data-tip"),
          "Account: Work · This week, Fable only 100% used",
        );
        assert.equal(
          await page
            .getByTestId("composer-work-fable")
            .locator(".chat-account-avatar[data-full]")
            .count(),
          1,
        );

        // Near its limit: Claude grades the main account's five hours (92% used) a warning, so the
        // chip's ring and that window's meter take the warning colour before it is used up, and
        // the words say how much is used.
        await page.goto(`${origin}/?preview=settled&usage=near`);
        await page.locator('[data-test-phase="live"]').waitFor();
        const nearChip = page.locator(".chat-composer").getByLabel("Account: Main account");
        await page.waitForFunction(() =>
          document
            .querySelector(".chat-composer .chat-account-popover summary")
            ?.getAttribute("data-tip")
            ?.includes("used"),
        );
        assert.equal(
          await nearChip.getAttribute("data-tip"),
          "Account: Main account · 5-hour session 92% used",
        );
        const nearRing = page.locator(".chat-composer .chat-account-avatar");
        assert.equal(await nearRing.getAttribute("data-warns"), "", "the ring warns near its end");
        assert.equal(await nearRing.getAttribute("data-full"), null, "and is not yet full");
        await nearChip.click();
        const nearMeter = page.locator(".chat-account-usage .account-usage-window").first();
        await nearMeter.waitFor();
        assert.equal(await nearMeter.getAttribute("data-binding"), "");
        assert.equal(await nearMeter.getAttribute("data-warns"), "");
        assert.equal(await nearMeter.getAttribute("data-full"), null);
        assert.equal(await nearMeter.locator("progress").getAttribute("data-tone"), "amber");
        assert.equal(
          await page.locator(".chat-account-usage .account-usage-window[data-warns]").count(),
          1,
          "only the window that limits the chat warns",
        );
        await axe(page, ".chat-account-popover");
        await shot("near-limit");
        await page.keyboard.press("Escape");

        // In a chat at its limit: the queue lists the held message first and says why it waits.
        // Continue with Codex on the card takes it along at once, with nothing to answer, and the
        // old agent's limit stays behind.
        await page.goto(`${origin}/?preview=queue-limited&agents=lineup`);
        await page.locator('[data-test-phase="live"]').waitFor();
        const chatCard = page.getByTestId("usage-limit-card");
        await chatCard.waitFor();
        await queueHolds(page, 2);
        assert.equal(
          await page.getByTestId("queued-prompt").first().getAttribute("data-test-held"),
          "true",
        );
        assert.match(
          (await page.getByTestId("queue-reason").textContent()) ?? "",
          /^Held at Claude Code's usage limit/,
        );
        await axe(page, ".chat-dock");
        await shot("limit-chat");
        await chatCard.getByTestId("usage-limit-agent").click();
        await agentIs(page, "Codex");
        assert.equal(await page.locator("dialog[open]").count(), 0, "nothing to answer");
        assert.ok(
          (await page.evaluate(() => window.queuePreview.calls())).includes("carried:queued-1"),
          "the held message goes first, at once",
        );
        await chatCard.waitFor({ state: "detached" });
        await queueHolds(page, 1);

        // Messages queued for the agent being left: the switch asks, Take them to Codex is its
        // filled answer and they go at once, the first with the handoff. Remove them clears the
        // queue first, and the next message brings Codex up to speed.
        for (const answer of ["take", "remove"]) {
          await page.goto(`${origin}/?preview=queue-held&agents=lineup`);
          await page.locator('[data-test-phase="live"]').waitFor();
          const agentPill = page.locator(".chat-composer .chat-agent-pill");
          await agentPill.locator("summary").click();
          await agentPill.getByTestId("agent-pill-choice").filter({ hasText: "Codex" }).click();
          const ask = page.getByRole("dialog", { name: "Switch to Codex?" });
          await ask.waitFor();
          assert.equal(
            ((await ask.getByTestId("switch-agent-reason").textContent()) ?? "").trim(),
            "2 messages are queued for Claude Code. Codex can take them on, the first with a summary of this chat, or you can remove them.",
          );
          const take = ask.getByTestId("switch-agent-take");
          assert.equal(((await take.textContent()) ?? "").trim(), "Take them to Codex");
          assert.equal(await ask.locator(".g-button-primary").count(), 1, "one filled answer");
          assert.equal(
            await page.evaluate(() => document.activeElement?.getAttribute("data-testid")),
            "switch-agent-take",
            "the dialog opens on its filled answer",
          );
          if (answer === "take") {
            await axe(page, "dialog");
            await shot("switch-queued");
            await take.click();
          } else {
            await ask.getByTestId("switch-agent-remove").click();
          }
          await ask.waitFor({ state: "detached" });
          await agentIs(page, "Codex");
          const asked = await page.evaluate(() => window.queuePreview.calls());
          if (answer === "take") {
            assert.deepEqual(
              asked,
              ["carried:queued-1"],
              "the first goes at once, nothing removed",
            );
            await queueHolds(page, 1);
          } else {
            assert.deepEqual(asked, ["discard:queued-1", "discard:queued-2"]);
            await queueHolds(page, 0);
            await page
              .getByTestId("pending-handoff")
              .getByText("Switched to Codex. Your next message brings it up to speed.")
              .waitFor();
          }
        }

        // The composer's account picker: the main account and Work, a switch restarts the chat on
        // the chosen one, and a running turn keeps its account until it ends.
        await page.goto(`${origin}/?preview=accounts`);
        const idle = page.getByTestId("composer-idle");
        await idle.getByLabel("Account: Main account").click();
        const work = idle.getByRole("button", { name: /^Work/ });
        await work.waitFor();
        assert.equal(
          await idle.getByRole("button", { name: /^Main account/ }).getAttribute("aria-pressed"),
          "true",
        );
        // The menu opens on the account's usage, the window that limits this chat first. Each
        // account's row names that window, and what is used up of a model the chat does not run:
        // Fable's full week does not make Work look full to a chat on Opus.
        assert.deepEqual(
          await idle.locator(".chat-account-usage .account-usage-label").allInnerTexts(),
          ["5-hour session", "This week, all models"],
        );
        await idle.getByText("5-hour session used up", { exact: true }).waitFor();
        await idle
          .getByText("This week, all models 18% · Fable used up this week; other models available")
          .waitFor();
        const page_ = page.getByTestId("agent-accounts");
        assert.equal(await page_.getByTestId("account-usage").count(), 2);
        await page_.getByText("As of 5 min ago").waitFor();
        assert.equal(await page_.locator(".account-usage-window[data-full]").count(), 1);
        await axe(page);
        await shot("composer");
        await work.click();
        await page.waitForFunction(() =>
          window.accountsFixture.calls().includes("switch:chat-idle:claude:fixture-1"),
        );
        // Mid-turn a choice is taken and waits for the turn's end; once made it shows at once, as
        // pending, and takes no other meanwhile.
        const running = page.getByTestId("composer-running");
        await running.getByLabel(/^Account: /).click();
        await running.getByText("Switching waits for this turn to end", { exact: false }).waitFor();
        for (const row of await running.getByTestId("picker-account-choice").all())
          assert.equal(await row.isDisabled(), false, "a choice made mid-turn waits for its end");
        await page.keyboard.press("Escape");
        const waiting = page.getByTestId("composer-waiting");
        assert.equal(await waiting.getByTestId("account-pending").textContent(), "After this turn");
        await waiting.getByLabel("Account: Work").click();
        await waiting.getByText("Moves to Work when this turn ends.").waitFor();
        for (const row of await waiting.getByTestId("picker-account-choice").all())
          assert.equal(await row.isDisabled(), true, "no second switch meanwhile");
        await page.keyboard.press("Escape");

        // Add account from the composer: one Sign in, the token picked up off the terminal, and
        // the chat moves to the new account. Nothing is pasted.
        await page.goto(`${origin}/?preview=accounts`);
        await idle.getByLabel(/^Account: /).click();
        await idle.getByRole("button", { name: "Add account" }).click();
        const dialog = page.getByRole("dialog", { name: "Add a Claude Code account" });
        await dialog.waitFor();
        assert.equal(await dialog.getByLabel("Name").inputValue(), "Account 3");
        await axe(page);
        await shot("add");
        await dialog.getByRole("button", { name: "Sign in…" }).click();
        await dialog.waitFor({ state: "detached" });
        const fixtureToken = await page.evaluate(() => window.accountsFixture.token);
        await page.waitForFunction(() =>
          window.accountsFixture.calls().includes("switch:chat-idle:claude:fixture-2"),
        );
        const added = await calls();
        assert.ok(added.includes("token:start:claude"), "Sign in starts the token command");
        assert.ok(
          added.includes(`add:claude:Account 3:${fixtureToken.length}`),
          "the wrapped token was read whole",
        );

        // A browser that shows a code: it is pasted into the terminal, and Continue is its Enter.
        await page.goto(`${origin}/?preview=accounts&accounts=code`);
        await page
          .getByTestId("agent-accounts")
          .getByRole("button", { name: "Add account", exact: true })
          .click();
        await dialog.waitFor();
        await dialog.getByRole("button", { name: "Sign in…" }).click();
        const codeSheet = page.getByRole("dialog", {
          name: "Sign in to another Claude Code account",
        });
        await codeSheet.getByText("paste it below and choose Continue", { exact: false }).waitFor();
        await codeSheet.getByRole("button", { name: "Continue" }).click();
        await dialog.waitFor({ state: "detached" });
        assert.ok((await calls()).includes("token:enter"), "Continue sends Enter to the terminal");
        assert.ok((await calls()).some((call) => call.startsWith("add:claude:Account 3:")));

        // When the token is not picked up, the paste field opens: an API key is refused, and a
        // token a terminal copy broke over two lines is accepted.
        await page.goto(`${origin}/?preview=accounts&accounts=nocapture`);
        const section = page.getByTestId("agent-accounts");
        await section.getByRole("button", { name: "Add account", exact: true }).click();
        await dialog.waitFor();
        await dialog.getByLabel("Name").fill("Personal");
        await dialog.getByRole("button", { name: "Sign in…" }).click();
        const sheet = page.getByRole("dialog", { name: "Sign in to another Claude Code account" });
        await sheet.getByText("did not show up", { exact: false }).waitFor();
        await sheet.getByRole("button", { name: "Close token terminal" }).click();
        await sheet.waitFor({ state: "detached" });
        await dialog.getByText("its token was not picked up", { exact: false }).waitFor();
        const token = dialog.getByLabel("Token");
        assert.equal(await token.getAttribute("type"), "password");
        await token.fill("sk-ant-api03-a-fixture-api-key-not-a-setup-token-0123456789");
        await dialog.getByRole("button", { name: "Add with this token" }).click();
        await dialog.getByRole("alert").filter({ hasText: "sk-ant-oat" }).waitFor();
        await token.fill(`${fixtureToken.slice(0, 50)}\n${fixtureToken.slice(50)}`);
        await dialog.getByRole("button", { name: "Add with this token" }).click();
        await dialog.waitFor({ state: "detached" });
        await section.getByText("Added Personal.", { exact: false }).waitFor();
        assert.deepEqual(await section.locator(".agent-account-name").allInnerTexts(), [
          "Main account",
          "Work",
          "Personal",
        ]);
        assert.ok(
          (await calls()).includes(`add:claude:Personal:${fixtureToken.length}`),
          "the line break a copy carried is gone",
        );

        // Use for new chats, then Remove with its confirmation.
        await section.getByRole("button", { name: "Use Personal for new chats" }).click();
        await section
          .getByText("New Claude Code chats start on Personal.", { exact: false })
          .waitFor();
        assert.ok((await calls()).includes("use:claude:fixture-2"));
        assert.match(
          await section.locator(".agent-account").nth(2).textContent(),
          /Used by new chats/,
        );
        await section.getByRole("button", { name: "Remove Work" }).click();
        await section.getByRole("button", { name: "Keep" }).waitFor();
        await axe(page);
        await section.getByRole("button", { name: "Remove Work" }).click();
        await section.getByText("Removed Work and its token.").waitFor();
        assert.deepEqual(await section.locator(".agent-account-name").allInnerTexts(), [
          "Main account",
          "Personal",
        ]);

        // Without secure storage nothing can be added, the composer shows no picker, and the
        // card offers another agent or the reset.
        await page.goto(`${origin}/?preview=accounts&accounts=unavailable`);
        const unavailable = page.getByTestId("agent-accounts");
        await unavailable.getByText("no secure storage", { exact: false }).waitFor();
        assert.equal(
          await unavailable.getByRole("button", { name: "Add account", exact: true }).isDisabled(),
          true,
        );
        const noAccounts = page.getByTestId("limit-account").getByTestId("usage-limit-card");
        await noAccounts
          .getByText("Continue with Codex, or wait for the reset", { exact: false })
          .waitFor();
        assert.equal(await noAccounts.getByRole("button", { name: /^Continue on/ }).count(), 0);
        assert.equal(await page.getByLabel(/^Account: /).count(), 0);
        await axe(page);

        // The Agents page shows Claude Code's account on its row and its accounts beside the list.
        await page.goto(`${origin}/?preview=agents`);
        await page.getByRole("tab", { name: /^Claude Code,/ }).click();
        await page
          .getByRole("list", { name: "Claude Code accounts" })
          .getByText("Work", { exact: true })
          .waitFor();
        await shot("agents");

        assert.deepEqual(errors, []);
        await context.close();
      }
      console.log(
        `${engine}: the account picker, Add account, the Accounts list, the limit card, the chip's ring, a chat near and at its limit and a switch with messages queued passed`,
      );
    } finally {
      await browser.close();
    }
  }
} finally {
  server.kill();
}
