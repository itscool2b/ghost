import { KeyRound, Plus, Variable } from "lucide-react";
import { useCallback, useEffect, useId, useState } from "react";
import type { ProjectEnvEntry, ProjectEnvironment } from "../../bindings";
import { errorMessage } from "../../lib/errors";
import { ago } from "../../lib/plugins/format";
import {
  envRoom,
  looksSecret,
  nameProblem,
  type ProjectEnvApi,
  parseDotenv,
} from "../../lib/projectEnv";
import { KeysDrawing } from "../art/Drawings";
import { RowMenu } from "../RowMenu";
import { Card, Empty, Fold, Notice, Section } from "../settings/SettingsRow";
import { savedWords, VariableForm } from "./VariableForm";

/** What the tab's form is doing: nothing, adding a variable, or replacing one's value. */
type Editing =
  | null
  | { readonly kind: "add" }
  | { readonly kind: "replace"; readonly entry: ProjectEnvEntry };

/**
 * A project's variables and secrets (docs/project-environment.md; owner, 11 December 2026:
 * "very accessible on the UI... intuitive"). Agents in the project get them in their shells:
 * Claude Code and the agent terminal at once, every other agent before its next message. A
 * secret's value goes in and is never shown again; a chat hides it wherever an agent prints it.
 * One section of rows, each with its menu (Replace value, Delete); Add variable is the view's one
 * filled button and opens the form in place, and pasting a .env folds under the list.
 */
