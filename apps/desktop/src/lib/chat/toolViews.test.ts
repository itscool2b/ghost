import { describe, expect, it } from "vitest";
import type { ToolContent, ToolKind, Value } from "../../bindings";
import { highlightLines, languageOfPath } from "../highlight";
import {
  callArguments,
  fetchTarget,
  mcpCall,
  parsePatch,
  patchKinds,
  readListing,
  readPath,
  searchMarker,
  searchQuery,
  searchResults,
  tidyReply,
  todoEntries,
  toolView,
} from "./toolViews";
import type { ToolItem } from "./transcript";

const tool = (fields: Partial<ToolItem> & { readonly rawInput?: Value | null } = {}): ToolItem => ({
  kind: "tool",
  key: "t",
  id: "t",
  toolKind: "other" as ToolKind,
  title: "Tool",
  status: "completed",
  locations: [],
  rawInput: null,
  toolName: null,
  content: [] as ToolContent[],
  truncated: null,
  ...fields,
});

describe("which view a call takes", () => {
  it("reads what the call is from its name, its input and its kind", () => {
    expect(toolView(tool({ toolName: "TodoWrite", rawInput: { todos: [] } }))).toBe("todo");
    expect(toolView(tool({ toolName: "mcp__github__search_issues" }))).toBe("mcp");
    expect(toolView(tool({ toolName: "WebSearch", toolKind: "fetch" }))).toBe("web-search");
    expect(toolView(tool({ toolName: "WebFetch", toolKind: "fetch" }))).toBe("fetch");
    expect(toolView(tool({ toolName: "Read", toolKind: "read" }))).toBe("read");
    expect(toolView(tool({ toolName: "Grep", toolKind: "search" }))).toBe("search");
    expect(toolView(tool({ toolName: "Bash", toolKind: "execute" }))).toBe("command");
    expect(toolView(tool({ toolKind: "think" }))).toBe("report");
    expect(toolView(tool({ toolName: "Task" }))).toBe("report");
    expect(toolView(tool({ toolName: "write_file", toolKind: "edit" }))).toBe("plain");
  });
  it("knows Codex's items by their type", () => {
    const item = (type: string, rest: Record<string, Value> = {}) =>
      tool({ rawInput: { type, id: "item-1", status: "completed", ...rest } });
    expect(toolView(item("fileChange", { changes: [] }))).toBe("patch");
    expect(toolView(item("webSearch", { query: "x" }))).toBe("web-search");
    expect(
      toolView(item("mcpToolCall", { server: "github", tool: "search_issues", arguments: {} })),
    ).toBe("mcp");
    // Not an item: a call's own input that happens to say "type".
    expect(toolView(tool({ rawInput: { type: "fileChange" } }))).toBe("plain");
  });
});

describe("a Codex item as a call", () => {
  it("counts only the call's own arguments", () => {
    const mcp = tool({
      rawInput: {
        type: "mcpToolCall",
        id: "m1",
        status: "completed",
        server: "github",
        tool: "search_issues",
        arguments: { query: "is:open" },
        result: { content: [{ type: "text", text: "{}" }] },
      },
    });
    expect(callArguments(mcp)).toEqual({ query: "is:open" });
    expect(mcpCall(mcp)).toEqual({ server: "github", tool: "search_issues" });
    const command = tool({
      rawInput: {
        type: "commandExecution",
        id: "c1",
        status: "completed",
        command: "cargo test",
        cwd: "/work",
        aggregatedOutput: "ok",
        exitCode: 0,
      },
    });
    expect(callArguments(command)).toEqual({ command: "cargo test", cwd: "/work" });
  });
  it("names Claude Code's MCP tools by server and tool", () => {
    expect(mcpCall(tool({ toolName: "mcp__claude_ai_Linear__list_issues" }))).toEqual({
      server: "claude_ai_Linear",
      tool: "list_issues",
    });
    expect(mcpCall(tool({ toolName: "Read" }))).toBeNull();
  });
});

