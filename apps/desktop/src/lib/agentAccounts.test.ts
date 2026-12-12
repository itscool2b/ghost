import { describe, expect, it } from "vitest";
import type { AgentAccounts, ConfigOption, LimitWindow } from "../bindings";
import {
  type AgentAccountsApi,
  accountName,
  accountsCache,
  bindingWindow,
  binds,
  chatAccount,
  chooseChatAccount,
  liveWindows,
  meterOrder,
  modelMatches,
  modelText,
  modelUsedUp,
  nextAccountName,
  resetText,
  takesAccounts,
  windowWarns,
  windowWords,
} from "./agentAccounts";

const accounts: AgentAccounts = {
  agent_id: "claude",
  accounts: [{ id: "a1", name: "Work", added_at: 0 }],
  active: "a1",
  unavailable: null,
};

describe("added agent accounts", () => {
  it("are Claude Code's, through either connection", () => {
    expect(takesAccounts("claude")).toBe(true);
    expect(takesAccounts("claude-acp")).toBe(true);
    expect(takesAccounts("codex")).toBe(false);
    expect(takesAccounts("mock")).toBe(false);
  });

  it("name the agent's own sign-in and an account that is gone", () => {
    expect(accountName(accounts, null)).toBe("Main account");
    expect(accountName(accounts, "a1")).toBe("Work");
    expect(accountName(accounts, "gone")).toBe("A removed account");
    expect(accountName(null, "a1")).toBe("A removed account");
  });

  it("say when a limit resets, today or on its day", () => {
    const now = new Date(2026, 10, 1, 16, 40).getTime();
    const today = resetText(new Date(2026, 10, 1, 17, 30).getTime(), now);
    expect(today).toMatch(/^Resets at .*5.*30/);
    const later = resetText(new Date(2026, 10, 3, 9, 0).getTime(), now);
    expect(later).toMatch(/^Resets \S+ at /);
    expect(later).not.toMatch(/^Resets at/);
    expect(resetText(null, now)).toBeNull();
  });

  it("name a new account after the ones already there", () => {
    expect(nextAccountName(null)).toBe("Account 2");
    expect(nextAccountName(accounts)).toBe("Account 3");
    const taken = { ...accounts, accounts: [{ id: "a2", name: "Account 3", added_at: 0 }] };
    expect(nextAccountName(taken)).toBe("Account 4");
  });

  it("show the running process's account, else the one the next start uses", () => {
    expect(chatAccount(accounts, "ready", null)).toBeNull();
    expect(chatAccount(accounts, "running", "a1")).toBe("a1");
    expect(chatAccount(accounts, "stopped", null)).toBe("a1");
    expect(chatAccount(accounts, "failed", null)).toBe("a1");
  });

  it("show the account a chat chose at once, before it runs there", () => {
    const work = { account_id: "a1", name: "Work", waiting: true };
    expect(chatAccount(accounts, "running", null, work)).toBe("a1");
    expect(chatAccount(accounts, "stopped", null, { ...work, account_id: null })).toBeNull();
  });

  it("move the chat to the chosen account and let Ghost decide whether it starts", async () => {
    const calls: string[] = [];
    const api = {
      list: async () => accounts,
      use: async (_agent: string, id: string | null) => {
        calls.push(`use:${id}`);
        return { ...accounts, active: id };
      },
      switchChat: async (chat: string, _agent: string, id: string | null) => {
        calls.push(`switch:${chat}:${id}`);
        return { ...accounts, active: id };
      },
    } as unknown as AgentAccountsApi;
    const cache = accountsCache(api);
    const seen: (string | null | undefined)[] = [];
    cache.subscribe(() => seen.push(cache.snapshot("claude").accounts?.active));
    await chooseChatAccount(
      cache,
      { chatId: "c", agentId: "claude", status: "ready", held: false },
      null,
    );
    await chooseChatAccount(
      cache,
      { chatId: "c", agentId: "claude", status: "stopped", held: false },
      "a1",
    );
    await chooseChatAccount(
      cache,
      { chatId: "c", agentId: "claude", status: "stopped", held: true },
      null,
    );
    expect(calls).toEqual(["switch:c:null", "switch:c:a1", "switch:c:null"]);
    expect(seen).toEqual([null, "a1", null]);
    expect(accountsCache(api)).toBe(cache);
  });
});

