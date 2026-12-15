import { AgentMark, PixelLoader, StatusDot } from "@ghost/ui/graphite";
import { ChevronRight, Plus } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import type {
  AgentEntry,
  ConfigChoice,
  CoordinationMember,
  ProjectOverview,
  ProjectSummary,
} from "../../bindings";
import type { AppStore } from "../../lib/chat/appStore";
import type { Transport } from "../../lib/chat/transport";
import { stateLine } from "../../lib/dashboard";
import { errorMessage } from "../../lib/errors";
import { formatCount } from "../../lib/format";
import { agentLabel } from "../../lib/lineEdits";
import { ago } from "../../lib/plugins/format";
import { projectTone } from "../../lib/projectColors";
import { type ProjectEnvApi, projectEnvApi } from "../../lib/projectEnv";
import {
  type ActivityDay,
  activityDays,
  activityLabel,
  agentShares,
  chatMatches,
  formatShortDay,
  formatWhole,
  formatWorked,
  overviewSummary,
  type ProjectOverviewApi,
  projectChats,
  projectOverviewApi,
} from "../../lib/projectOverview";
import type { ProjectTab } from "../../lib/projectTabs";
import type { WorkspaceStore } from "../../lib/workspace";
import type { WorktreeRecoveryApi } from "../../lib/worktreeRecovery";
import { useClock } from "../chat/BackgroundTasks";
import { type OverlayHandle, OverlayPanel } from "../OverlayPanel";
import { Card, Row, Section } from "../settings/SettingsRow";
import { panelId, Tabs, tabId } from "../Tabs";
import { ProjectSettingsTab } from "./ProjectSettingsTab";
import { VariablesTab } from "./VariablesTab";
import "../settings/settings.css";
import "./project-panel.css";

/** What would be lost on each tab that holds an edit, in a sentence, or null. */
interface Unsaved {
  settings: string | null;
  variables: string | null;
}

/** Software Factory's line on a project's Overview: who is at work, or what it does. */
export function factoryLine(
  projectId: string,
  members: ReadonlyMap<string, CoordinationMember>,
  working: (chatId: string) => boolean,
): string {
  const own = [...members.values()].filter((member) => member.project_id === projectId);
  const coordinator = own.find((member) => member.role === "coordinator");
  if (!coordinator) return "Start one coordinator chat for this project and follow the team there.";
  const workers = own.filter((member) => member.role === "worker");
  const busy = workers.filter((member) => working(member.chat_id)).length;
  const lead = working(coordinator.chat_id)
    ? "The coordinator is at work"
    : "A coordinator plans this project's work";
  const crew =
    workers.length === 0
      ? "no workers yet"
      : `${workers.length} ${workers.length === 1 ? "worker" : "workers"}${busy > 0 ? `, ${busy} working` : ""}`;
  return `${lead}: ${crew}.`;
}

/**
 * A project's page (owner, 5 December 2026: "centralized dashboarding on every project ... every
 * chat that you made in that project, your most used harnesses. Just basic analytics"), its
 * variables and its settings: four tabs over the window in the shared frame (OverlayPanel), as the
 * Dashboard opens (owner, 26 November 2026), so the chats stay where they were behind it. Escape,
 * its close button, a click beside it or opening a chat close it; focus goes back to what opened
 * it. With a setting or a variable half written, closing asks first.
 */
