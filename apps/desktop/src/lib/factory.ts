import type {
  AgentEntry,
  ChatSummary,
  CoordinationMember,
  CoordinatorSnapshot,
  FactoryKind,
  FactoryMode,
  FactoryPreferences,
  FactoryRoute,
  RouteChoice,
  RouteSource,
} from "../bindings";
import { levelName } from "./chat/present";

/**
 * Software Factory (an experiment; stored as "coordinated projects"; docs/software-factory.md):
 * the words the window uses for its kinds of work, its modes and its routes. Rust decides who runs
 * what (`ghost-core/src/factory/router.rs`); this only names it. The name is always written in
 * full: "Factory" alone is another company's product.
 */
export const FACTORY = "Software Factory";

/** Every kind of work, in Rust's order (`FactoryKind::ALL`): the coordinator first. */
export const FACTORY_KINDS: readonly FactoryKind[] = [
  "coordinator",
  "logic",
  "implementation",
  "design",
  "infrastructure",
  "writing",
  "review",
  "research",
];

export const KIND_LABELS: Readonly<Record<FactoryKind, string>> = {
  coordinator: "Coordinator",
  logic: "Logic and architecture",
  implementation: "Implementation",
  design: "Design",
  infrastructure: "Infrastructure",
  writing: "Writing",
  review: "Review and tests",
  research: "Research",
};

/** What each kind covers, one line under its row in Settings. */
export const KIND_DETAILS: Readonly<Record<FactoryKind, string>> = {
  coordinator: "Plans the work, starts the workers and reports to you.",
  logic: "Architecture, data models and the hard parts of the code.",
  implementation: "Writes and changes the code.",
  design: "Screens, styling and visual polish.",
  infrastructure: "Builds, deploys, CI and environments.",
  writing: "Copy, docs and marketing text.",
  review: "Reviews changes and writes tests.",
  research: "Reads docs and code and compares options.",
};

export const FACTORY_MODES: readonly FactoryMode[] = ["lowest_cost", "balanced", "best_quality"];

export const MODE_LABELS: Readonly<Record<FactoryMode, string>> = {
  lowest_cost: "Lowest cost",
  balanced: "Balanced",
  best_quality: "Best quality",
};

export const MODE_DETAILS: Readonly<Record<FactoryMode, string>> = {
  lowest_cost: "The cheapest model that still does the kind of work well.",
  balanced: "The cheapest model within a point of the best for the kind.",
  best_quality: "The best model for each kind, whatever it costs.",
};

/** Settings' defaults, as Rust's (`FactoryPreferences::default`). */
export const DEFAULT_FACTORY: FactoryPreferences = {
  mode: "balanced",
  routes: {},
  avoid_near_limit: true,
  excluded_agents: [],
};

/** A chat's part in a project's Software Factory, as its sidebar row and header say it. */
export function memberWords(member: CoordinationMember): string {
  if (member.role === "coordinator") return `${FACTORY} coordinator`;
  return member.kind ? `${FACTORY} worker, ${KIND_LABELS[member.kind]}` : `${FACTORY} worker`;
}

/** A thinking level by its id, in words: "high" is "High". */
function effortWords(effort: string | null, name: string | null): string | null {
  // Claude Code names its levels by their ids ("low"), so a name is worded like an id.
  const value = effort ?? name;
  return value ? levelName({ value, name: name ?? value }) : null;
}

/** What a route runs on: "Codex, GPT-6.3 Astra, High"; the agent alone on its own defaults. */
export function routeWords(route: RouteChoice): string {
  return [
    route.agent_name,
    route.model_name ?? route.model,
    effortWords(route.effort, route.effort_name),
  ]
    .filter(Boolean)
    .join(", ");
}

const SOURCE_LABELS: Readonly<Record<RouteSource, string>> = {
  rule: "Your rule",
  coordinator: "The coordinator's choice",
  auto: "Auto",
  fallback: "The coordinator's agent",
};

/** Why a route is what it is: "Your rule", "Auto, balanced". */
export function sourceWords(source: RouteSource, mode: FactoryMode): string {
  return source === "auto" ? `Auto, ${MODE_LABELS[mode].toLowerCase()}` : SOURCE_LABELS[source];
}

/** A rule in Settings: "Auto", or "Codex, GPT-6.3 Astra, High". */
export function ruleWords(
  rule: FactoryRoute | null | undefined,
  agents: readonly AgentEntry[] | null,
  modelName?: string | null,
): string {
  if (!rule) return "Auto";
  const agent = agents?.find((entry) => entry.id === rule.agent)?.name ?? rule.agent;
  return [agent, modelName ?? rule.model, effortWords(rule.effort, null)]
    .filter(Boolean)
    .join(", ");
}

/** The agents the router may pick from: those ready here, the Demo agent never. */
export function routableAgents(agents: readonly AgentEntry[] | null): AgentEntry[] {
  return (agents ?? []).filter(
    (agent) => agent.availability.state === "ready" && agent.id !== "mock",
  );
}

/** What a chat is doing, in the factory's words. */
export function chatState(chat: ChatSummary | undefined): {
  readonly word: string;
  readonly tone: "work" | "you" | "bad" | "idle";
} {
  if (!chat) return { word: "Not open", tone: "idle" };
  if (chat.needs_attention) return { word: "Needs you", tone: "you" };
  if (chat.status === "running" || chat.status === "starting" || chat.status === "cancelling")
    return { word: "Working", tone: "work" };
  if (chat.status === "failed" || chat.status === "auth_required")
    return { word: "Stopped on an error", tone: "bad" };
  return { word: "Idle", tone: "idle" };
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/**
 * The factory's one line of state, under its title: "Ready for a task", why it is paused, or
 * "Coordinator working, 2 workers working, 4 open tasks".
 */
export function factoryStateWords(
  snapshot: CoordinatorSnapshot | null,
  live: ReadonlyMap<string, ChatSummary>,
): string {
  if (!snapshot) return "Reading the project";
  if (!snapshot.coordinator_chat_id) return "Ready for a task";
  // Ghost's own reason is a whole sentence ("Ghost paused this project: ...").
  if (snapshot.paused)
    return (
      snapshot.pause_reason ?? "Paused. No worker starts and no routine runs until you resume."
    );
  const coordinator = chatState(live.get(snapshot.coordinator_chat_id));
  const working = snapshot.workers.filter(
    (worker) => !worker.closed && chatState(live.get(worker.chat_id)).tone === "work",
  ).length;
  const open = snapshot.tasks.filter((task) => task.status !== "done").length;
  return [
    `Coordinator ${coordinator.word.toLowerCase()}`,
    working > 0 ? `${plural(working, "worker", "workers")} working` : null,
    plural(open, "open task", "open tasks"),
  ]
    .filter(Boolean)
    .join(", ");
}

/** A link as its site: "github.com" for a pull request there. */
export function linkHost(link: string): string {
  try {
    return new URL(link).host || link;
  } catch {
    return link;
  }
}

export const bytesOf = (text: string): number => new TextEncoder().encode(text).length;
