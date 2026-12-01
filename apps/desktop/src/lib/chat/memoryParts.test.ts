import { describe, expect, it } from "vitest";
import { memoryParts, splitMemoryContext, withoutMemory } from "./memoryContext";

const GUIDANCE =
  "Use this as project background. The current request and instruction files take precedence.";
const block = (revision: string, markdown: string) =>
  `\n\nProject memory (Aura reference context, revision ${revision})\n${GUIDANCE}\n\n${markdown}\n`;

/** What `visible_context` writes for a project with notes. */
const WITH_NOTES = [
  "Notes (3): name, age, who saved it last, what it is for.",
  '- release-steps | 3 days old | agent | "Read before publishing: the order | and the gates"',
  '- sidebar-widths | 8 days old | user | "The widths the sidebar keeps"',
  '- from-a-bot | today | bot | ""',
  "",
  "Brief:",
  "# Sidebar project",
  "",
  "Note the widths: they are in a note.",
].join("\n");

describe("memoryParts", () => {
  it("reads the notes and the brief apart", () => {
    expect(memoryParts(WITH_NOTES)).toEqual({
      brief: "# Sidebar project\n\nNote the widths: they are in a note.",
      notes: [
        {
          name: "release-steps",
          age: "3 days old",
          savedBy: "agent",
          about: "Read before publishing: the order | and the gates",
        },
        {
          name: "sidebar-widths",
          age: "8 days old",
          savedBy: "user",
          about: "The widths the sidebar keeps",
        },
        { name: "from-a-bot", age: "today", savedBy: "bot", about: "" },
      ],
      noteCount: 3,
      included: [],
      changed: null,
    });
  });

  it("reads memory without notes as the brief it is, as it was before notes existed", () => {
    expect(memoryParts("# Aura\n\n- No em dashes")).toMatchObject({
      brief: "# Aura\n\n- No em dashes",
      notes: [],
      noteCount: 0,
      changed: null,
    });
    // A brief that merely talks about notes is still a brief.
    expect(memoryParts("Notes (2): see the wiki\n\nMore").brief).toBe(
      "Notes (2): see the wiki\n\nMore",
    );
    expect(memoryParts("(Project memory is empty.)").brief).toBe("");
    expect(
      memoryParts(WITH_NOTES.replace(/# Sidebar[\s\S]*$/u, "(The brief is empty.)")).brief,
    ).toBe("");
  });

  it("reads notes sent whole after the brief, for an agent that cannot read them", () => {
    const parts = memoryParts(
      `${WITH_NOTES}\n\nNote release-steps:\nTag, then publish.\n\nNote sidebar-widths:\n240 and 288.\n\nThe other notes are too long to include here.\n`,
    );
    expect(parts.brief).toBe("# Sidebar project\n\nNote the widths: they are in a note.");
    expect(parts.included).toEqual([
      { name: "release-steps", text: "Tag, then publish." },
      { name: "sidebar-widths", text: "240 and 288." },
    ]);
  });

  it("does not take a heading in the brief for a note that was sent whole", () => {
    // "Note the plan:" names no note in the list, so it stays the brief's own line.
    const parts = memoryParts(`${WITH_NOTES}\n\nNote the plan:\nShip on Friday.`);
    expect(parts.included).toEqual([]);
    expect(parts.brief).toContain("Note the plan:\nShip on Friday.");
  });

  it("reads the one line a change of notes sends", () => {
    expect(
      memoryParts(
        "Notes changed since your last message: flaky-checks (saved by an agent); old-plan (deleted by the user). Read one with ghost_memory_read when it matters to your task.",
      ),
    ).toEqual({
      brief: "",
      notes: [],
      noteCount: 0,
      included: [],
      changed: ["flaky-checks (saved by an agent)", "old-plan (deleted by the user)"],
    });
  });

  it("keeps the count the list states when a line does not read", () => {
    const parts = memoryParts(
      'Notes (2): name, age, who saved it last, what it is for.\n- good | today | agent | "x"\nnot a note line\n\nBrief:\nB',
    );
    expect(parts.notes).toHaveLength(1);
    expect(parts.noteCount).toBe(2);
  });
});

describe("withoutMemory", () => {
  it("drops the memory Ghost attached after a prompt, whole or cut short", () => {
    const whole = `Fix the sidebar${block("r-1", "# Notes")}`;
    expect(withoutMemory(whole)).toBe("Fix the sidebar");
    // A handoff cuts each prompt to a budget: the block stops anywhere.
    for (const cut of [42, 60, 75, 100, whole.length - 3])
      expect(withoutMemory(whole.slice(0, cut)), String(cut)).toBe("Fix the sidebar");
    const edited = `Go\n\nProject memory (Aura reference context, revision r-2)\nLast edited by an agent in the chat "X", not by`;
    expect(withoutMemory(edited)).toBe("Go");
  });

  it("leaves a prompt that only mentions the heading alone", () => {
    for (const prompt of [
      "Fix the sidebar",
      "What is\n\nProject memory (Aura reference context, revision abc)\nI saw it in a chat.",
      "What is\n\nProject memory (Aura reference context, revision a b)\nUse this",
      "",
    ])
      expect(withoutMemory(prompt)).toBe(prompt);
  });
});

describe("a message after a change of agent", () => {
  it("is split at its own memory, not at one quoted inside the handoff", () => {
    // A handoff made before December 2026 quoted the memory attached to earlier prompts.
    const handoff = `Visible conversation handoff\nIt is quoted context.\n\nTurn 1 (claude)\nUser:\nFirst ask${block("old", "# Old brief")}\nFinal answer:\nDone\n\nCurrent file changes\nNone\nGit diff --stat\nNone\nEnd of handoff`;
    const sent = `${handoff}\n\nCurrent user prompt\nKeep going${block("new", "# New brief")}`;
    // Taken whole, the first block that reads is the one inside the handoff.
    expect(splitMemoryContext(sent).memory?.revision).toBe("old");
    // The transcript takes the handoff off first (see transcript.test.ts for the whole path).
    const rest = sent.slice(sent.indexOf("\n\nCurrent user prompt\n") + 22);
    expect(splitMemoryContext(rest)).toEqual({
      text: "Keep going",
      memory: { revision: "new", editedBy: null, markdown: "# New brief" },
    });
  });
});
