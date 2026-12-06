import { AgentMark } from "@ghost/ui/graphite";
import { Check, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { AgentMaintenance } from "../../bindings";
import { type AgentUpdate, updateLine, updateRunning, waitsFor } from "../../lib/agentUpdates";
import { errorMessage } from "../../lib/errors";
import type { TerminalTransport } from "../../lib/terminal";
import { TerminalSheet } from "../TerminalSheet";

/** What the notices need from the shell: the vendor's update command and a fresh detection. */
export interface AgentUpdateActions {
  maintenance(agentId: string): Promise<AgentMaintenance>;
  /**
   * Starts the agent's update and resolves when it ends. Its progress and how it ended reach the
   * notice through the agent's entry (`AgentEntry.update`), not through this promise, which
   * rejects alone when the update could not start (a chat of the agent works, say).
   */
  update(agentId: string): Promise<void>;
  /** Detects every agent again: after an update in the terminal, which detection did not run. */
  refresh(): Promise<unknown>;
  /** Settings > Agents, where every agent's update and installation details are. */
  openAgents?: () => void;
  /**
   * The same update command in Ghost's terminal sheet, for when the background update failed
   * (owner, 7 November 2026: "it says go through with it in the terminal for debugging ... we
   * should make a flow to be able to do that in this ADE directly").
   */
  terminal?: TerminalTransport;
}

/** What an installation can do, as Rust answered: `"failed"` when it could not be asked. */
export type Updatability = AgentMaintenance | "failed" | null;

/** One question per installation and outcome: a new version, path or update state asks again. */
function updatabilityKey(update: AgentUpdate): string {
  return [update.agentId, update.version ?? "", update.path ?? "", update.run?.state ?? ""].join(
    "|",
  );
}

/**
 * What each notice's installation can do, asked once per installation and update outcome and
 * shared by the rows and Update all: `null` while Rust has not answered.
 */
export function useUpdatability(
  updates: readonly AgentUpdate[],
  ask: (agentId: string) => Promise<AgentMaintenance>,
): ReadonlyMap<string, Updatability> {
  const answers = useRef(new Map<string, Updatability | "asking">());
  const [, setAnswered] = useState(0);
  const signature = updates.map(updatabilityKey).join("\n");
  // biome-ignore lint/correctness/useExhaustiveDependencies: the installations' keys are the cue.
  useEffect(() => {
    for (const update of updates) {
      const key = updatabilityKey(update);
      if (answers.current.has(key)) continue;
      answers.current.set(key, "asking");
      ask(update.agentId).then(
        (value) => {
          answers.current.set(key, value);
          setAnswered((count) => count + 1);
        },
        () => {
          answers.current.set(key, "failed");
          setAnswered((count) => count + 1);
        },
      );
    }
  }, [signature]);
  const result = new Map<string, Updatability>();
  for (const update of updates) {
    const value = answers.current.get(updatabilityKey(update));
    result.set(update.agentId, value === undefined || value === "asking" ? null : value);
  }
  return result;
}

/** Whether Update can run for this notice now. */
export function canUpdate(
  update: AgentUpdate,
  maintenance: Updatability,
  working: number,
): boolean {
  return (
    update.latest !== null &&
    maintenance !== null &&
    maintenance !== "failed" &&
    maintenance.update_unavailable === null &&
    working === 0 &&
    !updateRunning(update.run) &&
    update.run?.state !== "unchanged"
  );
}

/**
 * One agent's update, a row in the notifications panel: a newer release, an update queued or
 * running, how it ended. It stays until its X; a finished update's row also goes once the panel
 * that showed it closes. While the agent's chats have a turn under way it waits for them instead
 * of offering Update. An agent whose installation Ghost cannot update (another tool owns it) says
 * why and points to Settings > Agents. A failed update offers its command in Ghost's own terminal,
 * where its output and prompts show.
 *
 * Everything it says comes from the agent's entry, so it reads the same however often it is drawn
 * again and wherever the update was started.
 */
export function AgentUpdateBanner({
  update,
  working,
  maintenance,
  actions,
  onDismiss,
}: {
  readonly update: AgentUpdate;
  /** The agent's chats with a turn under way now. */
  readonly working: number;
  readonly maintenance: Updatability;
  readonly actions: AgentUpdateActions;
  readonly onDismiss: () => void;
}) {
  const text = useId();
  // Between the click and Rust's word that the update is queued or running.
  const [starting, setStarting] = useState(false);
  // Why a click could not start the update; it is Rust's account once the update started.
  const [refused, setRefused] = useState<string | null>(null);
  const [terminal, setTerminal] = useState(false);
  const terminalExit = useRef<number | null>(null);
  const runState = update.run?.state ?? null;
  const running = updateRunning(update.run);
  const latestRun = useRef(update.run);
  latestRun.current = update.run;
  // Rust's word replaces the click's own: a new state of the update ends "starting", and a
  // failure Rust recorded is the one to show.
  const runKey = update.run ? JSON.stringify(update.run) : "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new state of the update is the cue.
  useEffect(() => {
    setStarting(false);
    if (latestRun.current?.state === "failed") setRefused(null);
  }, [runKey]);

  const start = () => {
    const clicked = Date.now();
    setRefused(null);
    setStarting(true);
    actions.update(update.agentId).then(
      () => setStarting(false),
      (reason) => {
        setStarting(false);
        // An update that started ends in Rust's account; only a refusal to start is the click's.
        const run = latestRun.current;
        if (run?.state === "failed" && run.at >= clicked) return;
        setRefused(errorMessage(reason));
      },
    );
  };

  const line = updateLine(update);
  const blocked =
    maintenance === "failed"
      ? "Ghost couldn't check how to update it."
      : (maintenance?.update_unavailable ?? null);
  const offered = update.latest !== null && !running && runState !== "unchanged";
  const waiting = offered ? waitsFor(working) : null;
  const runnable = canUpdate(update, maintenance, working) && !starting;
  const failed = runState === "failed";
  const inTerminal = failed && runnable && actions.terminal !== undefined;
  const busy = running || starting;
  const finished = runState === "updated" && update.latest === null;
  // Why it waits or cannot run, after what the update said.
  const why = offered && !busy ? (blocked ?? waiting) : null;

  return (
    <li
      className="chat-banner ui-toast"
      data-level={failed || refused ? "error" : undefined}
      data-state={runState ?? (offered ? "available" : undefined)}
      data-testid="agent-update-banner"
      data-agent={update.agentId}
    >
      <span className="ui-toast-mark" aria-hidden="true">
        <AgentMark agent={update.agentId} size={20} />
      </span>
      <div className="ui-toast-body">
        <div id={text} role="status">
          <p className="ui-toast-title">
            {finished ? (
              <Check className="agent-update-done" size={14} strokeWidth={2} aria-hidden="true" />
            ) : null}
            {line.title}
          </p>
          {line.detail && !line.failed ? (
            <p className="ui-toast-detail">
              {line.detail}
              {why ? ` ${why}` : null}
            </p>
          ) : why ? (
            <p className="ui-toast-detail">{why}</p>
          ) : null}
          {busy ? (
            <div className="agent-update-progress" aria-hidden="true">
              <span className="agent-update-progress-bar" />
            </div>
          ) : null}
        </div>
        {line.failed || refused ? (
          <p role="alert" className="ui-error ui-toast-detail">
            {refused ?? line.detail}
            {inTerminal && !refused ? " Run it in the terminal to see why." : null}
          </p>
        ) : null}
        <div className="ui-toast-actions">
          {inTerminal ? (
            <button
              type="button"
              className="g-button g-button-primary g-button-24"
              aria-describedby={text}
              onClick={() => {
                terminalExit.current = null;
                setTerminal(true);
              }}
            >
              Run in terminal
            </button>
          ) : null}
          {busy ? (
            // Off, but still focusable: the keyboard stays on the button it pressed.
            <button
              type="button"
              className="g-button g-button-24"
              aria-describedby={text}
              aria-disabled="true"
            >
              {runState === "queued" ? "Waiting…" : "Updating…"}
            </button>
          ) : runnable ? (
            <button
              type="button"
              className={`g-button ${inTerminal ? "" : "g-button-primary "}g-button-24`}
              aria-describedby={text}
              onClick={start}
            >
              {failed || refused ? "Try again" : "Update"}
            </button>
          ) : null}
          {(blocked !== null && offered) || runState === "unchanged" ? (
            actions.openAgents ? (
              <button
                type="button"
                className="g-button g-button-24"
                aria-describedby={text}
                onClick={actions.openAgents}
              >
                Agents settings
              </button>
            ) : null
          ) : null}
        </div>
      </div>
      <button
        type="button"
        className="g-button g-button-ghost g-button-24 g-button-icon ui-toast-close"
        aria-label={
          finished
            ? `Dismiss the ${update.name} update`
            : `Dismiss the ${update.name} update notice`
        }
        title={finished ? "Dismiss" : "Dismiss until Ghost starts again"}
        disabled={busy}
        onClick={onDismiss}
      >
        <X size={14} aria-hidden="true" />
      </button>
      {terminal && actions.terminal ? (
        <TerminalSheet
          agentId={update.agentId}
          agentName={update.name}
          purpose="update"
          transport={actions.terminal}
          autoStart
          onFinished={(code) => {
            terminalExit.current = code;
          }}
          onClose={() => {
            setTerminal(false);
            // Checked once the person has read the output: a passing update makes this notice go.
            if (terminalExit.current === 0) void actions.refresh().catch(() => {});
          }}
        />
      ) : null}
    </li>
  );
}

/**
 * The panel's first row while two or more agents can update: one press starts them all. Each runs
 * as its own would; the ones that share an installer's files take turns.
 */
export function UpdateAllRow({
  count,
  onUpdateAll,
}: {
  readonly count: number;
  readonly onUpdateAll: () => void;
}) {
  return (
    <li className="chat-banner ui-toast agent-update-all" data-testid="agent-update-all">
      <div className="ui-toast-body">
        <p className="ui-toast-title">{count} agent updates are available</p>
        <div className="ui-toast-actions">
          <button
            type="button"
            className="g-button g-button-primary g-button-24"
            onClick={onUpdateAll}
          >
            Update all
          </button>
        </div>
      </div>
    </li>
  );
}
