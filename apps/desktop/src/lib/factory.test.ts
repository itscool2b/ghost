import { describe, expect, it } from "vitest";
import type { AgentEntry, ChatSummary, CoordinatorSnapshot, RouteChoice } from "../bindings";
import {
  chatState,
  DEFAULT_FACTORY,
  FACTORY_KINDS,
  factoryStateWords,
  KIND_DETAILS,
  KIND_LABELS,
  linkHost,
  memberWords,
  routableAgents,
  routeWords,
  ruleWords,
  sourceWords,
} from "./factory";

const route = (extra: Partial<RouteChoice> = {}): RouteChoice => ({
  kind: "design",
  agent: "codex",
  agent_name: "Codex",
  model: "gpt-6.3-astra",
  model_name: "GPT-6.3 Astra",
  effort: "high",
  effort_name: null,
  source: "auto",
  note: "",
  ...extra,
});

const agent = (id: string, ready = true): AgentEntry =>
  ({
    id,
    name: id === "codex" ? "Codex" : id === "claude" ? "Claude Code" : id,
    availability: ready
      ? { state: "ready", version: "1.0.0", path: `/bin/${id}` }
      : { state: "missing", reason: "Not installed" },
  }) as AgentEntry;

const chat = (id: string, extra: Partial<ChatSummary> = {}): ChatSummary =>
  ({ id, status: "ready", needs_attention: false, ...extra }) as ChatSummary;

const snapshot = (extra: Partial<CoordinatorSnapshot> = {}): CoordinatorSnapshot =>
  ({
    project_id: "p",
    coordinator_chat_id: "coordinator",
    brief: "",
    paused: false,
    pause_reason: null,
    workers: [],
    tasks: [],
    files: [],
    decisions: [],
    routines: [],
    ...extra,
  }) as unknown as CoordinatorSnapshot;

describe("Software Factory's words", () => {
  it("names every kind of work, in Rust's order, the coordinator first", () => {
    expect(FACTORY_KINDS[0]).toBe("coordinator");
    for (const kind of FACTORY_KINDS) {
      expect(KIND_LABELS[kind]).toBeTruthy();
      expect(KIND_DETAILS[kind]).toMatch(/\.$/);
    }
    expect(DEFAULT_FACTORY).toEqual({
      mode: "balanced",
      routes: {},
      avoid_near_limit: true,
      excluded_agents: [],
    });
  });

  it("says a chat's part in full, never Factory alone", () => {
    expect(memberWords({ chat_id: "c", project_id: "p", role: "coordinator", name: "x" })).toBe(
      "Software Factory coordinator",
    );
    expect(
      memberWords({ chat_id: "w", project_id: "p", role: "worker", name: "api", kind: "design" }),
    ).toBe("Software Factory worker, Design");
    expect(memberWords({ chat_id: "w", project_id: "p", role: "worker", name: "old" })).toBe(
      "Software Factory worker",
    );
  });

  it("says what a route runs on, leaving out what the agent decides", () => {
    expect(routeWords(route())).toBe("Codex, GPT-6.3 Astra, High");
    expect(routeWords(route({ effort: "low", effort_name: "low" }))).toBe(
      "Codex, GPT-6.3 Astra, Low",
    );
    expect(routeWords(route({ effort: "xhigh", effort_name: "Extra high" }))).toBe(
      "Codex, GPT-6.3 Astra, Extra high",
    );
    expect(routeWords(route({ model: "luna", model_name: null, effort: null }))).toBe(
      "Codex, luna",
    );
    expect(routeWords(route({ model: null, model_name: null, effort: null }))).toBe("Codex");
  });

  it("says why a route is what it is", () => {
    expect(sourceWords("rule", "balanced")).toBe("Your rule");
    expect(sourceWords("auto", "balanced")).toBe("Auto, balanced");
    expect(sourceWords("auto", "best_quality")).toBe("Auto, best quality");
    expect(sourceWords("auto", "lowest_cost")).toBe("Auto, lowest cost");
    expect(sourceWords("coordinator", "balanced")).toBe("The coordinator's choice");
    expect(sourceWords("fallback", "balanced")).toBe("The coordinator's agent");
  });

  it("names a rule by its agent's name, Auto without one", () => {
    const agents = [agent("codex"), agent("claude")];
    expect(ruleWords(null, agents)).toBe("Auto");
    expect(ruleWords(undefined, agents)).toBe("Auto");
    expect(ruleWords({ agent: "codex", model: "gpt-6.3-astra", effort: "high" }, agents)).toBe(
      "Codex, gpt-6.3-astra, High",
    );
    expect(
      ruleWords({ agent: "codex", model: "gpt-6.3-astra", effort: null }, agents, "GPT-6.3 Astra"),
    ).toBe("Codex, GPT-6.3 Astra");
    // An agent no longer installed keeps its id rather than vanishing.
    expect(ruleWords({ agent: "gone", model: null, effort: null }, agents)).toBe("gone");
  });

  it("offers the router only agents ready here, the Demo agent never", () => {
    const ids = routableAgents([
      agent("claude"),
      agent("mock"),
      agent("pi", false),
      agent("codex"),
    ]).map((entry) => entry.id);
    expect(ids).toEqual(["claude", "codex"]);
    expect(routableAgents(null)).toEqual([]);
  });

  it("says what a chat is doing", () => {
    expect(chatState(undefined)).toEqual({ word: "Not open", tone: "idle" });
    expect(chatState(chat("c", { needs_attention: true, status: "running" })).tone).toBe("you");
    expect(chatState(chat("c", { status: "starting" })).word).toBe("Working");
    expect(chatState(chat("c", { status: "auth_required" })).tone).toBe("bad");
    expect(chatState(chat("c", { status: "stopped" })).word).toBe("Idle");
  });

  it("puts the factory's state in one line", () => {
    const live = new Map([
      ["coordinator", chat("coordinator", { status: "running" })],
      ["w1", chat("w1", { status: "running" })],
      ["w2", chat("w2", { status: "ready" })],
      ["w3", chat("w3", { status: "running" })],
    ]);
    const worker = (chat_id: string, closed = false) =>
      ({ chat_id, name: chat_id, closed }) as CoordinatorSnapshot["workers"][number];
    const task = (number: number, status: CoordinatorSnapshot["tasks"][number]["status"]) =>
      ({ number, status }) as CoordinatorSnapshot["tasks"][number];
    expect(factoryStateWords(null, live)).toBe("Reading the project");
    expect(factoryStateWords(snapshot({ coordinator_chat_id: null }), live)).toBe(
      "Ready for a task",
    );
    expect(factoryStateWords(snapshot({ paused: true }), live)).toBe(
      "Paused. No worker starts and no routine runs until you resume.",
    );
    expect(
      factoryStateWords(
        snapshot({ paused: true, pause_reason: "Ghost paused this project: it spent its hour." }),
        live,
      ),
    ).toBe("Ghost paused this project: it spent its hour.");
    // A dismissed worker does not count, nor does a done task.
    expect(
      factoryStateWords(
        snapshot({
          workers: [worker("w1"), worker("w2"), worker("w3", true)],
          tasks: [task(1, "todo"), task(2, "doing"), task(3, "done")],
        }),
        live,
      ),
    ).toBe("Coordinator working, 1 worker working, 2 open tasks");
    expect(factoryStateWords(snapshot({ tasks: [task(1, "review")] }), new Map())).toBe(
      "Coordinator not open, 1 open task",
    );
  });

  it("shows a link as its site", () => {
    expect(linkHost("https://github.com/acme/app/pull/7")).toBe("github.com");
    expect(linkHost("not a link")).toBe("not a link");
  });
});
