import { Meter } from "@ghost/ui/graphite";
import { FileText, Plus } from "lucide-react";
import { useEffect, useId, useState } from "react";
import type { ContextFile, CoordinatorSnapshot } from "../../bindings";
import { type CoordinatorApi, type ProjectCoordination, sourceName } from "../../lib/coordinator";
import { errorMessage } from "../../lib/errors";
import { bytesOf } from "../../lib/factory";
import { ago } from "../../lib/plugins/format";
import { Select } from "../Select";
import { Empty, Section } from "../settings/SettingsRow";

/**
 * What every agent in the project is shown before it works: the person's brief, then the Context
 * files agents add to as they learn (how to build and test, how the code is laid out, how the
 * person likes things done). Each write keeps the text it replaced. An edit that is not saved
 * holds the overlay open (`onDirty`).
 */
export function Context({
  api,
  snapshot,
  coordination,
  onDirty,
}: {
  readonly api: CoordinatorApi;
  readonly snapshot: CoordinatorSnapshot;
  readonly coordination: ProjectCoordination;
  /** Says what closing would lose: the brief or a file edited and not saved. */
  readonly onDirty: (what: "brief" | "file", dirty: boolean) => void;
}) {
  return (
    <>
      <Brief snapshot={snapshot} coordination={coordination} onDirty={onDirty} />
      <Files api={api} snapshot={snapshot} coordination={coordination} onDirty={onDirty} />
    </>
  );
}

function Brief({
  snapshot,
  coordination,
  onDirty,
}: {
  readonly snapshot: CoordinatorSnapshot;
  readonly coordination: ProjectCoordination;
  readonly onDirty: (what: "brief", dirty: boolean) => void;
}) {
  const [text, setText] = useState(snapshot.brief);
  // The brief as it was when this edit began: an agent's or another window's change shows when no
  // edit is open, and an open edit is never replaced under the person.
  const [base, setBase] = useState(snapshot.brief);
  const dirty = text !== base;
  useEffect(() => {
    if (!dirty) {
      setText(snapshot.brief);
      setBase(snapshot.brief);
    }
  }, [snapshot.brief, dirty]);
  useEffect(() => {
    onDirty("brief", dirty);
    return () => onDirty("brief", false);
  }, [dirty, onDirty]);
  const size = useId();
  const limit = snapshot.limits.brief_bytes;
  const bytes = bytesOf(text);
  return (
    <Section
      title="Brief"
      note="What the project is for, in your words: the goal, what done looks like, and what agents must not change. Every agent here reads it first."
    >
      <div className="g-sheet factory-sheet" data-testid="factory-brief">
        <div className="g-sheet-head">
          <strong>Project brief</strong>
          <span id={size} className="g-sheet-size" data-over={bytes > limit ? "" : undefined}>
            {bytes.toLocaleString()} of {limit.toLocaleString()} bytes
            <Meter share={bytes / limit} tone={bytes > limit ? "red" : undefined} />
          </span>
        </div>
        <textarea
          className="g-textarea g-sheet-text factory-brief-text"
          aria-label="Project brief"
          aria-describedby={size}
          rows={4}
          value={text}
          disabled={coordination.busy}
          placeholder="Optional. A task is enough to start; a brief says what holds across every task."
          data-testid="factory-brief-text"
          onChange={(event) => setText(event.currentTarget.value)}
        />
        <div className="g-sheet-foot">
          <span className="factory-sheet-status" role="status">
            {dirty ? "Not saved yet." : snapshot.brief.trim() ? "Saved." : "No brief yet."}
          </span>
          <button
            type="button"
            className="g-button g-button-ghost g-button-28"
            disabled={coordination.busy || !dirty}
            onClick={() => setText(base)}
          >
            Discard
          </button>
          <button
            type="button"
            className="g-button g-button-outline g-button-28"
            data-testid="factory-brief-save"
            disabled={coordination.busy || !dirty || bytes > limit}
            onClick={async () => {
              if (await coordination.apply({ type: "brief", text: text.trim() })) {
                setBase(text.trim());
                setText(text.trim());
              }
            }}
          >
            Save brief
          </button>
        </div>
      </div>
    </Section>
  );
}

