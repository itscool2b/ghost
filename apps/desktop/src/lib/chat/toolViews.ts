import type { Value } from "../../bindings";
import { safeHref } from "../markdown";
import type { ToolItem } from "./transcript";

/**
 * What an opened tool call shows, by what the call is (owner, 9 December 2026: "Every single tool
 * that we use needs to be looked elite"): a read as the file and its lines, a search as its
 * matches, a fetch as the page, an MCP call as its arguments and its reply, a to-do update as the
 * list, a patch as its changed lines. Each reader here is strict about the one form it knows and
 * returns `null` for anything else, which then shows as the text it is: nothing is ever dropped
 * because it did not fit.
 */

type Fields = { readonly [key: string]: Value };

function record(value: Value | null | undefined): Fields | null {
  return value !== null && value !== undefined && typeof value === "object" && !Array.isArray(value)
    ? value
    : null;
}

function words(value: Value | undefined): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

/** The items Codex reports as tool calls; it hands the whole item over as the call's input. */
const CODEX_ITEMS: ReadonlySet<string> = new Set([
  "commandExecution",
  "fileChange",
  "mcpToolCall",
  "dynamicToolCall",
  "webSearch",
  "imageView",
  "imageGeneration",
  "collabAgentToolCall",
  "contextCompaction",
]);

/** What Codex keeps beside a call's arguments: its own bookkeeping, and what the output shows. */
const CODEX_BOOKKEEPING: ReadonlySet<string> = new Set([
  "type",
  "id",
  "status",
  "result",
  "error",
  "aggregatedOutput",
  "exitCode",
  "durationMs",
  "processId",
  "commandActions",
  "changes",
  "server",
  "tool",
]);

/** A Codex item given as a call's input, with its type. */
export function codexItem(tool: ToolItem): { readonly type: string; readonly item: Fields } | null {
  const item = record(tool.rawInput);
  const type = item && typeof item.type === "string" ? item.type : null;
  return item && type !== null && CODEX_ITEMS.has(type) && typeof item.id === "string"
    ? { type, item }
    : null;
}

/**
 * What the call itself was given. An agent's own input is that; a Codex item carries the call's
 * arguments among its bookkeeping (its id, its state, its result), which is left out.
 */
export function callArguments(tool: ToolItem): Fields | null {
  const codex = codexItem(tool);
  if (codex === null) return record(tool.rawInput);
  const { type, item } = codex;
  if (type === "mcpToolCall" || type === "dynamicToolCall") return record(item.arguments) ?? {};
  if (type === "fileChange" || type === "imageView" || type === "imageGeneration") return {};
  return Object.fromEntries(Object.entries(item).filter(([key]) => !CODEX_BOOKKEEPING.has(key)));
}

/* ---------- A to-do update ---------- */

export interface TodoEntry {
  readonly text: string;
  readonly status: "pending" | "in_progress" | "completed";
}

/**
 * The list a to-do update set: Claude Code's TodoWrite, and any tool that writes the same shape
 * (`todos`, each with its text and its state). `null` for every other call.
 */
export function todoEntries(tool: ToolItem): TodoEntry[] | null {
  const todos = record(tool.rawInput)?.todos;
  if (!Array.isArray(todos)) return null;
  const entries: TodoEntry[] = [];
  for (const todo of todos.slice(0, 100)) {
    const fields = record(todo);
    const text = fields ? words(fields.content) : null;
    if (fields === null || text === null || typeof fields.status !== "string") return null;
    entries.push({
      text: text.trim().slice(0, 500),
      status:
        fields.status === "completed"
          ? "completed"
          : fields.status === "in_progress"
            ? "in_progress"
            : "pending",
    });
  }
  return entries;
}

/* ---------- A read ---------- */

export interface ListingLine {
  /** The line's number in the file. */
  readonly number: number;
  readonly text: string;
}

export interface Listing {
  readonly lines: readonly ListingLine[];
  /** What the tool said around the file's lines, which is not the file's own text. */
  readonly note: string;
  /** The language the agent named on the fence it put around the text. */
  readonly language: string | null;
}

