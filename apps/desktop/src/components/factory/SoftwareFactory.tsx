import { Pause, Play, Plus } from "lucide-react";
import { type Ref, useCallback, useEffect, useId, useRef, useState } from "react";
import type {
  AgentEntry,
  ChatSummary,
  FactoryMode,
  ProjectSummary,
  RouteChoice,
} from "../../bindings";
import { type CoordinatorApi, useProjectCoordination } from "../../lib/coordinator";
import { FACTORY, factoryStateWords } from "../../lib/factory";
import { type OverlayHandle, OverlayPanel } from "../OverlayPanel";
import { Select } from "../Select";
import { Empty } from "../settings/SettingsRow";
import { panelId, Tabs, tabId } from "../Tabs";
import { Agents } from "./Agents";
import { Board } from "./Board";
import { Context } from "./Context";
import { Decisions } from "./Decisions";
import { Routines } from "./Routines";
import { TaskBox } from "./TaskBox";
import "./factory.css";

type FactoryTab = "board" | "agents" | "context" | "decisions" | "routines";

/** What closing would lose, by what holds it, said when the overlay is asked to close. */
const LOSING: Readonly<Record<string, string>> = {
  task: "The task you wrote is not sent yet.",
  brief: "Your change to the brief is not saved.",
  file: "Your change to a Context file is not saved.",
  decision: "The decision you wrote is not recorded.",
};

/**
 * Software Factory (an experiment; owner, 11 December 2026: "You should give it a task"): a
 * project's coordinator and the workers it starts, over the window in the Dashboard's frame. Its
 * head says how the project's factory stands, with the project to show, Pause and the coordinator's
 * chat; under it the task box, then the board, the agents and who does what, the Context, the
 * decisions and the routines. Everything on it can be changed by hand, and every change an agent
 * makes shows as it lands.
 */
export function SoftwareFactory({
  api,
  projects,
  projectId,
  focusTask = false,
  chats,
  agents,
  defaultMode,
  handle,
  onOpenChat,
  onNewProject,
  onSettings,
  onClose,
}: {
  readonly api: CoordinatorApi;
  /** The projects it can show (the sidebar's, archived ones left out). */
  readonly projects: readonly ProjectSummary[];
  /** The project it opens on: the open chat's, or the one it was opened from. */
  readonly projectId: string | null;
  /** Opened to give a task: the task box takes focus. */
  readonly focusTask?: boolean;
  /** The live chat list, for what each agent is doing now. */
  readonly chats: readonly ChatSummary[];
  readonly agents: readonly AgentEntry[] | null;
  /** Settings' mode, for a project that has not chosen its own. */
  readonly defaultMode: FactoryMode;
  readonly handle?: Ref<OverlayHandle>;
  /** Opens a chat; the overlay closes first. */
  readonly onOpenChat: (chatId: string) => void;
  readonly onNewProject: () => void;
  /** Settings > Software Factory, where its rules are. */
  readonly onSettings?: () => void;
  readonly onClose: () => void;
}) {
  const [chosen, setChosen] = useState<string | null>(
    () => projects.find((project) => project.id === projectId)?.id ?? projects[0]?.id ?? null,
  );
  const project = projects.find((entry) => entry.id === chosen) ?? projects[0] ?? null;
  const overlay = useRef<OverlayHandle | null>(null);
  // What is typed and not sent or saved, by what holds it: closing asks first while any is, and
  // the project cannot be switched under it.
  const dirty = useRef(new Set<string>());
  const [holding, setHolding] = useState(false);
  const onDirty = useCallback((what: string, value: boolean) => {
    if (value) dirty.current.add(what);
    else dirty.current.delete(what);
    setHolding(dirty.current.size > 0);
  }, []);
  const guard = () => {
    const first = [...dirty.current][0];
    return first ? (LOSING[first] ?? "What you typed is not saved.") : null;
  };
  // Leaving for a chat, Settings or a new project goes through the overlay's own close, so
  // nothing typed is lost unasked.
  const leaveFor = (then: () => void) => overlay.current?.close(then);
  // The caller's handle and the overlay's are one.
  const setHandle = (node: OverlayHandle | null) => {
    overlay.current = node;
    if (typeof handle === "function") handle(node);
    else if (handle) (handle as { current: OverlayHandle | null }).current = node;
  };

  if (!project)
    return (
      <OverlayPanel
        className="factory"
        testId="factory"
        title={FACTORY}
        summary="Each project has one coordinator chat. Give it a task and follow the team there."
        closeLabel="Close Software Factory"
        size="page"
        handle={setHandle}
        onClose={onClose}
      >
        <Empty
          title="No project yet"
          testId="factory-no-project"
          action={
            <button
              type="button"
              className="g-button g-button-primary g-button-28"
              onClick={() => leaveFor(onNewProject)}
            >
              <Plus size={14} aria-hidden="true" /> New project
            </button>
          }
        >
          The factory works in a project's folders. Make a project, then give it a task.
        </Empty>
      </OverlayPanel>
    );
  return (
    <FactoryProject
      key={project.id}
      api={api}
      project={project}
      projects={projects}
      chats={chats}
      agents={agents}
      defaultMode={defaultMode}
      guard={guard}
      holding={holding}
      focusTask={focusTask}
      onDirty={onDirty}
      handle={setHandle}
      onProject={setChosen}
      onOpenChat={(chatId) => leaveFor(() => onOpenChat(chatId))}
      onSettings={onSettings ? () => leaveFor(onSettings) : undefined}
      onClose={onClose}
    />
  );
}

