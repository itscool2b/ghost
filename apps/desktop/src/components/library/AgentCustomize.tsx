import { AgentMark } from "@ghost/ui/graphite";
import { useMemo } from "react";
import type { AgentPlugins } from "../../bindings";
import { customizeHint } from "../../lib/plugins/customize";
import type { TerminalTransport } from "../../lib/terminal";
import { AgentsDrawing } from "../art/Drawings";
import { Card, Empty } from "../settings/SettingsRow";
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
 * how they are kept. It opens in the person's home folder. The rows are the shared card's
 * (SettingsRow.tsx): the agent's mark in a tile, its name, its version as the one line under it.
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
    <>
      {installed.length ? (
        <Card>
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
        </Card>
      ) : (
        <Empty title="No agents yet" art={<AgentsDrawing />}>
          Install one from Agents and it shows here.
        </Empty>
      )}
      {missing.length ? (
        <p className="settings-footnote" data-testid="customize-missing">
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
    </>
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
      <div className="g-card-row settings-row">
        <div className="g-card-text settings-row-text">
          <span className="g-tile-mark settings-tile" aria-hidden="true">
            <AgentMark agent={agent.agent_id} size={20} />
          </span>
          <div>
            <strong>{agent.name}</strong>
            {agent.version ? <p className="settings-mono">{agent.version}</p> : null}
          </div>
        </div>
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