/** `cat -n` as Claude Code's Read writes it: the number, a tab (an arrow once), the line. */
const NUMBERED = /^ *(\d+)(?:\t|→)(.*)$/;
const ARROWED = /^ *(\d+)→(.*)$/;
const FENCE = /^(`{3,}|~{3,})[ \t]*([\w+#.-]*)[ \t]*$/;

/**
 * A read's text as the file's lines. Numbers the tool wrote before each line (Claude Code's
 * `cat -n` form) become the lines' own, and what follows them (a note to the agent) is kept
 * apart; a fence around the whole text is taken off. Text in any other form is numbered from
 * `from`, the line the read started at.
 *
 * `numbered`: the call is Claude Code's Read, whose lines always carry their numbers. Without it
 * only the arrow form counts, since a file may well begin its own lines with a number and a tab.
 */
export function readListing(
  text: string,
  options: { readonly from: number | null; readonly numbered: boolean },
): Listing {
  let rows = text.split("\n");
  if (rows.at(-1) === "") rows.pop();
  let language: string | null = null;
  const open = FENCE.exec(rows[0] ?? "");
  if (open && rows.length >= 2 && rows.at(-1)?.trim() === open[1]) {
    language = open[2] || null;
    rows = rows.slice(1, -1);
  }
  const form = options.numbered ? NUMBERED : ARROWED;
  const lines: ListingLine[] = [];
  let index = 0;
  for (; index < rows.length; index++) {
    const match = form.exec(rows[index] ?? "");
    if (!match) break;
    const number = Number(match[1]);
    const previous = lines[lines.length - 1];
    if (previous && number !== previous.number + 1) break;
    lines.push({ number, text: match[2] ?? "" });
  }
  if (lines.length > 0) return { lines, note: rows.slice(index).join("\n").trim(), language };
  // Claude Code's Read numbers every line: text without numbers is its word about the file.
  if (options.numbered && language === null) return { lines: [], note: text.trim(), language };
  const from = options.from !== null && options.from > 0 ? options.from : 1;
  return { lines: rows.map((line, at) => ({ number: from + at, text: line })), note: "", language };
}

/** The file a read names: its location, or the path it was given. */
export function readPath(tool: ToolItem): string | null {
  const located = tool.locations[0]?.path;
  if (located) return located;
  const input = callArguments(tool);
  if (!input) return null;
  return (
    words(input.file_path) ??
    words(input.path) ??
    words(input.notebook_path) ??
    words(input.absolute_path)
  );
}

/* ---------- A search ---------- */

export interface SearchLine {
  readonly number: number;
  readonly text: string;
  /** A line shown around a match, not a match itself. */
  readonly context: boolean;
  /** Lines were left out between the one before and this one. */
  readonly gap: boolean;
}

export interface SearchFile {
  readonly path: string;
  readonly lines: readonly SearchLine[];
  /** How many matches the tool counted in the file, when it only counted. */
  readonly count: number | null;
}

export interface SearchResults {
  /** Matching lines, files alone, or a count for each file. */
  readonly form: "lines" | "files" | "counts";
  readonly files: readonly SearchFile[];
  /** Matching lines in all; `null` for a list of files. */
  readonly matches: number | null;
  /** What the tool said beside its results (how many it showed, that it found none). */
  readonly notes: readonly string[];
}

const NOTE =
  /^(?:\[Showing results with pagination[^\]]*\]|Found \d[\d,]* (?:files?|matches|match|lines?|total occurrences?)\b.*|No (?:matches|files) found\.?)$/;
const FILE_LINE = /^((?:[A-Za-z]:)?[^:]+):(\d+):(.*)$/;
const FILE_COUNT = /^((?:[A-Za-z]:)?[^:]+):(\d+)$/;
const OWN_LINE = /^(\d+)([:-])(.*)$/;
/** Characters no file name carries, on any system an agent runs on. */
const NOT_IN_PATHS = /[<>"|?*\t]/;

/** A file's path as a search writes one: never a sentence, never a bare number. */
function pathLike(text: string, lenient: boolean): boolean {
  if (text === "" || text.length > 400 || text !== text.trim()) return false;
  if (NOT_IN_PATHS.test(text) || /^\d+$/.test(text)) return false;
  const spaced = /\s/.test(text);
  if (/[\\/]/.test(text)) return lenient || !spaced;
  return !spaced && (lenient || text.includes("."));
}

/**
 * A search's text as its results, in the forms ripgrep writes and Claude Code's Grep and Glob
 * pass on: `path:line:text` (and `path-line-text` around a match), `line:text` for one file,
 * `path:count`, or one path a line. `null` when any line is in none of them.
 *
 * `single`: the one file the search was given, which names the lines of the `line:text` form.
 * `lenient`: the call is known to list files (Grep, Glob), so a path may hold spaces.
 */
export function searchResults(
  text: string,
  options: { readonly single: string | null; readonly lenient: boolean },
): SearchResults | null {
  const notes: string[] = [];
  const rows: string[] = [];
  for (const row of text.split("\n")) {
    const line = row.replace(/\r$/, "");
    if (line.trim() === "") continue;
    if (NOTE.test(line.trim())) notes.push(line.trim());
    else rows.push(line);
  }
  if (rows.length === 0)
    return notes.length > 0 ? { form: "files", files: [], matches: 0, notes } : null;
  const content = rows.filter((row) => row !== "--");

  // Matching lines across files: the paths are those of the matches, which the lines around them share.
  const paths = new Set<string>();
  for (const row of content) {
    const match = FILE_LINE.exec(row);
    if (match?.[1] && pathLike(match[1], true)) paths.add(match[1]);
  }
  if (paths.size > 0) {
    const files = new Map<string, SearchLine[]>();
    let gap = false;
    let matches = 0;
    let last: string | null = null;
    const known = [...paths];
    for (const row of rows) {
      if (row === "--") {
        gap = true;
        continue;
      }
      let path: string | null = null;
      let number = 0;
      let line = "";
      let context = false;
      const match = FILE_LINE.exec(row);
      if (match?.[1] && paths.has(match[1])) {
        path = match[1];
        number = Number(match[2]);
        line = match[3] ?? "";
      } else {
        // The file of the line before first: a line around a match is nearly always its file's.
        const candidates: readonly string[] = last === null ? known : [last, ...known];
        for (const candidate of candidates) {
          if (!row.startsWith(`${candidate}-`)) continue;
          const rest = /^(\d+)-(.*)$/.exec(row.slice(candidate.length + 1));
          if (!rest) continue;
          path = candidate;
          number = Number(rest[1]);
          line = rest[2] ?? "";
          context = true;
          break;
        }
      }
      if (path === null) return null;
      const lines = files.get(path) ?? [];
      lines.push({ number, text: line, context, gap: gap && lines.length > 0 && last === path });
      files.set(path, lines);
      if (!context) matches += 1;
      gap = false;
      last = path;
    }
    return {
      form: "lines",
      files: [...files].map(([path, lines]) => ({ path, lines, count: null })),
      matches,
      notes,
    };
  }

  // Matching lines of the one file the search was given.
  if (content.every((row) => OWN_LINE.test(row))) {
    const lines: SearchLine[] = [];
    let gap = false;
    let matches = 0;
    for (const row of rows) {
      if (row === "--") {
        gap = true;
        continue;
      }
      const match = OWN_LINE.exec(row);
      if (!match) return null;
      const context = match[2] === "-";
      lines.push({
        number: Number(match[1]),
        text: match[3] ?? "",
        context,
        gap: gap && lines.length > 0,
      });
      if (!context) matches += 1;
      gap = false;
    }
    return {
      form: "lines",
      files: [{ path: options.single ?? "", lines, count: null }],
      matches,
      notes,
    };
  }

  // A count for each file.
  const counts = content.map((row) => FILE_COUNT.exec(row));
  if (counts.every((match) => match?.[1] !== undefined && pathLike(match[1], options.lenient))) {
    const files = counts.map((match) => ({
      path: match?.[1] ?? "",
      lines: [],
      count: Number(match?.[2]),
    }));
    return {
      form: "counts",
      files,
      matches: files.reduce((sum, file) => sum + file.count, 0),
      notes,
    };
  }

  // One path a line.
  if (rows.every((row) => !row.includes(":") || /^[A-Za-z]:[\\/][^:]*$/.test(row)))
    if (rows.every((row) => pathLike(row, options.lenient)))
      return {
        form: "files",
        files: rows.map((path) => ({ path, lines: [], count: null })),
        matches: null,
        notes,
      };
  return null;
}

export interface SearchQuery {
  readonly pattern: string | null;
  /** Where it looked, in words: a folder, a glob, a file type, how it compared. */
  readonly scope: readonly string[];
  /** The one file it was given, when its results name no file. */
  readonly single: string | null;
  readonly ignoreCase: boolean;
}

/** The inputs a search's own head line and its results already say. */
export const SEARCH_SHOWN: ReadonlySet<string> = new Set([
  "pattern",
  "query",
  "regex",
  "path",
  "glob",
  "include",
  "type",
  "-i",
  "-n",
  "-A",
  "-B",
  "-C",
  "context",
  "head_limit",
  "multiline",
  "output_mode",
]);

function count(value: Value | undefined): number | null {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}

/** What a search was asked for, from the names agents give it. */
export function searchQuery(tool: ToolItem): SearchQuery {
  const input = callArguments(tool) ?? {};
  const path = words(input.path) ?? tool.locations[0]?.path ?? null;
  const scope: string[] = [];
  if (path) scope.push(`in ${path}`);
  const glob = words(input.glob) ?? words(input.include);
  if (glob) scope.push(glob);
  const type = words(input.type);
  if (type) scope.push(`${type} files`);
  const ignoreCase = input["-i"] === true || input.case_insensitive === true;
  if (ignoreCase) scope.push("ignoring case");
  if (input.multiline === true) scope.push("across lines");
  const around = count(input["-C"]) ?? count(input.context);
  const after = count(input["-A"]);
  const before = count(input["-B"]);
  if (around !== null) scope.push(`${around} ${around === 1 ? "line" : "lines"} around each`);
  else if (before !== null || after !== null)
    scope.push(
      [before === null ? null : `${before} before`, after === null ? null : `${after} after`]
        .filter(Boolean)
        .join(" and "),
    );
  const limit = count(input.head_limit);
  if (limit !== null) scope.push(`the first ${limit}`);
  return {
    pattern: words(input.pattern) ?? words(input.query) ?? words(input.regex),
    scope,
    single: path,
    ignoreCase,
  };
}

/** A range of a line a search's pattern matched. */
export type Mark = readonly [start: number, end: number];

const MAX_MARKED_LINE = 400;
const MAX_MARKS = 20;

/** `pattern` as plain text when it is nothing more: no operator left once escapes are undone. */
function literal(pattern: string): string | null {
  let out = "";
  for (let index = 0; index < pattern.length; index++) {
    const char = pattern[index] ?? "";
    if (char === "\\") {
      const next = pattern[index + 1];
      if (next === undefined || /[A-Za-z0-9]/.test(next)) return null;
      out += next;
      index += 1;
    } else if (/[\^$.|?*+()[\]{}]/.test(char)) return null;
    else out += char;
  }
  return out === "" ? null : out;
}

/** The alternatives of `a|b|c`, split where a bar stands unescaped. */
function alternatives(pattern: string): string[] {
  const parts: string[] = [];
  let part = "";
  for (let index = 0; index < pattern.length; index++) {
    const char = pattern[index] ?? "";
    if (char === "\\") {
      part += char + (pattern[index + 1] ?? "");
      index += 1;
    } else if (char === "|") {
      parts.push(part);
      part = "";
    } else part += char;
  }
  parts.push(part);
  return parts;
}

/**
 * A pattern this page may run as written: short, with nothing a browser reads differently from
 * ripgrep (groups that begin `(?`, POSIX classes, back references), no repeated group and at most
 * two open-ended repeats. ripgrep matches in linear time and a browser does not: a pattern safe
 * there can stall a page here, so anything that could nest its repeats is refused and its lines
 * simply stay unmarked.
 */
function safePattern(pattern: string): boolean {
  if (pattern.length > 200) return false;
  if (/\(\?|\[\[:|\\[1-9]|\\[pPkKxXuU]/.test(pattern)) return false;
  if (/\)[*+?{]/.test(pattern)) return false;
  const repeats = pattern.replace(/\\./g, "").match(/[*+]|\{\d+,\}/g);
  return (repeats?.length ?? 0) <= 2;
}

/**
 * Finds what a search's pattern matched in a line, to mark it. Plain text and alternatives of
 * plain text are found as text; a pattern is run only when it is safe to (see `safePattern`).
 * `null` when the lines stay unmarked.
 */
export function searchMarker(
  pattern: string | null,
  ignoreCase: boolean,
): ((line: string) => Mark[]) | null {
  if (pattern === null || pattern === "") return null;
  const texts = alternatives(pattern).map(literal);
  let find: (line: string) => Mark[];
  if (texts.every((text): text is string => text !== null)) {
    const needles = texts.map((text) => (ignoreCase ? text.toLowerCase() : text));
    find = (line) => {
      const hay = ignoreCase ? line.toLowerCase() : line;
      const marks: Mark[] = [];
      let from = 0;
      while (marks.length < MAX_MARKS) {
        let best: Mark | null = null;
        for (const needle of needles) {
          const at = hay.indexOf(needle, from);
          if (at >= 0 && (best === null || at < best[0])) best = [at, at + needle.length];
        }
        if (best === null) break;
        marks.push(best);
        from = best[1];
      }
      return marks;
    };
  } else {
    if (!safePattern(pattern)) return null;
    let expression: RegExp;
    try {
      expression = new RegExp(pattern, ignoreCase ? "gi" : "g");
    } catch {
      return null;
    }
    find = (line) => {
      const marks: Mark[] = [];
      expression.lastIndex = 0;
      for (const match of line.matchAll(expression)) {
        if (match[0] === "") continue;
        marks.push([match.index, match.index + match[0].length]);
        if (marks.length >= MAX_MARKS) break;
      }
      return marks;
    };
  }
  return (line) => (line.length > MAX_MARKED_LINE ? [] : find(line));
}

/* ---------- A fetch ---------- */

export interface FetchTarget {
  readonly url: string;
  readonly host: string;
  /** The address after its host, when it has more than the root. */
  readonly path: string;
}

/** The page a fetch asked for; only http and https. */
export function fetchTarget(tool: ToolItem): FetchTarget | null {
  const input = callArguments(tool);
  const given = input ? (words(input.url) ?? words(input.uri) ?? words(input.href)) : null;
  const url = given === null ? null : safeHref(given.trim());
  if (url === null || !/^https?:/i.test(url)) return null;
  try {
    const parsed = new URL(url);
    const path = `${parsed.pathname}${parsed.search}`;
    return {
      url,
      host: parsed.hostname.replace(/^www\./, ""),
      path: path === "/" ? "" : path,
    };
  } catch {
    return null;
  }
}

/* ---------- An MCP call ---------- */

export interface McpCall {
  readonly server: string;
  readonly tool: string;
}

/** The server and the tool of an MCP call: Claude Code's `mcp__server__tool`, Codex's item. */
export function mcpCall(tool: ToolItem): McpCall | null {
  const codex = codexItem(tool);
  if (codex?.type === "mcpToolCall") {
    const server = words(codex.item.server);
    const name = words(codex.item.tool);
    return server !== null && name !== null ? { server, tool: name } : null;
  }
  const match = /^mcp__(.+?)__(.+)$/.exec(tool.toolName ?? "");
  return match?.[1] && match[2] ? { server: match[1], tool: match[2] } : null;
}

export interface Reply {
  /** JSON set out over lines, or text as it came. */
  readonly kind: "json" | "text";
  readonly text: string;
}

const MAX_REPLY_CHARS = 200_000;

/** The text of an MCP result's content blocks, or `null` when `value` is not such a result. */
function resultText(value: unknown): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const result = value as { content?: unknown; structuredContent?: unknown };
  if (!Array.isArray(result.content) || result.content.length === 0) return null;
  const parts: string[] = [];
  for (const block of result.content) {
    if (typeof block !== "object" || block === null) return null;
    const { type, text } = block as { type?: unknown; text?: unknown };
    if (typeof type !== "string") return null;
    if (type === "text" && typeof text === "string") parts.push(text);
    else parts.push(`[${type}]`);
  }
  return parts.join("\n\n");
}

/**
 * A reply made readable: JSON over lines with two-space indents, anything else as it came.
 * `envelope`: the call is an MCP call, whose result may still be wrapped in its content blocks
 * (Codex hands it over that way); their text is then what is read.
 */
export function tidyReply(text: string, envelope = false): Reply {
  const trimmed = text.trim();
  if (trimmed.length < 2 || trimmed.length > MAX_REPLY_CHARS) return { kind: "text", text };
  const pair = `${trimmed[0]}${trimmed[trimmed.length - 1]}`;
  if (pair !== "{}" && pair !== "[]") return { kind: "text", text };
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { kind: "text", text };
  }
  if (envelope) {
    const inner = resultText(parsed);
    if (inner !== null) return tidyReply(inner);
  }
  return { kind: "json", text: JSON.stringify(parsed, null, 2) };
}

/* ---------- A patch ---------- */

export interface PatchLine {
  readonly op: "same" | "add" | "remove";
  readonly oldLine: number | null;
  readonly newLine: number | null;
  readonly text: string;
  /** The first line of a hunk after the first: lines were left out before it. */
  readonly gap: boolean;
}

export interface Patch {
  readonly path: string;
  readonly lines: readonly PatchLine[];
  readonly added: number;
  readonly removed: number;
}

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/**
 * One file's change as Codex reports it: the path on the first line, then a unified diff. A new
 * or a deleted file comes as its whole text (`kind` says which). `null` when the text is neither.
 */
export function parsePatch(text: string, kind: string | null): Patch | null {
  const end = text.indexOf("\n");
  const path = (end < 0 ? text : text.slice(0, end)).trim();
  if (path === "" || path.length > 1000) return null;
  const body = end < 0 ? "" : text.slice(end + 1);
  const rows = body.split("\n");
  if (rows.at(-1) === "") rows.pop();
  const lines: PatchLine[] = [];
  let added = 0;
  let removed = 0;
  if (rows.some((row) => HUNK.test(row))) {
    let oldLine = 0;
    let newLine = 0;
    let inside = false;
    let gap = false;
    for (const row of rows) {
      const hunk = HUNK.exec(row);
      if (hunk) {
        oldLine = Number(hunk[1]);
        newLine = Number(hunk[2]);
        gap = inside;
        inside = true;
        continue;
      }
      // What stands before the first hunk names the files, which the head already does.
      if (!inside || row.startsWith("\\")) continue;
      const mark = row[0];
      const rest = row.slice(1);
      if (mark === "+") {
        lines.push({ op: "add", oldLine: null, newLine, text: rest, gap });
        newLine += 1;
        added += 1;
      } else if (mark === "-") {
        lines.push({ op: "remove", oldLine, newLine: null, text: rest, gap });
        oldLine += 1;
        removed += 1;
      } else if (mark === " " || row === "") {
        lines.push({ op: "same", oldLine, newLine, text: rest, gap });
        oldLine += 1;
        newLine += 1;
      } else return null;
      gap = false;
    }
    return { path, lines, added, removed };
  }
  if (kind === "add" || kind === "delete") {
    const add = kind === "add";
    rows.forEach((row, index) => {
      lines.push({
        op: add ? "add" : "remove",
        oldLine: add ? null : index + 1,
        newLine: add ? index + 1 : null,
        text: row,
        gap: false,
      });
    });
    return { path, lines, added: add ? rows.length : 0, removed: add ? 0 : rows.length };
  }
  return null;
}

/** How each file of a Codex file change changed, in the order of its texts. */
export function patchKinds(tool: ToolItem): (string | null)[] {
  const codex = codexItem(tool);
  const changes = codex?.type === "fileChange" ? codex.item.changes : null;
  if (!Array.isArray(changes)) return [];
  return changes.map((change) => {
    const kind = record(record(change)?.kind);
    return kind && typeof kind.type === "string" ? kind.type : null;
  });
}

/* ---------- Which view ---------- */

/** What an opened call's text reads as. */
export type ToolView =
  | "todo"
  | "command"
  | "read"
  | "search"
  | "web-search"
  | "fetch"
  | "mcp"
  | "patch"
  | "report"
  | "plain";

/** The view a call's text takes, from what the call is. */
export function toolView(tool: ToolItem): ToolView {
  if (todoEntries(tool) !== null) return "todo";
  if (mcpCall(tool) !== null) return "mcp";
  const codex = codexItem(tool)?.type;
  if (codex === "fileChange") return "patch";
  if (tool.toolName === "WebSearch" || codex === "webSearch") return "web-search";
  switch (tool.toolKind) {
    case "execute":
      return "command";
    case "read":
      return "read";
    case "search":
      return "search";
    case "fetch":
      return "fetch";
    // Reasoning and a subagent's report are written to be read, as an answer is.
    case "think":
      return "report";
    default:
      return tool.toolName === "Task" || tool.toolName === "Agent" ? "report" : "plain";
  }
}
