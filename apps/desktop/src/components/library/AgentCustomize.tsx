import { AgentMark } from "@ghost/ui/graphite";
import { useMemo } from "react";
import type { AgentPlugins } from "../../bindings";
import { customizeCommands } from "../../lib/plugins/customize";
import type { TerminalTransport } from "../../lib/terminal";
import { AgentTerminal } from "./AgentTerminal";

/** Which agent is open, and what was typed into it on opening. */
export interface OpenAgent {
  readonly agentId: string;
  readonly typed?: string;
  /** A new press opens a new terminal, even for the agent already open. */
  readonly round: number;
}

/**
 * The agents in Customize: one row each, with the presses that take the person where they meant
 * to go (owner, 2 December 2026: "the customize thing isnt intuitive enough ... just open a
 * terminal and run the command for the harness"). MCP servers and Plugins open the agent's own
 * program and type its command; Open just opens it. Ghost reads and writes none of the agent's
 * settings: the agent's own program is the one thing that keeps working when a vendor changes
 * how they are kept.
 */
export function AgentRows({
  agents,
  open,
  onOpen,
  onClose,
  transport,
  onAgents,
}: {
  readonly agents: readonly AgentPlugins[];
  readonly open: OpenAgent | null;
  readonly onOpen: (open: Omit<OpenAgent, "round">) => void;
  readonly onClose: () => void;
  /** Starts an agent's own program in a terminal. */
  readonly transport: (agentId: string) => TerminalTransport;
  /** Opens the Agents page, for an agent that is not installed. */
  readonly onAgents?: () => void;
}) {
  const installed = agents.filter((agent) => agent.installed);
  const missing = agents.filter((agent) => !agent.installed);
  return (
    <section className="customize-agents" aria-labelledby="customize-agents-title">
      <div className="customize-section-head">
        <h2 id="customize-agents-title">Your agents</h2>
        <p>
          MCP servers and plugins are each agent's own. Ghost opens the agent and takes you to the
          right place.
        </p>
      </div>
      {installed.length ? (
        <div className="customize-card">
          {installed.map((agent) => (
            <AgentRow
              key={agent.agent_id}
              agent={agent}
              open={open?.agentId === agent.agent_id ? open : null}
              onOpen={onOpen}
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
  readonly onOpen: (open: Omit<OpenAgent, "round">) => void;
  readonly onClose: () => void;
  readonly transport: (agentId: string) => TerminalTransport;
}) {
  const commands = customizeCommands(agent.agent_id);
  // One transport per opening: a new press starts a new program.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `round` asks for a new terminal.
  const opened = useMemo(
    () => (open ? transport(agent.agent_id) : null),
    [open?.round, agent.agent_id, transport],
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
          onClose={onClose}
        />
      ) : null}
    </div>
  );
}
