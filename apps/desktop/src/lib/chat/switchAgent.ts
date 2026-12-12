/**
 * Changing a chat's agent in one step.
 *
 * It used to take a review dialog: pick the agent, read "Review continuation", press "Stop
 * session to continue", wait, press "Switch to …" (owner, 1 December 2026: "if im switching
 * harnesses, make the switch UX and UI wayyy cleaner and better"). The steps are the same ones
 * Rust has always required (the old agent stopped, a handoff prepared from what was said, the
 * handoff saved for the next message); Ghost now takes them itself when nothing is under way, and
 * says what it did with a way back.
 */
import type { ContinuationPreview, ContinuationResult, SessionStatus } from "../../bindings";
import type { ConversationTransport } from "../conversation";
import { hasProcess } from "./transcript";

export type SwitchStep = "stopping" | "preparing" | "saving";

/**
 * Whether the switch can happen at once, or the person has to choose first.
 *
 * - `now`: nothing is under way. An idle agent is stopped on the way, which loses nothing.
 * - `turn`: the agent is working. Switch when the turn ends, or stop it.
 * - `waiting`: the agent is waiting for an answer (a permission, a question).
 * - `queued`: messages are queued for the agent that is being left.
 * - `busy`: the chat is starting or stopping.
 */
export type SwitchWhen = "now" | "turn" | "waiting" | "queued" | "busy";

export function switchWhen(status: SessionStatus, queued: number, requests: number): SwitchWhen {
  if (status === "starting" || status === "stopping" || status === "cancelling") return "busy";
  if (requests > 0) return "waiting";
  if (status === "running") return "turn";
  if (queued > 0) return "queued";
  return "now";
}

/**
 * Whether "After this turn" goes ahead: once nothing is under way. A turn a usage limit ended
 * leaves its message held, and nothing is under way then either: the switch takes the message
 * along, as "Continue with Codex" on the limit card does.
 */
export function switchLaterGoes(when: SwitchWhen, limited: boolean): boolean {
  return when === "now" || (when === "queued" && limited);
}

export interface SwitchResult {
  readonly result: ContinuationResult;
  readonly preview: ContinuationPreview;
}

/**
 * Stops the chat's agent when it runs, prepares the handoff and saves it for the next message.
 * Nothing new is sent; messages the person chose to take along ("Take them to Codex", "Continue
 * with Codex" on a usage limit's card) go to the new agent at once, in order, the first with the
 * handoff. Throws with a sentence for the person when a step fails; the chat is then as it was,
 * apart from an agent that was stopped.
 */
export async function switchAgent(options: {
  readonly api: Pick<ConversationTransport, "preview" | "apply">;
  readonly chatId: string;
  readonly agentId: string;
  /** The chat's status now, read each time. */
  readonly status: () => SessionStatus;
  readonly stop: () => Promise<void>;
  readonly onStep?: (step: SwitchStep) => void;
  /** How often a stop is looked at, and how many times: a minute by default. */
  readonly every?: number;
  readonly tries?: number;
}): Promise<SwitchResult> {
  const { api, chatId, agentId, status, stop, onStep } = options;
  const every = options.every ?? 250;
  const tries = options.tries ?? 240;
  if (hasProcess(status())) {
    onStep?.("stopping");
    await stop();
    for (let waited = 0; hasProcess(status()); waited += 1) {
      if (waited >= tries)
        throw new Error(
          "The agent did not stop in time. Stop it from the chat's menu, then switch.",
        );
      await new Promise((done) => setTimeout(done, every));
    }
  }
  onStep?.("preparing");
  const preview = await api.preview(chatId, { type: "switch_agent", agent_id: agentId });
  onStep?.("saving");
  const result = await api.apply(chatId, preview.token);
  return { result, preview };
}

/** What a step reads as while it runs. */
export function stepText(step: SwitchStep, from: string, to: string): string {
  switch (step) {
    case "stopping":
      return `Stopping ${from}…`;
    case "preparing":
      return `Preparing what ${to} needs to know…`;
    case "saving":
      return `Switching to ${to}…`;
  }
}
