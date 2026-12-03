import { describe, expect, it } from "vitest";
import { asksFirst, plainText } from "./AgentTerminal";

describe("what an agent asks before a command is typed", () => {
  it("finds Claude Code's folder trust question as it prints it", () => {
    // What Claude Code 2.1 printed when opened in the home folder (2026-12-03, through Ghost).
    const printed =
      "\x1b[>0q \u2500\u2500\u2500\u2500 Accessing workspace:\r\n C:Usersperson\r\n Quick safety check: Is this a project you created or one you trust?\r\n \u276f 1. Yes, I trust this folder\r\n   2. No, exit";
    expect(plainText(printed)).toContain("Quick safety check");
    expect(asksFirst(printed)).toBe(true);
  });

  it("lets a command go to an agent waiting at its prompt", () => {
    expect(
      asksFirst("\x1b[1mclaude\x1b[0m (synthetic)\r\n\r\nType / for commands.\r\n\r\n> "),
    ).toBe(false);
    expect(asksFirst(">_ OpenAI Codex (v0.173.0) loading \u28c0\u28e4\u28e4")).toBe(false);
  });

  it("finds yes-or-no questions too", () => {
    expect(asksFirst("Update now? (y/n) ")).toBe(true);
    expect(asksFirst("Do you want to continue?")).toBe(true);
  });
});
