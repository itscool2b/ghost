import { FolderOpen, Plus } from "lucide-react";
import { useRef, useState, useSyncExternalStore } from "react";
import type { AgentEntry, ConfigChoice } from "../../bindings";
import type { Transport } from "../../lib/chat/transport";
import { errorMessage } from "../../lib/errors";
import { PROJECT_COLORS } from "../../lib/projectColors";
import { generalApi } from "../../lib/setup";
import type { CloneApi } from "../../lib/setup-actions/api";
import type { WorkspaceStore } from "../../lib/workspace";
import {
  ProjectDefaultsCard,
  type ProjectDraft,
  ProjectIdentityCard,
  savedModel,
} from "../project/ProjectFields";
import { Row, Section } from "../settings/SettingsRow";
import { CloneProject } from "../setup/CloneProject";
import { projectName } from "./ChatList";
import { Modal } from "./Modal";
import { WorkspaceRemovalDialog } from "./WorkspaceRemovalDialog";

/**
 * New project: its name and colour, its first folder (chosen, or cloned from a repository), and
 * what its new chats start with, in the same cards as a project's page asks them
 * (components/project/ProjectFields.tsx). A project that exists is changed on its page's Settings
 * tab (components/project/ProjectSettingsTab.tsx).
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
  const [draft, setDraft] = useState<ProjectDraft>({
    name: "",
    color: PROJECT_COLORS[0].value,
    agent: "",
    model: "",
  });
  const edit = (change: Partial<ProjectDraft>) =>
    setDraft((current) => ({ ...current, ...change }));
  const [folder, setFolder] = useState<string | null>(null);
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
      if (!draft.name.trim()) edit({ name: projectName(path) });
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
            name: draft.name.trim(),
            color: draft.color,
            default_agent: draft.agent || null,
            default_model: savedModel(draft) || null,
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
        <ProjectIdentityCard draft={draft} onChange={edit} group="project-color" autoFocus>
          <Row
            title="Folder"
            detail={
              folder ? (
                <span className="project-folder-chosen">
                  <FolderOpen size={14} aria-hidden="true" />
                  <span className="ui-mono">{folder}</span>
                </span>
              ) : (
                "Where its chats work. Choose one, or clone a repository into a new one."
              )
            }
          >
            <div className="project-folder-add">
              <button
                type="button"
                className="g-button g-button-outline g-button-28"
                disabled={picking || saving}
                onClick={() => void chooseFolder()}
              >
                <Plus size={14} aria-hidden="true" />
                {picking ? "Choosing…" : folder ? "Change folder" : "Choose folder"}
              </button>
              {/* A new project can start from a repository: Git clones it into a new folder,
                  which becomes this project's folder. */}
              <CloneProject
                className="g-button g-button-outline g-button-28 chat-project-clone"
                api={cloneApi}
                disabled={picking || saving}
                pickParent={() => transport.pickFolder()}
                onFolder={(path, cloned) => {
                  setFolder(path);
                  if (!draft.name.trim()) edit({ name: cloned });
                }}
              />
            </div>
          </Row>
        </ProjectIdentityCard>
        <Section title="New chats" note="What a chat started in this project begins with.">
          <ProjectDefaultsCard draft={draft} onChange={edit} agents={agents} models={models} />
        </Section>
        {(localError ?? state.error) ? (
          <p role="alert" className="ui-error">
            {localError ?? state.error}
          </p>
        ) : null}
        {/* Why Create is not there yet, said once, in place of a dead button with no reason. */}
        {!folder && draft.name.trim() ? (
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
            disabled={saving || picking || !draft.name.trim() || !folder}
          >
            {saving ? "Creating…" : "Create project"}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
