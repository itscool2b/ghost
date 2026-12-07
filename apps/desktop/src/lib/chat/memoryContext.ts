/**
 * The project memory Aura attaches to a message as reference context.
 *
 * `visible_context` in `crates/ghost-core/src/chatstore/memory.rs` appends it after everything the
 * person sent, on the first message of a session and after the memory changes:
 *
 *     \n\nProject memory (Aura reference context, revision <id>)\n
 *     [Last edited by an agent in <place>, not by the user. …\n]
 *     Use this as project background. …\n
 *     \n
 *     <Markdown>\n
 *
 * The saved message is that whole text, so the chat reads it back apart here: the person's words
 * stay the message, and the memory folds behind "Project memory".
 */
export interface MemoryContext {
  /** The revision that was attached, or `empty` when the project had none. */
  readonly revision: string;
  /** "Last edited by an agent in …." when an agent, not the person, wrote this revision. */
  readonly editedBy: string | null;
  /** The memory as the agent received it. */
  readonly markdown: string;
}

export interface SentText {
  /** What the person sent, without the memory attached after it. */
  readonly text: string;
  readonly memory: MemoryContext | null;
}

const MARK = "\n\nProject memory (Aura reference context, revision ";
/** The least of a cut heading that is still taken for one: up to "Project memory (Aura". */
const HEADING_START = MARK.indexOf(" reference");
const GUIDANCE = "Use this as project background.";
const EDITED = "Last edited by an agent in ";
const EDITED_END = ", not by the user.";

/**
 * Splits a sent message into the person's words and the memory attached after them. Only a block
 * with Aura's exact header counts, so a message that merely mentions project memory stays whole.
 */
export function splitMemoryContext(whole: string): SentText {
  const sent = withoutEnvNote(whole);
  for (let at = sent.indexOf(MARK); at >= 0; at = sent.indexOf(MARK, at + 1)) {
    const memory = parse(sent.slice(at + MARK.length));
    if (memory) return { text: sent.slice(0, at), memory };
  }
  return { text: sent, memory: null };
}

/**
 * The note on the project's variables Ghost adds last, after any memory (`env_block` in
 * `crates/ghost-core/src/chatstore/memory.rs`): their names, for the agent. The chat shows the
 * person's words without it.
 */
const ENV_MARK = "\n\nProject environment (Ghost reference context)\n";
const ENV_NOTE = "This project's environment variables ";

export function withoutEnvNote(sent: string): string {
  const at = sent.lastIndexOf(ENV_MARK);
  if (at < 0 || !sent.startsWith(ENV_NOTE, at + ENV_MARK.length)) return sent;
  return sent.slice(0, at);
}

/**
 * A prompt as a handoff quotes it, without the memory Ghost had attached after it. A handoff cuts
 * each prompt to a budget, so the block may stop anywhere: its heading, at the place Ghost puts
 * it, is enough here. Reading a handoff is the only use; a message is split with
 * [`splitMemoryContext`], which wants the whole block.
 */
export function withoutMemory(whole: string): string {
  const prompt = withoutEnvNote(whole);
  const split = splitMemoryContext(prompt);
  if (split.memory) return split.text;
  const at = prompt.lastIndexOf(MARK);
  if (at < 0) {
    // Cut inside the heading itself: enough of it to be no one's own words.
    for (let length = MARK.length - 1; length >= HEADING_START; length -= 1)
      if (prompt.endsWith(MARK.slice(0, length))) return prompt.slice(0, -length);
    return prompt;
  }
  const rest = prompt.slice(at + MARK.length);
  // "<revision>)" and then Ghost's own lines, or the cut end of them.
  const close = rest.indexOf(")\n");
  // Cut inside the revision, or right after it: one word, perhaps with its bracket.
  if (close < 0) return /\s/.test(rest.replace(/\)$/, "")) ? prompt : prompt.slice(0, at);
  const revision = rest.slice(0, close);
  if (revision === "" || /\s/.test(revision)) return prompt;
  const first = rest.slice(close + 2).split("\n", 1)[0] ?? "";
  // The line after the heading is one of Ghost's two, whole or cut.
  const begins = (whole: string) => whole.startsWith(first) || first.startsWith(whole);
  return begins(EDITED) || begins(GUIDANCE) ? prompt.slice(0, at) : prompt;
}

/** One note as the list names it. */
export interface MemoryNoteLine {
  readonly name: string;
  /** "3 days old". */
  readonly age: string;
  /** Who saved it last, as Rust names them: "agent", "bot" or "user". */
  readonly savedBy: string;
  /** What it is for, in the words it was saved with. */
  readonly about: string;
}

