import { Bot, Link as LinkIcon, Plus, Trash2 } from "lucide-react";
import { type DragEvent, useState } from "react";
import type { CoordinatorSnapshot, CoordinatorTask, CoordinatorTaskStatus } from "../../bindings";
import {
  type ProjectCoordination,
  sourceName,
  TASK_COLUMNS,
  taskName,
} from "../../lib/coordinator";
import { linkHost } from "../../lib/factory";
import { ago } from "../../lib/plugins/format";
import { Modal } from "../chat/Modal";
import { Select } from "../Select";
import "../dashboard/dashboard.css";

/**
 * The project's tasks in four lanes (the Dashboard's): what waits, what a worker is on, what is in
 * review and what is done. A task is dragged between lanes or opened to change it; the coordinator
 * and its workers move them too, and each move shows as it lands.
 */
export function Board({
  snapshot,
  coordination,
}: {
  readonly snapshot: CoordinatorSnapshot;
  readonly coordination: ProjectCoordination;
}) {
  const [editing, setEditing] = useState<CoordinatorTask | "new" | null>(null);
  const [dragged, setDragged] = useState<number | null>(null);
  const [over, setOver] = useState<CoordinatorTaskStatus | null>(null);
  const drop = (event: DragEvent, status: CoordinatorTaskStatus, before: number | null) => {
    event.preventDefault();
    event.stopPropagation();
    setOver(null);
    if (dragged === null || dragged === before) return;
    void coordination.apply({ type: "task_move", number: dragged, status, before });
    setDragged(null);
  };
  return (
    <>
      <div className="factory-board" data-testid="project-board">
        {TASK_COLUMNS.map((column) => {
          const tasks = snapshot.tasks.filter((task) => task.status === column.status);
          return (
            <section
              key={column.status}
              className="dashboard-lane factory-lane"
              data-over={over === column.status ? "" : undefined}
              aria-labelledby={`factory-lane-${column.status}`}
              data-testid="project-lane"
              data-test-status={column.status}
              onDragOver={(event) => {
                if (dragged === null) return;
                event.preventDefault();
                setOver(column.status);
              }}
              onDragLeave={() => setOver((current) => (current === column.status ? null : current))}
              onDrop={(event) => drop(event, column.status, null)}
            >
              <div className="dashboard-lane-head">
                <h2 id={`factory-lane-${column.status}`} className="dashboard-lane-title">
                  {column.name} <span className="dashboard-lane-count">{tasks.length}</span>
                </h2>
                {column.status === "todo" ? (
                  <button
                    type="button"
                    className="g-button g-button-ghost g-button-icon g-button-24"
                    aria-label="Add a task"
                    data-tip="Add a task"
                    data-testid="project-task-add"
                    onClick={() => setEditing("new")}
                  >
                    <Plus size={14} />
                  </button>
                ) : null}
              </div>
              {tasks.length === 0 ? (
                <p className="g-empty dashboard-lane-empty">
                  {column.status === "todo" ? "Nothing waiting." : "Nothing here."}
                </p>
              ) : null}
              <ul className="dashboard-cards">
                {tasks.map((task) => (
                  <li
                    key={task.number}
                    className="dashboard-card factory-card"
                    data-testid="project-task"
                    data-test-task={task.number}
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData("text/plain", taskName(task));
                      setDragged(task.number);
                    }}
                    onDragEnd={() => {
                      setDragged(null);
                      setOver(null);
                    }}
                    onDragOver={(event) => {
                      if (dragged !== null) event.preventDefault();
                    }}
                    onDrop={(event) => drop(event, column.status, task.number)}
                  >
                    <button
                      type="button"
                      className="factory-card-open"
                      onClick={() => setEditing(task)}
                    >
                      <span className="factory-number">{taskName(task)}</span>
                      <span className="factory-card-title">{task.title}</span>
                    </button>
                    {task.worker || task.tags.length > 0 || task.link ? (
                      <p className="factory-card-meta">
                        {task.worker ? (
                          <span className="factory-card-worker">
                            <Bot size={12} aria-hidden="true" /> {task.worker}
                          </span>
                        ) : null}
                        {task.tags.map((tag) => (
                          <span key={tag} className="factory-tag">
                            {tag}
                          </span>
                        ))}
                        {task.link ? (
                          <a
                            className="factory-card-link"
                            href={task.link}
                            target="_blank"
                            rel="noreferrer noopener"
                            title={task.link}
                          >
                            <LinkIcon size={12} aria-hidden="true" /> {linkHost(task.link)}
                          </a>
                        ) : null}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      {editing ? (
        <TaskDialog
          task={editing === "new" ? null : editing}
          coordination={coordination}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </>
  );
}

function TaskDialog({
  task,
  coordination,
  onClose,
}: {
  readonly task: CoordinatorTask | null;
  readonly coordination: ProjectCoordination;
  readonly onClose: () => void;
}) {
  const [title, setTitle] = useState(task?.title ?? "");
  const [body, setBody] = useState(task?.body ?? "");
  const [status, setStatus] = useState<CoordinatorTaskStatus>(task?.status ?? "todo");
  const [tags, setTags] = useState(task?.tags.join(", ") ?? "");
  const [link, setLink] = useState(task?.link ?? "");
  const [failure, setFailure] = useState<string | null>(null);
  const save = async () => {
    setFailure(null);
    const done = await coordination.apply({
      type: "task_save",
      number: task?.number ?? null,
      title: title.trim(),
      body,
      status,
      tags: tags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
      link: link.trim(),
    });
    if (done) onClose();
    else setFailure("The task was not saved.");
  };
  return (
    <Modal title={task ? taskName(task) : "New task"} size="md" onClose={onClose}>
      <form
        className="factory-form"
        data-testid="project-task-form"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <label className="ui-field">
          <span>Title</span>
          <input
            className="g-input"
            aria-label="Title"
            value={title}
            maxLength={200}
            // biome-ignore lint/a11y/noAutofocus: a dialog opened to name a task starts in its name.
            autoFocus={!task}
            onChange={(event) => setTitle(event.currentTarget.value)}
          />
        </label>
        <label className="ui-field">
          <span>Notes</span>
          <textarea
            className="g-textarea"
            aria-label="Notes"
            rows={6}
            value={body}
            placeholder="What done means, and anything the task needs."
            onChange={(event) => setBody(event.currentTarget.value)}
          />
        </label>
        <div className="factory-form-fields">
          <label className="ui-field">
            <span>Column</span>
            <Select
              className="g-select"
              aria-label="Column"
              value={status}
              onChange={(event) => setStatus(event.currentTarget.value as CoordinatorTaskStatus)}
            >
              {TASK_COLUMNS.map((column) => (
                <option key={column.status} value={column.status}>
                  {column.name}
                </option>
              ))}
            </Select>
          </label>
          <label className="ui-field">
            <span>Tags</span>
            <input
              className="g-input"
              aria-label="Tags"
              value={tags}
              placeholder="api, urgent"
              onChange={(event) => setTags(event.currentTarget.value)}
            />
          </label>
        </div>
        <label className="ui-field">
          <span>Link</span>
          <input
            className="g-input"
            aria-label="Link"
            value={link}
            placeholder="https://… the pull request, or anything that shows the work"
            onChange={(event) => setLink(event.currentTarget.value)}
          />
        </label>
        {task ? (
          <p className="factory-note">
            {task.worker ? `Assigned to ${task.worker}. ` : ""}Last changed by{" "}
            {sourceName(task.source).toLowerCase()} {ago(task.updated_at)}.
          </p>
        ) : null}
        {failure ? (
          <p role="alert" className="ui-error">
            {coordination.error ?? failure}
          </p>
        ) : null}
        <div className="g-dialog-actions factory-form-actions">
          {task ? (
            <button
              type="button"
              className="g-button g-button-ghost factory-danger"
              disabled={coordination.busy}
              onClick={async () => {
                if (await coordination.apply({ type: "task_delete", number: task.number }))
                  onClose();
              }}
            >
              <Trash2 size={14} aria-hidden="true" /> Delete
            </button>
          ) : null}
          <span className="factory-space" />
          <button type="button" className="g-button g-button-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="g-button g-button-primary"
            data-testid="project-task-save"
            disabled={coordination.busy || !title.trim()}
          >
            {task ? "Save" : "Add task"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