export function ProjectPanel({
  app,
  workspace,
  project,
  transport,
  agents,
  overviewApi = projectOverviewApi,
  envApi = projectEnvApi,
  models,
  recoveryApi,
  profileId,
  members,
  initialTab = "Overview",
  onClose,
  onOpenChat,
  onNewChat,
  onLocated,
  onInstructions,
  onFactory,
}: {
  readonly app: AppStore;
  readonly workspace: WorkspaceStore;
  readonly project: ProjectSummary;
  readonly transport: Transport;
  /** The agents a project's new chats can start with, for its Settings tab. */
  readonly agents: readonly AgentEntry[] | null;
  readonly overviewApi?: ProjectOverviewApi;
  readonly envApi?: ProjectEnvApi;
  readonly models?: (agentId: string) => Promise<ConfigChoice[]>;
  readonly recoveryApi?: WorktreeRecoveryApi;
  readonly profileId?: string;
  /** Software Factory's coordinators and workers, by chat; empty while it is off. */
  readonly members?: ReadonlyMap<string, CoordinationMember>;
  readonly initialTab?: ProjectTab;
  /** Called once the panel has gone; the caller then unmounts it. */
  readonly onClose: () => void;
  readonly onOpenChat: (chatId: string) => void;
  readonly onNewChat: (project: ProjectSummary) => void;
  /** A folder was found, or a removed one came back: the chats are read again. */
  readonly onLocated?: () => Promise<void>;
  /** Opens a folder's agent instructions in Settings. */
  readonly onInstructions?: (folderId: string) => void;
  /** Opens Software Factory on this project; `task` puts the cursor in its task box. Absent while the experiment is off. */
  readonly onFactory?: (project: ProjectSummary, task: boolean) => void;
}) {
  const overlay = useRef<OverlayHandle | null>(null);
  const base = useId();
  const [tab, setTab] = useState<ProjectTab>(initialTab);
  // Settings mounts the first time it is opened, then stays, as Variables does from the start,
  // so a half-typed edit survives a look at another tab.
  const [settingsOpened, setSettingsOpened] = useState(initialTab === "Settings");
  const [overview, setOverview] = useState<ProjectOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [envCount, setEnvCount] = useState<number | null>(null);
  const unsaved = useRef<Unsaved>({ settings: null, variables: null });
  const removed = useRef(false);
  const choose = (next: ProjectTab) => {
    setTab(next);
    if (next === "Settings") setSettingsOpened(true);
  };
  // Leaving for a chat, a new chat, Settings or the factory goes through the overlay's own close,
  // so nothing typed is lost unasked.
  const leaveFor = (then: () => void) => overlay.current?.close(then);
  const guard = () => {
    if (removed.current) return null;
    const { settings, variables } = unsaved.current;
    // The question is asked where the edit is.
    if (settings !== null) choose("Settings");
    else if (variables !== null) choose("Variables");
    return settings ?? variables;
  };
  const onSettingsDirty = useCallback((words: string | null) => {
    unsaved.current.settings = words;
  }, []);
  const onVariablesDirty = useCallback((words: string | null) => {
    unsaved.current.variables = words;
  }, []);

  const read = useCallback(async () => {
    setError(null);
    try {
      setOverview(await overviewApi.read(project.id));
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }, [overviewApi, project.id]);
  useEffect(() => {
    void read();
  }, [read]);

  const listed = useSyncExternalStore(app.subscribe, app.getSnapshot).chats;
  const organization = useSyncExternalStore(
    workspace.subscribe,
    workspace.getSnapshot,
    workspace.getSnapshot,
  ).data;
  // Removed from its own Settings tab (or anywhere else): the page has nothing left to show.
  const exists =
    organization === null || organization.projects.some((entry) => entry.id === project.id);
  useEffect(() => {
    if (exists) return;
    removed.current = true;
    overlay.current?.close();
  }, [exists]);
  const coordinator = [...(members?.values() ?? [])].find(
    (member) => member.project_id === project.id && member.role === "coordinator",
  );
  const chats = projectChats(project.id, organization, listed, overview).filter(
    (entry) => entry.archived || members?.get(entry.chat.id)?.role !== "worker",
  );
  const now = useClock(true);
  const live = chats.filter((entry) => !entry.archived);
  const summary =
    overview === null
      ? `${formatWhole(live.length)} ${live.length === 1 ? "chat" : "chats"}`
      : overviewSummary(overview.chats, overview.active_this_week);
  const tone = projectTone(project.color);
  const running = new Set(
    (listed ?? []).filter((chat) => chat.status === "running").map((chat) => chat.id),
  );

  return (
    <OverlayPanel
      className="project-panel"
      testId="project-panel"
      size="page"
      title={
        <>
          {tone ? <span className="overlay-spot" data-tone={tone} aria-hidden="true" /> : null}
          <span className="project-panel-name">{project.name}</span>
        </>
      }
      summary={summary}
      summaryTestId="project-summary"
      closeLabel={`Close ${project.name}`}
      guard={guard}
      handle={overlay}
      actions={
        <button
          type="button"
          className="g-button g-button-outline g-button-28"
          data-testid="project-panel-new-chat"
          onClick={() => leaveFor(() => onNewChat(project))}
        >
          <Plus size={14} aria-hidden="true" />
          New chat
        </button>
      }
      under={
        <Tabs
          label={project.name}
          base={base}
          value={tab}
          onChange={choose}
          items={[
            { id: "Overview", label: "Overview", testId: "project-tab-overview" },
            {
              id: "Chats",
              label: "Chats",
              count: live.length > 0 ? live.length : null,
              testId: "project-tab-chats",
            },
            {
              id: "Variables",
              label: "Variables",
              count: envCount ? envCount : null,
              testId: "project-tab-variables",
            },
            { id: "Settings", label: "Settings", testId: "project-tab-settings" },
          ]}
        />
      }
      page={{
        className: "project-panel-page",
        role: "tabpanel",
        id: panelId(base),
        "aria-labelledby": tabId(base, tab),
      }}
      onClose={onClose}
    >
      {tab === "Overview" ? (
        <OverviewTab
          overview={overview}
          error={error}
          now={now}
          onRetry={() => void read()}
          onNewChat={() => leaveFor(() => onNewChat(project))}
          names={new Map((listed ?? []).map((chat) => [chat.agent_id, chat.agent_name]))}
          archived={chats.length - live.length}
          factory={
            onFactory
              ? {
                  line: factoryLine(project.id, members ?? new Map(), (id) => running.has(id)),
                  started: Boolean(coordinator),
                  open: (task) =>
                    leaveFor(() =>
                      coordinator ? onOpenChat(coordinator.chat_id) : onFactory(project, task),
                    ),
                }
              : null
          }
        />
      ) : tab === "Chats" ? (
        <ChatsTab
          chats={chats}
          now={now}
          onOpen={(chatId) => leaveFor(() => onOpenChat(chatId))}
          onNewChat={() => leaveFor(() => onNewChat(project))}
        />
      ) : null}
      {/* Kept while other tabs show, so a half-typed variable survives a look at the chats. */}
      <div hidden={tab !== "Variables"}>
        <VariablesTab
          projectId={project.id}
          projectName={project.name}
          api={envApi}
          onCount={setEnvCount}
          onDirty={onVariablesDirty}
        />
      </div>
      {settingsOpened ? (
        <div hidden={tab !== "Settings"}>
          <ProjectSettingsTab
            project={project}
            store={workspace}
            transport={transport}
            agents={agents}
            models={models}
            recoveryApi={recoveryApi}
            profileId={profileId}
            onLocated={onLocated}
            onInstructions={
              onInstructions ? (folderId) => leaveFor(() => onInstructions(folderId)) : undefined
            }
            onDirty={onSettingsDirty}
          />
        </div>
      ) : null}
    </OverlayPanel>
  );
}

/** Software Factory on a project's Overview, while the experiment is on. */
interface FactoryEntry {
  readonly line: string;
  /** Whether the project has a coordinator yet. */
  readonly started: boolean;
  readonly open: (task: boolean) => void;
}

function FactorySection({ factory }: { readonly factory: FactoryEntry }) {
  return (
    <Section title="Software Factory">
      <Card testId="project-factory">
        <Row
          title={factory.started ? "Coordinator and workers" : "Not started in this project"}
          setting="Software Factory"
          detail={factory.line}
        >
          <button
            type="button"
            className="g-button g-button-outline g-button-28"
            data-testid="project-factory-open"
            onClick={() => factory.open(!factory.started)}
          >
            {factory.started ? "Open coordinator chat" : "Give it a task"}
          </button>
        </Row>
      </Card>
    </Section>
  );
}

function OverviewTab({
  overview,
  error,
  now,
  names,
  archived,
  factory,
  onRetry,
  onNewChat,
}: {
  readonly overview: ProjectOverview | null;
  readonly error: string | null;
  readonly now: number;
  readonly names: ReadonlyMap<string, string>;
  /** Archived chats: the figure counts them, since their work was done; the Chats tab does not. */
  readonly archived: number;
  readonly factory: FactoryEntry | null;
  readonly onRetry: () => void;
  readonly onNewChat: () => void;
}) {
  const factorySection = factory ? <FactorySection factory={factory} /> : null;
  if (error !== null)
    return (
      <div className="project-panel-state" role="alert">
        <p className="ui-error">Couldn't read this project's activity. {error}</p>
        <button type="button" className="g-button g-button-outline g-button-28" onClick={onRetry}>
          Try again
        </button>
      </div>
    );
  if (overview === null)
    return (
      <div className="project-panel-state" role="status" aria-busy="true">
        <PixelLoader />
        <p>Reading this project's chats</p>
      </div>
    );
  if (overview.chats === 0)
    return (
      <div className="project-panel-overview">
        <div className="project-panel-state" data-testid="project-empty">
          <p className="project-panel-state-title">No chats in this project yet</p>
          <p>Its activity, agents and time worked show here once a chat runs.</p>
          <button
            type="button"
            className="g-button g-button-outline g-button-28"
            onClick={onNewChat}
          >
            <Plus size={14} aria-hidden="true" />
            New chat
          </button>
        </div>
        {factorySection}
      </div>
    );
  return (
    <div className="project-panel-overview" data-testid="project-overview">
      <dl className="project-panel-stats">
        <div>
          <dt>Chats</dt>
          <dd>{formatWhole(overview.chats)}</dd>
          <dd className="project-panel-stat-note">
            {overview.active_this_week > 0
              ? `${formatWhole(overview.active_this_week)} active this week`
              : "None active this week"}
            {archived > 0 ? `, ${formatWhole(archived)} archived` : null}
          </dd>
        </div>
        <div>
          <dt>Turns</dt>
          <dd>{formatWhole(overview.turns)}</dd>
        </div>
        <div>
          <dt>Time agents worked</dt>
          <dd>{formatWorked(overview.worked_ms)}</dd>
        </div>
        <div>
          <dt>Lines changed</dt>
          <dd>{formatWhole(overview.lines)}</dd>
          {overview.lines_complete ? null : (
            <dd className="project-panel-stat-note">Still counting the newest turns</dd>
          )}
        </div>
        <div>
          <dt>Tokens</dt>
          <dd title={`${formatWhole(overview.tokens)} tokens`}>{formatCount(overview.tokens)}</dd>
        </div>
      </dl>
      <div className="project-panel-cards">
        <section className="project-panel-card" aria-labelledby="project-agents-title">
          <h3 id="project-agents-title" className="project-panel-card-title">
            Agents
          </h3>
          <AgentsList overview={overview} names={names} />
        </section>
        <section className="project-panel-card" aria-labelledby="project-activity-title">
          <h3 id="project-activity-title" className="project-panel-card-title">
            Last 30 days
          </h3>
          <ActivityStrip days={activityDays(overview.activity, now)} />
        </section>
      </div>
      {factorySection}
    </div>
  );
}

function AgentsList({
  overview,
  names,
}: {
  readonly overview: ProjectOverview;
  readonly names: ReadonlyMap<string, string>;
}) {
  if (overview.agents.length === 0)
    return <p className="project-panel-card-empty">No turns yet.</p>;
  const shares = agentShares(overview.agents);
  return (
    <ol className="project-panel-agents" data-testid="project-agents">
      {overview.agents.map((agent, index) => {
        const name = agentLabel(agent.agent, names);
        const share = shares[index] ?? 0;
        return (
          <li key={agent.agent || "other"} className="project-panel-agent">
            <span className="project-panel-agent-mark" aria-hidden="true">
              <AgentMark agent={agent.agent || "generic"} size={16} />
            </span>
            <span className="project-panel-agent-name">{name}</span>
            <span className="project-panel-agent-facts">
              {formatWhole(agent.turns)} {agent.turns === 1 ? "turn" : "turns"} in{" "}
              {formatWhole(agent.chats)} {agent.chats === 1 ? "chat" : "chats"}
            </span>
            <span className="project-panel-agent-share">
              {share}%<span className="sr-only"> of the turns</span>
            </span>
            {/* The share above says it in words; the bar only draws it. */}
            <span className="project-panel-agent-bar" aria-hidden="true">
              <span style={{ inlineSize: `${share}%` }} />
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function ActivityStrip({ days }: { readonly days: readonly ActivityDay[] }) {
  const [tip, setTip] = useState<number | null>(null);
  const most = Math.max(1, ...days.map((day) => day.turns));
  const total = days.reduce((sum, day) => sum + day.turns, 0);
  const busiest = days.reduce<ActivityDay | null>(
    (best, day) => (day.turns > (best?.turns ?? 0) ? day : best),
    null,
  );
  const tipDay = tip === null ? undefined : days[tip];
  return (
    <div className="project-panel-activity">
      <p className="project-panel-activity-total">
        {formatWhole(total)} {total === 1 ? "turn" : "turns"}
      </p>
      <div
        className="project-panel-activity-strip"
        role="img"
        aria-label={
          busiest
            ? `${formatWhole(total)} turns in the last 30 days; the busiest day was ${formatShortDay(busiest.date)} with ${formatWhole(busiest.turns)}.`
            : "No turns in the last 30 days."
        }
        onPointerLeave={() => setTip(null)}
      >
        {days.map((day, index) => (
          <span
            key={day.date.getTime()}
            className="project-panel-activity-day"
            aria-hidden="true"
            onPointerEnter={() => setTip(index)}
          >
            <span
              className="project-panel-activity-bar"
              data-empty={day.turns === 0 ? "" : undefined}
              style={day.turns === 0 ? undefined : { blockSize: `${(day.turns / most) * 100}%` }}
            />
          </span>
        ))}
        {tipDay !== undefined && tip !== null ? (
          <span
            className="g-tooltip project-panel-activity-tip"
            aria-hidden="true"
            style={{ insetInlineStart: `${((tip + 0.5) / days.length) * 100}%` }}
          >
            {activityLabel(tipDay)}
          </span>
        ) : null}
      </div>
      <div className="project-panel-activity-axis" aria-hidden="true">
        <span>{days[0] ? formatShortDay(days[0].date) : ""}</span>
        <span>Today</span>
      </div>
    </div>
  );
}

function ChatsTab({
  chats,
  now,
  onOpen,
  onNewChat,
}: {
  readonly chats: ReturnType<typeof projectChats>;
  readonly now: number;
  readonly onOpen: (chatId: string) => void;
  readonly onNewChat: () => void;
}) {
  const [query, setQuery] = useState("");
  const [archived, setArchived] = useState(false);
  const archivedCount = chats.filter((entry) => entry.archived).length;
  const shown = chats.filter((entry) => (archived || !entry.archived) && chatMatches(entry, query));
  const searchId = useId();
  if (chats.length === 0)
    return (
      <div className="project-panel-state">
        <p className="project-panel-state-title">No chats in this project yet</p>
        <button type="button" className="g-button g-button-outline g-button-28" onClick={onNewChat}>
          <Plus size={14} aria-hidden="true" />
          New chat
        </button>
      </div>
    );
  return (
    <div className="project-panel-chats-page">
      <div className="project-panel-chats-bar">
        <label htmlFor={searchId} className="sr-only">
          Search this project's chats
        </label>
        <input
          id={searchId}
          type="search"
          className="g-input project-panel-chats-search"
          placeholder="Search chats"
          value={query}
          data-testid="project-chats-search"
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
        {archivedCount > 0 ? (
          <label className="project-panel-chats-archived">
            <input
              type="checkbox"
              role="switch"
              aria-checked={archived}
              className="g-switch"
              checked={archived}
              onChange={(event) => setArchived(event.currentTarget.checked)}
            />
            Archived ({archivedCount})
          </label>
        ) : null}
      </div>
      {shown.length === 0 ? (
        <p className="project-panel-card-empty" role="status">
          {query.trim() ? `No chat matches “${query.trim()}”.` : "No chats to show."}
        </p>
      ) : (
        <ul className="project-panel-chats" data-testid="project-chats">
          {shown.map((entry) => {
            const chat = entry.chat;
            const attention = chat.needs_attention;
            const failed = chat.status === "failed";
            return (
              <li key={chat.id}>
                <button
                  type="button"
                  className="project-panel-chat"
                  data-testid="project-chat"
                  onClick={() => onOpen(chat.id)}
                >
                  <span className="project-panel-chat-mark" aria-hidden="true">
                    <AgentMark agent={chat.agent_id} size={16} />
                  </span>
                  <span className="project-panel-chat-text">
                    <span className="project-panel-chat-title">
                      {chat.title ?? "New chat"}
                      {entry.archived ? (
                        <span className="project-panel-chat-tag">Archived</span>
                      ) : null}
                    </span>
                    <span className="project-panel-chat-meta">
                      {chat.agent_name} · {stateLine(chat)} · {ago(entry.lastActive, now)}
                    </span>
                  </span>
                  {attention || failed ? (
                    <span className="project-panel-chat-status">
                      <StatusDot
                        tone={attention ? "volt" : "red"}
                        label={attention ? "Needs you" : "Failed"}
                      />
                    </span>
                  ) : null}
                  <span className="project-panel-chat-turns">
                    {entry.turns > 0
                      ? `${formatWhole(entry.turns)} ${entry.turns === 1 ? "turn" : "turns"}`
                      : ""}
                  </span>
                  <ChevronRight className="project-panel-chat-go" size={14} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
