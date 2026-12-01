import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AgentPlugins } from "../../bindings";
import { pluginFixture } from "../../dev/pluginLibraryPreview";
import { syntheticVendor } from "../../dev/vendorFixture";
import { AgentCustomize } from "./AgentCustomize";

function page(mode: string, agentId: string, override: Partial<AgentPlugins> = {}) {
  const agent = pluginFixture(mode).agents.find((entry) => entry.agent_id === agentId);
  if (!agent) throw new Error(agentId);
  return renderToStaticMarkup(
    <AgentCustomize agent={{ ...agent, ...override }} api={syntheticVendor} onAgents={() => {}} />,
  );
}

describe("An agent in Customize", () => {
  it("opens the agent's own program and says which commands to type there", () => {
    const html = page("plugins", "claude");
    expect(html).toMatch(/Open Claude Code<\/button>/);
    expect(html).toContain("Its MCP servers and plugins are changed in Claude Code itself.");
    // The commands, as keys, each with what it does.
    expect(html).toContain('<kbd class="g-keycap">/mcp</kbd>');
    expect(html).toContain("to add, change or remove MCP servers");
    expect(html).toContain('<kbd class="g-keycap">/plugin</kbd>');
    expect(html).toContain("to install, update or remove plugins");
    expect(html).toContain("Type / in Claude Code to see the rest of its commands.");
    // One filled answer.
    expect(html.match(/g-button-primary/g)).toHaveLength(1);
  });

  it("names no command it has not seen in the agent, and says how to find them", () => {
    const html = page("live", "hermes");
    expect(html).toMatch(/Open Hermes<\/button>/);
    expect(html).not.toContain("<kbd");
    expect(html).toContain(
      "Type / in Hermes to see its commands. The one for MCP servers is usually /mcp, and the one for plugins /plugin or /plugins.",
    );
    // Grok Build's one command is the one it advertises.
    const grok = page("live", "grok");
    expect(grok).toContain('<kbd class="g-keycap">/plugins</kbd>');
    expect(grok).not.toContain("/mcp");
  });

  it("shows none of the agent's settings: no listings, no forms, no file paths", () => {
    for (const agent of ["claude", "codex", "pi"]) {
      const html = page("plugins", agent);
      for (const gone of [
        "Available from your marketplaces",
        "Add marketplace",
        "Preview and copy",
        "Refresh listings",
        "Copy history",
        ".claude",
        "config.toml",
        "settings.json",
      ])
        expect(html, `${agent}: ${gone}`).not.toContain(gone);
    }
  });

  it("sends an agent that is not installed to the Agents page, with nothing to open", () => {
    const html = page("plugins", "claude", { installed: false });
    expect(html).toContain("Claude Code is not installed on this computer.");
    expect(html).toMatch(/Open Agents<\/button>/);
    expect(html).not.toContain("Open Claude Code");
    expect(html).not.toContain('data-testid="customize-tip"');
  });

  it("says so where Ghost cannot open the agent's program, and still gives the tip", () => {
    const html = page("plugins", "claude", { management: null });
    expect(html).not.toContain("Open Claude Code");
    expect(html).toContain("Ghost cannot open Claude Code here yet.");
    expect(html).toContain('data-testid="customize-tip"');
  });
});
