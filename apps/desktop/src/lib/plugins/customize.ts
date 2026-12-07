/**
 * The line Customize shows above an agent's own program: the commands that take it to its MCP
 * servers and its plugins.
 *
 * Customize used to read each agent's settings files and offer its own forms for them, which
 * broke whenever a vendor moved a file or renamed a field (owner, 1 December 2026: "it assumes
 * the architecture of these agents dont change. plugins break, mcps break, the UI is a mess").
 * It opens the agent's own program instead, with one button (owner, 6 December 2026). A command
 * is named only once it was seen in that agent: Claude Code's and Codex's in what they advertise
 * (crates/ghost-drivers/tests/fixtures/acp), Pi's in its own MCP panel, Grok Build's in what
 * 1.0.97 advertises (docs/harness-watch.md; it has no command for MCP servers, which it manages
 * with `grok mcp` outside a session). Any other agent lists what it has under `/`.
 */
const HINTS: Readonly<Record<string, string>> = {
  claude: "Type /mcp for MCP servers or /plugin for plugins.",
  codex: "Type /mcp for MCP servers.",
  pi: "Type /mcp for MCP servers.",
  grok: "Type /plugins for plugins.",
};

/** What to type in an agent, by its id. */
export function customizeHint(agentId: string): string {
  return HINTS[agentId] ?? "Type / to see what it offers.";
}
