import { AgentMark } from "@ghost/ui/graphite";
import { SquareTerminal } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AgentPlugins } from "../../bindings";
import type { VendorApi } from "../../lib/config-vendor/api";
import type { VendorReview } from "../../lib/config-vendor/bindings";
import { errorMessage } from "../../lib/errors";
import { slashNote, slashTips } from "../../lib/plugins/customize";
import type { TerminalTransport } from "../../lib/terminal";
import { TerminalSheet } from "../TerminalSheet";

/**
 * The commands to type, as the tip shows them: on the page before the agent opens, and above
 * its terminal while it is open, so it is in view at the moment it is needed.
 */
export function SlashTips({ agentId, agentName }: { agentId: string; agentName: string }) {
  const tips = slashTips(agentId);
  return (
    <div className="customize-tip" data-testid="customize-tip">
      {tips.length > 0 ? (
        <dl>
          {tips.map((tip) => (
            <div key={tip.command}>
              <dt>
                <kbd className="g-keycap">{tip.command}</kbd>
              </dt>
              <dd>to {tip.does}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <p>{slashNote(agentId, agentName)}</p>
    </div>
  );
}

/**
 * One agent in Customize: its own program, one press away, and what to type there. Ghost reads
 * and writes none of the agent's settings here. That is the point: the agent's own program is the
 * one thing that keeps working when the vendor changes how its settings are kept.
 */
export function AgentCustomize({
  agent,
  api,
  onAgents,
}: {
  readonly agent: AgentPlugins;
  readonly api: VendorApi;
  /** Opens the Agents page, for an agent that is not installed. */
  readonly onAgents?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<{ review: VendorReview; transport: TerminalTransport } | null>(
    null,
  );
  const [closed, setClosed] = useState(false);
  const alive = useRef(false);
  const pending = useRef<string | null>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      // A review nobody started holds its place until it is cancelled.
      if (pending.current) void api.cancel(pending.current).catch(() => {});
    };
  }, [api]);
  const management = agent.management?.version === 1 ? agent.management : null;
  const route = management?.native_routes[0] ?? null;
  const start = async () => {
    if (!management || !route) return;
    setBusy(true);
    setError(null);
    setClosed(false);
    try {
      const review = await api.review({
        provider: management.provider,
        kind: "native",
        action: "open",
        target: route.id,
        item_revision: null,
      });
      if (!alive.current) {
        await api.cancel(review.token);
        return;
      }
      pending.current = review.token;
      setOpen({ review, transport: api.terminal(review) });
    } catch (reason) {
      if (alive.current) setError(errorMessage(reason));
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  return (
    <div className="customize-agent" data-testid="customize-agent" data-agent={agent.agent_id}>
      <header className="customize-head">
        <span className="customize-mark" aria-hidden="true">
          <AgentMark agent={agent.agent_id} size={32} ghost={!agent.installed} />
        </span>
        <div className="customize-title">
          <h2>{agent.name}</h2>
          <p>
            {agent.installed
              ? `Its MCP servers and plugins are changed in ${agent.name} itself.`
              : `${agent.name} is not installed on this computer.`}
          </p>
        </div>
        {agent.installed && route ? (
          <button
            type="button"
            className="g-button g-button-primary"
            disabled={busy}
            onClick={() => void start()}
          >
            <SquareTerminal size={16} strokeWidth={1.5} aria-hidden="true" />
            {busy ? "Opening…" : `Open ${agent.name}`}
          </button>
        ) : !agent.installed && onAgents ? (
          <button type="button" className="g-button" onClick={onAgents}>
            Open Agents
          </button>
        ) : null}
      </header>
      {error ? (
        <p className="library-feedback" role="alert">
          {error}
        </p>
      ) : null}
      {agent.installed ? (
        <>
          <SlashTips agentId={agent.agent_id} agentName={agent.name} />
          <p className="customize-note">
            {route
              ? `What you change there is ${agent.name}'s own, for every chat it runs. A new chat uses it at once; restart an open one to pick it up.`
              : `Ghost cannot open ${agent.name} here yet. Open it in a terminal of your own; what you change there reaches its chats in Ghost too.`}
          </p>
          {closed ? (
            <p className="customize-note" role="status">
              {agent.name} closed. New chats use what you changed.
            </p>
          ) : null}
        </>
      ) : null}
      {open ? (
        <TerminalSheet
          agentId={agent.agent_id}
          agentName={agent.name}
          purpose="customize"
          transport={open.transport}
          // Open was the request: the program starts without a second press.
          autoStart
          review={<SlashTips agentId={agent.agent_id} agentName={agent.name} />}
          onClose={() => {
            pending.current = null;
            setOpen(null);
            setClosed(true);
          }}
        />
      ) : null}
    </div>
  );
}