function Files({
  api,
  snapshot,
  coordination,
  onDirty,
}: {
  readonly api: CoordinatorApi;
  readonly snapshot: CoordinatorSnapshot;
  readonly coordination: ProjectCoordination;
  readonly onDirty: (what: "file", dirty: boolean) => void;
}) {
  const [path, setPath] = useState<string | null>(snapshot.files[0]?.path ?? null);
  const [file, setFile] = useState<ContextFile | null>(null);
  const [text, setText] = useState("");
  const [naming, setNaming] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  // Counts the times the person asked for the file as it reads now, over their own edit.
  const [reload, setReload] = useState(0);
  const size = useId();
  const listed = snapshot.files.find((entry) => entry.path === path);
  const revision = listed?.revision ?? null;
  const dirty = file !== null && viewing === null && text !== file.content;
  useEffect(() => {
    onDirty("file", dirty);
    return () => onDirty("file", false);
  }, [dirty, onDirty]);
  // The file is read again when its revision changes (an agent wrote it), unless an edit is open.
  // biome-ignore lint/correctness/useExhaustiveDependencies: an open edit is never replaced under the person.
  useEffect(() => {
    if (path === null || revision === null) {
      setFile(null);
      setText("");
      return;
    }
    if (dirty) return;
    let live = true;
    api.file(snapshot.project_id, path, viewing).then(
      (read) => {
        if (!live) return;
        setFile(read);
        setText(read.content);
        setFailure(null);
      },
      (error) => {
        if (live) setFailure(errorMessage(error));
      },
    );
    return () => {
      live = false;
    };
  }, [api, snapshot.project_id, path, revision, viewing, reload]);
  const limit = snapshot.limits.file_bytes;
  const bytes = bytesOf(text);
  const stale =
    file !== null && viewing === null && revision !== null && file.revision !== revision;
  const create = async () => {
    const name = (naming ?? "").trim();
    if (!name) return;
    const full = name.endsWith(".md") ? name : `${name}.md`;
    if (
      await coordination.apply({
        type: "file_save",
        path: full,
        content: `# ${full.replace(/\.md$/u, "").split("/").pop()}\n`,
        expected_revision: null,
      })
    ) {
      setNaming(null);
      setViewing(null);
      setPath(full);
    }
  };
  return (
    <Section
      title="Context files"
      note="Notes every agent here reads and adds to as it learns. Each write keeps the text it replaced."
      action={
        naming === null ? (
          <button
            type="button"
            className="g-button g-button-outline g-button-28"
            data-testid="project-file-new"
            disabled={dirty}
            onClick={() => setNaming("")}
          >
            <Plus size={14} aria-hidden="true" /> New file
          </button>
        ) : undefined
      }
    >
      {naming !== null ? (
        <form
          className="factory-new-file"
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          <input
            className="g-input"
            aria-label="New file's name"
            placeholder="notes.md"
            value={naming}
            // biome-ignore lint/a11y/noAutofocus: the field opened to be typed in.
            autoFocus
            onChange={(event) => setNaming(event.currentTarget.value)}
            onKeyDown={(event) => {
              // Escape here gives up the name, and leaves the overlay open.
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                setNaming(null);
              }
            }}
          />
          <button
            type="submit"
            className="g-button g-button-outline g-button-28"
            disabled={!naming.trim() || coordination.busy}
          >
            Add
          </button>
          <button
            type="button"
            className="g-button g-button-ghost g-button-28"
            onClick={() => setNaming(null)}
          >
            Cancel
          </button>
        </form>
      ) : null}
      {snapshot.files.length === 0 ? (
        <Empty title="No Context files yet">
          Agents add them as they learn, or add one yourself.
        </Empty>
      ) : (
        <div className="factory-context-grid">
          <div className="factory-files">
            <ul className="factory-file-list" aria-label="Context files">
              {snapshot.files.map((entry) => (
                <li key={entry.path}>
                  <button
                    type="button"
                    className="factory-file"
                    aria-current={entry.path === path}
                    data-testid="project-file"
                    disabled={dirty && entry.path !== path}
                    title={
                      dirty && entry.path !== path ? "Save or discard your edit first" : entry.path
                    }
                    onClick={() => {
                      setViewing(null);
                      setPath(entry.path);
                    }}
                  >
                    <FileText size={14} aria-hidden="true" />
                    <span className="factory-file-text">
                      <span className="factory-file-name">{entry.path}</span>
                      <small>
                        {sourceName(entry.source)} · {ago(entry.updated_at)}
                      </small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          {file && path ? (
            <div className="g-sheet factory-sheet" data-testid="project-file-sheet">
              <div className="g-sheet-head">
                <strong>{file.path}</strong>
                <span id={size} className="g-sheet-size" data-over={bytes > limit ? "" : undefined}>
                  {bytes.toLocaleString()} of {limit.toLocaleString()} bytes
                  <Meter share={bytes / limit} tone={bytes > limit ? "red" : undefined} />
                </span>
              </div>
              <textarea
                className="g-textarea g-sheet-text factory-file-area"
                aria-label={file.path}
                aria-describedby={size}
                spellCheck={false}
                rows={18}
                value={text}
                readOnly={viewing !== null}
                disabled={coordination.busy}
                onChange={(event) => setText(event.currentTarget.value)}
              />
              <div className="g-sheet-foot">
                <span className="factory-sheet-status" role="status">
                  {failure ??
                    (viewing !== null
                      ? `An earlier version, by ${sourceName(file.source).toLowerCase()}.`
                      : stale
                        ? "This file changed while you were editing. Saving is refused until you take the newer text."
                        : dirty
                          ? "Not saved yet."
                          : `Last written by ${sourceName(file.source).toLowerCase()} ${ago(file.updated_at)}.`)}
                </span>
                {file.history.length > 1 || viewing !== null ? (
                  <Select
                    className="g-select factory-select"
                    aria-label="Version"
                    value={viewing ?? ""}
                    disabled={dirty || coordination.busy}
                    onChange={(event) => setViewing(event.currentTarget.value || null)}
                  >
                    <option value="">Current version</option>
                    {file.history
                      .filter((entry) => entry.revision !== revision && entry.bytes > 0)
                      .map((entry) => (
                        <option key={entry.revision} value={entry.revision}>
                          {sourceName(entry.source)}, {ago(entry.created_at)}
                        </option>
                      ))}
                  </Select>
                ) : null}
                {viewing !== null ? (
                  <button
                    type="button"
                    className="g-button g-button-outline g-button-28"
                    disabled={coordination.busy}
                    onClick={async () => {
                      if (
                        await coordination.apply({ type: "file_restore", path, revision: viewing })
                      )
                        setViewing(null);
                    }}
                  >
                    Restore this version
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="g-button g-button-ghost g-button-28 factory-danger"
                      disabled={coordination.busy || dirty}
                      data-tip="Delete this file. Its last versions are kept."
                      onClick={async () => {
                        if (
                          await coordination.apply({
                            type: "file_delete",
                            path,
                            expected_revision: file.revision,
                          })
                        ) {
                          setFile(null);
                          setPath(
                            snapshot.files.find((entry) => entry.path !== path)?.path ?? null,
                          );
                        }
                      }}
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      className="g-button g-button-ghost g-button-28"
                      disabled={coordination.busy || (!dirty && !stale)}
                      onClick={() => {
                        // Drops the edit, then reads the file as it is now.
                        setText(file.content);
                        setReload((count) => count + 1);
                      }}
                    >
                      {stale ? "Take the newer text" : "Discard"}
                    </button>
                    <button
                      type="button"
                      className="g-button g-button-outline g-button-28"
                      data-testid="project-file-save"
                      disabled={coordination.busy || !dirty || bytes > limit}
                      onClick={async () => {
                        if (
                          await coordination.apply({
                            type: "file_save",
                            path,
                            content: text,
                            expected_revision: file.revision,
                          })
                        )
                          setFile({ ...file, content: text });
                      }}
                    >
                      Save
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </Section>
  );
}
