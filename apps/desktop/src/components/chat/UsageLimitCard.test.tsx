import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AgentAccounts, AgentUsage, ConfigOption, LimitWindow } from "../../bindings";
import type { AgentAccountsApi } from "../../lib/agentAccounts";
import { continueOrder, otherModel, UsageLimitCard } from "./UsageLimitCard";

const limit = {
  message: "You've hit your 5-hour limit · resets 5:30pm (America/New_York)",
  resets_at: 1_793_572_200_000,
};

const NOW = 1_793_500_000_000;
const HOUR = 3_600_000;

const accounts: AgentAccounts = {
  agent_id: "claude",
  accounts: [
    { id: "work", name: "Work", added_at: 1 },
    { id: "side", name: "Side", added_at: 2 },
    { id: "spare", name: "Spare", added_at: 3 },
  ],
  active: null,
  unavailable: null,
};

const window = (kind: LimitWindow["kind"], used: number, model: string | null = null) => ({
  label: kind === "session" ? "5 hours" : "7 days",
  used_percent: used,
  resets_at: NOW + 5 * HOUR,
  kind,
  model,
  active: false,
});

const usage: AgentUsage = {
  agent_id: "claude",
  accounts: [
    { account_id: null, windows: [window("session", 100)], observed_at: NOW },
    { account_id: "work", windows: [window("session", 60), window("week", 20)], observed_at: NOW },
    { account_id: "side", windows: [window("session", 100)], observed_at: NOW },
  ],
};

const models: ConfigOption = {
  id: "model",
  name: "Model",
  description: null,
  category: "model",
  kind: {
    type: "select",
    current: "fable",
    choices: [
      { value: "default", name: "Default", description: "Fable 5.2 for most work", group: null },
      { value: "fable", name: "Fable 5.2", description: null, group: null },
      { value: "opus", name: "Opus 5.5", description: null, group: null },
      { value: "sonnet", name: "Sonnet 5.5", description: null, group: null },
    ],
  },
  pending: null,
};

const card = (props: Partial<Parameters<typeof UsageLimitCard>[0]> = {}) =>
  renderToStaticMarkup(
    <UsageLimitCard
      limit={limit}
      chatId="c1"
      agentId="claude"
      agentName="Claude Code"
      accountId={null}
      {...props}
    />,
  );

describe("the usage-limit card", () => {
  it("shows the agent's own words once, without a second reset time", () => {
    const html = card();
    expect(html).toContain("You&#x27;ve hit your 5-hour limit · resets 5:30pm (America/New_York)");
    expect(html).not.toContain("Resets at");
    expect(html).toContain("Once it resets, Send in the queue carries on where it stopped.");
    expect(html).not.toContain("Continue on");
  });

  it("says when the limit resets when the agent's words do not", () => {
    expect(
      card({ limit: { message: "Usage limit reached.", resets_at: limit.resets_at } }),
    ).toContain("Resets ");
  });

  it("offers another model as the one filled answer when only the chat's model ran out", () => {
    const html = card({
      limit: { ...limit, kind: "model", model: "Fable" },
      modelOption: models,
      onModel: async () => {},
    });
    expect(html).toContain("Only Fable&#x27;s own allowance is used up.");
    expect(html).toMatch(/class="g-button g-button-primary"[^>]*>Continue on Opus 5.5</u);
  });

  it("offers another agent as the filled answer when no account can take over", () => {
    const html = card({ otherAgent: { id: "codex", name: "Codex" }, onOtherAgent: () => {} });
    expect(html).toMatch(
      /class="g-button g-button-primary"[^>]*>Continue with (?:<!-- -->)?Codex</u,
    );
    expect(html).toContain("Continue with Codex, or wait for the reset");
  });

  it("becomes one live line while the agent starts again on the chosen account", () => {
    const html = card({
      status: "starting",
      pending: { account_id: "work", name: "Work", waiting: false },
    });
    expect(html).toContain('data-testid="usage-limit-switching"');
    expect(html).toContain("Starting Claude Code on Work…");
    expect(html).not.toContain("g-button");
    const waiting = card({
      status: "running",
      pending: { account_id: "work", name: "Work", waiting: true },
    });
    expect(waiting).toContain("Continues on Work when this turn ends.");
  });

  it("comes back with its choices under the reason when the start failed", () => {
    const html = card({
      status: "failed",
      pending: { account_id: "work", name: "Work", waiting: false },
      startError: "Claude Code could not start.",
      // Accounts come from the API after rendering; Retry needs only that there is one.
      api: {} as AgentAccountsApi,
      otherAgent: { id: "codex", name: "Codex" },
      onOtherAgent: () => {},
    });
    expect(html).not.toContain("usage-limit-switching");
    expect(html).toContain('role="alert"');
    expect(html).toContain("Claude Code could not start.");
    // Retry on the account it was starting on is the one filled answer, and that account is not
    // offered a second time.
    expect(html).toMatch(
      /class="g-button g-button-primary" data-testid="usage-limit-retry" data-account="work"[^>]*>Retry on (?:<!-- -->)?Work</u,
    );
    expect(html.match(/g-button-primary/gu)).toHaveLength(1);
    expect(html).not.toContain('data-testid="usage-limit-account" data-account="work"');
    expect(html).toContain("Continue with Codex");
  });
});

describe("the accounts a limited chat continues on", () => {
  it("puts the roomiest first, the unreported next and the used up last, never the limited one", () => {
    expect(continueOrder(accounts, usage, "spare", null, NOW)).toEqual([
      { id: "work", used: 60 },
      { id: null, used: 100 },
      { id: "side", used: 100 },
    ]);
    expect(continueOrder(accounts, usage, null, null, NOW).map((choice) => choice.id)).toEqual([
      "work",
      "spare",
      "side",
    ]);
  });

  it("reads each account by the window that limits this chat's model", () => {
    const fable: AgentUsage = {
      agent_id: "claude",
      accounts: [
        {
          account_id: "work",
          windows: [window("session", 10), window("model", 100, "Fable")],
          observed_at: NOW,
        },
      ],
    };
    expect(continueOrder(accounts, fable, null, "opus Opus 5.5", NOW)[0]).toEqual({
      id: "work",
      used: 10,
    });
    expect(continueOrder(accounts, fable, null, "fable Fable 5.2", NOW).at(-1)).toEqual({
      id: "work",
      used: 100,
    });
  });
});

describe("another model to continue on", () => {
  it("takes the first model the limit does not name, past the default alias", () => {
    expect(otherModel(models, "Fable")).toEqual({
      optionId: "model",
      value: "opus",
      name: "Opus 5.5",
    });
    expect(otherModel(models, "Opus")).toEqual({
      optionId: "model",
      value: "fable",
      name: "Fable 5.2",
    });
    expect(otherModel(models, null)).toBeNull();
    expect(otherModel(null, "Fable")).toBeNull();
  });
});
