import { AgentMark } from "@ghost/ui/graphite";
import { Check, ChevronDown } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { AgentEntry, AgentMaintenance } from "../../bindings";
import { authSignedIn } from "../../lib/agentAuth";
import { installsHere } from "../../lib/agentInstall";
import { agentLineup } from "../../lib/chat/agentLineup";
import type { Transport } from "../../lib/chat/transport";
import { agentVersion } from "../../lib/format";
import type { TerminalTransport } from "../../lib/terminal";
import { InstallAgent } from "../setup/InstallAgent";
import { TerminalSheet } from "../TerminalSheet";
import { focusPickerChoice, movePickerFocus } from "./PickerChoices";
import { closePopover, Popover } from "./Popover";

/**
 * The letter that jumps to an agent in the open menu, by the agent's id. Grok Build's id is
 * `grok` and oh-my-pi's is `omp`; this table named them by their brand until December 2026, so
 * G and M did nothing.
 */
export const AGENT_KEYS: Readonly<Record<string, string>> = {
  claude: "c",
  codex: "x",
  grok: "g",
  cursor: "u",
  pi: "p",
  omp: "m",
  opencode: "o",
  hermes: "h",
  antigravity: "a",
};

/** Where the chat's agent stands, as its pill shows it. */
export type AgentPillState = "ready" | "signin" | "missing" | "broken" | "checking";

/**
 * The chat's agent as the pill reads it: not installed or unavailable by detection, signed out by
 * what the session said (it stopped on a sign-in), ready otherwise. Unknown agents read as ready:
 * the list may not have arrived yet, and a chat is never shown as broken on a guess.
 */
export function agentPillState(agent: AgentEntry | null, signedOut: boolean): AgentPillState {
  switch (agent?.availability.state) {
    case "missing":
      return "missing";
    case "broken":
      return "broken";
    case "checking":
      return "checking";
    default:
      return signedOut ? "signin" : "ready";
  }
}

/** The state in a few words, for the pill's name and tip. */
const STATE_WORDS: Readonly<Record<AgentPillState, string>> = {
  ready: "ready",
  signin: "needs sign-in",
  missing: "not installed",
  broken: "unavailable",
  checking: "looking for it",
};

/** Why another agent's row cannot be chosen, in two words. */
const ROW_STATE: Readonly<Record<string, string>> = {
  missing: "Not installed",
  broken: "Unavailable",
  checking: "Looking…",
};

/**
 * The chat's agent, its own pill beside the model (owner, December 2026): its mark and name, a
 * dot when it cannot answer yet, and a menu that says why with the way on (Sign in, Install) and
 * lists the agents this chat can switch to. Switching is the chat's own switch (ChatView's
 * `chooseAgent`): at once when nothing is under way, asked first otherwise. The same pill sits in
 * the Terminal view's bar, so a chat open in its agent's own interface switches there too.
 *
 * Keys: the menu opens on the chat's agent; up and down move, Home and End jump, a letter jumps
 * to its agent, Enter chooses, Escape closes and gives focus back to the pill.
 */
