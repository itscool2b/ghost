import type { PromptOrigin } from "../../bindings";

/**
 * A prompt Ghost itself sent to a chat for its project's Software Factory: the task that starts a
 * coordinator, a worker's assignment, a worker's report on its way to the coordinator, a routine.
 *
 * `EVENT_PREFIX` in `crates/ghost-core/src/session/coordinator.rs` begins each one:
 *
 *     [auracode project event] <title>\n
 *     \n
 *     <what the agent was sent>
 *
 * The person did not type it, so the chat shows it as one quiet line that opens what was sent,
 * not as their message.
 */
export interface ProjectEvent {
  /** What happened, in a few words: "Worker report", "Routine: Watch pull requests". */
  readonly title: string;
  /** Everything the agent was sent after the title. */
  readonly body: string;
}

const PREFIX = "[auracode project event] ";

/** The event a sent message is, or null for a message the person wrote. */
export function projectEvent(sent: string): ProjectEvent | null {
  if (!sent.startsWith(PREFIX)) return null;
  const rest = sent.slice(PREFIX.length);
  const end = rest.indexOf("\n");
  const title = (end < 0 ? rest : rest.slice(0, end)).trim();
  if (!title) return null;
  return { title, body: end < 0 ? "" : rest.slice(end + 1).replace(/^\n+/u, "") };
}

/** How a sent prompt reads in a chat. */
export type SentPrompt =
  | { readonly kind: "event"; readonly event: ProjectEvent }
  | { readonly kind: "continuation" }
  | { readonly kind: "person" };

/**
 * What a sent prompt is. Its origin decides when its turn named one (from December 2026): only
 * what Ghost sent folds, so a message the person typed with the marker stays theirs. Without one
 * (an older turn, a message typed while a turn ran) the marker decides, as it always did.
 */
export function sentPrompt(text: string, origin: PromptOrigin | null | undefined): SentPrompt {
  if (origin === "continuation") return { kind: "continuation" };
  if (origin === "person") return { kind: "person" };
  const event = projectEvent(text);
  if (event) return { kind: "event", event };
  // Ghost's own without the marker: still not the person's words.
  if (origin === "project")
    return { kind: "event", event: { title: "Software Factory", body: text } };
  return { kind: "person" };
}

/**
 * The words a queued prompt is listed by when Ghost queued it (a Software Factory event, the
 * continuation after a usage limit), or null for the person's own, listed by what they wrote.
 */
export function queuedWords(
  preview: string,
  origin: PromptOrigin | null | undefined,
): string | null {
  if (origin === "continuation") return "Carry on after the usage limit";
  if (origin !== "project") return null;
  const event = projectEvent(preview);
  return event ? `Software Factory: ${event.title}` : "Software Factory";
}
