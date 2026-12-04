import { AgentMark } from "@ghost/ui/graphite";
import { useMemo } from "react";
import type { AgentPlugins } from "../../bindings";
import { customizeCommands } from "../../lib/plugins/customize";
import type { TerminalTransport } from "../../lib/terminal";
import { Select } from "../Select";
import { AgentTerminal } from "./AgentTerminal";

/**
 * A project folder Customize can open the agents in. It is named by its ID only: Rust finds the
 * folder among Ghost's projects, so the page can never start an agent anywhere else.
 */
export interface CustomizePlace {
  readonly folderId: string;
  readonly projectId: string;
  /** The project's name, and the folder's after it when the project has more than one. */
  readonly label: string;
}

/** Which agent is open, where, and what was typed into it on opening. */
export interface OpenAgent {
  readonly agentId: string;
  readonly typed?: string;
  /** The project folder it opened in; null is the home folder. */
  readonly folderId: string | null;
  /** Where it opened, in words: "your home folder" or the project's label. */
  readonly place: string;
  /** A new press opens a new terminal, even for the agent already open. */
  readonly round: number;
}

/** What a press asks for; the page adds where. */
type Press = Pick<OpenAgent, "agentId" | "typed">;

/**
 * The agents in Customize: one row each, with the presses that take the person where they meant
 * to go (owner, 2 December 2026: "the customize thing isnt intuitive enough ... just open a
 * terminal and run the command for the harness"). MCP servers and Plugins open the agent's own
 * program and type its command; Open just opens it. Ghost reads and writes none of the agent's
 * settings: the agent's own program is the one thing that keeps working when a vendor changes
 * how they are kept.
 *
 * Where the program opens is the scope of what it changes: in the home folder an agent keeps
 * what applies everywhere, in a project's folder what applies to that project (Claude Code's
 * project MCP servers, for one). With projects, the head offers Home or Project, and the project
 * folder; Customize opened from a project starts on that project.
 */
export function AgentRows({
  agents,
  open,
  onOpen,
  onClose,
  transport,
  onAgents,
  places = [],
  scope = null,
  onScope,
}: {
  readonly agents: readonly AgentPlugins[];
  readonly open: OpenAgent | null;
  readonly onOpen: (open: Omit<OpenAgent, "round">) => void;
  readonly onClose: () => void;
  /** Starts an agent's own program in a terminal, in the home folder or a project folder. */
  readonly transport: (agentId: string, folderId: string | null) => TerminalTransport;
  /** Opens the Agents page, for an agent that is not installed. */
  readonly onAgents?: () => void;
  /** The project folders the agents can open in; none offers no choice. */
  readonly places?: readonly CustomizePlace[];
  /** The chosen project folder's ID; null is the home folder. */
  readonly scope?: string | null;
  /** Chooses where the next opening starts: the project folder by its ID, or null for home. */
  readonly onScope?: (folderId: string | null, project: boolean) => void;
}) {
  const installed = agents.filter((agent) => agent.installed);
  const missing = agents.filter((agent) => !agent.installed);
  const chosen = scope === null ? null : (places.find((entry) => entry.folderId === scope) ?? null);
  const press = (next: Press) =>
    onOpen({
      ...next,
      folderId: chosen?.folderId ?? null,
      place: chosen?.label ?? "your home folder",
    });
  return (
    <section className="customize-agents" aria-labelledby="customize-agents-title">
      <div className="customize-section-head">
        <h2 id="customize-agents-title">Your agents</h2>
        <p>
          MCP servers and plugins are each agent's own. Ghost opens the agent and takes you to the
          right place.
        </p>
      </div>
      {places.length && onScope ? (
        <div className="customize-scope" data-testid="customize-scope">
          <fieldset className="g-segmented" aria-label="Open agents in">
            <button
              type="button"
              className="g-segment"
              aria-pressed={chosen === null}
              data-testid="customize-scope-home"
              onClick={() => onScope(null, false)}
            >
              Home
            </button>
            <button
              type="button"
              className="g-segment"
              aria-pressed={chosen !== null}
              data-testid="customize-scope-project"
              onClick={() => onScope(null, true)}
            >
              Project
            </button>
          </fieldset>
          {chosen ? (
            <Select
              className="g-select customize-scope-folder"
              aria-label="Project folder"
              data-testid="customize-scope-folder"
              value={chosen.folderId}
              onChange={(event) => onScope(event.currentTarget.value, true)}
            >
              {/* Each folder by its full label ("Site / api"), so the closed field says it too. */}
              {places.map((entry) => (
                <option key={entry.folderId} value={entry.folderId}>
                  {entry.label}
                </option>
              ))}
            </Select>
          ) : null}
          <p className="customize-scope-note" data-testid="customize-scope-note">
            {chosen
              ? `Agents open in ${chosen.label}, for what they keep for this project only.`
              : "Agents open in your home folder, for what they keep for every project."}
          </p>
        </div>
      ) : null}
      {installed.length ? (
        <div className="customize-card">
          {installed.map((agent) => (
            <AgentRow
              key={agent.agent_id}
              agent={agent}
              open={open?.agentId === agent.agent_id ? open : null}
              onOpen={press}
              onClose={onClose}
              transport={transport}
            />
          ))}
        </div>
      ) : (
        <p className="customize-empty">
          <strong>No agents yet</strong>
          Install one from Agents and it shows here.
        </p>
      )}
      {missing.length ? (
        <p className="customize-missing" data-testid="customize-missing">
          Not on this computer: {missing.map((agent) => agent.name).join(", ")}.
          {onAgents ? (
            <>
              {" "}
              <button type="button" className="customize-link" onClick={onAgents}>
                Install from Agents
              </button>
            </>
          ) : null}
        </p>
      ) : null}
    </section>
  );
}

