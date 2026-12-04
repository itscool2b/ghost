import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AgentPlugins } from "../../bindings";
import { pluginFixture } from "../../dev/pluginLibraryPreview";
import { terminalTransport } from "../../lib/terminal";
import { AgentRows } from "./AgentCustomize";
import { customizePlaces } from "./PluginLibraryScreen";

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

  it("offers Home or a project's folder, and only with projects", () => {
    const places = customizePlaces([
      {
        id: "p1",
        name: "Aura",
        folders: [
          { id: "f1", display_name: "aura", folder_state: "ok", worktree_of: null },
          { id: "f2", display_name: "aura-fix", folder_state: "ok", worktree_of: "/aura" },
          { id: "f3", display_name: "gone", folder_state: "missing", worktree_of: null },
        ],
      },
      {
        id: "p2",
        name: "Site",
        folders: [
          { id: "f4", display_name: "web", folder_state: "ok", worktree_of: null },
          { id: "f5", display_name: "api", folder_state: "ok", worktree_of: null },
        ],
      },
      { id: "p3", name: "Elsewhere" },
    ]);
    expect(places.map((place) => [place.folderId, place.label])).toEqual([
      ["f1", "Aura"],
      ["f4", "Site / web"],
      ["f5", "Site / api"],
    ]);
    const agents = pluginFixture("plugins").agents;
    const scoped = (scope: string | null) =>
      renderToStaticMarkup(
        <AgentRows
          agents={agents}
          open={null}
          onOpen={() => {}}
          onClose={() => {}}
          transport={() => terminalTransport}
          places={places}
          scope={scope}
          onScope={() => {}}
        />,
      );
    const home = scoped(null);
    expect(home).toContain('data-testid="customize-scope"');
    expect(home).toMatch(/aria-pressed="true"[^>]*>Home</);
    expect(home).not.toContain("Project folder");
    expect(home).toContain("Agents open in your home folder");
    const project = scoped("f5");
    expect(project).toMatch(/aria-pressed="true"[^>]*>Project</);
    expect(project).toContain('aria-label="Project folder"');
    expect(project).toContain("Agents open in Site / api");
    // No projects: nothing to choose.
    expect(rows("plugins")).not.toContain("customize-scope");
  });

  it("says so when no agent is installed", () => {
    const html = rows("plugins", () => ({ installed: false }));
    expect(html).toContain("No agents yet");
    expect(html).not.toContain('data-testid="customize-agent"');
  });
});