describe("a to-do update", () => {
  it("is its list, each entry with its state", () => {
    expect(
      todoEntries(
        tool({
          rawInput: {
            todos: [
              { content: "Search", status: "completed", activeForm: "Searching" },
              { content: " Fix ", status: "in_progress" },
              { content: "Test", status: "pending" },
              { content: "Ship", status: "blocked" },
            ],
          },
        }),
      ),
    ).toEqual([
      { text: "Search", status: "completed" },
      { text: "Fix", status: "in_progress" },
      { text: "Test", status: "pending" },
      { text: "Ship", status: "pending" },
    ]);
  });
  it("is no list when an entry is not one", () => {
    expect(todoEntries(tool({ rawInput: { todos: [{ content: "Search" }] } }))).toBeNull();
    expect(todoEntries(tool({ rawInput: { todos: "Search" } }))).toBeNull();
    expect(todoEntries(tool({ rawInput: { items: [] } }))).toBeNull();
  });
});

describe("a read", () => {
  it("takes Claude Code's numbers as the lines' own and keeps its note apart", () => {
    const text =
      "    41\tconst a = 1;\n    42→\n    43\treturn a;\n\n<system-reminder>x</system-reminder>";
    expect(readListing(text, { from: 41, numbered: true })).toEqual({
      lines: [
        { number: 41, text: "const a = 1;" },
        { number: 42, text: "" },
        { number: 43, text: "return a;" },
      ],
      note: "<system-reminder>x</system-reminder>",
      language: null,
    });
  });
  it("numbers other text from where the read started, and takes off a fence around it", () => {
    expect(readListing("fn main() {}\n", { from: 10, numbered: false })).toEqual({
      lines: [{ number: 10, text: "fn main() {}" }],
      note: "",
      language: null,
    });
    expect(
      readListing("```rust\nfn a() {}\nfn b() {}\n```", { from: null, numbered: false }),
    ).toEqual({
      lines: [
        { number: 1, text: "fn a() {}" },
        { number: 2, text: "fn b() {}" },
      ],
      note: "",
      language: "rust",
    });
  });
  it("does not take a file's own leading numbers for line numbers", () => {
    // A TSV whose first column is a number: only Claude Code's Read writes "n<tab>line".
    const tsv = "1\talpha\n2\tbeta";
    expect(readListing(tsv, { from: null, numbered: false }).lines).toEqual([
      { number: 1, text: "1\talpha" },
      { number: 2, text: "2\tbeta" },
    ]);
  });
  it("keeps what Claude Code says instead of lines as the note", () => {
    expect(readListing("File does not exist.", { from: null, numbered: true })).toEqual({
      lines: [],
      note: "File does not exist.",
      language: null,
    });
  });
  it("stops numbering where the numbers stop running on", () => {
    const listing = readListing("     1\ta\n     2\tb\n     9\tc", { from: null, numbered: true });
    expect(listing.lines.map((line) => line.number)).toEqual([1, 2]);
    expect(listing.note).toBe("9\tc");
  });
  it("names its file by its location, or the path it was given", () => {
    expect(readPath(tool({ locations: [{ path: "src/a.ts", line: 3 }] }))).toBe("src/a.ts");
    expect(readPath(tool({ rawInput: { file_path: "/w/b.rs" } }))).toBe("/w/b.rs");
    expect(readPath(tool({ rawInput: { path: "c.md" } }))).toBe("c.md");
    expect(readPath(tool())).toBeNull();
  });
});