function FactoryProject({
  api,
  project,
  projects,
  chats,
  agents,
  defaultMode,
  guard,
  holding,
  focusTask,
  onDirty,
  handle,
  onProject,
  onOpenChat,
  onSettings,
  onClose,
}: {
  readonly api: CoordinatorApi;
  readonly project: ProjectSummary;
  readonly projects: readonly ProjectSummary[];
  readonly chats: readonly ChatSummary[];
  readonly agents: readonly AgentEntry[] | null;
  readonly defaultMode: FactoryMode;
  readonly guard: () => string | null;
  /** Something typed is not sent or saved: the project cannot be switched under it. */
  readonly holding: boolean;
  readonly focusTask: boolean;
  readonly onDirty: (what: string, dirty: boolean) => void;
  readonly handle: Ref<OverlayHandle>;
  readonly onProject: (projectId: string) => void;
  readonly onOpenChat: (chatId: string) => void;
  readonly onSettings?: () => void;
  readonly onClose: () => void;
}) {
  const coordination = useProjectCoordination(api, project.id);
  const { snapshot, error } = coordination;
  const [tab, setTab] = useState<FactoryTab>("board");
  const base = useId();
  const live = new Map(chats.map((chat) => [chat.id, chat]));
  const mode = snapshot?.mode ?? defaultMode;
  // What each kind of work runs on now, read again whenever the project changes (a worker
  // started, the mode changed) and when the agents' list does.
  const [routes, setRoutes] = useState<RouteChoice[] | null>(null);
  const revision = snapshot ? `${snapshot.mode ?? ""}:${snapshot.workers.length}` : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again when the project's mode or workers change, or the agents do.
  useEffect(() => {
    if (revision === null) return;
    let alive = true;
    api.routes(project.id).then(
      (next) => {
        if (alive) setRoutes(next);
      },
      () => {
        if (alive) setRoutes([]);
      },
    );
    return () => {
      alive = false;
    };
  }, [api, project.id, revision, agents]);
  const dismissedOpen = snapshot?.workers.filter((worker) => !worker.closed).length ?? 0;
  const counts: Record<FactoryTab, number | null> = {
    board: snapshot ? snapshot.tasks.filter((task) => task.status !== "done").length : null,
    agents: snapshot ? dismissedOpen + (snapshot.coordinator_chat_id ? 1 : 0) : null,
    context: snapshot ? snapshot.files.length : null,
    decisions: snapshot ? snapshot.decisions.filter((entry) => !entry.retracted).length : null,
    routines: snapshot ? snapshot.routines.length : null,
  };
  const state = factoryStateWords(snapshot, live);
  return (
    <OverlayPanel
      className="factory"
      testId="factory"
      title={FACTORY}
      summary={
        <span
          className="factory-summary"
          data-paused={snapshot?.paused ? "" : undefined}
          role="status"
        >
          {projects.length > 1 ? state : `${project.name}: ${state}`}
        </span>
      }
      summaryTestId="factory-summary"
      closeLabel="Close Software Factory"
      guard={guard}
      handle={handle}
      actions={
        <>
          {projects.length > 1 ? (
            <Select
              className="g-select factory-project"
              aria-label="Project"
              data-testid="factory-project"
              value={project.id}
              disabled={holding}
              data-tip={holding ? "Send or clear what you typed first" : undefined}
              onChange={(event) => onProject(event.currentTarget.value)}
            >
              {projects.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </Select>
          ) : null}
          {snapshot?.coordinator_chat_id ? (
            <>
              <button
                type="button"
                className="g-button g-button-ghost g-button-28"
                data-testid="project-pause"
                disabled={coordination.busy}
                data-tip={
                  snapshot.paused
                    ? "Let workers start, routines run and reports reach the coordinator again"
                    : "Stop new workers, routines and reports. Agents already working finish their turn."
                }
                onClick={() => void coordination.apply({ type: "pause", paused: !snapshot.paused })}
              >
                {snapshot.paused ? (
                  <>
                    <Play size={14} aria-hidden="true" /> Resume
                  </>
                ) : (
                  <>
                    <Pause size={14} aria-hidden="true" /> Pause
                  </>
                )}
              </button>
              <button
                type="button"
                className="g-button g-button-outline g-button-28"
                data-testid="project-open-coordinator"
                onClick={() => {
                  if (snapshot.coordinator_chat_id) onOpenChat(snapshot.coordinator_chat_id);
                }}
              >
                Open coordinator chat
              </button>
            </>
          ) : null}
        </>
      }
      under={
        <>
          <TaskBox
            onStarted={onOpenChat}
            project={project}
            snapshot={snapshot}
            coordination={coordination}
            defaultMode={defaultMode}
            focus={focusTask}
            onDirty={onDirty}
          />
          {error ? (
            <p role="alert" className="ui-error factory-error" data-testid="project-error">
              {error}
            </p>
          ) : null}
          {snapshot ? (
            <Tabs
              label={`${FACTORY}: ${project.name}`}
              base={base}
              value={tab}
              onChange={setTab}
              items={[
                { id: "board", label: "Board", count: counts.board, testId: "project-tab-board" },
                {
                  id: "agents",
                  label: "Agents",
                  count: counts.agents,
                  testId: "project-tab-agents",
                },
                {
                  id: "context",
                  label: "Context",
                  count: counts.context,
                  testId: "project-tab-context",
                },
                {
                  id: "decisions",
                  label: "Decisions",
                  count: counts.decisions,
                  testId: "project-tab-decisions",
                },
                {
                  id: "routines",
                  label: "Routines",
                  count: counts.routines,
                  testId: "project-tab-routines",
                },
              ]}
            />
          ) : null}
        </>
      }
      page={
        snapshot
          ? {
              className: "factory-page",
              role: "tabpanel",
              id: panelId(base),
              "aria-labelledby": tabId(base, tab),
            }
          : { className: "factory-page" }
      }
      onClose={onClose}
    >
      {snapshot === null ? (
        error ? null : (
          <p className="factory-loading" role="status" aria-busy="true">
            Reading the project
          </p>
        )
      ) : tab === "board" ? (
        <Board snapshot={snapshot} coordination={coordination} />
      ) : tab === "agents" ? (
        <Agents
          snapshot={snapshot}
          coordination={coordination}
          live={live}
          routes={routes}
          mode={mode}
          onOpenChat={onOpenChat}
          onSettings={onSettings}
        />
      ) : tab === "context" ? (
        <Context api={api} snapshot={snapshot} coordination={coordination} onDirty={onDirty} />
      ) : tab === "decisions" ? (
        <Decisions snapshot={snapshot} coordination={coordination} onDirty={onDirty} />
      ) : (
        <Routines snapshot={snapshot} coordination={coordination} />
      )}
    </OverlayPanel>
  );
}
