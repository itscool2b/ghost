/**
 * Agent updates as Rust runs them, for the previews (`?preview=agent-updates`, `?preview=agents`).
 * Each update is queued behind another in the same lane (two npm installs into one folder take
 * turns), runs, and ends updated, unchanged or failed on the agent's entry (`AgentEntry.update`);
 * every change is announced as Rust's `auracode-agents-changed` is. Nothing runs.
 */
import type { AgentEntry, AgentUpdateState } from "../bindings";
import type { TerminalTransport } from "../lib/terminal";

/** How one agent's updates go. */
export interface FakeUpdatePlan {
  /** The installer's lane: updates in one lane take turns, others run at the same time. */
  readonly lane: string;
  /** How long its command runs, in milliseconds. */
  readonly takes?: number;
  /** How its next updates end, in order; once these are used up, they pass. */
  readonly outcomes?: ("pass" | "fail" | "unchanged")[];
  /** What a failure says, as Rust's error does. */
  readonly failure?: string;
  /** What the updater printed, by how it ended. */
  readonly printed?: { readonly pass?: string; readonly fail?: string };
  /** The version it reaches: the newer release, unless said. */
  readonly reaches?: string;
}

export interface FakeUpdater {
  update(agentId: string): Promise<void>;
  /** What the updater printed in the agent's last update. */
  output(agentId: string): Promise<string | null>;
  /** The update runs in the terminal sheet instead: the background one is no longer news. */
  forget(agentId: string): void;
}

const ALREADY = "This agent is already updating.";

function running(state: AgentUpdateState | null | undefined): boolean {
  return state?.state === "queued" || state?.state === "updating";
}

/**
 * `agents` are the entries the fixture lists (changed in place); `changed` tells the window to
 * read them again.
 */
export function fakeAgentUpdates(
  agents: () => readonly AgentEntry[],
  plans: Readonly<Record<string, FakeUpdatePlan>>,
  changed: () => void,
): FakeUpdater {
  const holders = new Map<string, string>();
  const waiting = new Map<string, { agentId: string; go: () => void }[]>();
  const printed = new Map<string, string | null>();
  const outcomes = new Map(
    Object.entries(plans).map(([id, plan]) => [id, [...(plan.outcomes ?? [])]]),
  );
  const find = (agentId: string): AgentEntry => {
    const agent = agents().find((entry) => entry.id === agentId);
    if (!agent) throw new Error(`No agent ${agentId} in this fixture.`);
    return agent;
  };
  const set = (agent: AgentEntry, state: AgentUpdateState | null) => {
    agent.update = state;
    changed();
  };
  return {
    async update(agentId) {
      const agent = find(agentId);
      const plan = plans[agentId] ?? { lane: `vendor:${agentId}` };
      if (running(agent.update)) throw new Error(ALREADY);
      printed.set(agentId, null);
      const holder = holders.get(plan.lane);
      if (holder !== undefined) {
        set(agent, { state: "queued", behind: holder, since: Date.now() });
        await new Promise<void>((go) => {
          const queue = waiting.get(plan.lane) ?? [];
          queue.push({ agentId, go });
          waiting.set(plan.lane, queue);
        });
      } else holders.set(plan.lane, agent.name);
      set(agent, { state: "updating", since: Date.now() });
      try {
        await new Promise((done) => setTimeout(done, plan.takes ?? 600));
        const outcome = outcomes.get(agentId)?.shift() ?? "pass";
        const from =
          agent.installation?.version ??
          (agent.availability.state === "ready" ? agent.availability.version : null);
        if (outcome === "fail") {
          printed.set(agentId, plan.printed?.fail ?? null);
          const message = plan.failure ?? "The vendor's command failed with exit code 1.";
          set(agent, { state: "failed", message, at: Date.now() });
          throw new Error(message);
        }
        printed.set(agentId, plan.printed?.pass ?? null);
        if (outcome === "unchanged") {
          set(agent, { state: "unchanged", version: from ?? "", at: Date.now() });
          return;
        }
        const harness = agent.harness;
        const to =
          plan.reaches ??
          (harness?.state === "update_available" ? harness.latest : (from ?? "the newest"));
        if (agent.availability.state === "ready")
          agent.availability = { ...agent.availability, version: to };
        if (agent.installation) agent.installation = { ...agent.installation, version: to };
        agent.harness = { state: "up_to_date", version: to, checked_at: Date.now() };
        set(agent, { state: "updated", from, to, at: Date.now() });
      } finally {
        // The next in the lane takes it straight away, and those after it wait behind it.
        const queue = waiting.get(plan.lane) ?? [];
        const next = queue.shift();
        if (next) {
          const name = find(next.agentId).name;
          holders.set(plan.lane, name);
          for (const later of queue) {
            const entry = find(later.agentId);
            if (entry.update?.state === "queued")
              set(entry, { state: "queued", behind: name, since: entry.update.since });
          }
          next.go();
        } else holders.delete(plan.lane);
      }
    },
    output: async (agentId) => printed.get(agentId) ?? null,
    forget(agentId) {
      const agent = find(agentId);
      if (agent.update && !running(agent.update)) set(agent, null);
    },
  };
}

/**
 * A failed update's "Run in terminal", played in the terminal sheet: the vendor's output, then a
 * passing exit that leaves the agent at `to`. Nothing runs.
 */
export function fakeUpdateTerminal(
  updater: FakeUpdater,
  agents: () => readonly AgentEntry[],
  from: string,
  to: string,
): TerminalTransport {
  let updating: string | null = null;
  let played = false;
  return {
    reserve: async () => "update-fixture",
    start: async (id, agentId) => {
      // Rust forgets the background update's failure when this run starts.
      updater.forget(agentId);
      updating = agentId;
      played = false;
      return id;
    },
    read: async () => {
      if (played) return { bytes: [], done: true, exit_code: 0, truncated: false };
      played = true;
      await new Promise((done) => setTimeout(done, 300));
      const agent = agents().find((entry) => entry.id === updating);
      if (agent) {
        agent.harness = { state: "up_to_date", version: to, checked_at: Date.now() };
        if (agent.installation) agent.installation = { ...agent.installation, version: to };
      }
      // A terminal's lines end in CR LF, as a vendor's output through a real one does.
      const printed = [
        `Current version: ${from}`,
        "Checking for updates...",
        `Updating to ${to}...`,
        `Successfully updated to ${to}`,
        "",
      ].join("\r\n");
      return {
        bytes: Array.from(new TextEncoder().encode(printed)),
        done: false,
        exit_code: null,
        truncated: false,
      };
    },
    write: async () => {},
    resize: async () => {},
    close: async () => {},
  };
}