export function AgentPill({
  agentId,
  agentName,
  agent,
  agents,
  signedOut,
  onChoose,
  busy = false,
  transport,
  onSignedIn,
  onRefreshAgents,
  onOpenAgents,
  loginTransport,
}: {
  readonly agentId: string;
  readonly agentName: string;
  /** The chat's agent's entry, once the agents list has it. */
  readonly agent: AgentEntry | null;
  readonly agents: readonly AgentEntry[] | null;
  /** The session stopped on a sign-in. */
  readonly signedOut: boolean;
  /** Switches the chat's agent; without it the menu only says where the agent stands. */
  readonly onChoose?: (agentId: string) => void;
  /** A switch is under way: nothing else can be chosen until it ends. */
  readonly busy?: boolean;
  readonly transport?: Pick<Transport, "agentMaintenance"> &
    Partial<Pick<Transport, "agentAuthStatus">>;
  /** The sign-in worked: the chat carries on (its queue, or a fresh start). */
  readonly onSignedIn?: () => void;
  /** Detects the agents again, after an installation. */
  readonly onRefreshAgents?: () => unknown;
  /** Opens Settings > Agents, for what cannot be done from here. */
  readonly onOpenAgents?: () => void;
  readonly loginTransport?: TerminalTransport;
}) {
  const state = agentPillState(agent, signedOut);
  const panel = useRef<HTMLDivElement>(null);
  const [maintenance, setMaintenance] = useState<AgentMaintenance | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);
  // Whether Ghost can open the agent's own sign-in is asked only once it is needed.
  useEffect(() => {
    setMaintenance(null);
    if (state !== "signin" || !transport) return;
    let live = true;
    void transport.agentMaintenance(agentId).then(
      (value) => {
        if (live) setMaintenance(value);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [state, agentId, transport]);
  const canSignIn = maintenance?.login_available === true;
  const authStatus = transport?.agentAuthStatus?.bind(transport);
  const lineup = agents?.length ? agentLineup(agents).products : [];
  const offered = onChoose
    ? [...(agent && !lineup.some((entry) => entry.id === agent.id) ? [agent] : []), ...lineup]
    : [];
  const installable = agent !== null && installsHere(agent);
  const sentence =
    state === "signin"
      ? canSignIn
        ? `${agentName} is signed out. Sign in and the chat carries on.`
        : `${agentName} is signed out. Sign in with its own command in a terminal, or from Agents.`
      : state === "missing"
        ? `${agentName} is not installed on this computer.`
        : state === "broken"
          ? agent?.availability.state === "broken"
            ? agent.availability.reason
            : `${agentName} cannot start here.`
          : state === "checking"
            ? `Looking for ${agentName} on this computer…`
            : offered.length > 1
              ? "Switching hands the chat to the other agent with a summary of what was said."
              : "No other agent is installed to switch to.";
  const jump = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey || !/^[a-z]$/i.test(event.key)) return;
    const row = event.currentTarget.querySelector<HTMLButtonElement>(
      `button[data-agent-key="${event.key.toLowerCase()}"]:not(:disabled)`,
    );
    if (row) {
      event.preventDefault();
      row.focus();
    }
  };
  return (
    <>
      <Popover
        label="Agent"
        // Named by its own words, so speech control finds it by the name it shows; the mark's
        // letters (an agent without a logo) stay out of the name.
        triggerLabel={null}
        tip={state === "ready" ? `Agent: ${agentName}` : `${agentName}: ${STATE_WORDS[state]}`}
        className="chat-agent-pill"
        tour="chat-agent"
        onOpenChange={(open) => {
          if (open) requestAnimationFrame(() => focusPickerChoice(panel.current ?? undefined));
          else setInstallError(null);
        }}
        trigger={
          <span className="chat-agent-pill-face" data-testid="agent-pill" data-state={state}>
            <span aria-hidden="true" className="chat-agent-pill-mark">
              <AgentMark agent={agentId} size={14} />
            </span>
            <span className="chat-pill-agent">{agentName}</span>
            <span className="sr-only" data-testid="agent-pill-words">
              {`, ${STATE_WORDS[state]}. Agent`}
            </span>
            {state === "ready" ? null : (
              <span className="chat-agent-dot" data-state={state} aria-hidden="true" />
            )}
            <ChevronDown size={12} aria-hidden="true" />
          </span>
        }
      >
        {/* biome-ignore lint/a11y/noStaticElementInteractions: the letters jump between the rows inside; each row is its own button. */}
        <div ref={panel} className="chat-agent-menu" onKeyDown={jump}>
          <header className="chat-control-heading">
            <strong>Agent</strong>
            <p data-testid="agent-pill-state">{sentence}</p>
          </header>
          {state === "signin" && canSignIn ? (
            <div className="chat-agent-way">
              <button
                type="button"
                className="g-button g-button-outline g-button-28"
                data-testid="agent-pill-sign-in"
                onClick={(event) => {
                  closePopover(event.currentTarget, true);
                  setSigningIn(true);
                }}
              >
                Sign in
              </button>
            </div>
          ) : null}
          {state === "missing" && installable && onRefreshAgents ? (
            <div className="chat-agent-way">
              <InstallAgent
                agentId={agentId}
                agentName={agentName}
                availability={agent?.availability}
                onRefresh={onRefreshAgents}
                label="Install"
                ariaLabel={`Install ${agentName}`}
                className="g-button g-button-outline g-button-28"
                onError={setInstallError}
              />
            </div>
          ) : (state === "missing" || state === "broken" || (state === "signin" && !canSignIn)) &&
            onOpenAgents ? (
            <div className="chat-agent-way">
              <button
                type="button"
                className="g-button g-button-outline g-button-28"
                data-testid="agent-pill-agents"
                onClick={(event) => {
                  closePopover(event.currentTarget);
                  onOpenAgents();
                }}
              >
                {state === "missing" ? "Install from Agents" : "Open Agents"}
              </button>
            </div>
          ) : null}
          {installError ? (
            <p className="chat-agent-error ui-error" role="alert">
              {installError}
            </p>
          ) : null}
          {offered.length ? (
            <fieldset
              className="picker-choices chat-agent-list"
              aria-label="Agents"
              onKeyDown={movePickerFocus}
            >
              {offered.map((entry) => {
                const availability = entry.availability;
                const ready = availability.state === "ready";
                const detail =
                  availability.state === "ready"
                    ? availability.version === null
                      ? "Installed"
                      : agentVersion(entry.name, availability.version)
                    : (ROW_STATE[availability.state] ?? availability.state);
                const current = entry.id === agentId;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    aria-pressed={current}
                    data-testid="agent-pill-choice"
                    data-picker-value={entry.id}
                    data-agent-key={AGENT_KEYS[entry.id]}
                    disabled={busy || (!ready && !current)}
                    onClick={(event) => {
                      closePopover(event.currentTarget, true);
                      if (!current) onChoose?.(entry.id);
                    }}
                  >
                    <AgentMark agent={entry.id} size={16} />
                    <span className="picker-choice-copy">
                      <strong>{entry.name}</strong>
                      <small>{detail}</small>
                    </span>
                    {current ? <Check size={14} aria-label="Selected" /> : null}
                  </button>
                );
              })}
            </fieldset>
          ) : null}
        </div>
      </Popover>
      {signingIn ? (
        <TerminalSheet
          agentId={agentId}
          agentName={agentName}
          transport={loginTransport}
          // Sign in was the request: the sheet does not ask a second time.
          autoStart
          signedIn={
            maintenance?.auth_status && authStatus
              ? () => authSignedIn(authStatus(agentId))
              : undefined
          }
          onClose={(outcome) => {
            setSigningIn(false);
            if (outcome === "passed") onSignedIn?.();
          }}
        />
      ) : null}
    </>
  );
}
