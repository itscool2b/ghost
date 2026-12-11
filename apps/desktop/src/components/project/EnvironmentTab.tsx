import { ClipboardPaste, KeyRound, Pencil, Plus, Trash2 } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import type { ProjectEnvEntry, ProjectEnvironment } from "../../bindings";
import { errorMessage } from "../../lib/errors";
import { ago } from "../../lib/plugins/format";
import {
  envCount,
  looksSecret,
  nameProblem,
  type ProjectEnvApi,
  parseDotenv,
  SHORT_SECRET,
} from "../../lib/projectEnv";

/** What the form is doing: adding a variable, or replacing one's value. */
type Editing =
  | { readonly kind: "add" }
  | { readonly kind: "replace"; readonly entry: ProjectEnvEntry };

/**
 * A project's variables (docs/project-environment.md). Agents in the project get them in their
 * shells: Claude Code and the agent terminal at once, every other agent before its next message.
 * A secret's value goes in and is never shown again; a chat hides it wherever an agent prints it.
 */
export function EnvironmentTab({
  projectId,
  projectName,
  api,
  onCount,
}: {
  readonly projectId: string;
  readonly projectName: string;
  readonly api: ProjectEnvApi;
  /** How many variables the project has, for the tab's count. */
  readonly onCount?: (count: number) => void;
}) {
  const [environment, setEnvironment] = useState<ProjectEnvironment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Editing>({ kind: "add" });
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [secret, setSecret] = useState(false);
  const [secretTouched, setSecretTouched] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const valueField = useRef<HTMLInputElement>(null);
  const ids = useId();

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

  const reset = () => {
    setEditing({ kind: "add" });
    setName("");
    setValue("");
    setSecret(false);
    setSecretTouched(false);
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    const finalName = editing.kind === "replace" ? editing.entry.name : name.trim();
    const problem = nameProblem(finalName);
    if (finalName === "" || problem) {
      setError(problem ?? "A variable needs a name.");
      nameField.current?.focus();
      return;
    }
    const isSecret = editing.kind === "replace" ? editing.entry.secret : secret;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      show(await api.set(projectId, [{ name: finalName, value, secret: isSecret }]));
      const short = isSecret && [...value].length < SHORT_SECRET;
      setNotice(
        short
          ? `Saved ${finalName}. It is shorter than ${SHORT_SECRET} characters, so a chat cannot hide it if an agent prints it.`
          : editing.kind === "replace"
            ? `Replaced ${finalName}. Agents in ${projectName} get the new value.`
            : `Added ${finalName}. Agents in ${projectName} get it.`,
      );
      reset();
      nameField.current?.focus();
    } catch (failure) {
      setError(errorMessage(failure));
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
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      show(
        await api.set(
          projectId,
          parsed.entries.map((entry) => ({
            name: entry.name,
            value: entry.value,
            secret: looksSecret(entry.name),
          })),
        ),
      );
      const count = parsed.entries.length;
      const skipped = parsed.skipped.length;
      setNotice(
        `Added ${count} ${count === 1 ? "variable" : "variables"}${
          skipped > 0
            ? `. ${skipped === 1 ? "Line" : "Lines"} ${parsed.skipped.join(", ")} held no variable`
            : ""
        }. Names with KEY, TOKEN, SECRET or PASSWORD in them are kept as secrets.`,
      );
      setPasted("");
      setPasting(false);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (entry: ProjectEnvEntry) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      show(await api.remove(projectId, entry.name));
      setDeleting(null);
      setNotice(`Deleted ${entry.name}. Agents in ${projectName} no longer get it.`);
      if (editing.kind === "replace" && editing.entry.name === entry.name) reset();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };

  if (environment === null)
    return error !== null ? (
      <div className="project-state" role="alert">
        <p className="ui-error">Couldn't read this project's variables. {error}</p>
        <button
          type="button"
          className="g-button g-button-outline g-button-28"
          onClick={() => void load()}
        >
          Try again
        </button>
      </div>
    ) : (
      <p className="project-card-empty" role="status" aria-busy="true">
        Reading the variables
      </p>
    );

  const now = Date.now();
  const full = environment.entries.length >= environment.max_entries;
  const shapeProblem = editing.kind === "add" ? nameProblem(name.trim()) : null;
  return (
    <div className="project-env" data-testid="project-env">
      <p className="project-env-lead">
        Agents in this project get these in their shells. Claude Code and Ghost's agent terminal get
        a change at once; other agents before their next message.
      </p>
      {environment.unavailable ? (
        <p className="ui-error project-env-message" role="alert">
          {environment.unavailable}
        </p>
      ) : null}
      {error !== null ? (
        <p className="ui-error project-env-message" role="alert">
          {error}
        </p>
      ) : null}
      <p className="project-env-message" role="status">
        {notice}
      </p>
      {environment.entries.length > 0 ? (
        <ul className="project-env-list" data-testid="project-env-list">
          {environment.entries.map((entry) => (
            <li key={entry.name} className="project-env-row" data-testid="project-env-row">
              <div className="project-env-text">
                <span className="project-env-name">{entry.name}</span>
                <span className="project-env-value">
                  {entry.unreadable ? (
                    <span className="project-env-unreadable">
                      Unreadable on this computer. Delete it and add it again.
                    </span>
                  ) : entry.secret ? (
                    <>
                      <KeyRound size={12} aria-hidden="true" />
                      <span className="project-env-dots" aria-hidden="true">
                        ••••••••
                      </span>
                      <span className="sr-only">Secret, hidden</span>
                    </>
                  ) : (
                    <span className="project-env-plain" title={entry.value ?? ""}>
                      {entry.value === "" ? "Empty" : entry.value}
                    </span>
                  )}
                </span>
              </div>
              <span className="project-env-when">{ago(entry.updated_at, now)}</span>
              {deleting === entry.name ? (
                <span className="project-env-confirm">
                  <span>Delete {entry.name}?</span>
                  <button
                    type="button"
                    className="g-button g-button-danger g-button-28"
                    disabled={busy}
                    onClick={() => void remove(entry)}
                  >
                    Delete
                  </button>
                  <button
                    type="button"
                    className="g-button g-button-ghost g-button-28"
                    onClick={() => setDeleting(null)}
                  >
                    Keep
                  </button>
                </span>
              ) : (
                <span className="project-env-actions">
                  <button
                    type="button"
                    className="g-button g-button-ghost g-button-icon g-button-28"
                    aria-label={`Replace ${entry.name}'s value`}
                    title="Replace the value"
                    disabled={busy || environment.unavailable !== null}
                    onClick={() => {
                      setEditing({ kind: "replace", entry });
                      setValue("");
                      setPasting(false);
                      valueField.current?.focus();
                    }}
                  >
                    <Pencil size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="g-button g-button-ghost g-button-icon g-button-28"
                    aria-label={`Delete ${entry.name}`}
                    title="Delete"
                    disabled={busy}
                    onClick={() => setDeleting(entry.name)}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="project-card-empty">
          No variables yet. Add the keys and settings this project's code reads, such as
          DATABASE_URL or STRIPE_SECRET_KEY.
        </p>
      )}
      {environment.unavailable ? null : (
        <form className="project-env-form" onSubmit={(event) => void save(event)}>
          <div className="project-env-fields">
            <label className="project-env-field" htmlFor={`${ids}-name`}>
              <span>Name</span>
              <input
                ref={nameField}
                id={`${ids}-name`}
                className="g-input project-env-input"
                value={editing.kind === "replace" ? editing.entry.name : name}
                readOnly={editing.kind === "replace"}
                spellCheck={false}
                autoComplete="off"
                autoCapitalize="characters"
                placeholder="STRIPE_SECRET_KEY"
                aria-invalid={shapeProblem !== null}
                aria-describedby={shapeProblem ? `${ids}-problem` : undefined}
                data-testid="project-env-name"
                onChange={(event) => {
                  const next = event.currentTarget.value;
                  setName(next);
                  if (!secretTouched) setSecret(looksSecret(next));
                }}
              />
            </label>
            <label className="project-env-field project-env-field-value" htmlFor={`${ids}-value`}>
              <span>Value</span>
              <input
                ref={valueField}
                id={`${ids}-value`}
                className="g-input project-env-input"
                type={
                  (editing.kind === "replace" ? editing.entry.secret : secret) ? "password" : "text"
                }
                value={value}
                spellCheck={false}
                autoComplete="off"
                placeholder={editing.kind === "replace" ? "The new value" : "Its value"}
                data-testid="project-env-value"
                onChange={(event) => setValue(event.currentTarget.value)}
              />
            </label>
            {editing.kind === "add" ? (
              <label className="project-env-secret">
                <input
                  type="checkbox"
                  role="switch"
                  aria-checked={secret}
                  className="g-switch"
                  checked={secret}
                  data-testid="project-env-secret"
                  onChange={(event) => {
                    setSecret(event.currentTarget.checked);
                    setSecretTouched(true);
                  }}
                />
                Secret
              </label>
            ) : null}
            <div className="project-env-submit">
              <button
                type="submit"
                className="g-button g-button-primary g-button-28"
                disabled={busy || (editing.kind === "add" && (full || name.trim() === ""))}
                data-testid="project-env-save"
              >
                {editing.kind === "replace" ? (
                  "Replace"
                ) : (
                  <>
                    <Plus size={14} aria-hidden="true" />
                    Add
                  </>
                )}
              </button>
              {editing.kind === "replace" ? (
                <button
                  type="button"
                  className="g-button g-button-ghost g-button-28"
                  onClick={reset}
                >
                  Cancel
                </button>
              ) : null}
            </div>
          </div>
          {shapeProblem ? (
            <p id={`${ids}-problem`} className="ui-error project-env-problem">
              {shapeProblem}
            </p>
          ) : null}
        </form>
      )}
      {environment.unavailable ? null : pasting ? (
        <div className="project-env-paste">
          <label htmlFor={`${ids}-paste`} className="project-env-field">
            <span>Paste a .env file's lines</span>
            <textarea
              id={`${ids}-paste`}
              className="g-textarea project-env-paste-text"
              rows={6}
              spellCheck={false}
              value={pasted}
              placeholder={"DATABASE_URL=postgres://localhost/app\nSTRIPE_SECRET_KEY=..."}
              data-testid="project-env-paste"
              onChange={(event) => setPasted(event.currentTarget.value)}
            />
          </label>
          <div className="project-env-submit">
            <button
              type="button"
              className="g-button g-button-primary g-button-28"
              disabled={busy || pasted.trim() === ""}
              onClick={() => void importPasted()}
            >
              Add {(() => {
                const count = parseDotenv(pasted).entries.length;
                return count > 0
                  ? `${count} ${count === 1 ? "variable" : "variables"}`
                  : "variables";
              })()}
            </button>
            <button
              type="button"
              className="g-button g-button-ghost g-button-28"
              onClick={() => {
                setPasting(false);
                setPasted("");
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="project-env-foot">
          <button
            type="button"
            className="g-button g-button-ghost g-button-28"
            onClick={() => {
              setPasting(true);
              setEditing({ kind: "add" });
            }}
          >
            <ClipboardPaste size={14} aria-hidden="true" />
            Paste a .env
          </button>
          <span className="project-env-count">
            {envCount(environment.entries.length, environment.max_entries)}
          </span>
        </div>
      )}
    </div>
  );
}
