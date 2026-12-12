import { FolderOpen, Plus } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import type {
  AgentEntry,
  ConfigChoice,
  ManagedWorktree,
  ProjectFolder,
  ProjectSummary,
  WorkspaceRemovalTarget,
} from "../../bindings";
import type { Transport } from "../../lib/chat/transport";
import { errorMessage } from "../../lib/errors";
import { inTauri } from "../../lib/ipc";
import { PROJECT_COLORS } from "../../lib/projectColors";
import { generalApi } from "../../lib/setup";
import type { WorkspaceStore } from "../../lib/workspace";
import { type WorktreeRecoveryApi, worktreeRecoveryApi } from "../../lib/worktreeRecovery";
import { projectName } from "../chat/ChatList";
import { Modal } from "../chat/Modal";
import { DefaultModelControl, defaultsNote, useListedModels } from "../chat/ProjectDialog";
import { WorkspaceRemovalDialog } from "../chat/WorkspaceRemovalDialog";
import { WorktreeRecoveryList, worktreesToReview } from "../chat/WorktreeRecoveryList";
import { RowMenu, type RowMenuItem } from "../RowMenu";
import { Select } from "../Select";
import { defaultModelChoices } from "../settings/GeneralPanel";
import { Card, Empty, Notice, Row, Section } from "../settings/SettingsRow";
import { FolderResolver } from "../setup/FolderResolver";

/** What Save keeps: the project's name, its colour and what its new chats start with. */
export interface ProjectDraft {
  readonly name: string;
  readonly color: string | null;
  readonly agent: string;
  readonly model: string;
}

/** The project as saved, in the form's terms. */
export function savedDraft(project: ProjectSummary): ProjectDraft {
  return {
    name: project.name,
    color: project.color ?? null,
    agent: project.default_agent ?? "",
    model: project.default_model ?? "",
  };
}

/** The model as it is saved: none without an agent, and no stray spaces. */
const savedModel = (draft: ProjectDraft): string => (draft.agent ? draft.model.trim() : "");

/** Whether the form holds anything Save would change. */
export function draftChanged(project: ProjectSummary, draft: ProjectDraft): boolean {
  const saved = savedDraft(project);
  return (
    draft.name.trim() !== saved.name ||
    draft.color !== saved.color ||
    draft.agent !== saved.agent ||
    savedModel(draft) !== saved.model
  );
}

/** A folder's line on its row: where it is here, or why it is not. */
function folderDetail(folder: ProjectFolder) {
  if (folder.unavailable_reason)
    return <span className="project-settings-problem">{folder.unavailable_reason}</span>;
  if (!folder.path) return "Not found on this device";
  return <span className="project-settings-path">{folder.path}</span>;
}

/**
 * A project's settings, its page's Settings tab: its name and colour and what its new chats start
 * with, kept by Save (the view's one filled button); its folders, each with its menu, and the
 * worktrees it left; and its removal. Folders and removal act at once, as they always did; the
 * fields above them wait for Save, and closing the page with them changed asks first.
 */
