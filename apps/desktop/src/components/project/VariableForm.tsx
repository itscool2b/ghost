import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import type { ProjectEnvEntry, ProjectEnvironment } from "../../bindings";
import { errorMessage } from "../../lib/errors";
import {
  looksSecret,
  nameProblem,
  type ProjectEnvApi,
  projectEnvApi,
  SHORT_SECRET,
} from "../../lib/projectEnv";
import { Modal } from "../chat/Modal";
import "./variable-form.css";

/** A variable as the form holds it before it is saved. */
export interface VariableDraft {
  readonly name: string;
  readonly value: string;
  readonly secret: boolean;
}

/** What a saved variable's notice says: a short secret cannot be hidden in a chat. */
export function savedWords(draft: VariableDraft, projectName: string, replaced: boolean): string {
  if (draft.secret && [...draft.value].length < SHORT_SECRET)
    return `Saved ${draft.name}. It is shorter than ${SHORT_SECRET} characters, so a chat cannot hide it if an agent prints it.`;
  return replaced
    ? `Replaced ${draft.name}. Agents in ${projectName} get the new value.`
    : `Added ${draft.name}. Agents in ${projectName} get it.`;
}

/**
 * Adding a variable, or replacing one's value: the one form for it, on a project's Variables tab
 * and in the dialog a chat opens (the message box's +, a key pasted into it). The Secret switch
 * follows the name (KEY, TOKEN, SECRET, PASSWORD) until it is touched.
 */
export function VariableForm({
  replacing = null,
  initial,
  busy,
  full = false,
  existing = [],
  onSave,
  onCancel,
  onDirty,
}: {
  /** The variable whose value is replaced; its name and kind stay. */
  readonly replacing?: ProjectEnvEntry | null;
  /** What the form starts with: a pasted key and a name suggested for it. */
  readonly initial?: Partial<VariableDraft>;
  readonly busy: boolean;
  /** The project holds as many variables as it may: a new name cannot be added. */
  readonly full?: boolean;
  /** The names the project has, so adding one of them says it replaces the value. */
  readonly existing?: readonly string[];
  /** Saves it; resolves true once saved, and the form empties. */
  readonly onSave: (draft: VariableDraft) => Promise<boolean>;
  readonly onCancel?: () => void;
  /** Whether the form holds something typed that is not saved. */
  readonly onDirty?: (dirty: boolean) => void;
}) {
  const ids = useId();
  const [name, setName] = useState(initial?.name ?? "");
  const [value, setValue] = useState(initial?.value ?? "");
  const [secret, setSecret] = useState(initial?.secret ?? looksSecret(initial?.name ?? ""));
  const [secretTouched, setSecretTouched] = useState(initial?.secret !== undefined);
  const nameField = useRef<HTMLInputElement>(null);
  const valueField = useRef<HTMLInputElement>(null);
  // Replacing starts in the value; adding with a value already there (a pasted key) in the name.
  useEffect(() => {
    (replacing ? valueField : nameField).current?.focus();
  }, [replacing]);
  const dirty = value !== "" || (!replacing && name.trim() !== "");
  useEffect(() => {
    onDirty?.(dirty);
  }, [onDirty, dirty]);
  const finalName = replacing ? replacing.name : name.trim();
  const problem = replacing ? null : nameProblem(finalName);
  const isSecret = replacing ? replacing.secret : secret;
  const replacesExisting = !replacing && existing.includes(finalName);
  const blocked =
    busy || finalName === "" || problem !== null || (full && !replacing && !replacesExisting);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (blocked) {
      nameField.current?.focus();
      return;
    }
    const saved = await onSave({ name: finalName, value, secret: isSecret });
    if (!saved) return;
    setName("");
    setValue("");
    setSecret(false);
    setSecretTouched(false);
  };
  return (
    <form
      className="g-sheet project-variable-form"
      data-testid="project-env-form"
      aria-label={replacing ? `Replace ${replacing.name}'s value` : "Add a variable"}
      onSubmit={(event) => void submit(event)}
    >
      <div className="project-variable-fields">
        <label className="ui-field project-variable-name" htmlFor={`${ids}-name`}>
          <span>Name</span>
          <input
            ref={nameField}
            id={`${ids}-name`}
            className="g-input project-variable-mono"
            value={replacing ? replacing.name : name}
            readOnly={replacing !== null}
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="characters"
            placeholder="STRIPE_SECRET_KEY"
            aria-invalid={problem !== null}
            aria-describedby={problem || replacesExisting ? `${ids}-note` : undefined}
            data-testid="project-env-name"
            onChange={(event) => {
              const next = event.currentTarget.value;
              setName(next);
              if (!secretTouched) setSecret(looksSecret(next));
            }}
          />
        </label>
        <label className="ui-field project-variable-value" htmlFor={`${ids}-value`}>
          <span>Value</span>
          <input
            ref={valueField}
            id={`${ids}-value`}
            className="g-input project-variable-mono"
            type={isSecret ? "password" : "text"}
            value={value}
            spellCheck={false}
            autoComplete="off"
            placeholder={replacing ? "The new value" : "Its value"}
            data-testid="project-env-value"
            onChange={(event) => setValue(event.currentTarget.value)}
          />
        </label>
      </div>
      {problem || replacesExisting ? (
        <p
          id={`${ids}-note`}
          className={problem ? "ui-error project-variable-note" : "project-variable-note"}
          role={problem ? "alert" : "status"}
        >
          {problem ?? `${finalName} is already set. Saving replaces its value.`}
        </p>
      ) : null}
      <div className="g-sheet-foot project-variable-foot">
        {replacing ? (
          <span className="project-variable-kind">
            {replacing.secret ? "A secret: its value is never shown again." : "Shown as it is."}
          </span>
        ) : (
          <label className="project-variable-secret">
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
        )}
        <span className="project-variable-space" />
        {onCancel ? (
          <button type="button" className="g-button g-button-ghost g-button-28" onClick={onCancel}>
            Cancel
          </button>
        ) : null}
        <button
          type="submit"
          className="g-button g-button-primary g-button-28"
          disabled={blocked}
          data-testid="project-env-save"
        >
          {replacing ? "Replace" : replacesExisting ? "Replace" : "Add"}
        </button>
      </div>
    </form>
  );
}