/** The attached memory laid out: the brief, and the notes the agent was told it can read. */
export interface MemoryParts {
  readonly brief: string;
  readonly notes: readonly MemoryNoteLine[];
  /** How many notes the project has, which is more than `notes` only if a line did not parse. */
  readonly noteCount: number;
  /** Notes sent whole after the brief, for an agent that cannot read them itself. */
  readonly included: readonly { readonly name: string; readonly text: string }[];
  /**
   * After a change of notes only: each note that changed and how ("release-steps (saved by an
   * agent)"). The brief was not sent again.
   */
  readonly changed: readonly string[] | null;
}

const EMPTY_BRIEF = /^\((?:Project memory|The brief) is empty\.\)$/u;
const LIST = /^Notes \((\d+)\): [^\n]*\n/u;
/** `Changes::line` in `crates/ghost-core/src/chatstore/memory_notes.rs`. */
const CHANGED = /^Notes changed since your last message: (.+)\. Read one with [^\n]*$/u;

/**
 * Reads the memory Ghost attached (`visible_context` and `changed_context` in
 * `crates/ghost-core/src/chatstore/memory.rs`) into its parts. Anything that is not laid out that
 * way is the brief, whole: memory from before notes existed reads exactly so.
 */
export function memoryParts(markdown: string): MemoryParts {
  const list = LIST.exec(markdown);
  const briefAt = markdown.indexOf("\n\nBrief:\n");
  if (!list || briefAt < 0) {
    // The one line a change of notes sends, or a brief with no notes.
    const changed = CHANGED.exec(markdown);
    return changed
      ? {
          brief: "",
          notes: [],
          noteCount: 0,
          included: [],
          changed: (changed[1] ?? "").split("; "),
        }
      : {
          brief: EMPTY_BRIEF.test(markdown) ? "" : markdown,
          notes: [],
          noteCount: 0,
          included: [],
          changed: null,
        };
  }
  const notes: MemoryNoteLine[] = [];
  for (const line of markdown.slice(list[0].length, briefAt).split("\n")) {
    const fields = /^- (.+?) \| (.+?) \| (.+?) \| (.*)$/u.exec(line);
    if (!fields) continue;
    const about = fields[4] ?? "";
    notes.push({
      name: fields[1] ?? "",
      age: fields[2] ?? "",
      savedBy: fields[3] ?? "",
      about: /^".*"$/u.test(about) ? about.slice(1, -1) : about,
    });
  }
  let rest = markdown.slice(briefAt + "\n\nBrief:\n".length);
  rest = rest.replace(/\nThe other notes are too long to include here\.\n?$/u, "");
  // Whole notes follow the brief, each under "Note <name>:" for a note the list names.
  const included: { name: string; text: string }[] = [];
  const names = new Set(notes.map((note) => note.name));
  const heads = [...rest.matchAll(/\n\nNote ([^\n:]+):\n/gu)].filter((head) =>
    names.has(head[1] ?? ""),
  );
  heads.forEach((head, index) => {
    const start = (head.index ?? 0) + head[0].length;
    const end = heads[index + 1]?.index ?? rest.length;
    included.push({ name: head[1] ?? "", text: rest.slice(start, end).trim() });
  });
  const brief = (heads.length ? rest.slice(0, heads[0]?.index) : rest).trim();
  return {
    brief: EMPTY_BRIEF.test(brief) ? "" : brief,
    notes,
    noteCount: Math.max(Number(list[1]), notes.length),
    included,
    changed: null,
  };
}

function parse(block: string): MemoryContext | null {
  const close = block.indexOf(")\n");
  if (close <= 0) return null;
  const revision = block.slice(0, close);
  if (/\s/.test(revision)) return null;
  const rest = block.slice(close + 2);
  const end = rest.indexOf("\n\n");
  if (end < 0) return null;
  const header = rest.slice(0, end).split("\n");
  const guidance = header.pop();
  if (!guidance?.startsWith(GUIDANCE) || header.length > 1) return null;
  const edited = header[0];
  if (edited !== undefined && !edited.startsWith(EDITED)) return null;
  // Only its start names who edited it; the rest tells the agent how to weigh it.
  const named = edited?.lastIndexOf(EDITED_END) ?? -1;
  const body = rest.slice(end + 2);
  return {
    revision,
    editedBy: edited === undefined ? null : named < 0 ? edited : `${edited.slice(0, named)}.`,
    markdown: body.endsWith("\n") ? body.slice(0, -1) : body,
  };
}