const window = (
  kind: LimitWindow["kind"],
  used: number,
  model: string | null = null,
  label = kind === "session" ? "5 hours" : "7 days",
  resets_at: number | null = 2_000,
): LimitWindow => ({ label, used_percent: used, resets_at, kind, model, active: false });

describe("usage windows", () => {
  it("match a window's model to the chat's by its words, as Rust does", () => {
    expect(modelMatches("Fable", "fable Fable 5.2")).toBe(true);
    expect(modelMatches("Fable", "opus Opus 5.5")).toBe(false);
    expect(modelMatches("Opus 5.5", "default Default Opus 5.5 for most work")).toBe(true);
    expect(modelMatches("5.5", "opus Opus 5.5")).toBe(false);
  });

  it("let a model's own week bind only a chat on that model", () => {
    const fable = window("model", 100, "Fable");
    expect(binds(window("session", 10), null)).toBe(true);
    expect(binds(fable, "fable Fable 5.2")).toBe(true);
    expect(binds(fable, "opus Opus 5.5")).toBe(false);
    expect(binds(fable, null)).toBe(false);
  });

  it("follow the fullest window that binds the chat, never Fable's for a chat on Opus", () => {
    const windows = [window("session", 30), window("week", 55), window("model", 100, "Fable")];
    expect(bindingWindow(windows, "opus Opus 5.5")?.kind).toBe("week");
    expect(bindingWindow(windows, "fable Fable 5.2")?.kind).toBe("model");
    expect(bindingWindow([], null)).toBeNull();
  });

  it("count a window whose reset has passed as empty", () => {
    const [passed, coming] = liveWindows(
      [window("session", 100, null, "5 hours", 1_000), window("week", 40, null, "7 days", 9_000)],
      5_000,
    );
    expect(passed?.used_percent).toBe(0);
    expect(coming?.used_percent).toBe(40);
    const [reset] = liveWindows(
      [{ ...window("session", 95, null, "5 hours", 1_000), severity: "critical" }],
      5_000,
    );
    expect(reset && windowWarns(reset)).toBe(false);
  });

  it("warn when the agent grades a window filling, or it is full", () => {
    expect(windowWarns(window("session", 40))).toBe(false);
    expect(windowWarns({ ...window("session", 86), severity: "warning" })).toBe(true);
    expect(windowWarns({ ...window("week", 95), severity: "critical" })).toBe(true);
    expect(windowWarns({ ...window("week", 97), severity: "normal" })).toBe(false);
    expect(windowWarns(window("week", 100))).toBe(true);
  });

  it("name what each window limits, and list the binding one first", () => {
    expect(windowWords(window("session", 1))).toBe("5-hour session");
    expect(windowWords(window("week", 1))).toBe("This week, all models");
    expect(windowWords(window("model", 1, "Fable", "7 days (Fable)"))).toBe(
      "This week, Fable only",
    );
    expect(windowWords(window("session", 1, null, "codex (300 min)"))).toBe("5-hour session");
    expect(windowWords(window("other", 1, null, "Spend cap"))).toBe("Spend cap");
    const windows = [window("week", 20), window("model", 100, "Fable"), window("session", 60)];
    expect(meterOrder(windows, "fable Fable 5.2").map((entry) => entry.kind)).toEqual([
      "model",
      "session",
      "week",
    ]);
  });

  it("say a model is used up only while the windows every model shares have room", () => {
    const fable = window("model", 100, "Fable");
    expect(modelUsedUp([window("session", 20), fable], "opus Opus 5.5")).toBe("Fable");
    expect(modelUsedUp([window("session", 100), fable], "opus Opus 5.5")).toBeNull();
    expect(modelUsedUp([window("session", 20), fable], "fable Fable 5.2")).toBeNull();
  });

  it("read the chat's model from its Model option, with what default stands for", () => {
    const option = (current: string): ConfigOption => ({
      id: "model",
      name: "Model",
      description: null,
      category: "model",
      kind: {
        type: "select",
        current,
        choices: [
          {
            value: "default",
            name: "Default",
            description: "Fable 5.2 for most work",
            group: null,
          },
          { value: "opus", name: "Opus 5.5", description: "Strong and fast", group: null },
        ],
      },
      pending: null,
    });
    expect(modelText([option("default")])).toBe("default Default Fable 5.2 for most work");
    expect(modelText([option("opus")])).toBe("opus Opus 5.5");
    expect(modelText([option("sonnet")])).toBe("sonnet");
    expect(modelText(null)).toBeNull();
  });
});
