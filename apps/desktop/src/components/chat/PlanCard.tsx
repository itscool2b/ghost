import { AgentMark } from "@ghost/ui/graphite";
import { Check, ChevronDown, CornerUpLeft, Maximize2, Pencil } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { PermissionOption, PermissionRequest } from "../../bindings";
import type { RequestState } from "../../lib/chat/chatStore";
import {
  isPlanRevision,
  planEdited,
  planMeta,
  planNote,
  planParts,
  planRevision,
  planSections,
} from "../../lib/chat/plan";
import { permissionResolutionLabel } from "../../lib/chat/present";
import type { PermissionItem } from "../../lib/chat/transcript";
import { errorMessage } from "../../lib/errors";
import { Answer } from "../Markdown";
import { commandKey, Keys } from "./Keys";
import { Modal } from "./Modal";

export { planNote } from "../../lib/chat/plan";

/** The plan an agent asks to leave plan mode with, and the options that accept or decline it. */
export interface PlanApproval {
  readonly plan: string;
  readonly accept: PermissionOption;
  readonly decline: PermissionOption;
}

/**
 * A request to leave plan mode with a written plan (Claude Code's ExitPlanMode): a mode switch
 * whose input carries the plan, offering both an allow and a reject option. Anything else stays
 * an ordinary permission card.
 */
export function planApproval(
  request: PermissionRequest,
  fullPlan: string | null = null,
): PlanApproval | null {
  if (request.kind !== "switch_mode") return null;
  const plan = fullPlan ?? planText(request.raw_input);
  if (plan === null) return null;
  const accept = request.options.find((option) => option.kind === "allow_once");
  const decline = request.options.find((option) => option.kind === "reject_once");
  return accept && decline ? { plan, accept, decline } : null;
}

/** The plan a mode switch's input carries, when it carries one. */
function planText(input: unknown): string | null {
  const plan =
    input && typeof input === "object" && !Array.isArray(input) && "plan" in input
      ? input.plan
      : null;
  return typeof plan === "string" && plan.trim() ? plan : null;
}

/**
 * The blob holding a plan too long for its event. A long plan arrives with its input cut to a
 * preview (session/normalize.rs) and the whole request stored apart; the card reads it from
 * there, so a long plan is still a plan and not a tool's request.
 */
export function longPlanBlob(request: PermissionRequest): string | null {
  if (request.kind !== "switch_mode" || planText(request.raw_input) !== null) return null;
  const input = request.raw_input;
  const cut =
    input !== null &&
    typeof input === "object" &&
    !Array.isArray(input) &&
    "_auracode_truncated" in input;
  return cut ? (request.truncated?.blob ?? null) : null;
}

/** The plan in a stored request (the complete original event, as JSON). */
export function planFromStored(text: string): string | null {
  try {
    const event: unknown = JSON.parse(text);
    if (event === null || typeof event !== "object" || !("raw_input" in event)) return null;
    return planText(event.raw_input);
  } catch {
    return null;
  }
}

/** Reveal just the active outline item, without moving the chat behind it. */
function revealSection(button: HTMLButtonElement | null) {
  const nav = button?.parentElement;
  if (!nav || !button) return;
  const item = button.getBoundingClientRect();
  const frame = nav.getBoundingClientRect();
  nav.scrollLeft +=
    Math.min(0, item.left - frame.left) + Math.max(0, item.right - frame.left - nav.clientWidth);
  nav.scrollTop +=
    Math.min(0, item.top - frame.top) + Math.max(0, item.bottom - frame.top - nav.clientHeight);
}

/** What the card is doing: showing the plan, taking edits to its text, or taking a note. */
type Mode = "review" | "editing" | "noting";

