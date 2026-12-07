import { AgentMark } from "@ghost/ui/graphite";
import { useMemo } from "react";
import type { AgentPlugins } from "../../bindings";
import { customizeHint } from "../../lib/plugins/customize";
import type { TerminalTransport } from "../../lib/terminal";
import { AgentTerminal } from "./AgentTerminal";

/** Which agent is open. */
export interface OpenAgent {
  readonly agentId: string;
  /** A new press opens a new terminal, even for the agent already open. */
  readonly round: number;
}

/**
 * The agents in Customize: one row each, with one press that opens the agent's own program in a
 * terminal under its row (owner, 6 December 2026: "they simply click one button saying manage
 * plugins and mcp servers next to the harness, and it opens a terminal with it running. THATS
 * IT"). The agent manages its own plugins and MCP servers there; Ghost reads and writes none of
 * them, since the agent's own program is the one thing that keeps working when a vendor changes
 * how they are kept. It opens in the person's home folder.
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
  readonly onOpen: (agentId: string) => void;
  readonly onClose: () => void;
  /** Starts an agent's own program in a terminal, in the home folder. */
  readonly transport: (agentId: string) => TerminalTransport;
  /** Opens the Agents page, for an agent that is not installed. */
  readonly onAgents?: () => void;
}) {
  const installed = agents.filter((agent) => agent.installed);
  const missing = agents.filter((agent) => !agent.installed);
  return (
    <section className="customize-agents" aria-label="Your agents">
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
  readonly onOpen: (agentId: string) => void;
  readonly onClose: () => void;
  readonly transport: (agentId: string) => TerminalTransport;
}) {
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
          <button
            type="button"
            className="g-button g-button-outline g-button-28"
            aria-label={`Manage plugins and MCP servers for ${agent.name}`}
            aria-expanded={open !== null}
            data-testid="customize-manage"
            onClick={() => onOpen(agent.agent_id)}
          >
            Manage plugins and MCP servers
          </button>
        </div>
      </div>
      {open && opened ? (
        <AgentTerminal
          key={open.round}
          agentId={agent.agent_id}
          agentName={agent.name}
          transport={opened}
          hint={customizeHint(agent.agent_id)}
          onClose={onClose}
        />
      ) : null}
    </div>
  );
}