describe("a search's results", () => {
  const options = { single: null, lenient: true };
  it("reads ripgrep's lines across files, the lines around each match and the gaps", () => {
    const text = [
      "src/a.ts-9-before",
      "src/a.ts:10:const useState = 1;",
      "src/a.ts-11-after",
      "--",
      "src/a.ts:40:useState()",
      "src/b c.ts:2:useState",
      "[Showing results with pagination = limit: 250]",
    ].join("\n");
    expect(searchResults(text, options)).toEqual({
      form: "lines",
      files: [
        {
          path: "src/a.ts",
          count: null,
          lines: [
            { number: 9, text: "before", context: true, gap: false },
            { number: 10, text: "const useState = 1;", context: false, gap: false },
            { number: 11, text: "after", context: true, gap: false },
            { number: 40, text: "useState()", context: false, gap: true },
          ],
        },
        {
          path: "src/b c.ts",
          count: null,
          lines: [{ number: 2, text: "useState", context: false, gap: false }],
        },
      ],
      matches: 3,
      notes: ["[Showing results with pagination = limit: 250]"],
    });
  });
  it("reads Windows paths, whose drive has a colon of its own", () => {
    const results = searchResults("C:\\w\\a.rs:3:fn a()", options);
    expect(results?.files[0]?.path).toBe("C:\\w\\a.rs");
    expect(results?.files[0]?.lines[0]).toMatchObject({ number: 3, text: "fn a()" });
  });
  it("reads one file's lines, which name no file", () => {
    expect(searchResults("3:fn a()\n4-}\n", { single: "src/a.rs", lenient: true })).toMatchObject({
      form: "lines",
      files: [{ path: "src/a.rs", lines: [{ number: 3 }, { number: 4, context: true }] }],
      matches: 1,
    });
  });
  it("reads a list of files and a count for each", () => {
    expect(searchResults("Found 2 files\nsrc/a.ts\nsrc/b.ts", options)).toEqual({
      form: "files",
      files: [
        { path: "src/a.ts", lines: [], count: null },
        { path: "src/b.ts", lines: [], count: null },
      ],
      matches: null,
      notes: ["Found 2 files"],
    });
    expect(searchResults("src/a.ts:3\nsrc/b.ts:1", options)).toMatchObject({
      form: "counts",
      matches: 4,
      files: [
        { path: "src/a.ts", count: 3 },
        { path: "src/b.ts", count: 1 },
      ],
    });
  });
  it("finds nothing as nothing, and anything else as no results at all", () => {
    expect(searchResults("No matches found", options)).toEqual({
      form: "files",
      files: [],
      matches: 0,
      notes: ["No matches found"],
    });
    expect(searchResults("Search failed: ripgrep rejected the pattern", options)).toBeNull();
    expect(searchResults("Here is what I found in the code.", options)).toBeNull();
    // A sentence is not a path, even to a tool known to list files.
    expect(searchResults("rg: error parsing glob", options)).toBeNull();
  });
  it("says what it was asked: the pattern, where, and how", () => {
    expect(
      searchQuery(
        tool({
          rawInput: {
            pattern: "useState",
            path: "src",
            glob: "*.tsx",
            "-i": true,
            "-C": 2,
            head_limit: 50,
          },
        }),
      ),
    ).toEqual({
      pattern: "useState",
      scope: ["in src", "*.tsx", "ignoring case", "2 lines around each", "the first 50"],
      single: "src",
      ignoreCase: true,
    });
  });
});

describe("marking what a search matched", () => {
  it("finds plain text and alternatives as text", () => {
    const mark = searchMarker("use\\.State|foo", false);
    expect(mark?.("a use.State and foo")).toEqual([
      [2, 11],
      [16, 19],
    ]);
    expect(searchMarker("STATE", true)?.("useState")).toEqual([[3, 8]]);
  });
  it("runs a simple pattern, and leaves lines unmarked for one that could stall the page", () => {
    expect(searchMarker("fn \\w+", false)?.("pub fn main()")).toEqual([[4, 11]]);
    expect(searchMarker("(a+)+$", false)).toBeNull();
    expect(searchMarker("(?i)abc", false)).toBeNull();
    expect(searchMarker("a*b*c*d*", false)).toBeNull();
    expect(searchMarker("[", false)).toBeNull();
    expect(searchMarker(null, false)).toBeNull();
  });
  it("marks nothing on a line too long to look through", () => {
    expect(searchMarker("x", false)?.("x".repeat(401))).toEqual([]);
  });
});

