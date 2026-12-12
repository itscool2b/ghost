import { FolderOpen, Plus } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { AgentEntry, ConfigChoice } from "../../bindings";
import type { Transport } from "../../lib/chat/transport";
import { errorMessage } from "../../lib/errors";
import { PROJECT_COLORS } from "../../lib/projectColors";
import { generalApi } from "../../lib/setup";
import type { CloneApi } from "../../lib/setup-actions/api";
import type { WorkspaceStore } from "../../lib/workspace";
import { Select } from "../Select";
import { defaultModelChoices } from "../settings/GeneralPanel";
import { CloneProject } from "../setup/CloneProject";
import { projectName } from "./ChatList";
import { Modal } from "./Modal";
import { WorkspaceRemovalDialog } from "./WorkspaceRemovalDialog";

/** The line under a project's default agent and model. */
export function defaultsNote(agentName: string, listed: boolean): string {
  if (!agentName) return "New chats in this project ask which agent to use.";
  return listed
    ? `New chats in this project start with ${agentName} on this model.`
    : `${agentName} lists its models once one of its chats has run. Until then, type a model's ID here, or leave it empty for ${agentName}'s default.`;
}

/**
 * What `agent` has listed of its models, for a project's default model. An agent lists its models
 * once one of its chats has run, so an empty list is ordinary: the model is then typed, as it
 * always could be.
 */
export function useListedModels(
  models: (agentId: string) => Promise<ConfigChoice[]>,
  agent: string,
): readonly ConfigChoice[] {
  const [listed, setListed] = useState<readonly ConfigChoice[]>([]);
  useEffect(() => {
    let live = true;
    setListed([]);
    if (agent)
      models(agent).then(
        (value) => {
          if (live) setListed(value);
        },
        () => {
          // Not listed yet.
        },
      );
    return () => {
      live = false;
    };
  }, [models, agent]);
  return listed;
}

/**
 * A project's default model: chosen from what its agent listed (`choices`, with a saved model the
 * agent no longer lists kept in), or typed while the agent has listed none.
 */
export function DefaultModelControl({
  choices,
  value,
  onChange,
  label,
  describedBy,
  className,
}: {
  readonly choices: readonly { readonly value: string; readonly name: string }[];
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** Its name, where no label around it gives one. */
  readonly label?: string;
  readonly describedBy?: string;
  readonly className?: string;
}) {
  return choices.length > 0 ? (
    <Select
      className={className ? `g-select ${className}` : "g-select"}
      data-testid="project-default-model"
      value={value}
      aria-label={label}
      aria-describedby={describedBy}
      onChange={(event) => onChange(event.currentTarget.value)}
    >
      <option value="">The agent's default</option>
      {choices.map((choice) => (
        <option key={choice.value} value={choice.value}>
          {choice.name}
        </option>
      ))}
    </Select>
  ) : (
    <input
      className={className ? `g-input ${className}` : "g-input"}
      data-testid="project-default-model"
      value={value}
      maxLength={256}
      spellCheck={false}
      placeholder="The agent's default"
      aria-label={label}
      aria-describedby={describedBy}
      onChange={(event) => onChange(event.currentTarget.value)}
    />
  );
}

/**
 * New project: its name and colour, its first folder (chosen, or cloned from a repository), and
 * what its new chats start with. A project that exists is changed on its page's Settings tab
 * (components/project/ProjectSettingsTab.tsx).
 */
