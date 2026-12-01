import { expect, it } from "vitest";
import { slashNote, slashTips } from "./customize";

it("lists a command only for an agent it was seen in", () => {
  expect(slashTips("claude").map((tip) => tip.command)).toEqual(["/mcp", "/plugin"]);
  expect(slashTips("codex").map((tip) => tip.command)).toEqual(["/mcp"]);
  expect(slashTips("pi").map((tip) => tip.command)).toEqual(["/mcp"]);
  expect(slashTips("grok").map((tip) => tip.command)).toEqual(["/plugins"]);
  // Nothing is claimed for an agent whose commands were not checked.
  for (const agent of ["cursor", "opencode", "hermes", "antigravity", "omp", "new-agent"])
    expect(slashTips(agent), agent).toEqual([]);
  // Every command is a slash command, and says what it does in a few words.
  for (const agent of ["claude", "codex", "pi", "grok"])
    for (const tip of slashTips(agent)) {
      expect(tip.command).toMatch(/^\/[a-z]+$/u);
      expect(tip.does.length).toBeGreaterThan(8);
    }
});

it("says how to find the commands of an agent it lists none for", () => {
  expect(slashNote("hermes", "Hermes")).toBe(
    "Type / in Hermes to see its commands. The one for MCP servers is usually /mcp, and the one for plugins /plugin or /plugins.",
  );
  expect(slashNote("claude", "Claude Code")).toBe(
    "Type / in Claude Code to see the rest of its commands.",
  );
});