function AgentRow({
  agent,
  open,
  onOpen,
  onClose,
  transport,
}: {
  readonly agent: AgentPlugins;
  readonly open: OpenAgent | null;
  readonly onOpen: (press: Press) => void;
  readonly onClose: () => void;
  readonly transport: (agentId: string, folderId: string | null) => TerminalTransport;
}) {
  const commands = customizeCommands(agent.agent_id);
  // One transport per opening: a new press starts a new program, where the page said.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `round` asks for a new terminal.
  const opened = useMemo(
    () => (open ? transport(agent.agent_id, open.folderId) : null),
    [open?.round, open?.folderId, agent.agent_id, transport],
  );
  return (
    <div
      className="customize-row"
      data-testid="customize-agent"
      data-agent={agent.agent_id}
      data-open={open ? "" : undefined}
    >
      <div className="customize-row-line">
        <span className="customize-row-mark" aria-hidden="true">
          <AgentMark agent={agent.agent_id} size={20} />
        </span>
        <div className="customize-row-name">
          <strong>{agent.name}</strong>
          {agent.version ? <span>{agent.version}</span> : null}
        </div>
        <div className="customize-row-actions">
          {commands.mcp ? (
            <button
              type="button"
              className="g-button g-button-ghost g-button-28"
              aria-label={`${agent.name} MCP servers`}
              data-testid="customize-mcp"
              onClick={() => onOpen({ agentId: agent.agent_id, typed: commands.mcp ?? undefined })}
            >
              MCP servers
            </button>
          ) : null}
          {commands.plugins ? (
            <button
              type="button"
              className="g-button g-button-ghost g-button-28"
              aria-label={`${agent.name} plugins`}
              data-testid="customize-plugins"
              onClick={() =>
                onOpen({ agentId: agent.agent_id, typed: commands.plugins ?? undefined })
              }
            >
              Plugins
            </button>
          ) : null}
          <button
            type="button"
            className="g-button g-button-outline g-button-28"
            aria-label={`Open ${agent.name}`}
            data-testid="customize-open"
            onClick={() => onOpen({ agentId: agent.agent_id })}
          >
            Open
          </button>
        </div>
      </div>
      {open && opened ? (
        <AgentTerminal
          key={open.round}
          agentId={agent.agent_id}
          agentName={agent.name}
          transport={opened}
          typed={open.typed}
          place={open.place}
          onClose={onClose}
        />
      ) : null}
    </div>
  );
}
