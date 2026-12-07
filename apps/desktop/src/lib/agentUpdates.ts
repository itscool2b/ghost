import type { AgentEntry, AgentUpdateState, ChatSummary, SessionStatus } from "../bindings";

/**
 * Agent updates as the window's notices show them. Detection compares each installed agent with
 * its latest release (at startup, then every 15 minutes); an agent with a newer release gets a
 * notice that stays until its X. Dismissing lasts for this run of Ghost only, so the notice
 * returns at the next start until the agent is updated, and a newer release than the one
 * dismissed shows again at once.
 *
 * An update itself is Rust's: queued, running, or how it ended, on the agent's entry
 * (`AgentEntry.update`). The notifications panel and Settings > Agents both read it, so an update
 * started in one shows in the other, several run at once, and a notice drawn again mid-update
 * still says it is updating (owner, 5 December 2026: "whenever I update one, like all the
 * notifications disappear").
 */
export interface AgentUpdate {
  readonly agentId: string;
  readonly name: string;
  /** The installed version, as detection last found it. */
  readonly version: string | null;
  /** The newer release, while there is one. */
  readonly latest: string | null;
  /** Where the installation detection found runs from, when it knows. */
  readonly path: string | null;
  /** The agent's update in this run of Ghost, if one was asked for. */
  readonly run: AgentUpdateState | null;
  /**
   * The notice's identity, for dismissing it and for the bell's "new": per release
   * (`claude@2.1.400`), or per finished update (`claude@updated:2.1.400`).
   */
  readonly key: string;
}

/** Whether the update is waiting its turn or running. */
export function updateRunning(run: AgentUpdateState | null): boolean {
  return run?.state === "queued" || run?.state === "updating";
}

/**
 * The agents the notifications panel shows, in the agents' order: every newer release, every
 * update queued or running, every failed one, and each finished one until it is put away.
 */
export function availableUpdates(agents: readonly AgentEntry[] | null): AgentUpdate[] {
  const updates: AgentUpdate[] = [];
  for (const agent of agents ?? []) {
    const harness = agent.harness;
    const newer = harness?.state === "update_available" ? harness : null;
    const run = agent.update ?? null;
    const installed = newer?.version ?? agent.installation?.version ?? null;
    const base = {
      agentId: agent.id,
      name: agent.name,
      version: installed,
      latest: newer?.latest ?? null,
      path: agent.installation?.launch_path ?? null,
      run,
    };
    const release = newer ? `${agent.id}@${newer.latest}` : null;
    switch (run?.state) {
      case "queued":
      case "updating":
        updates.push({ ...base, key: release ?? `${agent.id}@update` });
        break;
      case "failed":
        // A failure stays in sight, even when detection has not answered again yet, until the
        // agent reads up to date: it was updated some other way since.
        if (harness?.state !== "up_to_date")
          updates.push({ ...base, key: release ?? `${agent.id}@failed:${run.at}` });
        break;
      case "updated":
        // Still behind the newest release (its channel has not got it yet): offered again.
        updates.push({ ...base, key: release ?? `${agent.id}@updated:${run.to}` });
        break;
      default:
        // Nothing asked for, or an update that changed nothing: only a newer release shows.
        if (release) updates.push({ ...base, key: release });
    }
  }
  return updates;
}

/** What one update notice says under its title, and whether it is a failure. */
export interface UpdateLine {
  readonly title: string;
  readonly detail: string | null;
  readonly failed: boolean;
}

export function updateLine(update: AgentUpdate): UpdateLine {
  const { run, name, latest, version } = update;
  const have = version ? `You have ${version}.` : null;
  const at = update.path ? ` at ${update.path}` : "";
  switch (run?.state) {
    case "queued":
      return {
        title: latest ? `Updating ${name} to ${latest}` : `Updating ${name}`,
        // Two npm installs into one folder, or two Homebrew upgrades, take turns.
        detail: `Starts when the ${run.behind} update finishes.`,
        failed: false,
      };
    case "updating":
      return {
        title: latest ? `Updating ${name} to ${latest}` : `Updating ${name}`,
        detail: version ? `From ${version}.` : null,
        failed: false,
      };
    case "updated":
      if (latest)
        return {
          title: `${name} ${latest} is available`,
          detail: `Updated to ${run.to}, the newest this installation gets for now.`,
          failed: false,
        };
      return {
        title: `${name} updated to ${run.to}`,
        detail: run.from ? `From ${run.from}.` : null,
        failed: false,
      };
    case "failed":
      return {
        title: latest ? `${name} ${latest} is available` : `${name} did not update`,
        detail: `The update failed. ${run.message}`,
        failed: true,
      };
    case "unchanged":
      return {
        title: latest ? `${name} ${latest} is available` : name,
        detail: `The update finished, but Ghost still finds ${run.version}${at}. The newer release may not be out for this installation yet, or another copy was updated.`,
        failed: false,
      };
    default:
      return {
        title: latest ? `${name} ${latest} is available` : name,
        detail: have,
        failed: false,
      };
  }
}

const WORKING: ReadonlySet<SessionStatus> = new Set([
  "running",
  "starting",
  "cancelling",
  "stopping",
]);

/** How many chats have a turn under way, on any agent: what an app restart would stop. */
export function chatsWorking(chats: readonly ChatSummary[] | null): number {
  return (chats ?? []).filter((chat) => WORKING.has(chat.status)).length;
}

/**
 * How many chats on this agent have a turn under way. Replacing an agent's files under a running
 * turn can fail (Windows holds a running program's files) or break the turn, so an update waits.
 */
export function workingChats(chats: readonly ChatSummary[] | null, agentId: string): number {
  return (chats ?? []).filter((chat) => chat.agent_id === agentId && WORKING.has(chat.status))
    .length;
}

/** Why an update waits for the agent's chats, or `null` when none works. */
export function waitsFor(working: number): string | null {
  if (working <= 0) return null;
  return `Update once its ${working === 1 ? "working chat finishes" : `${working} working chats finish`}.`;
}

/** The releases dismissed in this run of Ghost, as an external store for React. */
export class UpdateNotices {
  #dismissed: ReadonlySet<string> = new Set();
  readonly #listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  readonly getSnapshot = (): ReadonlySet<string> => this.#dismissed;

  dismiss(key: string): void {
    this.dismissAll([key]);
  }

  /** Several at once, telling the listeners once. */
  dismissAll(keys: readonly string[]): void {
    const fresh = keys.filter((key) => !this.#dismissed.has(key));
    if (fresh.length === 0) return;
    this.#dismissed = new Set([...this.#dismissed, ...fresh]);
    for (const listener of [...this.#listeners]) listener();
  }
}

/** One per window: it lives as long as Ghost runs, so a restart shows every notice again. */
export const updateNotices = new UpdateNotices();
