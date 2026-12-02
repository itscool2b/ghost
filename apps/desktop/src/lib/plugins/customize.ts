/**
 * The commands that take an agent's own program to its MCP servers and its plugins.
 *
 * Customize used to read each agent's settings files and offer its own forms for them, which
 * broke whenever a vendor moved a file or renamed a field (owner, 1 December 2026: "it assumes
 * the architecture of these agents dont change. plugins break, mcps break, the UI is a mess").
 * It opens the agent's own program instead, and since 2 December types the command for the
 * person ("the customize thing isnt intuitive enough"). A command is listed only once it was seen
 * in that agent: Claude Code's and Codex's in what they advertise
 * (crates/ghost-drivers/tests/fixtures/acp), Pi's in its own MCP panel, Grok Build's in what
 * 1.0.97 advertises (docs/harness-watch.md; it has no command for MCP servers, which it manages
 * with `grok mcp` outside a session). An agent with neither is still opened, and `/` there lists
 * what it has.
 */
export interface CustomizeCommands {
  /** Opens its MCP servers: `/mcp`. */
  readonly mcp: string | null;
  /** Opens its plugins: `/plugin` or `/plugins`. */
  readonly plugins: string | null;
}

const COMMANDS: Readonly<Record<string, CustomizeCommands>> = {
  claude: { mcp: "/mcp", plugins: "/plugin" },
  codex: { mcp: "/mcp", plugins: null },
  pi: { mcp: "/mcp", plugins: null },
  grok: { mcp: null, plugins: "/plugins" },
};

/** The commands known for an agent, by its id; both null when none was seen in it yet. */
export function customizeCommands(agentId: string): CustomizeCommands {
  return COMMANDS[agentId] ?? { mcp: null, plugins: null };
}
