/**
 * Scripted checks of Settings > Software Factory (`?preview=settings&factory&page=factory`), the
 * experiment's rules and router. Off, its page is not offered and what the search finds of it
 * leads to the switch that turns it on; on, the switch opens the page. Every kind of work has a
 * row that says what runs it now; a rule is made, kept and given back to the router in a dialog;
 * the mode, the near-limit switch and the agents it may pick save as they change; a router that
 * cannot be read and a computer with no agent ready each say so. Axe passes in both appearances.
 * Usage: imported by check-settings.mjs (part 3).
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { choose, chosen, labels } from "./choose.mjs";

/** A settings row's title: its strong, inside the badge's span when the row has a badge. */
const ROW_TITLE =
  ".settings-row-text > div > strong, .settings-row-text > div > .settings-row-title > strong";
const KINDS = [
  "Coordinator",
  "Logic and architecture",
  "Implementation",
  "Design",
  "Infrastructure",
  "Writing",
  "Review and tests",
  "Research",
];

const settled = (page) =>
  page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity),
  );

const words = async (locator) => (await locator.textContent()).replace(/\s+/g, " ").trim();

export async function checkFactorySettings(browser, url, out, engine) {
  for (const appearance of ["dark", "light"]) {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      colorScheme: appearance,
      reducedMotion: "reduce",
    });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      const what = (text) => `${engine} ${appearance}: ${text}`;
      const audit = async (label) => {
        await settled(page);
        const { violations } = await new AxeBuilder({ page }).analyze();
        assert.deepEqual(
          violations.map(
            (violation) =>
              `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`,
          ),
          [],
          what(label),
        );
      };
      const search = page.getByRole("searchbox", { name: "Search settings" });
      const results = page.getByRole("navigation", { name: "Matching settings" });
      const sections = page.getByRole("navigation", { name: "Settings sections" });
      const focused = () =>
        page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? "");

      // Off: no page of its own, and the search leads to the switch that turns it on.
      await page.goto(`${url}/?preview=settings&theme=system&page=experiments`);
      const experiment = page.getByTestId("settings-coordinated-projects");
      await page.waitForFunction(
        () =>
          document.querySelector('[data-testid="settings-coordinated-projects"]')?.disabled ===
          false,
      );
      assert.equal(
        await sections.getByRole("button", { name: "Software Factory", exact: true }).count(),
        0,
        what("the page is not offered while the experiment is off"),
      );
      assert.equal(await page.getByTestId("settings-factory-open").count(), 0);
      for (const query of ["router mode", "routing"]) {
        await search.fill(query);
        const found = results.getByRole("button");
        assert.deepEqual(
          (await found.allTextContents()).map((text) => text.replace(/\s+/g, " ").trim()),
          ["Software FactoryExperiments"],
          what(`"${query}" finds the experiment's switch`),
        );
        await found.first().click();
        await page.waitForFunction(
          () =>
            document.activeElement?.getAttribute("data-testid") === "settings-coordinated-projects",
        );
      }
      // On: the row that opens its page appears, and the page is offered.
      await experiment.click();
      const open = page.getByTestId("settings-factory-open");
      await open.waitFor();
      await sections.getByRole("button", { name: "Software Factory", exact: true }).waitFor();
      await audit("the experiment on");
      await open.click();
      const factory = page.locator('[data-settings-page="factory"]');
      await factory.getByTestId("settings-factory-routes").waitFor();

      // Its own page, from the start: a row per kind of work, each on Auto with what runs it now.
      await page.goto(`${url}/?preview=settings&theme=system&factory&page=factory`);
      await factory.getByTestId("settings-factory-routes").waitFor();
      await page.getByRole("heading", { name: "Software Factory", exact: true }).waitFor();
      const rule = (kind) =>
        factory.locator(`[data-testid="settings-factory-rule"][data-kind="${kind}"]`);
      const row = (title) => factory.locator(`[data-setting="${title}"]`);
      await page.waitForFunction(
        () => document.querySelector('[data-testid="settings-factory-rule"]')?.disabled === false,
      );
      assert.deepEqual(
        await factory
          .getByTestId("settings-factory-routes")
          .locator(ROW_TITLE)
          .allTextContents(),
        KINDS,
        what("every kind of work, in order"),
      );
      for (const button of await factory.getByTestId("settings-factory-rule").all())
        assert.equal(await words(button), "Auto", what("no rule yet"));
      await row("Design")
        .getByText(/The router picks Codex, GPT-5\.5 Codex, High now\.$/)
        .waitFor();
      await row("Implementation")
        .getByText(/The router picks Claude Code, High now\.$/)
        .waitFor();
      assert.ok(
        (await page.locator(".settings-main .g-button-primary").count()) <= 1,
        what("at most one filled button"),
      );
      const mode = factory.getByTestId("settings-factory-mode");
      assert.equal(await mode.getByRole("radio", { name: "Balanced" }).isChecked(), true);
      await row("Router mode")
        .getByText("The cheapest model within a point of the best for the kind.", { exact: true })
        .waitFor();
      assert.equal(await factory.getByTestId("settings-factory-avoid").isChecked(), true);
      const agents = factory.getByTestId("settings-factory-agents");
      assert.deepEqual(
        await agents.locator(ROW_TITLE).allTextContents(),
        ["Claude Code", "Codex"],
        what("only the agents ready here, the Demo agent never"),
      );
      // The search finds every row on the page by its title (an agent's row is a choice, not a
      // setting of its own).
      const titles = (
        await factory
          .locator("[data-setting]")
          .evaluateAll((nodes) => nodes.map((node) => node.dataset.setting))
      ).filter((title) => !title.includes(":"));
      assert.equal(titles.length, KINDS.length + 3, what("every row has a title"));
      for (const title of titles) {
        await search.fill(title);
        await results
          .getByRole("button", { name: title, exact: false })
          .first()
          .waitFor({ timeout: 2000 })
          .catch(() => {
            throw new Error(what(`Search does not find "${title}" on Software Factory`));
          });
      }
      await search.fill("");
      await audit("the page");
      await page.screenshot({
        path: resolve(out, `${engine}-${appearance}-factory-settings.png`),
        fullPage: true,
      });

      // A rule, made in the dialog: the agent, then its model and level as it listed them.
      await rule("design").click();
      const dialog = page.getByTestId("settings-route-dialog");
      await dialog.waitFor();
      assert.equal(await focused(), "settings-route-auto", what("it opens on the choice it has"));
      await dialog.getByTestId("settings-route-auto-note").waitFor();
      await dialog.getByText("Always this agent", { exact: true }).click();
      const agent = dialog.getByTestId("settings-route-agent");
      const model = dialog.getByTestId("settings-route-model");
      const thinking = dialog.getByTestId("settings-route-thinking");
      assert.equal(await chosen(agent), "claude", what("the first agent ready here"));
      assert.deepEqual(await labels(agent), ["Claude Code", "Codex"]);
      assert.equal(await model.isDisabled(), true);
      await dialog
        .getByText("Claude Code lists its models once one of its chats starts.", { exact: true })
        .waitFor();
      await audit("the rule dialog");
      await choose(agent, "codex");
      await page.waitForFunction(
        () => document.querySelector('[data-testid="settings-route-model"]')?.disabled === false,
      );
      assert.deepEqual(await labels(model), [
        "The agent's default",
        "GPT-5.5 Codex",
        "GPT-5.5 mini",
      ]);
      await choose(model, "gpt-5.5-mini");
      await page.waitForFunction(
        () => document.querySelector('[data-testid="settings-route-thinking"]')?.disabled === false,
      );
      assert.deepEqual(await labels(thinking), ["The model's default", "Low", "Medium", "High"]);
      await choose(thinking, "high");
      await dialog.getByTestId("settings-route-save").click();
      await dialog.waitFor({ state: "detached" });
      await page.waitForFunction(
        () =>
          document
            .querySelector('[data-testid="settings-factory-rule"][data-kind="design"]')
            ?.textContent?.trim() === "Codex, GPT-5.5 mini, High",
      );
      // macOS WebKit does not focus a button it clicks, as Safari does not: there is nothing to
      // give focus back to.
      if (engine === "chromium")
        assert.equal(await focused(), "settings-factory-rule", what("focus returns to the row"));
      await row("Design")
        .getByText("Screens, styling and visual polish.", { exact: true })
        .waitFor();

      // Escape leaves without saving; Auto gives the kind back to the router.
      await rule("writing").click();
      await dialog.waitFor();
      await dialog.getByText("Always this agent", { exact: true }).click();
      await agent.waitFor();
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached" });
      assert.equal(await words(rule("writing")), "Auto", what("Escape saves nothing"));
      await rule("design").click();
      await dialog.waitFor();
      assert.equal(await focused(), "settings-route-rule", what("a rule opens on its rule"));
      assert.equal(await chosen(agent), "codex");
      assert.equal(await chosen(model), "gpt-5.5-mini");
      assert.equal(await chosen(thinking), "high");
      await dialog.getByText("Auto", { exact: true }).click();
      await dialog.getByTestId("settings-route-save").click();
      await dialog.waitFor({ state: "detached" });
      await page.waitForFunction(
        () =>
          document
            .querySelector('[data-testid="settings-factory-rule"][data-kind="design"]')
            ?.textContent?.trim() === "Auto",
      );

      // The router's mode changes what each kind runs on now, and says what it means.
      await mode.getByText("Lowest cost", { exact: true }).click();
      await row("Router mode")
        .getByText("The cheapest model that still does the kind of work well.", { exact: true })
        .waitFor();
      await row("Implementation")
        .getByText(/The router picks Claude Code, Low now\.$/)
        .waitFor();
      await mode.getByText("Best quality", { exact: true }).click();
      await row("Router mode")
        .getByText("The best model for each kind, whatever it costs.", { exact: true })
        .waitFor();

      // Accounts near their limit, and the agents it may pick.
      await factory.getByTestId("settings-factory-avoid").click();
      await page.waitForFunction(
        () => document.querySelector('[data-testid="settings-factory-avoid"]')?.checked === false,
      );
      const codex = agents.locator('[data-setting="agent:codex"]');
      await codex.getByTestId("settings-factory-agent").click();
      await codex.getByText("Left out: only a rule of yours puts work on it.").waitFor();
      await codex.getByTestId("settings-factory-agent").click();
      await page.waitForFunction(
        () =>
          !document
            .querySelector('[data-setting="agent:codex"]')
            ?.textContent?.includes("Left out"),
      );

      // On, the search finds its rows on its page and puts the control in hand.
      await search.fill("router mode");
      await results.getByRole("button", { name: /^Router mode/ }).click();
      await page.waitForFunction(() =>
        document.activeElement?.closest?.('[data-setting="Router mode"]'),
      );

      // What the router picks cannot be read: it says so and keeps the rules.
      await page.goto(`${url}/?preview=settings&theme=system&factory&page=factory&routes=fail`);
      await factory
        .getByText(
          "What the router picks now could not be read: The agents could not be read. Try again in a moment.",
          { exact: true },
        )
        .waitFor();
      await factory.getByTestId("settings-factory-routes").waitFor();

      // No agent is ready: the agents it may pick say so and lead to Agents.
      await page.goto(`${url}/?preview=settings&theme=system&factory&page=factory&agents=none`);
      const none = factory.getByTestId("settings-factory-no-agents");
      await none.waitFor();
      await audit("no agent ready");
      await none.getByRole("button", { name: "Open Agents" }).click();
      await page.locator('[data-settings-page="agents"]').waitFor();

      assert.deepEqual(errors, [], what("no page errors"));
    } finally {
      await context.close();
    }
  }
}
