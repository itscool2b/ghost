import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { split, whatsNewData } from "./whats-new.mjs";

const line = (pull: number, words: string) =>
  `- ${words} ([#${pull}](https://github.com/itscool2b/ghostADE/pull/${pull}))`;

describe("what's new, from the changelog", () => {
  it("leads with the words up to the first full stop or colon, as the release notes do", () => {
    expect(split("Put your game on the web. Export for the web packs it.")).toEqual({
      head: "Put your game on the web.",
      rest: "Export for the web packs it.",
    });
    expect(split("New: the Update button.")).toEqual({ head: "New:", rest: "the Update button." });
    // A full stop inside a word or a number does not end the statement.
    expect(split("Ghost 0.17.0 opens faster. Really.")).toEqual({
      head: "Ghost 0.17.0 opens faster.",
      rest: "Really.",
    });
    expect(split("One statement only")).toEqual({ head: "One statement only", rest: "" });
  });

  it("carries the newest changes' words, newest first, and every change's number", () => {
    const changelog = [
      "# Changelog",
      "",
      "Some words about the file.",
      "",
      "## 2026-11-30",
      "",
      line(250, "The newest. With more."),
      line(248, "Second."),
      "",
      "## 2026-11-29",
      "",
      line(246, "Third: and its detail."),
      line(240, "Fourth."),
    ].join("\n");
    const data = whatsNewData(changelog, 3);
    expect(data.changes).toEqual([
      { pull: 250, day: "2026-11-30", head: "The newest.", rest: "With more." },
      { pull: 248, day: "2026-11-30", head: "Second.", rest: "" },
      { pull: 246, day: "2026-11-29", head: "Third:", rest: "and its detail." },
    ]);
    expect(data.known).toEqual([240, 246, 248, 250]);
  });

  it("reads the repository's own changelog", () => {
    const data = whatsNewData(
      readFileSync(new URL("../../../CHANGELOG.md", import.meta.url), "utf8"),
    );
    expect(data.known.length).toBeGreaterThan(190);
    expect(data.known).toContain(246);
    expect(data.changes.length).toBeGreaterThan(100);
    for (const change of data.changes) {
      expect(change.head.length, `#${change.pull}`).toBeGreaterThan(0);
      expect(change.day, `#${change.pull}`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    // Newest first, as the file lists them.
    expect((data.changes[0]?.day ?? "") >= (data.changes.at(-1)?.day ?? "")).toBe(true);
  });
});
