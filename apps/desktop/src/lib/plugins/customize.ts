/**
 * What to type in an agent's own program to change its MCP servers and plugins.
 *
 * Customize used to read each agent's settings files and offer its own forms for them, which
 * broke whenever a vendor moved a file or renamed a field (owner, 1 December 2026: "it assumes
 * the architecture of these agents dont change. plugins break, mcps break, the UI is a mess").
 * It now opens the agent's own program and says which command to type there. A command is listed
 * here only once it was seen in that agent: Claude Code's and Codex's in what they advertise
 * (crates/ghost-drivers/tests/fixtures/acp), Pi's in its own MCP panel, Grok Build's in what
 * 1.0.97 advertises (docs/harness-watch.md; it has no command for MCP servers, which it manages
 * with `grok mcp` outside a session). For the rest the tip names what such commands are usually
 * called and how to find this agent's.
 */
export interface SlashTip {
  readonly command: string;
  /** What it is for, to finish "… to": "add, change or remove MCP servers". */
  readonly does: string;
}

const TIPS: Readonly<Record<string, readonly SlashTip[]>> = {
  claude: [
    { command: "/mcp", does: "add, change or remove MCP servers" },
    { command: "/plugin", does: "install, update or remove plugins" },
  ],
  codex: [{ command: "/mcp", does: "see its MCP servers and reconnect them" }],
  pi: [{ command: "/mcp", does: "add, change or remove MCP servers" }],
  grok: [{ command: "/plugins", does: "list, add, trust or remove plugins" }],
};

/** The commands known for an agent, by its id. Empty when none was seen in it yet. */
export function slashTips(agentId: string): readonly SlashTip[] {
  return TIPS[agentId] ?? [];
}

/** The line under the commands, or the whole tip for an agent with none listed. */
export function slashNote(agentId: string, agentName: string): string {
  return slashTips(agentId).length > 0
    ? `Type / in ${agentName} to see the rest of its commands.`
    : `Type / in ${agentName} to see its commands. The one for MCP servers is usually /mcp, and the one for plugins /plugin or /plugins.`;
}
