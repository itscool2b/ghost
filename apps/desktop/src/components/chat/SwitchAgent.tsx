import { AgentMark } from "@ghost/ui/graphite";
import { useId, useState } from "react";
import type { PendingHandoff } from "../../bindings";
import type { SwitchWhen } from "../../lib/chat/switchAgent";
import { HandoffCount, HandoffView } from "./HandoffView";
import { Modal } from "./Modal";

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

/**
 * Asked only when a switch cannot simply happen: the agent is working, waiting for an answer, or
 * has messages queued. Queued messages go along to the new agent in order, the first with the
 * summary of this chat, or are removed first. An idle chat switches at once and offers Undo
 * instead (ChatView).
 */
export function SwitchAgentDialog({
  from,
  to,
  when,
  queued,
  onLater,
  onStopAndSwitch,
  onRemoveAndSwitch,
  onClose,
}: {
  /** The names, as the agents list has them. */
  readonly from: string;
  readonly to: string;
  readonly when: Exclude<SwitchWhen, "now">;
  readonly queued: number;
  /** Switch when the turn under way ends. */
  readonly onLater: () => void;
  readonly onStopAndSwitch: () => void;
  /** Removes what is queued, then switches. */
  readonly onRemoveAndSwitch?: () => void;
  readonly onClose: () => void;
}) {
  return (
    <Modal title={`Switch to ${to}?`} onClose={onClose} className="switch-agent-dialog">
      <p className="switch-agent-lead" data-testid="switch-agent-reason">
        {when === "turn"
          ? `${from} is still working. ${to} can take over when this turn ends, or you can stop ${from} now.`
          : when === "waiting"
            ? `${from} is waiting for your answer. Answer it first, or stop ${from} and switch now.`
            : when === "queued"
              ? `${plural(queued, "message")} ${queued === 1 ? "is" : "are"} queued for ${from}. ${to} can take ${queued === 1 ? "it" : "them"} on, the first with a summary of this chat, or you can remove ${queued === 1 ? "it" : "them"}.`
              : "The chat is starting or stopping. Try again in a moment."}
      </p>
      {when === "turn" || when === "waiting" ? (
        <p className="switch-agent-note">
          Nothing is lost either way: {to} gets a summary of this chat with your next message.
        </p>
      ) : null}
      <div className="g-dialog-actions">
        {when === "turn" ? (
          <>
            <button type="button" className="g-button" onClick={onStopAndSwitch}>
              Stop and switch
            </button>
            <button
              type="button"
              className="g-button g-button-primary"
              data-autofocus
              onClick={onLater}
            >
              After this turn
            </button>
          </>
        ) : when === "waiting" ? (
          <>
            <button type="button" className="g-button" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="g-button g-button-primary"
              data-autofocus
              onClick={onStopAndSwitch}
            >
              Stop and switch
            </button>
          </>
        ) : when === "queued" ? (
          <>
            {onRemoveAndSwitch ? (
              <button
                type="button"
                className="g-button"
                data-testid="switch-agent-remove"
                onClick={onRemoveAndSwitch}
              >
                {queued === 1 ? "Remove it" : "Remove them"}
              </button>
            ) : null}
            <button
              type="button"
              className="g-button g-button-primary"
              data-autofocus
              data-testid="switch-agent-take"
              onClick={onStopAndSwitch}
            >
              {queued === 1 ? `Take it to ${to}` : `Take them to ${to}`}
            </button>
          </>
        ) : (
          <button
            type="button"
            className="g-button g-button-primary"
            data-autofocus
            onClick={onClose}
          >
            OK
          </button>
        )}
      </div>
    </Modal>
  );
}

/**
 * The handoff waiting for the next message, above the message box: whose turn comes next, how
 * much it is handed, Preview, and Undo right after a switch. One line; Preview opens it in place.
 */
export function PendingHandoffBanner({
  handoff,
  name,
  switched,
  onUndo,
  undoing = false,
}: {
  readonly handoff: PendingHandoff;
  /** The next agent's name. */
  readonly name: string;
  /** The person just switched to this agent here: say so, in place of the general sentence. */
  readonly switched: boolean;
  /** Back to the agent the chat had, while nothing has been sent since. */
  readonly onUndo?: () => void;
  readonly undoing?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const body = useId();
  return (
    <div className="chat-handoff" data-open={open || undefined} data-testid="pending-handoff">
      <div className="chat-handoff-line">
        {/* The words name the agent; its mark only shows whose turn comes next. */}
        <span className="chat-handoff-mark" aria-hidden="true">
          <AgentMark agent={handoff.agent_id} size={16} />
        </span>
        <span className="chat-handoff-text" role="status">
          {switched
            ? `Switched to ${name}. Your next message brings it up to speed.`
            : `Next message includes a handoff to ${name}`}
        </span>
        <HandoffCount text={handoff.handoff} />
        <span className="chat-handoff-actions">
          <button
            type="button"
            className="g-button g-button-ghost g-button-24"
            aria-expanded={open}
            aria-controls={body}
            onClick={() => setOpen(!open)}
          >
            {open ? "Hide" : "Preview"}
          </button>
          {onUndo ? (
            <button
              type="button"
              className="g-button g-button-ghost g-button-24"
              disabled={undoing}
              onClick={onUndo}
            >
              Undo
            </button>
          ) : null}
        </span>
      </div>
      {open ? (
        <div className="chat-handoff-body" id={body}>
          <HandoffView
            text={handoff.handoff}
            emptyText={
              handoff.uses_native_fork
                ? "Continue from the saved native fork. No extra context will be added."
                : "No extra context will be added."
            }
          />
        </div>
      ) : null}
    </div>
  );
}