/**
 * A plan, presented as the document it is and not as a tool's request (owner, 22 November 2026:
 * "make this whole UI for presenting the plan more sexy, don't make it look like a tool call.
 * Have options to accept or decline the plan with edits"). Its own title leads in title type, one
 * line says whose it is and how many steps, its outline follows the section in view,
 * and the plan is set as prose. Four ways on:
 *
 * - **Accept plan** lets the agent implement it (or hands it to the chat's Build with).
 * - **Edit** opens the plan's own text. An agent that takes an edited plan is told the edited
 *   text is the approved plan (Accept edited plan); any agent can be sent it back to keep
 *   planning with (Send back edited).
 * - **Request changes** declines it with a note. The agent reads the note with the refusal, in
 *   the same turn, and answers it or revises the plan (`notesInline`); an agent that takes no
 *   words with a refusal gets the note as the person's next message.
 * - **Decline** declines it and says nothing more: the agent's turn ends there, and it waits for
 *   what the person says next (owner, 27 November 2026, of the agent carrying on after a bare
 *   decline: "decline doesn't work").
 */
export function PlanCard({
  item,
  approval,
  request,
  agentId,
  agentName,
  onRespond,
  onAddToPlan,
  onAcceptEdited,
  notesInline = false,
  build,
}: {
  readonly item: PermissionItem;
  readonly approval: PlanApproval;
  readonly request: RequestState | undefined;
  readonly agentId?: string;
  readonly agentName: string;
  readonly onRespond: (optionId: string | null) => void;
  /** Declines the plan and sends `text` with it; resolves once the text is on its way. */
  readonly onAddToPlan?: (declineOptionId: string, text: string) => Promise<void>;
  /**
   * Accepts the plan as the person edited it, where the agent takes one
   * (`capabilities.plan_edits`); resolves once the agent has it.
   */
  readonly onAcceptEdited?: (acceptOptionId: string, plan: string) => Promise<void>;
  /**
   * The agent reads what is sent back with the refusal itself, in the same turn
   * (`capabilities.plan_notes`). Otherwise the note follows as the person's next message, and
   * the card says so.
   */
  readonly notesInline?: boolean;
  /**
   * The chat's Build with, when accepting can hand the plan to it (lib/roles.ts): its name,
   * and the hand-over, which resolves once the builder has the plan.
   */
  readonly build?: { readonly label: string; readonly onBuild: () => Promise<void> };
}) {
  const titleId = useId();
  const noteId = useId();
  const body = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [unfolded, setUnfolded] = useState(false);
  const [current, setCurrent] = useState(0);
  const expandButton = useRef<HTMLButtonElement>(null);
  const [mode, setMode] = useState<Mode>("review");
  const [draft, setDraft] = useState(approval.plan);
  const [note, setNote] = useState("");
  const [working, setWorking] = useState<"hand" | "send" | "accept" | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const { request: ask, resolution } = item;
  const closed = resolution !== null || request?.gone === true;
  const folded = closed && !unfolded && !expanded;
  const busy = request?.busy === true || working !== null;
  const accepted =
    resolution?.decision.type === "selected" &&
    resolution.decision.option_id === approval.accept.option_id;
  // An accepted plan shows as the person left it: their edits are the plan that was approved.
  const approvedEdit =
    accepted && resolution?.decision.type === "selected"
      ? (resolution.decision.plan ?? null)
      : null;
  const shown = approvedEdit ?? approval.plan;
  const parts = planParts(shown);
  const sections = planSections(parts.body);
  const edited = planEdited(approval.plan, draft);

  /** Runs one of the card's ways on; a failure is said under the card and the card stays. */
  const run = async (what: "hand" | "send" | "accept", action: () => Promise<void>) => {
    setWorking(what);
    setFailure(null);
    try {
      await action();
      setMode("review");
      setNote("");
    } catch (reason) {
      setFailure(errorMessage(reason));
    } finally {
      setWorking(null);
    }
  };
  const hand = () => {
    if (build) void run("hand", build.onBuild);
  };
  const sendNote = () => {
    if (onAddToPlan && note.trim())
      void run("send", () => onAddToPlan(approval.decline.option_id, planNote(note)));
  };
  const sendEdited = () => {
    if (onAddToPlan && edited)
      void run("send", () => onAddToPlan(approval.decline.option_id, planRevision(draft)));
  };
  const acceptEdited = () => {
    if (onAcceptEdited && edited)
      void run("accept", () => onAcceptEdited(approval.accept.option_id, draft.trim()));
  };
  const leave = () => {
    if (mode === "editing") setCurrent(0);
    setMode("review");
    setFailure(null);
  };
  /** Ctrl or Command with Enter takes the filled action of whatever the card is doing. */
  const keys = (event: KeyboardEvent) => {
    if (closed || busy) return;
    if (event.key === "Escape" && mode !== "review") {
      event.preventDefault();
      event.stopPropagation();
      leave();
      return;
    }
    if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.altKey) return;
    event.preventDefault();
    if (mode === "noting") sendNote();
    else if (mode === "editing") (onAcceptEdited ? acceptEdited : sendEdited)();
    else if (build) hand();
    else onRespond(approval.accept.option_id);
  };
  // The shortcuts answer wherever focus is in the sheet that holds the card: a plan that takes
  // the composer's place gets the sheet's focus, not the card's own.
  const latest = useRef(keys);
  latest.current = keys;
  useEffect(() => {
    const host = expanded
      ? card.current?.closest("dialog")
      : (card.current?.closest<HTMLElement>(".chat-permission-dock") ?? card.current);
    if (!host) return;
    const listen = (event: KeyboardEvent) => latest.current(event);
    host.addEventListener("keydown", listen);
    return () => host.removeEventListener("keydown", listen);
  }, [expanded]);
  const headings = () =>
    Array.from(body.current?.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6") ?? []);
  const jump = (index: number) => {
    const node = body.current;
    const heading = headings()[index];
    if (!node || !heading) return;
    node.scrollTop += heading.getBoundingClientRect().top - node.getBoundingClientRect().top;
    setCurrent(index);
  };
  const followScroll = () => {
    const node = body.current;
    if (!node || node.scrollHeight === node.clientHeight) return;
    const top = node.getBoundingClientRect().top;
    const atEnd = node.scrollTop + node.clientHeight >= node.scrollHeight - 1;
    const index = atEnd
      ? sections.length - 1
      : Math.max(
          0,
          headings().findLastIndex((heading) => heading.getBoundingClientRect().top <= top + 16),
        );
    setCurrent(index);
  };
  const resize = (open: boolean) => {
    setExpanded(open);
    requestAnimationFrame(() => {
      if (!open) expandButton.current?.focus({ preventScroll: true });
      if (current > 0) jump(current);
    });
  };
  const declined =
    resolution?.decision.type === "selected" &&
    resolution.decision.option_id === approval.decline.option_id;
  // What went back inside the refusal: a note, or the plan as the person edited it.
  const sent =
    declined && resolution?.decision.type === "selected"
      ? (resolution.decision.note ?? null)
      : null;
  const sentEdits = sent !== null && isPlanRevision(sent);
  const outcome =
    resolution === null
      ? request?.gone
        ? "This plan is no longer waiting for an answer."
        : null
      : accepted
        ? approvedEdit === null
          ? "Plan accepted."
          : "Plan accepted with your edits."
        : declined
          ? sentEdits
            ? "Sent back with your edits."
            : sent !== null
              ? "Sent back with your note."
              : `Declined. Tell ${agentName} what you want instead.`
          : permissionResolutionLabel(resolution, ask.options);
  const canChange = onAddToPlan !== undefined || onAcceptEdited !== undefined;
  const title = parts.title ?? "The plan";
  const panel = (
    <section
      ref={card}
      className="chat-plan"
      aria-labelledby={expanded ? undefined : titleId}
      aria-label={expanded ? title : undefined}
      aria-busy={busy}
      data-folded={folded}
      data-kind="plan-approval"
      data-mode={closed ? undefined : mode}
      data-resolved={closed}
      data-testid="item"
      data-test-kind="permission"
      data-test-request-id={ask.request_id}
      data-test-resolved-by={resolution?.by ?? ""}
      data-test-decision={
        resolution === null
          ? ""
          : resolution.decision.type === "cancelled"
            ? "cancelled"
            : resolution.decision.option_id
      }
      data-test-gone={String(request?.gone === true)}
    >
      <header className="chat-plan-head">
        <div className="chat-plan-heading">
          {!expanded && (
            <h3 id={titleId} className="chat-plan-title g-statement" data-testid="permission-title">
              {title}
            </h3>
          )}
          <p className="chat-plan-meta">
            {agentId ? <AgentMark agent={agentId} size={14} /> : null}
            {planMeta(agentName, shown)}
          </p>
        </div>
        {!closed && mode === "review" && canChange ? (
          <button
            type="button"
            className="g-button g-button-ghost g-button-28 chat-plan-edit"
            data-testid="plan-edit"
            disabled={busy}
            onClick={() => {
              setDraft(approval.plan);
              setMode("editing");
            }}
          >
            <Pencil size={14} aria-hidden="true" />
            Edit
          </button>
        ) : null}
        {closed && !expanded ? (
          <button
            type="button"
            className="g-button g-button-ghost g-button-28"
            aria-expanded={!folded}
            onClick={() => setUnfolded(folded)}
          >
            {folded ? "Show plan" : "Hide plan"} <ChevronDown size={14} aria-hidden="true" />
          </button>
        ) : null}
        {!expanded && !folded && mode === "review" ? (
          <button
            ref={expandButton}
            type="button"
            className="g-button g-button-ghost g-button-icon g-button-28"
            data-testid="plan-expand"
            aria-label="Expand plan"
            title="Expand plan"
            onClick={() => resize(true)}
          >
            <Maximize2 size={16} />
          </button>
        ) : null}
      </header>
      <div className="chat-plan-document" hidden={folded}>
        {sections.length > 1 && mode !== "editing" ? (
          <nav className="chat-plan-sections" aria-label="Sections of the plan">
            {sections.map((name, index) => (
              <button
                // biome-ignore lint/suspicious/noArrayIndexKey: Two sections may share a name; their order is their identity.
                key={`${index}:${name}`}
                type="button"
                className="chat-plan-section"
                ref={current === index ? revealSection : undefined}
                aria-current={current === index ? "location" : undefined}
                onClick={() => jump(index)}
              >
                {name}
              </button>
            ))}
          </nav>
        ) : null}
        {mode === "editing" && !closed ? (
          <textarea
            className="chat-plan-editor"
            aria-label="The plan, as Markdown"
            data-testid="plan-editor"
            value={draft}
            disabled={busy}
            spellCheck={false}
            // biome-ignore lint/a11y/noAutofocus: the person just asked to edit this text.
            autoFocus
            onChange={(event) => setDraft(event.currentTarget.value)}
          />
        ) : (
          <div
            ref={body}
            className="chat-plan-body"
            data-testid="plan-body"
            onScroll={followScroll}
          >
            <Answer text={parts.body || shown} />
          </div>
        )}
      </div>
      {outcome !== null ? (
        <p
          className="chat-plan-outcome"
          data-accepted={accepted || undefined}
          data-testid="permission-resolution"
        >
          {accepted ? (
            <Check size={14} aria-hidden="true" />
          ) : (
            <CornerUpLeft size={14} aria-hidden="true" />
          )}
          {outcome}
        </p>
      ) : null}
      {outcome !== null && sent !== null && !sentEdits ? (
        <blockquote className="chat-plan-sent" data-testid="plan-note-sent">
          {sent}
        </blockquote>
      ) : null}
      {outcome !== null ? null : (
        <footer className="chat-plan-foot">
          {mode === "noting" ? (
            <form
              className="chat-plan-note"
              onSubmit={(event) => {
                event.preventDefault();
                sendNote();
              }}
            >
              <label htmlFor={noteId}>What should change?</label>
              <textarea
                id={noteId}
                className="g-textarea"
                rows={3}
                value={note}
                disabled={busy}
                placeholder={
                  notesInline
                    ? `A question or a change. ${agentName} reads it with the plan and keeps planning.`
                    : `A question or a change. It goes to ${agentName} as your next message.`
                }
                // biome-ignore lint/a11y/noAutofocus: the person just asked to write this note.
                autoFocus
                onChange={(event) => setNote(event.currentTarget.value)}
              />
              <div className="chat-plan-actions">
                <button
                  type="submit"
                  className="g-button g-button-primary"
                  data-testid="plan-send-note"
                  disabled={busy || !note.trim()}
                >
                  {working === "send" ? "Sending…" : "Send back"}
                  <Keys keys={[commandKey(), "↵"]} />
                </button>
                <button
                  type="button"
                  className="g-button g-button-ghost"
                  disabled={busy}
                  onClick={leave}
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : mode === "editing" ? (
            <>
              <div className="chat-plan-actions">
                {onAcceptEdited ? (
                  <button
                    type="button"
                    className="g-button g-button-primary"
                    data-testid="plan-accept-edited"
                    disabled={busy || !edited}
                    onClick={acceptEdited}
                  >
                    {working === "accept" ? "Accepting…" : "Accept edited plan"}
                    <Keys keys={[commandKey(), "↵"]} />
                  </button>
                ) : null}
                {onAddToPlan ? (
                  <button
                    type="button"
                    className={onAcceptEdited ? "g-button" : "g-button g-button-primary"}
                    data-testid="plan-send-edited"
                    disabled={busy || !edited}
                    onClick={sendEdited}
                  >
                    {working === "send" ? "Sending…" : "Send back edited"}
                    {onAcceptEdited ? null : <Keys keys={[commandKey(), "↵"]} />}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="g-button g-button-ghost"
                  disabled={busy}
                  onClick={leave}
                >
                  Discard edits
                </button>
              </div>
              <p className="chat-plan-hint">
                {onAcceptEdited
                  ? `Accepting tells ${agentName} your version is the approved plan, and it starts on it.`
                  : `${agentName} cannot be handed an edited plan to start on.`}
                {onAddToPlan
                  ? ` Sending it back shows ${agentName} your version, and it keeps planning.`
                  : ""}
              </p>
            </>
          ) : (
            <>
              <div className="chat-plan-actions">
                {build ? (
                  <button
                    type="button"
                    className="g-button g-button-primary"
                    data-testid="plan-build"
                    disabled={busy}
                    onClick={hand}
                  >
                    {working === "hand" ? "Handing over…" : `Accept and build with ${build.label}`}
                    <Keys keys={[commandKey(), "↵"]} />
                  </button>
                ) : null}
                <button
                  type="button"
                  className={build ? "g-button" : "g-button g-button-primary"}
                  data-testid="permission-option"
                  data-test-option-id={approval.accept.option_id}
                  data-test-option-kind={approval.accept.kind}
                  disabled={busy}
                  onClick={() => onRespond(approval.accept.option_id)}
                >
                  Accept plan
                  {build ? null : <Keys keys={[commandKey(), "↵"]} />}
                </button>
                {onAddToPlan ? (
                  <button
                    type="button"
                    className="g-button"
                    data-testid="plan-add"
                    disabled={busy}
                    onClick={() => setMode("noting")}
                  >
                    Request changes
                  </button>
                ) : null}
                <button
                  type="button"
                  className="g-button g-button-ghost chat-plan-decline"
                  data-testid="permission-option"
                  data-test-option-id={approval.decline.option_id}
                  data-test-option-kind={approval.decline.kind}
                  disabled={busy}
                  onClick={() => onRespond(approval.decline.option_id)}
                >
                  Decline
                </button>
              </div>
              <details className="g-fold chat-plan-hint">
                <summary>How approval works</summary>
                <div className="g-fold-body">
                  {build
                    ? `Accept and build hands the plan to ${build.label}, this chat's Build with. Accept plan lets ${agentName} implement it.`
                    : `Accepting lets ${agentName} start implementing.`}
                  {canChange ? " Edit changes the plan's own words before you answer." : ""}
                </div>
              </details>
            </>
          )}
        </footer>
      )}
      {request?.error ? (
        <span role="alert" className="ui-error" data-testid="permission-error">
          {request.error}
        </span>
      ) : null}
      {failure ? (
        <span role="alert" className="ui-error" data-testid="plan-build-error">
          {failure}
        </span>
      ) : null}
    </section>
  );
  return expanded ? (
    <Modal
      title={title}
      className="plan-reader chat-app"
      size="lg"
      scroll="own"
      onClose={() => resize(false)}
      closeLabel="Collapse plan"
    >
      {panel}
    </Modal>
  ) : (
    panel
  );
}
