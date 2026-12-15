import { ArrowUp } from "lucide-react";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import type { CoordinatorSnapshot, FactoryMode, ProjectSummary } from "../../bindings";
import type { ProjectCoordination } from "../../lib/coordinator";
import { bytesOf, FACTORY_MODES, MODE_DETAILS, MODE_LABELS } from "../../lib/factory";
import { Select } from "../Select";

/**
 * "Give it a task" (owner, 11 December 2026: "You should give it a task"): the one box the factory
 * starts from. With no coordinator yet, Start makes one and gives it the task; after that, Send
 * gives the coordinator the next one. Enter sends and Shift+Enter starts a new line, as in a chat.
 * The mode is the project's, saved as it changes; a folder is asked only for a first start in a
 * project with several.
 */
export function TaskBox({
  project,
  snapshot,
  coordination,
  defaultMode,
  focus = false,
  onDirty,
  onStarted,
}: {
  readonly project: ProjectSummary;
  readonly snapshot: CoordinatorSnapshot | null;
  readonly coordination: ProjectCoordination;
  /** Settings' mode, for a project that has not chosen its own. */
  readonly defaultMode: FactoryMode;
  /** Opened to give a task (the palette): the box takes focus once the project is read. */
  readonly focus?: boolean;
  readonly onStarted: (id: string) => void;
  readonly onDirty: (what: "task", dirty: boolean) => void;
}) {
  const [text, setText] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const folders = project.folders.filter((folder) => !folder.worktree_of);
  const [folder, setFolder] = useState<string | null>(folders[0]?.id ?? null);
  const hint = useId();
  const first = !snapshot?.coordinator_chat_id;
  const mode = snapshot?.mode ?? defaultMode;
  // The core says how long a task may be; until its snapshot arrives nothing is sent anyway.
  const limit = snapshot?.limits.task_bytes ?? null;
  const bytes = bytesOf(text);
  const typed = text.trim() !== "";
  const over = limit !== null && bytes > limit;
  // What is typed holds the overlay open and the project in place from the change that typed it,
  // not an effect later: the switcher never reads a render behind the text.
  const edit = (value: string) => {
    setText(value);
    onDirty("task", value.trim() !== "");
  };
  useEffect(() => () => onDirty("task", false), [onDirty]);
  const focused = useRef(false);
  useEffect(() => {
    if (!focus || focused.current || !snapshot) return;
    focused.current = true;
    field.current?.focus();
  }, [focus, snapshot]);
  const noFolder = folders.length === 0;
  const blocked = coordination.busy || !snapshot || !typed || over || (first && noFolder);
  const send = async () => {
    if (blocked) return;
    const done = await coordination.give(text.trim(), {
      folderId: first && folders.length > 1 ? folder : null,
    });
    if (done) {
      edit("");
      if (first && done.coordinator_chat_id) onStarted(done.coordinator_chat_id);
      else field.current?.focus();
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    void send();
  };
  return (
    <form
      className="g-sheet factory-task"
      aria-label="Give the Software Factory a task"
      data-testid="factory-task"
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <textarea
        ref={field}
        className="g-textarea g-sheet-text factory-task-textarea"
        aria-label="Task"
        aria-describedby={hint}
        rows={2}
        value={text}
        disabled={coordination.busy || !snapshot}
        placeholder={first ? "What should the team work on?" : "Give your coordinator another task"}
        data-testid="factory-task-text"
        onChange={(event) => edit(event.currentTarget.value)}
        onKeyDown={onKeyDown}
      />
      <div className="g-sheet-foot factory-task-foot">
        <span id={hint} className="factory-task-hint" role="status">
          {over && limit !== null
            ? `A task holds at most ${limit.toLocaleString()} bytes. Put the detail in a Context file and name it.`
            : first && noFolder
              ? `${project.name} has no folder on this computer. Add one in its settings first.`
              : first
                ? "One coordinator per project. Your first task opens the chat where you’ll follow the team."
                : snapshot?.paused
                  ? "Sending a task resumes the factory."
                  : MODE_DETAILS[mode]}
        </span>
        {first && folders.length > 1 ? (
          <Select
            className="g-select factory-select"
            aria-label="Folder the coordinator works from"
            value={folder ?? ""}
            disabled={coordination.busy}
            onChange={(event) => setFolder(event.currentTarget.value)}
          >
            {folders.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.display_name}
              </option>
            ))}
          </Select>
        ) : null}
        <Select
          className="g-select factory-select"
          aria-label="Mode"
          data-testid="factory-mode"
          value={mode}
          disabled={coordination.busy || !snapshot}
          onChange={(event) =>
            void coordination.apply({
              type: "mode",
              mode: event.currentTarget.value as FactoryMode,
            })
          }
        >
          {FACTORY_MODES.map((entry) => (
            <option key={entry} value={entry}>
              {MODE_LABELS[entry]}
            </option>
          ))}
        </Select>
        <button
          type="submit"
          className="g-button g-button-primary g-button-28"
          data-testid="factory-task-send"
          disabled={blocked}
        >
          {first ? "Start chat" : "Send"}
          <ArrowUp size={14} aria-hidden="true" />
        </button>
      </div>
    </form>
  );
}