export function ProjectDialog({
  store,
  transport,
  agents,
  models = generalApi.models,
  onClose,
  onLocated,
  cloneApi,
}: {
  readonly store: WorkspaceStore;
  readonly transport: Transport;
  readonly agents: readonly AgentEntry[] | null;
  /** The models an agent has listed, for the default model. Rejects when it has listed none. */
  readonly models?: (agentId: string) => Promise<ConfigChoice[]>;
  readonly onClose: () => void;
  /** A removed project or folder came back: its chats are listed again. */
  readonly onLocated?: () => Promise<void>;
  /** The clone's commands; previews pass a synthetic service. */
  readonly cloneApi?: CloneApi;
}) {
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const [removed, setRemoved] = useState(false);
  const [name, setName] = useState("");
  const [folder, setFolder] = useState<string | null>(null);
  const [color, setColor] = useState<string>(PROJECT_COLORS[0].value);
  const [agent, setAgent] = useState("");
  const [model, setModel] = useState("");
  const listed = useListedModels(models, agent);
  const modelChoices = listed.length > 0 ? defaultModelChoices(listed, model || null) : [];
  const agentName = (agents ?? []).find((item) => item.id === agent)?.name ?? "";
  const [localError, setLocalError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  // This dialog's own save; another screen's change never disables it.
  const [saving, setSaving] = useState(false);
  const submitted = useRef(false);
  const chooseFolder = async () => {
    setPicking(true);
    setLocalError(null);
    try {
      const path = await transport.pickFolder();
      if (!path) return;
      setFolder(path);
      if (!name.trim()) setName(projectName(path));
    } catch (error) {
      setLocalError(errorMessage(error));
    } finally {
      setPicking(false);
    }
  };
  if (removed)
    return (
      <WorkspaceRemovalDialog
        target={null}
        onClose={onClose}
        onChanged={async () => {
          await store.refresh();
          await onLocated?.();
        }}
      />
    );
  return (
    <Modal title="New project" size="md" className="project-dialog" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (submitted.current || !folder) return;
          const input = {
            name: name.trim(),
            color,
            default_agent: agent || null,
            default_model: agent && model.trim() ? model.trim() : null,
          };
          submitted.current = true;
          setSaving(true);
          setLocalError(null);
          void store
            .perform(() => store.api.createProject({ project: input, folder }))
            .then((outcome) => {
              submitted.current = false;
              setSaving(false);
              if (outcome.ok) onClose();
              else setLocalError(outcome.error);
            });
        }}
      >
        {/* The name and its colour share the first line. */}
        <div className="project-identity">
          <label className="ui-field">
            Project name
            <input
              className="g-input"
              // The dialog opens on the name (Modal's showDialog).
              data-autofocus
              value={name}
              maxLength={128}
              required
              onChange={(event) => setName(event.currentTarget.value)}
            />
          </label>
          <fieldset className="chat-color-choices">
            <legend>Project color</legend>
            <div>
              {PROJECT_COLORS.map(({ value, tone, name: label }) => (
                <label key={value} data-tone={tone} title={label}>
                  <input
                    type="radio"
                    name="project-color"
                    aria-label={label}
                    checked={color === value}
                    onChange={() => setColor(value)}
                  />
                  <span aria-hidden="true" />
                </label>
              ))}
            </div>
          </fieldset>
        </div>
        <section className="chat-project-folders" aria-label="Project folder">
          <h3>Folder</h3>
          {folder ? (
            <p className="project-folder-chosen">
              <FolderOpen size={16} aria-hidden="true" />
              <span className="ui-mono">{folder}</span>
            </p>
          ) : null}
          <div className="project-folder-add">
            <button
              type="button"
              className="g-button"
              disabled={picking || saving}
              onClick={() => void chooseFolder()}
            >
              <Plus size={14} aria-hidden="true" />
              {picking ? "Choosing…" : folder ? "Change folder" : "Choose folder"}
            </button>
            {/* A new project can start from a repository: Git clones it into a new folder, which
                becomes this project's folder. */}
            <CloneProject
              className="g-button chat-project-clone"
              api={cloneApi}
              disabled={picking || saving}
              pickParent={() => transport.pickFolder()}
              onFolder={(path, cloned) => {
                setFolder(path);
                if (!name.trim()) setName(cloned);
              }}
            />
          </div>
        </section>
        {/* What new chats in this project start with, side by side; the note is the model's. */}
        <div className="project-defaults">
          <label className="ui-field">
            Default agent
            <Select
              className="g-select"
              value={agent}
              onChange={(event) => {
                setAgent(event.currentTarget.value);
                setModel("");
              }}
            >
              <option value="">Choose when starting a chat</option>
              {(agents ?? []).map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
          </label>
          {/* The model is asked once there is an agent to ask it of: from its list when it has
              listed its models, typed when it has not. */}
          {agent ? (
            <label className="ui-field">
              Default model
              <DefaultModelControl
                choices={modelChoices}
                value={model}
                onChange={setModel}
                describedBy="project-default-model-help"
              />
            </label>
          ) : null}
          <small id="project-default-model-help" className="ui-muted">
            {defaultsNote(agentName, modelChoices.length > 0)}
          </small>
        </div>
        {(localError ?? state.error) ? (
          <p role="alert" className="ui-error">
            {localError ?? state.error}
          </p>
        ) : null}
        {/* Why Create is not there yet, said once, in place of a dead button with no reason. */}
        {!folder && name.trim() ? (
          <p className="project-needs ui-muted" data-testid="project-needs">
            Choose a folder or clone a repository to create the project.
          </p>
        ) : null}
        <footer className="project-dialog-foot">
          {/* What was removed before lives beside the way out, apart from the two answers. */}
          <button
            className="g-button g-button-ghost g-button-28 project-removed"
            type="button"
            onClick={() => setRemoved(true)}
          >
            Removed projects and folders
          </button>
          <button type="button" className="g-button g-button-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="g-button g-button-primary"
            disabled={saving || picking || !name.trim() || !folder}
          >
            {saving ? "Creating…" : "Create project"}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