export function VariablesTab({
  projectId,
  projectName,
  api,
  onCount,
  onDirty,
}: {
  readonly projectId: string;
  readonly projectName: string;
  readonly api: ProjectEnvApi;
  /** How many variables the project has, for the tab's count. */
  readonly onCount?: (count: number) => void;
  /** What closing the page would lose, in a sentence, or null when nothing would be lost. */
  readonly onDirty?: (words: string | null) => void;
}) {
  const [environment, setEnvironment] = useState<ProjectEnvironment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Editing>(null);
  const [pasted, setPasted] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);
  const [formDirty, setFormDirty] = useState(false);
  const pasteId = useId();

  // A new form starts empty, whatever the last one held.
  useEffect(() => {
    void editing;
    setFormDirty(false);
  }, [editing]);
  useEffect(() => {
    const typed = editing !== null && formDirty;
    onDirty?.(
      typed
        ? editing.kind === "replace"
          ? `The new value for ${editing.entry.name} is not saved.`
          : "The variable you were adding is not saved."
        : pasted.trim()
          ? "The .env lines you pasted are not added."
          : null,
    );
  }, [onDirty, editing, formDirty, pasted]);

  const show = useCallback(
    (next: ProjectEnvironment) => {
      setEnvironment(next);
      onCount?.(next.entries.length);
    },
    [onCount],
  );
  const load = useCallback(async () => {
    setError(null);
    try {
      show(await api.read(projectId));
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }, [api, projectId, show]);
  useEffect(() => {
    void load();
  }, [load]);

  /** Runs one change, with its notice once it is done. */
  const change = async (
    work: () => Promise<ProjectEnvironment>,
    done: string,
  ): Promise<boolean> => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      show(await work());
      setNotice(done);
      return true;
    } catch (failure) {
      setError(errorMessage(failure));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const importPasted = async () => {
    const parsed = parseDotenv(pasted);
    if (parsed.entries.length === 0) {
      setError("No NAME=value lines were found in what you pasted.");
      return;
    }
    const problems = parsed.entries
      .map((entry) => (nameProblem(entry.name) ? entry.name : null))
      .filter((entry): entry is string => entry !== null);
    if (problems.length > 0) {
      setError(`These names cannot be used: ${problems.join(", ")}.`);
      return;
    }
    const count = parsed.entries.length;
    const skipped = parsed.skipped.length;
    const added = await change(
      () =>
        api.set(
          projectId,
          parsed.entries.map((entry) => ({
            name: entry.name,
            value: entry.value,
            secret: looksSecret(entry.name),
          })),
        ),
      `Added ${count} ${count === 1 ? "variable" : "variables"}${
        skipped > 0
          ? `. ${skipped === 1 ? "Line" : "Lines"} ${parsed.skipped.join(", ")} held no variable`
          : ""
      }. Names with KEY, TOKEN, SECRET or PASSWORD in them are kept as secrets.`,
    );
    if (added) setPasted("");
  };

  if (environment === null)
    return error !== null ? (
      <Notice tone="danger" role="alert" testId="project-env-error">
        <p>Couldn't read this project's variables. {error}</p>
        <button
          type="button"
          className="g-button g-button-outline g-button-28"
          onClick={() => void load()}
        >
          Try again
        </button>
      </Notice>
    ) : (
      <p className="project-panel-quiet" role="status" aria-busy="true">
        Reading the variables
      </p>
    );

  const now = Date.now();
  const entries = environment.entries;
  const full = entries.length >= environment.max_entries;
  const room = envRoom(entries.length, environment.max_entries);
  const unavailable = environment.unavailable;
  const pastedCount = parseDotenv(pasted).entries.length;
  const addButton =
    unavailable || editing !== null ? null : (
      <button
        type="button"
        className="g-button g-button-primary g-button-28"
        data-testid="project-env-add"
        disabled={busy || full}
        data-tip={full ? (room ?? undefined) : undefined}
        onClick={() => {
          setNotice(null);
          setEditing({ kind: "add" });
        }}
      >
        <Plus size={14} aria-hidden="true" /> Add variable
      </button>
    );
  return (
    <div className="project-env" data-testid="project-env">
      <Section
        title="Variables and secrets"
        note="Agents in this project get these in their shells. Claude Code and Ghost's agent terminal get a change at once; other agents before their next message."
        action={entries.length > 0 ? addButton : null}
      >
        {unavailable ? (
          <Notice tone="danger" role="alert">
            <p>{unavailable}</p>
          </Notice>
        ) : null}
        {error !== null ? (
          <Notice tone="danger" role="alert" testId="project-env-error">
            <p>{error}</p>
          </Notice>
        ) : null}
        {/* The last change, said once; empty until there is one, so a reader hears it arrive. */}
        <p className="project-panel-quiet project-env-message" role="status">
          {notice}
        </p>
        {editing !== null ? (
          <VariableForm
            key={editing.kind === "replace" ? `replace:${editing.entry.name}` : "add"}
            replacing={editing.kind === "replace" ? editing.entry : null}
            busy={busy}
            full={full}
            existing={entries.map((entry) => entry.name)}
            onCancel={() => setEditing(null)}
            onDirty={setFormDirty}
            onSave={async (draft) => {
              const replaced =
                editing.kind === "replace" || entries.some((entry) => entry.name === draft.name);
              const saved = await change(
                () => api.set(projectId, [draft]),
                savedWords(draft, projectName, replaced),
              );
              if (saved) setEditing(null);
              return saved;
            }}
          />
        ) : null}
        {entries.length === 0 ? (
          editing === null ? (
            <Empty
              title="No variables yet"
              testId="project-env-empty"
              art={<KeysDrawing />}
              action={addButton}
            >
              Add the keys and settings this project's code reads, such as DATABASE_URL or
              STRIPE_SECRET_KEY.
            </Empty>
          ) : null
        ) : (
          <Card testId="project-env-list">
            {entries.map((entry) => (
              <div
                key={entry.name}
                className="g-card-row project-env-row"
                data-testid="project-env-row"
              >
                <div className="g-card-text">
                  <span className="g-tile-mark" aria-hidden="true">
                    {entry.secret ? <KeyRound size={14} /> : <Variable size={14} />}
                  </span>
                  <div>
                    <strong className="g-card-name project-variable-mono">{entry.name}</strong>
                    <p className="g-card-line project-env-value">
                      {entry.unreadable ? (
                        <span className="project-env-unreadable">
                          Unreadable on this computer. Delete it and add it again.
                        </span>
                      ) : entry.secret ? (
                        <>
                          <span className="project-env-dots" aria-hidden="true">
                            ••••••••
                          </span>
                          <span className="sr-only">Secret, hidden.</span>
                        </>
                      ) : (
                        <span className="project-variable-mono project-env-plain">
                          {entry.value === "" ? "Empty" : entry.value}
                        </span>
                      )}
                      <span className="project-env-when"> · {ago(entry.updated_at, now)}</span>
                    </p>
                  </div>
                </div>
                {deleting === entry.name ? (
                  <span className="g-card-aside project-env-confirm">
                    <span>Delete {entry.name}?</span>
                    <button
                      type="button"
                      className="g-button g-button-ghost g-button-28"
                      onClick={() => setDeleting(null)}
                    >
                      Keep
                    </button>
                    <button
                      type="button"
                      className="g-button g-button-danger g-button-28"
                      data-testid="project-env-delete-confirm"
                      disabled={busy}
                      onClick={async () => {
                        const removed = await change(
                          () => api.remove(projectId, entry.name),
                          `Deleted ${entry.name}. Agents in ${projectName} no longer get it.`,
                        );
                        if (!removed) return;
                        setDeleting(null);
                        if (editing?.kind === "replace" && editing.entry.name === entry.name)
                          setEditing(null);
                      }}
                    >
                      Delete
                    </button>
                  </span>
                ) : (
                  <RowMenu
                    label={`${entry.name}: more`}
                    testId="project-env-menu"
                    disabled={busy}
                    items={[
                      {
                        label: "Replace value",
                        testId: "project-env-replace",
                        disabled: unavailable !== null,
                        onSelect: () => {
                          setNotice(null);
                          setEditing({ kind: "replace", entry });
                        },
                      },
                      { label: "", separator: true },
                      {
                        label: "Delete",
                        danger: true,
                        testId: "project-env-delete",
                        onSelect: () => setDeleting(entry.name),
                      },
                    ]}
                  />
                )}
              </div>
            ))}
          </Card>
        )}
        {entries.length > 0 && room !== null ? (
          <p className="project-panel-quiet project-env-count" data-testid="project-env-room">
            {room}
          </p>
        ) : null}
      </Section>
      {unavailable ? null : (
        <Fold summary="Paste a .env file" className="project-env-paste">
          <label htmlFor={pasteId} className="ui-field">
            <span>Its lines, NAME=value</span>
            <textarea
              id={pasteId}
              className="g-textarea project-variable-mono project-env-paste-text"
              rows={6}
              spellCheck={false}
              value={pasted}
              placeholder={"DATABASE_URL=postgres://localhost/app\nSTRIPE_SECRET_KEY=..."}
              data-testid="project-env-paste"
              onChange={(event) => setPasted(event.currentTarget.value)}
            />
          </label>
          <div className="project-env-paste-foot">
            <span className="project-panel-quiet">
              Names with KEY, TOKEN, SECRET or PASSWORD in them are kept as secrets.
            </span>
            <button
              type="button"
              className="g-button g-button-outline g-button-28"
              data-testid="project-env-paste-add"
              disabled={busy || pastedCount === 0}
              onClick={() => void importPasted()}
            >
              Add{" "}
              {pastedCount > 0
                ? `${pastedCount} ${pastedCount === 1 ? "variable" : "variables"}`
                : "variables"}
            </button>
          </div>
        </Fold>
      )}
    </div>
  );
}
