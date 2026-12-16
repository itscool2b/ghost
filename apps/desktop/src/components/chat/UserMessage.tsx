import {
  ArrowRightLeft,
  BookOpen,
  ChevronRight,
  History,
  Pencil,
  RotateCw,
  Workflow,
} from "lucide-react";
import { useCallback, useId, useMemo, useState } from "react";
import type { ChatImageContext } from "../../bindings";
import { messageWithCards } from "../../lib/annotation";
import { parseHandoff } from "../../lib/chat/handoff";
import { type MemoryContext, memoryParts } from "../../lib/chat/memoryContext";
import { type ProjectEvent, sentPrompt } from "../../lib/chat/projectEvent";
import { steeringState, type UserItem } from "../../lib/chat/transcript";
import { Answer } from "../Markdown";
import { MessageImages, useMessageMedia } from "./ChatImages";
import { CopyAction } from "./CopyAction";
import { useDisclosure } from "./DisclosureMemory";
import { HandoffView, handoffSummary } from "./HandoffView";
import "./project-event.css";

export function UserMessage({
  item,
  onEdit,
  onRewind,
  settled = false,
  images,
}: {
  readonly item: UserItem;
  readonly onEdit?: () => void;
  /** Opens Changes against the files as they were before this message (ChangesPanel.tsx). */
  readonly onRewind?: () => void;
  readonly settled?: boolean;
  readonly images?: ChatImageContext;
}) {
  const delivery = steeringState(item, settled);
  const sent = sentPrompt(item.text, item.origin);
  const event = sent.kind === "event" ? sent.event : null;
  const media = useMessageMedia(sent.kind === "continuation" || event ? undefined : images);
  const prose = messageWithCards(item.text, media?.annotations);
  const [expanded, setExpanded] = useDisclosure(item.key, "prompt", false);
  const [long, setLong] = useState(() => item.text.split("\n").length > 12);
  const measure = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    const update = () => setLong(node.scrollHeight > 252);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const receipt = delivery ? (
    <div className="chat-steering-status" role="status" data-steering-state={delivery}>
      <span>
        {
          {
            pending: "Sending to current turn…",
            accepted: "Delivered to current turn",
            rejected: "Not delivered",
            unconfirmed: "Delivery unconfirmed",
          }[delivery]
        }
      </span>
      {item.steering?.detail ? <span>{item.steering.detail}</span> : null}
    </div>
  ) : null;
  if (sent.kind === "continuation")
    return (
      <div className="chat-user-wrap" data-testid="item" data-test-kind="continuation">
        <SentEvent
          itemKey={item.key}
          event={{ title: "Carry on after the usage limit", body: item.text }}
          icon="continue"
          testId="prompt-continuation"
        />
      </div>
    );
  if (event)
    return (
      <div className="chat-user-wrap" data-testid="item" data-test-kind="project-event">
        <SentEvent itemKey={item.key} event={event} />
        {receipt}
        {item.memory && !item.memoryRepeat ? (
          <AttachedMemory itemKey={item.key} memory={item.memory} />
        ) : null}
      </div>
    );
  return (
    <div className="chat-user-wrap" data-testid="item" data-test-kind="user">
      {item.handoff ? <SentHandoff itemKey={item.key} handoff={item.handoff} /> : null}
      {/* The block and its actions keep to the words' width when memory opens wider below. */}
      {item.text || !item.memory ? (
        <div className="chat-user-row">
          {prose.trim() || !media?.annotations.length ? (
            <div className="chat-user" data-folded={long && !expanded}>
              <div className="chat-user-text" data-testid="prompt-text">
                <div ref={measure}>{prose}</div>
              </div>
              {long ? (
                <button
                  className="chat-user-expand"
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setExpanded(!expanded)}
                >
                  {expanded ? "Show less" : "Show all"}
                </button>
              ) : null}
            </div>
          ) : null}
          {media?.annotations.length ? <MessageImages media={media} /> : null}
          <div className="chat-user-actions">
            {onEdit && !item.steering ? (
              <button
                type="button"
                className="chat-action"
                aria-label="Edit prompt"
                title="Edit and resend"
                onClick={onEdit}
              >
                <Pencil size={16} />
              </button>
            ) : null}
            {onRewind && !item.steering ? (
              <button
                type="button"
                className="chat-action"
                aria-label="Rewind to before this message"
                title="Rewind files to before this message"
                onClick={onRewind}
              >
                <History size={16} />
              </button>
            ) : null}
            <CopyAction
              text={media?.annotations.length && !prose ? item.text.trimStart() : item.text}
              label="Copy prompt"
            />
          </div>
        </div>
      ) : null}
      {media && !media.annotations.length ? <MessageImages media={media} /> : null}
      {item.memory && !item.memoryRepeat ? (
        <AttachedMemory itemKey={item.key} memory={item.memory} />
      ) : null}
      {receipt}
    </div>
  );
}

/**
 * The handoff a new agent received with this message: one quiet line saying what it held, which
 * opens it laid out, with the exact text one row further. The person did not type it, so it is
 * no bubble.
 */
