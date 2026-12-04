import type { AgentEntry } from "../bindings";

/**
 * The agents Rust can install with one reviewed, version-pinned npm command. The rest keep their
 * guide, each for its reason in docs/setup-actions.md.
 */
export const ONE_CLICK: readonly string[] = ["claude", "codex", "pi", "opencode", "grok"];

/** Rust offers the reviewed npm installation on Windows and macOS; Linux keeps the guides. */
export const CAN_INSTALL =
  typeof navigator === "undefined" || !/\bLinux\b/u.test(navigator.userAgent);

/** Whether Ghost can install this missing agent itself, with the Agents page's own Install. */
export function installsHere(agent: Pick<AgentEntry, "id" | "availability">): boolean {
  return CAN_INSTALL && agent.availability.state === "missing" && ONE_CLICK.includes(agent.id);
}