describe("a fetch", () => {
  it("is the page it asked for, http and https only", () => {
    expect(
      fetchTarget(tool({ rawInput: { url: "https://www.example.com/docs/a?b=1", prompt: "?" } })),
    ).toEqual({
      url: "https://www.example.com/docs/a?b=1",
      host: "example.com",
      path: "/docs/a?b=1",
    });
    expect(fetchTarget(tool({ rawInput: { url: "https://example.com/" } }))?.path).toBe("");
    expect(fetchTarget(tool({ rawInput: { url: "javascript:alert(1)" } }))).toBeNull();
    expect(fetchTarget(tool({ rawInput: { url: "file:///etc/passwd" } }))).toBeNull();
    expect(fetchTarget(tool({ rawInput: { prompt: "no address" } }))).toBeNull();
  });
});

describe("a reply", () => {
  it("is set out when it is JSON, and taken out of an MCP result's blocks", () => {
    expect(tidyReply('{"a":1}')).toEqual({ kind: "json", text: '{\n  "a": 1\n}' });
    expect(tidyReply("plain words")).toEqual({ kind: "text", text: "plain words" });
    expect(tidyReply("{not json}")).toEqual({ kind: "text", text: "{not json}" });
    const result = JSON.stringify({ content: [{ type: "text", text: '{"total":2}' }] });
    expect(tidyReply(result, true)).toEqual({ kind: "json", text: '{\n  "total": 2\n}' });
    expect(tidyReply(result)).toMatchObject({ kind: "json" });
    const image = JSON.stringify({ content: [{ type: "image", data: "…" }] });
    expect(tidyReply(image, true)).toEqual({ kind: "text", text: "[image]" });
  });
});

describe("a Codex patch", () => {
  it("reads a unified diff's hunks with both sides' line numbers", () => {
    const patch = parsePatch(
      "src/a.rs\n--- a/src/a.rs\n+++ b/src/a.rs\n@@ -3,2 +3,2 @@\n fn a() {\n-  1\n+  2\n@@ -20 +20,2 @@\n x\n+y\n\\ No newline at end of file\n",
      "update",
    );
    expect(patch).toEqual({
      path: "src/a.rs",
      added: 2,
      removed: 1,
      lines: [
        { op: "same", oldLine: 3, newLine: 3, text: "fn a() {", gap: false },
        { op: "remove", oldLine: 4, newLine: null, text: "  1", gap: false },
        { op: "add", oldLine: null, newLine: 4, text: "  2", gap: false },
        { op: "same", oldLine: 20, newLine: 20, text: "x", gap: true },
        { op: "add", oldLine: null, newLine: 21, text: "y", gap: false },
      ],
    });
  });
  it("takes a new or deleted file whole, and refuses anything else", () => {
    expect(parsePatch("new.txt\na\nb\n", "add")).toMatchObject({ added: 2, removed: 0 });
    expect(parsePatch("old.txt\na\n", "delete")).toMatchObject({ added: 0, removed: 1 });
    expect(parsePatch("a.txt\nsome words", "update")).toBeNull();
    expect(parsePatch("", "add")).toBeNull();
  });
  it("knows how each file changed from the item", () => {
    expect(
      patchKinds(
        tool({
          rawInput: {
            type: "fileChange",
            id: "f",
            status: "completed",
            changes: [
              { path: "a", kind: { type: "add" }, diff: "" },
              { path: "b", kind: { type: "update", move_path: null }, diff: "" },
            ],
          },
        }),
      ),
    ).toEqual(["add", "update"]);
  });
});

describe("colouring a listing line by line", () => {
  it("closes what a line leaves open and opens it again on the next", () => {
    const lines = highlightLines("/* one\ntwo */\nconst a = 1;", "ts");
    expect(lines).toHaveLength(3);
    expect(lines?.[0]).toBe('<span class="hljs-comment">/* one</span>');
    expect(lines?.[1]).toBe('<span class="hljs-comment">two */</span>');
    expect(lines?.[2]).toContain('<span class="hljs-keyword">const</span>');
    expect(highlightLines("x", "no-such-language")).toBeNull();
  });
  it("names a file's language by its extension or its name", () => {
    expect(languageOfPath("src/a.TSX")).toBe("tsx");
    expect(languageOfPath("C:\\w\\Dockerfile")).toBe("dockerfile");
    expect(languageOfPath(".bashrc")).toBe("bashrc");
  });
});