export function ProjectSettingsTab({
  project,
  store,
  transport,
  agents,
  models = generalApi.models,
  recoveryApi = worktreeRecoveryApi,
  profileId,
  onLocated,
  onInstructions,
  onDirty,
}: {
  readonly project: ProjectSummary;
  readonly store: WorkspaceStore;
  readonly transport: Transport;
  readonly agents: readonly AgentEntry[] | null;
  /** The models an agent has listed, for the default model. Rejects when it has listed none. */
  readonly models?: (agentId: string) => Promise<ConfigChoice[]>;
  readonly recoveryApi?: WorktreeRecoveryApi;
  readonly profileId?: string;
  /** A folder was found, or a removed one came back: its chats are listed again. */
  readonly onLocated?: () => Promise<void>;
  /** Opens a folder's agent instructions (AGENTS.md, CLAUDE.md) in Settings. */
  readonly onInstructions?: (folderId: string) => void;
  /** What closing the page would lose, in a sentence, or null when nothing would be lost. */
  readonly onDirty?: (words: string | null) => void;
}) {
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  // Only what the person changed: the rest follows the project as saved, so a rename made
  // elsewhere shows here while nothing is being edited.
  const [edits, setEdits] = useState<Partial<ProjectDraft>>({});
  const draft: ProjectDraft = { ...savedDraft(project), ...edits };
  const edit = (change: Partial<ProjectDraft>) => {
    setNotice(null);
    setEdits((current) => ({ ...current, ...change }));
  };
  const unsaved = draftChanged(project, draft);
  const listed = useListedModels(models, draft.agent);
  const modelChoices = listed.length > 0 ? defaultModelChoices(listed, draft.model || null) : [];
  const agentName = (agents ?? []).find((item) => item.id === draft.agent)?.name ?? "";
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [resolving, setResolving] = useState<string | null>(null);
  const [removal, setRemoval] = useState<{ readonly target: WorkspaceRemovalTarget | null } | null>(
    null,
  );
  const [worktrees, setWorktrees] = useState<ManagedWorktree[]>([]);
  const [recoveryRevision, setRecoveryRevision] = useState(0);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);

  useEffect(() => {
    onDirty?.(unsaved ? "Your changes to this project's settings are not saved." : null);
  }, [onDirty, unsaved]);

  useEffect(() => {
    void recoveryRevision;
    let current = true;
    recoveryApi.list(project.id).then(
      (records) => {
        if (!current) return;
        setWorktrees(records);
        setRecoveryError(null);
      },
      (failure) => {
        if (current) setRecoveryError(errorMessage(failure));
      },
    );
    return () => {
      current = false;
    };
  }, [project.id, recoveryApi, recoveryRevision]);

  const save = async () => {
    if (saving || !unsaved || !draft.name.trim()) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    const outcome = await store.perform(() =>
      store.api.updateProject(project.id, {
        name: draft.name.trim(),
        color: draft.color,
        default_agent: draft.agent || null,
        default_model: savedModel(draft) || null,
      }),
    );
    setSaving(false);
    if (outcome.ok) {
      setEdits({});
      setNotice("Saved.");
    } else setError(outcome.error);
  };

  const addFolder = async () => {
    setPicking(true);
    setError(null);
    setNotice(null);
    try {
      const path = await transport.pickFolder();
      if (!path) return;
      const outcome = await store.perform(() => store.api.addFolder(project.id, path));
      if (outcome.ok) setNotice(`Added ${projectName(path)}. New chats here can open in it.`);
      else setError(outcome.error);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setPicking(false);
    }
  };

  const folders = project.folders;
  const review = worktreesToReview(
    worktrees,
    state.data ? new Set(state.data.chats.map((entry) => entry.chat.id)) : null,
  );
  const addButton = (
    <button
      type="button"
      className="g-button g-button-outline g-button-28"
      data-testid="project-settings-add-folder"
      disabled={picking}
      onClick={() => void addFolder()}
    >
      <Plus size={14} aria-hidden="true" />
      {picking ? "Choosing…" : "Add folder"}
    </button>
  );
  const folderItems = (folder: ProjectFolder): RowMenuItem[] => {
    const here = folder.path !== null && !folder.unavailable_reason;
    const items: RowMenuItem[] = [];
    if (onInstructions && here)
      items.push({
        label: "Instructions",
        testId: "project-folder-instructions",
        onSelect: () => onInstructions(folder.id),
      });
    if (inTauri())
      items.push({
        label: here ? "Change location" : "Find on this device",
        testId: "project-folder-locate",
        onSelect: () => setResolving(folder.id),
      });
    if (items.length > 0) items.push({ label: "", separator: true });
    items.push({
      label: "Remove…",
      danger: true,
      testId: "project-folder-remove",
      onSelect: () => setRemoval({ target: { kind: "folder", id: folder.id } }),
    });
    return items;
  };

  return (
    <div className="project-settings" data-testid="project-settings">
      <form
        className="project-settings-form"
        aria-label="Project settings"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Section title="Project">
          <Card testId="project-settings-identity">
            <Row
              title="Name"
              detail={
                draft.name.trim() ? undefined : (
                  <span className="project-settings-problem">A project needs a name.</span>
                )
              }
            >
              <input
                className="g-input project-settings-name"
                aria-label="Project name"
                data-testid="project-settings-name"
                value={draft.name}
                maxLength={128}
                required
                aria-invalid={draft.name.trim() === ""}
                onChange={(event) => edit({ name: event.currentTarget.value })}
              />
            </Row>
            <Row title="Color" detail="A small spot beside its name on this page.">
              <fieldset className="g-segmented project-settings-colors" data-testid="project-color">
                <legend className="sr-only">Project color</legend>
                {PROJECT_COLORS.map(({ value, tone, name }) => (
                  <label key={value} className="g-segment">
                    <input
                      type="radio"
                      name={`project-color-${project.id}`}
                      value={value}
                      checked={draft.color === value}
                      onChange={() => edit({ color: value })}
                    />
                    <span className="overlay-spot" data-tone={tone} aria-hidden="true" />
                    {name}
                  </label>
                ))}
              </fieldset>
            </Row>
          </Card>
        </Section>
        <Section title="New chats" note="What a chat started in this project begins with.">
          <Card testId="project-settings-defaults">
            <Row
              title="Agent"
              setting="Default agent"
              detail={draft.agent ? undefined : defaultsNote("", false)}
            >
              <Select
                className="g-select project-settings-agent"
                aria-label="Default agent"
                data-testid="project-default-agent"
                value={draft.agent}
                onChange={(event) => edit({ agent: event.currentTarget.value, model: "" })}
              >
                <option value="">Choose when starting a chat</option>
                {(agents ?? []).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </Select>
            </Row>
            {draft.agent ? (
              <Row
                title="Model"
                setting="Default model"
                detail={defaultsNote(agentName || draft.agent, modelChoices.length > 0)}
              >
                <DefaultModelControl
                  className="project-settings-model"
                  choices={modelChoices}
                  value={draft.model}
                  label="Default model"
                  onChange={(model) => edit({ model })}
                />
              </Row>
            ) : null}
          </Card>
        </Section>
        {error !== null ? (
          <Notice tone="danger" role="alert" testId="project-settings-error">
            <p>{error}</p>
          </Notice>
        ) : state.error ? (
          <Notice tone="danger" role="alert">
            <p>{state.error}</p>
          </Notice>
        ) : null}
        <div className="project-settings-foot">
          {/* What the last press did, said once; empty until then, so a reader hears it. */}
          <p className="project-panel-quiet" role="status" data-testid="project-settings-message">
            {notice ?? (unsaved ? "Not saved yet." : null)}
          </p>
          <button
            type="button"
            className="g-button g-button-ghost g-button-28"
            data-testid="project-settings-discard"
            disabled={!unsaved || saving}
            onClick={() => {
              setEdits({});
              setError(null);
            }}
          >
            Discard
          </button>
          <button
            type="submit"
            className="g-button g-button-primary g-button-28"
            data-testid="project-settings-save"
            disabled={!unsaved || saving || !draft.name.trim()}
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
      <Section
        title="Folders"
        note="Chats in this project open in one of its folders. Changes here apply at once."
        action={folders.length > 0 ? addButton : null}
      >
        {folders.length === 0 ? (
          <Empty title="No folders" testId="project-settings-no-folders" action={addButton}>
            Add the folder this project's code lives in, and its chats can start there.
          </Empty>
        ) : (
          <Card testId="project-settings-folders">
            {folders.map((folder) => (
              <Row
                key={folder.id}
                title={folder.display_name}
                setting={`folder:${folder.id}`}
                mark={<FolderOpen size={14} />}
                detail={folderDetail(folder)}
              >
                <RowMenu
                  label={`${folder.display_name}: more`}
                  testId="project-folder-menu"
                  items={folderItems(folder)}
                />
              </Row>
            ))}
          </Card>
        )}
      </Section>
      {recoveryError !== null ? (
        <Notice tone="danger" role="alert">
          <p>Couldn't read the worktrees this project kept. {recoveryError}</p>
        </Notice>
      ) : null}
      {review.length > 0 ? (
        <Section
          title="Retained worktrees"
          note="Worktrees whose chat could not be saved, or whose work stopped half way."
        >
          <WorktreeRecoveryList
            records={review}
            api={recoveryApi}
            heading={false}
            onChanged={() => setRecoveryRevision((value) => value + 1)}
          />
        </Section>
      ) : null}
      <Section title="Removal">
        <Card testId="project-settings-removal">
          <Row
            title="Remove project"
            detail="Hides its chats until you restore it. Its files stay where they are."
          >
            <button
              type="button"
              className="g-button g-button-outline g-button-28"
              data-testid="project-settings-remove"
              onClick={() => setRemoval({ target: { kind: "project", id: project.id } })}
            >
              Remove…
            </button>
          </Row>
          <Row
            title="Removed projects and folders"
            detail="Brings back a project or folder you removed, with its chats."
          >
            <button
              type="button"
              className="g-button g-button-ghost g-button-28"
              data-testid="project-settings-removed"
              onClick={() => setRemoval({ target: null })}
            >
              Show
            </button>
          </Row>
        </Card>
      </Section>
      {resolving ? (
        <Modal title="Folder on this device" size="md" onClose={() => setResolving(null)}>
          <FolderResolver
            key={`${profileId}:${resolving}`}
            folderId={resolving}
            pickFolder={() => transport.pickFolder()}
            onLocated={async () => {
              await store.refresh();
              await onLocated?.();
            }}
          />
          <button className="g-button" type="button" onClick={() => setResolving(null)}>
            Done
          </button>
        </Modal>
      ) : null}
      {removal ? (
        <WorkspaceRemovalDialog
          target={removal.target}
          onClose={() => setRemoval(null)}
          onChanged={async () => {
            await store.refresh();
            await onLocated?.();
          }}
        />
      ) : null}
    </div>
  );
}