function SentHandoff({ itemKey, handoff }: { readonly itemKey: string; readonly handoff: string }) {
  const [open, setOpen] = useDisclosure(itemKey, "handoff", false);
  const body = useId();
  const parsed = useMemo(() => parseHandoff(handoff), [handoff]);
  const summary = parsed ? handoffSummary(parsed) : "";
  return (
    <div className="chat-sent-handoff" data-testid="sent-handoff">
      <button
        type="button"
        className="chat-project-event-toggle"
        aria-expanded={open}
        aria-controls={body}
        title="Context Ghost sent to the new agent with this message"
        onClick={() => setOpen(!open)}
      >
        <ArrowRightLeft size={14} aria-hidden="true" />
        <span>Handoff sent with this message</span>
        {summary ? <span className="chat-sent-handoff-summary">{summary}</span> : null}
        <ChevronRight className="chat-disclosure" size={12} aria-hidden="true" />
      </button>
      {open ? (
        <div className="chat-sent-handoff-body" id={body}>
          <HandoffView text={handoff} />
        </div>
      ) : null}
    </div>
  );
}

/**
 * A prompt Ghost sent, as one quiet line that opens what the agent was sent: a Software Factory
 * event (a worker's report, an assignment, a routine), or the continuation Ghost sent after a
 * usage limit stopped a turn. The person did not write it, so it is no bubble and offers no edit
 * or rewind.
 */
function SentEvent({
  itemKey,
  event,
  icon = "factory",
  testId = "project-event",
}: {
  readonly itemKey: string;
  readonly event: ProjectEvent;
  readonly icon?: "factory" | "continue";
  readonly testId?: string;
}) {
  const [open, setOpen] = useDisclosure(itemKey, "project-event", false);
  const body = useId();
  return (
    <div className="chat-project-event" data-testid={testId}>
      <button
        type="button"
        className="chat-project-event-toggle"
        aria-expanded={event.body ? open : undefined}
        aria-controls={event.body ? body : undefined}
        title={
          icon === "continue"
            ? "Sent to the agent by Ghost, so the turn the limit stopped carries on"
            : "Sent to the agent by Ghost for this project's Software Factory"
        }
        onClick={() => setOpen(!open)}
      >
        {icon === "continue" ? (
          <RotateCw size={14} aria-hidden="true" />
        ) : (
          <Workflow size={14} aria-hidden="true" />
        )}
        <span>{event.title}</span>
        {event.body ? (
          <ChevronRight className="chat-disclosure" size={12} aria-hidden="true" />
        ) : null}
      </button>
      {open && event.body ? (
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a long event scrolls by keyboard.
        <pre className="chat-project-event-body" id={body} tabIndex={0}>
          {event.body}
        </pre>
      ) : null}
    </div>
  );
}

/** Who saved a note last, as the note list names them. */
const SAVED_BY: Readonly<Record<string, string>> = { agent: "an agent", bot: "a linked bot" };

/**
 * The project memory Ghost gave the agent with a message: one quiet line under it that says what
 * that was ("7 notes"), shown the first time in a chat and again only when the memory changed.
 * Opened, it reads as the project's memory does on its own page: the brief as text, the notes as
 * named rows. It used to open on the block exactly as the agent received it, list syntax and all
 * (owner, 1 December 2026: "instead of showing all project memory dump to the user").
 */
function AttachedMemory({
  itemKey,
  memory,
}: {
  readonly itemKey: string;
  readonly memory: MemoryContext;
}) {
  const [open, setOpen] = useDisclosure(itemKey, "memory", false);
  const body = useId();
  const parts = useMemo(() => memoryParts(memory.markdown), [memory.markdown]);
  const count = parts.noteCount
    ? `${parts.noteCount} ${parts.noteCount === 1 ? "note" : "notes"}`
    : parts.changed || parts.brief
      ? null
      : "empty";
  return (
    <div className="chat-user-memory" data-testid="prompt-memory">
      <button
        type="button"
        className="chat-user-memory-toggle"
        aria-expanded={open}
        aria-controls={body}
        title="What Ghost gave the agent with this message as background"
        onClick={() => setOpen(!open)}
      >
        <BookOpen size={14} aria-hidden="true" />
        <span>{parts.changed ? "Project memory changed" : "Project memory"}</span>
        {count ? <span className="chat-user-memory-count">{count}</span> : null}
        <ChevronRight className="chat-disclosure" size={12} aria-hidden="true" />
      </button>
      {open ? (
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a long memory scrolls by keyboard.
        <div className="chat-user-memory-body" id={body} tabIndex={0}>
          <p className="chat-user-memory-note">
            {parts.changed
              ? "Ghost told the agent which notes changed since your last message."
              : "Ghost gave the agent this as background with your message."}
            {memory.editedBy ? ` ${memory.editedBy}` : ""}
          </p>
          {parts.changed ? (
            <ul className="chat-user-memory-changed">
              {parts.changed.map((change) => (
                <li key={change}>{change}</li>
              ))}
            </ul>
          ) : null}
          {parts.brief ? (
            <div className="chat-user-memory-brief" data-testid="prompt-memory-brief">
              <Answer text={parts.brief} />
            </div>
          ) : parts.changed ? null : (
            <p className="chat-user-memory-changed">The brief is empty.</p>
          )}
          {parts.notes.length > 0 ? (
            <div className="chat-user-memory-notes">
              <p className="chat-user-memory-note">
                {parts.included.length > 0
                  ? "Notes, sent whole to an agent that cannot read them itself:"
                  : "Notes the agent reads when one fits the task:"}
              </p>
              <ul>
                {parts.notes.map((note) => (
                  <li key={note.name}>
                    <span className="chat-user-memory-name">{note.name}</span>
                    <span className="chat-user-memory-about">{note.about}</span>
                    <span className="chat-user-memory-age">
                      {note.age} · saved by {SAVED_BY[note.savedBy] ?? "you"}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
