import { AgentMark, PixelLoader, StatusDot } from "@ghost/ui/graphite";
import { ChevronRight, Plus, Settings2 } from "lucide-react";
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import type { ProjectOverview, ProjectSummary } from "../../bindings";
import type { AppStore } from "../../lib/chat/appStore";
import { stateLine } from "../../lib/dashboard";
import { errorMessage } from "../../lib/errors";
import { formatCount } from "../../lib/format";
import { agentLabel } from "../../lib/lineEdits";
import { ago } from "../../lib/plugins/format";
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
import { EMPTY_WORKSPACE, type WorkspaceStore } from "../../lib/workspace";
import { useClock } from "../chat/BackgroundTasks";
import { DialogClose, showDialog } from "../chat/Modal";
import { EnvironmentTab } from "./EnvironmentTab";
import "../dashboard/dashboard.css";
import "./project-panel.css";

export type ProjectTab = "Overview" | "Chats" | "Environment";
const TABS: readonly ProjectTab[] = ["Overview", "Chats", "Environment"];

const noSubscribe = () => () => {};
const emptyWorkspace = () => EMPTY_WORKSPACE;

/**
 * A project's page (owner, 5 December 2026: "centralized dashboarding on every project ... every
 * chat that you made in that project, your most used harnesses. Just basic analytics"), and its
 * variables. It opens over the window in the Dashboard's frame and goes again, as the Dashboard
 * does (owner, 26 November 2026): the chats stay where they were behind it. Escape, its close
 * button, a click beside it or opening a chat close it; focus goes back to what opened it.
 */
