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
  const ends = ['data-testid="customize-agent"', 'data-testid="customize-missing"']
    .map((marker) => html.indexOf(marker, start + 1))
    .filter((at) => at >= 0);
  return html.slice(start, ends.length ? Math.min(...ends) : undefined);
}

describe("Customize's agents", () => {
  it("gives every agent one press, and nothing else", () => {
    for (const mode of ["plugins", "live"]) {
      const html = rows(mode);
      for (const agent of pluginFixture(mode).agents.filter((entry) => entry.installed)) {
        const markup = row(html, agent.agent_id);
        expect(markup.match(/<button/g)).toHaveLength(1);
        expect(markup).toContain(`aria-label="Manage plugins and MCP servers for ${agent.name}"`);
        expect(markup).toContain(">Manage plugins and MCP servers</button>");
      }
      // No filled answer, no shared servers, no Home or Project.
      expect(html).not.toContain("g-button-primary");
      expect(html).not.toContain("customize-scope");
      expect(html).not.toContain("Servers for every agent");
    }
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
