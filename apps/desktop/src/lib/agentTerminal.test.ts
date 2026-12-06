import { describe, expect, it, vi } from "vitest";
import { AGENT_INPUT_LIMIT, AgentLineInput, commandLine } from "./agentTerminal";

function typing() {
  const echoed: string[] = [];
  const sent: string[] = [];
  const interrupt = vi.fn();
  const input = new AgentLineInput(
    (text) => echoed.push(text),
    (line) => sent.push(line),
    interrupt,
  );
  return { input, echoed, sent, interrupt };
}

describe("typing into an agent's command", () => {
  it("shows the line as it is typed and sends it whole on Enter", () => {
    const { input, echoed, sent } = typing();
    for (const key of "yes") input.type(key);
    expect(sent).toEqual([]);
    expect(input.pending()).toBe("yes");
    input.type("\r");
    expect(sent).toEqual(["yes\n"]);
    expect(echoed.join("")).toBe("yes\r\n");
    expect(input.pending()).toBe("");
  });

  it("takes back the last character on Backspace, and nothing on an empty line", () => {
    const { input, echoed, sent } = typing();
    input.type("ab");
    input.type("\x7f");
    input.type("\x7f");
    input.type("\x7f");
    input.type("c\r");
    expect(sent).toEqual(["c\n"]);
    expect(echoed.join("")).toBe("ab\b \b\b \bc\r\n");
  });

  it("sends a pasted block a line at a time, CRLF as one Enter", () => {
    const { input, sent } = typing();
    input.type("one\r\ntwo\nthree\r\n");
    expect(sent).toEqual(["one\n", "two\n", "three\n"]);
  });

  it("ignores arrows and function keys, and other control characters", () => {
    const { input, sent } = typing();
    input.type("\x1b[A");
    input.type("\x1bOP");
    input.type("a\x07\tb");
    input.type("\r");
    expect(sent).toEqual(["a\tb\n"]);
  });

  it("stops the command on Ctrl+C and drops what was typed", () => {
    const { input, echoed, sent, interrupt } = typing();
    input.type("half");
    input.type("\x03");
    expect(interrupt).toHaveBeenCalledOnce();
    expect(sent).toEqual([]);
    expect(input.pending()).toBe("");
    expect(echoed.join("")).toBe("half^C\r\n");
  });

  it("keeps a line inside what one write may carry", () => {
    const { input, sent } = typing();
    input.type("x".repeat(AGENT_INPUT_LIMIT + 50));
    input.type("\r");
    expect(sent[0]).toHaveLength(AGENT_INPUT_LIMIT + 1);
  });
});

describe("a command as one line", () => {
  it("folds whitespace and cuts long commands", () => {
    expect(commandLine("  pnpm   dev\n  --port 3000 ")).toBe("pnpm dev --port 3000");
    const long = commandLine(`node ${"x".repeat(100)}`, 20);
    expect(long).toHaveLength(20);
    expect(long.endsWith("…")).toBe(true);
  });
});
