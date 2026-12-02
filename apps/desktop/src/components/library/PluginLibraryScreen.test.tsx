import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AgentPlugins } from "../../bindings";
import { pluginFixture } from "../../dev/pluginLibraryPreview";
import { terminalTransport } from "../../lib/terminal";
import { AgentRows } from "./AgentCustomize";

function rows(mode: string, override: (agent: AgentPlugins) => Partial<AgentPlugins> = () => ({})) {
  const agents = pluginFixture(mode).agents.map((agent) => ({ ...agent, ...override(agent) }));
  return renderToStaticMarkup(
    <AgentRows
      agents={agents}
      open={null}
      onOpen={() => {}}
      onClose={() => {}}
      transport={() => terminalTransport}
      onAgents={() => {}}
    />,
  );
}

/** The markup of one agent's row. */
function row(html: string, agentId: string): string {
  const start = html.indexOf(`data-agent="${agentId}"`);
  if (start < 0) throw new Error(agentId);
  const next = html.indexOf('data-testid="customize-agent"', start + 1);
  return html.slice(start, next < 0 ? undefined : next);
}

describe("Customize's agents", () => {
  it("offers each agent the presses that take it where the person meant to go", () => {
    const html = rows("plugins");
    const claude = row(html, "claude");
    expect(claude).toContain('aria-label="Claude Code MCP servers"');
    expect(claude).toContain('aria-label="Claude Code plugins"');
    expect(claude).toContain('aria-label="Open Claude Code"');
    // No filled answer: three quiet pills, Open the outline one.
    expect(html).not.toContain("g-button-primary");
    expect(claude.match(/g-button-outline/g)).toHaveLength(1);
  });

  it("offers only the commands seen in the agent, and always Open", () => {
    const html = rows("live");
    const codex = row(html, "codex");
    expect(codex).toContain("MCP servers");
    expect(codex).not.toContain("plugins</button>");
    const grok = row(html, "grok");
    expect(grok).not.toContain("MCP servers");
    expect(grok).toContain("Plugins");
    const hermes = row(html, "hermes");
    expect(hermes).not.toContain("MCP servers");
    expect(hermes).not.toContain("Plugins");
    expect(hermes).toContain('aria-label="Open Hermes"');
  });

  it("lists agents that are not installed in one line, with where to get them", () => {
    const html = rows("plugins", (agent) => ({ installed: agent.agent_id !== "codex" }));
    expect(html).not.toContain('data-agent="codex"');
    expect(html).toContain("Not on this computer: Codex.");
    expect(html).toContain("Install from Agents");
  });

  it("says so when no agent is installed", () => {
    const html = rows("plugins", () => ({ installed: false }));
    expect(html).toContain("No agents yet");
    expect(html).not.toContain('data-testid="customize-agent"');
  });
});