/**
 * "Add a variable or secret" from a chat: the form in a small dialog that saves to the chat's
 * project, with a key pasted into the message box already in it.
 */
export function VariableDialog({
  projectId,
  projectName,
  initial,
  api = projectEnvApi,
  onSaved,
  onClose,
}: {
  readonly projectId: string;
  readonly projectName: string;
  readonly initial?: Partial<VariableDraft>;
  readonly api?: ProjectEnvApi;
  /** The variable was saved under this name. */
  readonly onSaved?: (name: string) => void;
  readonly onClose: () => void;
}) {
  const [environment, setEnvironment] = useState<ProjectEnvironment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    api.read(projectId).then(
      (value) => {
        if (live) setEnvironment(value);
      },
      (failure) => {
        if (live) setError(errorMessage(failure));
      },
    );
    return () => {
      live = false;
    };
  }, [api, projectId]);
  const existing = environment?.entries.map((entry) => entry.name) ?? [];
  return (
    <Modal title={`Add a variable or secret to ${projectName}`} size="md" onClose={onClose}>
      <div className="project-variable-dialog" data-testid="variable-dialog">
        <p className="project-variable-lead">
          Agents in {projectName} get it in their shells. A secret's value is never shown again, and
          a chat hides it wherever an agent prints it.
        </p>
        {environment?.unavailable ? (
          <p className="ui-error" role="alert">
            {environment.unavailable}
          </p>
        ) : environment === null && error === null ? (
          <p className="project-variable-lead" role="status" aria-busy="true">
            Reading the project's variables
          </p>
        ) : (
          <VariableForm
            initial={initial}
            busy={busy}
            existing={existing}
            full={environment ? environment.entries.length >= environment.max_entries : false}
            onCancel={onClose}
            onSave={async (draft) => {
              setBusy(true);
              setError(null);
              try {
                setEnvironment(await api.set(projectId, [draft]));
                onSaved?.(draft.name);
                onClose();
                return true;
              } catch (failure) {
                setError(errorMessage(failure));
                return false;
              } finally {
                setBusy(false);
              }
            }}
          />
        )}
        {error ? (
          <p className="ui-error" role="alert" data-testid="variable-dialog-error">
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