export function ProjectPanel({
  app,
  workspace,
  project,
  overviewApi = projectOverviewApi,
  envApi = projectEnvApi,
  initialTab = "Overview",
  onClose,
  onOpenChat,
  onNewChat,
  onSettings,
}: {
  readonly app: AppStore;
  readonly workspace?: WorkspaceStore;
  readonly project: ProjectSummary;
  readonly overviewApi?: ProjectOverviewApi;
  readonly envApi?: ProjectEnvApi;
  readonly initialTab?: ProjectTab;
  /** Called once the panel has gone; the caller then unmounts it. */
  readonly onClose: () => void;
  readonly onOpenChat: (chatId: string) => void;
  readonly onNewChat: (project: ProjectSummary) => void;
  readonly onSettings: (project: ProjectSummary) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [closing, setClosing] = useState(false);
  const [tab, setTab] = useState<ProjectTab>(initialTab);
  const [overview, setOverview] = useState<ProjectOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [envCount, setEnvCount] = useState<number | null>(null);
  useLayoutEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (!node.open) showDialog(node);
    return () => node.close();
  }, []);
  const close = () => {
    const panel = dialog.current?.querySelector(".dashboard-panel");
    const moving = panel ? getComputedStyle(panel).animationName !== "none" : false;
    if (moving) setClosing(true);
    else onClose();
  };
  const leave = (then: () => void) => {
    then();
    onClose();
  };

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
    workspace?.subscribe ?? noSubscribe,
    workspace?.getSnapshot ?? emptyWorkspace,
    workspace?.getSnapshot ?? emptyWorkspace,
  ).data;
  const chats = projectChats(project.id, organization, listed, overview);
  const now = useClock(true);
  const live = chats.filter((entry) => !entry.archived);
  const summary =
    overview === null
      ? `${formatWhole(live.length)} ${live.length === 1 ? "chat" : "chats"}`
      : overviewSummary(overview.chats, overview.active_this_week);

  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    const index =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? TABS.length - 1
          : (TABS.indexOf(tab) + (event.key === "ArrowRight" ? 1 : -1) + TABS.length) % TABS.length;
    event.preventDefault();
    setTab(TABS[index] ?? "Overview");
    event.currentTarget.querySelectorAll<HTMLButtonElement>("button")[index]?.focus();
  };

  return createPortal(
    <dialog
      ref={dialog}
      className="g-root dashboard project-panel"
      data-testid="project-panel"
      data-closing={closing ? "" : undefined}
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClose={() => {
        if (!dialog.current?.open) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") event.stopPropagation();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div
        className="dashboard-panel project-panel-frame"
        onAnimationEnd={(event) => {
          if (closing && event.target === event.currentTarget) onClose();
        }}
      >
        <header className="dashboard-bar project-panel-bar">
          <div className="dashboard-head project-panel-head">
            <h2 id={title}>{project.name}</h2>
            <p data-testid="project-summary">{summary}</p>
          </div>
          <div className="project-panel-actions">
            <button
              type="button"
              className="g-button g-button-outline g-button-28"
              data-testid="project-panel-new-chat"
              onClick={() => leave(() => onNewChat(project))}
            >
              <Plus size={14} aria-hidden="true" />
              New chat
            </button>
            <button
              type="button"
              className="g-button g-button-ghost g-button-icon g-button-28"
              aria-label={`Settings for ${project.name}`}
              title="Project settings"
              onClick={() => leave(() => onSettings(project))}
            >
              <Settings2 size={16} aria-hidden="true" />
            </button>
            <DialogClose label={`Close ${project.name}`} onClick={close} />
          </div>
        </header>
        <div className="project-panel-tabs">
          <div
            className="context-panel-tabs"
            role="tablist"
            aria-label={project.name}
            onKeyDown={onTabKey}
          >
            {TABS.map((item) => (
              <button
                key={item}
                type="button"
                role="tab"
                id={`${title}-${item}`}
                aria-controls={`${title}-page`}
                aria-selected={tab === item}
                tabIndex={tab === item ? 0 : -1}
                data-testid={`project-tab-${item.toLowerCase()}`}
                onClick={() => setTab(item)}
              >
                {item}
                {item === "Chats" && live.length > 0 ? <small>{live.length}</small> : null}
                {item === "Environment" && envCount ? <small>{envCount}</small> : null}
              </button>
            ))}
          </div>
        </div>
        <div
          className="dashboard-page project-panel-page"
          id={`${title}-page`}
          role="tabpanel"
          aria-labelledby={`${title}-${tab}`}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users must be able to scroll the tab's page.
          tabIndex={0}
          data-autofocus=""
        >
          {tab === "Overview" ? (
            <OverviewTab
              overview={overview}
              error={error}
              now={now}
              onRetry={() => void read()}
              onNewChat={() => leave(() => onNewChat(project))}
              names={new Map((listed ?? []).map((chat) => [chat.agent_id, chat.agent_name]))}
              archived={chats.length - live.length}
            />
          ) : tab === "Chats" ? (
            <ChatsTab
              chats={chats}
              now={now}
              onOpen={(chatId) => leave(() => onOpenChat(chatId))}
              onNewChat={() => leave(() => onNewChat(project))}
            />
          ) : null}
          {/* Kept while other tabs show, so a half-typed variable survives a look at the chats. */}
          <div hidden={tab !== "Environment"}>
            <EnvironmentTab
              projectId={project.id}
              projectName={project.name}
              api={envApi}
              onCount={setEnvCount}
            />
          </div>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}

function OverviewTab({
  overview,
  error,
  now,
  names,
  archived,
  onRetry,
  onNewChat,
}: {
  readonly overview: ProjectOverview | null;
  readonly error: string | null;
  readonly now: number;
  readonly names: ReadonlyMap<string, string>;
  /** Archived chats: the figure counts them, since their work was done; the Chats tab does not. */
  readonly archived: number;
  readonly onRetry: () => void;
  readonly onNewChat: () => void;
}) {
  if (error !== null)
    return (
      <div className="project-state" role="alert">
        <p className="ui-error">Couldn't read this project's activity. {error}</p>
        <button type="button" className="g-button g-button-outline g-button-28" onClick={onRetry}>
          Try again
        </button>
      </div>
    );
  if (overview === null)
    return (
      <div className="project-state" role="status" aria-busy="true">
        <PixelLoader />
        <p>Reading this project's chats</p>
      </div>
    );
  if (overview.chats === 0)
    return (
      <div className="project-state" data-testid="project-empty">
        <p className="project-state-title">No chats in this project yet</p>
        <p>Its activity, agents and time worked show here once a chat runs.</p>
        <button type="button" className="g-button g-button-outline g-button-28" onClick={onNewChat}>
          <Plus size={14} aria-hidden="true" />
          New chat
        </button>
      </div>
    );
  return (
    <div className="project-overview" data-testid="project-overview">
      <dl className="project-stats">
        <div>
          <dt>Chats</dt>
          <dd>{formatWhole(overview.chats)}</dd>
          <dd className="project-stat-note">
            {overview.active_this_week > 0
              ? `${formatWhole(overview.active_this_week)} active this week`
              : "None active this week"}
            {/* A no-break space: a narrow column wraps before the number, never after it. */}
            {archived > 0 ? `, ${formatWhole(archived)} archived` : null}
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
            <dd className="project-stat-note">Still counting the newest turns</dd>
          )}
        </div>
        <div>
          <dt>Tokens</dt>
          <dd title={`${formatWhole(overview.tokens)} tokens`}>{formatCount(overview.tokens)}</dd>
        </div>
      </dl>
      <div className="project-sections">
        <section className="project-card" aria-labelledby="project-agents-title">
          <h3 id="project-agents-title" className="project-card-title">
            Agents
          </h3>
          <AgentsList overview={overview} names={names} />
        </section>
        <section className="project-card" aria-labelledby="project-activity-title">
          <h3 id="project-activity-title" className="project-card-title">
            Last 30 days
          </h3>
          <ActivityStrip days={activityDays(overview.activity, now)} />
        </section>
      </div>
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
  if (overview.agents.length === 0) return <p className="project-card-empty">No turns yet.</p>;
  const shares = agentShares(overview.agents);
  return (
    <ol className="project-agents" data-testid="project-agents">
      {overview.agents.map((agent, index) => {
        const name = agentLabel(agent.agent, names);
        const share = shares[index] ?? 0;
        return (
          <li key={agent.agent || "other"} className="project-agent">
            <span className="project-agent-mark" aria-hidden="true">
              <AgentMark agent={agent.agent || "generic"} size={16} />
            </span>
            <span className="project-agent-name">{name}</span>
            <span className="project-agent-facts">
              {formatWhole(agent.turns)} {agent.turns === 1 ? "turn" : "turns"} in{" "}
              {formatWhole(agent.chats)} {agent.chats === 1 ? "chat" : "chats"}
            </span>
            <span className="project-agent-share">
              {share}%<span className="sr-only"> of the turns</span>
            </span>
            {/* The share above says it in words; the bar only draws it. */}
            <span className="project-agent-bar" aria-hidden="true">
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
    <div className="project-activity">
      <p className="project-activity-total">
        {formatWhole(total)} {total === 1 ? "turn" : "turns"}
      </p>
      <div
        className="project-activity-strip"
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
            className="project-activity-day"
            aria-hidden="true"
            onPointerEnter={() => setTip(index)}
          >
            <span
              className="project-activity-bar"
              data-empty={day.turns === 0 ? "" : undefined}
              style={day.turns === 0 ? undefined : { blockSize: `${(day.turns / most) * 100}%` }}
            />
          </span>
        ))}
        {tipDay !== undefined && tip !== null ? (
          <span
            className="g-tooltip project-activity-tip"
            aria-hidden="true"
            style={{ insetInlineStart: `${((tip + 0.5) / days.length) * 100}%` }}
          >
            {activityLabel(tipDay)}
          </span>
        ) : null}
      </div>
      <div className="project-activity-axis" aria-hidden="true">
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
      <div className="project-state">
        <p className="project-state-title">No chats in this project yet</p>
        <button type="button" className="g-button g-button-outline g-button-28" onClick={onNewChat}>
          <Plus size={14} aria-hidden="true" />
          New chat
        </button>
      </div>
    );
  return (
    <div className="project-chats-page">
      <div className="project-chats-bar">
        <label htmlFor={searchId} className="sr-only">
          Search this project's chats
        </label>
        <input
          id={searchId}
          type="search"
          className="g-input project-chats-search"
          placeholder="Search chats"
          value={query}
          data-testid="project-chats-search"
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
        {archivedCount > 0 ? (
          <label className="project-chats-archived">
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
        <p className="project-card-empty" role="status">
          {query.trim() ? `No chat matches “${query.trim()}”.` : "No chats to show."}
        </p>
      ) : (
        <ul className="project-chats" data-testid="project-chats">
          {shown.map((entry) => {
            const chat = entry.chat;
            const attention = chat.needs_attention;
            const failed = chat.status === "failed";
            return (
              <li key={chat.id}>
                <button
                  type="button"
                  className="project-chat"
                  data-testid="project-chat"
                  onClick={() => onOpen(chat.id)}
                >
                  <span className="project-chat-mark" aria-hidden="true">
                    <AgentMark agent={chat.agent_id} size={16} />
                  </span>
                  <span className="project-chat-text">
                    <span className="project-chat-title">
                      {chat.title ?? "New chat"}
                      {entry.archived ? <span className="project-chat-tag">Archived</span> : null}
                    </span>
                    <span className="project-chat-meta">
                      {chat.agent_name} · {stateLine(chat)} · {ago(entry.lastActive, now)}
                    </span>
                  </span>
                  {attention || failed ? (
                    <span className="project-chat-status">
                      <StatusDot
                        tone={attention ? "volt" : "red"}
                        label={attention ? "Needs you" : "Failed"}
                      />
                    </span>
                  ) : null}
                  <span className="project-chat-turns">
                    {entry.turns > 0
                      ? `${formatWhole(entry.turns)} ${entry.turns === 1 ? "turn" : "turns"}`
                      : ""}
                  </span>
                  <ChevronRight className="project-chat-go" size={14} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
