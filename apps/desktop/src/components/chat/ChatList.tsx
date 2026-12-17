import { AgentMark, PixelLoader, StatusDot } from "@ghost/ui/graphite";
import {
  Archive,
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  Factory,
  Folder,
  FolderOpen,
  FolderPlus,
  LayoutDashboard,
  Pin,
  Plus,
  Search,
  SlidersHorizontal,
  SquarePen,
  Workflow,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type {
  ChatSummary,
  CoordinationMember,
  ProjectSummary,
  WorkspaceSnapshot,
} from "../../bindings";
import { folderStateLabel, shortAgo, statusWord } from "../../lib/chat/present";
import { memberWords } from "../../lib/factory";
import { type ProjectTab, projectMenuItems } from "../../lib/projectTabs";
import { useDashboardButton } from "../dashboard/useDashboardButton";
import { RowMenu, type RowMenuHandle } from "../RowMenu";
import { commandKey, Keys } from "./Keys";

export function projectsOf(
  chats: readonly ChatSummary[],
): { folder: string; chats: ChatSummary[] }[] {
  const projects = new Map<string, ChatSummary[]>();
  for (const chat of chats) {
    const list = projects.get(chat.folder) ?? [];
    list.push(chat);
    projects.set(chat.folder, list);
  }
  return [...projects].map(([folder, list]) => ({ folder, chats: list }));
}

/**
 * The chats the sidebar's list shows, top to bottom: each open project's chats, in the order they
 * are drawn. Folded projects and a folded section show none. The "Needs you" rows repeat chats
 * that are also in this list, so they are not counted twice.
 */
export function visibleChatIds(
  projects: readonly { readonly folder: string; readonly chats: readonly ChatSummary[] }[],
  folded: ReadonlySet<string>,
  sectionFolded: boolean,
): string[] {
  if (sectionFolded) return [];
  return projects.flatMap((project) =>
    folded.has(project.folder) ? [] : project.chats.map((chat) => chat.id),
  );
}

/**
 * Which chat Ctrl+1 to Ctrl+9 (Cmd on macOS) opens: 0 for the first. The physical digit key
 * counts too, for layouts whose digits need Shift. `null` for any other key or while composing.
 */
export function chatShortcutIndex(event: {
  readonly key: string;
  readonly code: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly isComposing: boolean;
}): number | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing) return null;
  const digit = /^Digit([1-9])$/.exec(event.code)?.[1] ?? /^[1-9]$/.exec(event.key)?.[0];
  return digit === undefined ? null : Number(digit) - 1;
}

/** A chat whose agent is at work now, as its row's loader says. */
function working(chat: ChatSummary): boolean {
  return chat.status === "running" || chat.status === "starting";
}

/** The most chats the collapsed rail holds; the Dashboard has every one. */
export const RAIL_CHATS = 8;

/**
 * The chats the collapsed rail keeps in view: those that need you, then those at work, then those
 * that failed or lost their folder, each in the list's own order; and the open chat, always, last
 * when it asks for nothing.
 */
export function railChats(
  chats: readonly ChatSummary[],
  selected: string | null,
  limit = RAIL_CHATS,
): ChatSummary[] {
  const rank = (chat: ChatSummary): number | null =>
    chat.needs_attention
      ? 0
      : working(chat)
        ? 1
        : chat.status === "failed" || folderStateLabel(chat.folder_state) !== null
          ? 2
          : null;
  const open = chats.find((chat) => chat.id === selected && rank(chat) === null);
  const asking = chats
    .map((chat, index) => ({ chat, index, rank: rank(chat) }))
    .filter(
      (entry): entry is { chat: ChatSummary; index: number; rank: number } => entry.rank !== null,
    )
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.chat);
  if (open === undefined) return asking.slice(0, limit);
  // The open chat keeps its place even when more ask than the rail holds.
  const others = asking.filter((chat) => chat.id !== open.id).slice(0, limit - 1);
  return [...others, open];
}

export function projectName(folder: string): string {
  const parts = folder.split(/[\\/]/).filter((part) => part !== "");
  return parts[parts.length - 1] ?? folder;
}

/**
 * A sidebar with nothing to show yet waits this long before it draws placeholder rows: a list
 * that answers at once must never flash them.
 */
export const SKELETON_AFTER_MS = 150;
/** The lists are this late before the sidebar says, quietly, what the app is doing. */
export const OPENING_NOTE_AFTER_MS = 2000;

/** Whether `on` has held for `ms` without a break. */
function useHeldFor(on: boolean, ms: number): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!on) {
      setHeld(false);
      return;
    }
    const timer = setTimeout(() => setHeld(true), ms);
    return () => clearTimeout(timer);
  }, [on, ms]);
  return on && held;
}

/**
 * The sidebar before its first list, on a launch with nothing kept from the last one: two projects
 * and their chats as bars of the rows' own size. It says nothing and is not read out; the section
 * around it is marked busy.
 */
function SidebarSkeleton() {
  return (
    <ul className="chat-skeleton" aria-hidden="true" data-testid="chats-skeleton">
      <li data-project="" />
      <li />
      <li />
      <li />
      <li data-project="" />
      <li />
    </ul>
  );
}

/** How long a chat that just appeared keeps its arrival mark: its row's rise, with room to spare. */
const ARRIVAL_MS = 700;

/**
 * The chats that appeared after the list first showed, each for ARRIVAL_MS, so their rows rise in
 * once (motion.css) while the rows already there never move. Measured before paint, so a new row's
 * first frame is already its arrival's first frame.
 */
export function useArrivals(ids: readonly string[] | null): ReadonlySet<string> {
  const known = useRef<Set<string> | null>(null);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const [arrived, setArrived] = useState<ReadonlySet<string>>(() => new Set());
  const key = ids === null ? null : ids.join("\n");
  // biome-ignore lint/correctness/useExhaustiveDependencies: The ids are read through their key.
  useLayoutEffect(() => {
    if (ids === null) return;
    if (known.current === null) {
      known.current = new Set(ids);
      return;
    }
    const seen = known.current;
    const fresh = ids.filter((id) => !seen.has(id));
    if (fresh.length === 0) return;
    for (const id of fresh) seen.add(id);
    setArrived((current) => new Set([...current, ...fresh]));
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      setArrived((current) => {
        const next = new Set(current);
        for (const id of fresh) next.delete(id);
        return next;
      });
    }, ARRIVAL_MS);
    timers.current.add(timer);
  }, [key]);
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending) clearTimeout(timer);
    };
  }, []);
  return arrived;
}

/** The time now, to the minute: the rows' "4m" and "2h" move on without a render a second. */
function useMinute(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/**
 * New chat and Search share the first row. The workspace tools stay above the scrolling list
 * of chats waiting on you, projects with their chats, and the way to the archive.
 */
export function ChatList({
  active = true,
  chats,
  error,
  selected,
  onSelect,
  onNewChat,
  organization,
  createdProjectId,
  onNewProject,
  onProjectNewChat,
  onProjectOpen,
  onProjectRemove,
  onCustomize,
  dashboardOpen = false,
  onDashboard,
  onAutomations,
  onChatOptions,
  archived = false,
  onShowArchived,
  onSearch,
  onFactory,
  factoryOpen = false,
  members,
  opening = false,
  onRetry,
  rail = false,
}: {
  readonly active?: boolean;
  readonly chats: readonly ChatSummary[] | null;
  readonly error: string | null;
  /**
   * The database has not answered with the lists yet: `chats` is what the last launch kept, or
   * nothing. The rows read as they will; only a wait long enough to notice is mentioned.
   */
  readonly opening?: boolean;
  /** Reads the lists again, for the error's Retry. */
  readonly onRetry?: () => void;
  /**
   * The sidebar is folded to its rail: the chats that ask for something stand there as marks
   * (`railChats`), since the projects' rows are not drawn.
   */
  readonly rail?: boolean;
  readonly selected: string | null;
  readonly onSelect: (chatId: string) => void;
  readonly onNewChat: () => void;
  readonly organization?: WorkspaceSnapshot | null;
  readonly createdProjectId?: string | null;
  readonly onNewProject?: () => void;
  readonly onProjectNewChat?: (project: ProjectSummary) => void;
  /**
   * Opens the project's page on a tab: its overview, its chats, its variables and secrets, its
   * settings. Its name opens it; its menu opens each tab.
   */
  readonly onProjectOpen?: (project: ProjectSummary, tab?: ProjectTab) => void;
  /** Removes a project from the workspace (its menu's last entry). */
  readonly onProjectRemove?: (project: ProjectSummary) => void;
  readonly onCustomize?: () => void;
  /**
   * Opens the Dashboard; the row counts the chats whose agent works now, after a volt dot while
   * one needs you.
   */
  readonly onDashboard?: () => void;
  /** The Dashboard is open over the window (its button says so to assistive technology). */
  readonly dashboardOpen?: boolean;
  /** Opens the automations: tasks a webhook from GitHub, CI or a monitor starts (Settings > Remote). */
  readonly onAutomations?: () => void;
  readonly onChatOptions?: (chat: ChatSummary) => void;
  readonly archived?: boolean;
  readonly onShowArchived?: () => void;
  readonly onSearch?: () => void;
  /**
   * Software Factory (an experiment): opens it over the window, on a project or, from its own row,
   * on the open chat's. Absent while the experiment is off, and then nothing of it shows here.
   */
  readonly onFactory?: (project: ProjectSummary | null) => void;
  /** Software Factory is open over the window (its row says so to assistive technology). */
  readonly factoryOpen?: boolean;
  /** Membership groups each project's running workers under its coordinator. */
  readonly members?: ReadonlyMap<string, CoordinationMember>;
}) {
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const [sectionFolded, setSectionFolded] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const revealed = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!createdProjectId || createdProjectId === revealed.current || archived || rail) return;
    if (sectionFolded || query) {
      setSectionFolded(false);
      setQuery("");
      return;
    }
    revealed.current = createdProjectId;
    sectionRef.current?.scrollIntoView({ block: "start" });
  }, [createdProjectId, archived, rail, sectionFolded, query]);
  const fold = (folder: string, folded: boolean) =>
    setFolded((current) => {
      if (current.has(folder) === folded) return current;
      const next = new Set(current);
      if (folded) next.add(folder);
      else next.delete(folder);
      return next;
    });
  const search = useRef<HTMLInputElement>(null);
  const dashboardButton = useDashboardButton(dashboardOpen);
  const now = useMinute();
  const all = chats ?? [];
  const arrived = useArrivals(chats === null ? null : chats.map((chat) => chat.id));
  const unanswered = opening && error === null;
  const skeleton = useHeldFor(unanswered && chats === null, SKELETON_AFTER_MS);
  const late = useHeldFor(unanswered, OPENING_NOTE_AFTER_MS);
  // The rows that take the placeholders' place ease in once, so the swap is not a cut.
  const followsSkeleton = useRef(false);
  if (skeleton) followsSkeleton.current = true;
  // Workers stay in the global activity count. Project navigation, its numeric
  // shortcuts and the folded rail all use the same coordinator row.
  const teams = new Map<string, { busy: number; attention: boolean; failed: boolean }>();
  for (const chat of all) {
    const worker = members?.get(chat.id);
    if (worker?.role !== "worker") continue;
    const team = teams.get(worker.project_id) ?? { busy: 0, attention: false, failed: false };
    if (working(chat)) team.busy++;
    team.attention ||= chat.needs_attention;
    team.failed ||= chat.status === "failed" || chat.status === "auth_required";
    teams.set(worker.project_id, team);
  }
  const rows =
    archived || !members?.size
      ? all
      : all.flatMap((chat) => {
          const member = members.get(chat.id);
          if (!member) return [chat];
          if (member.role === "worker") return [];
          const team = teams.get(member.project_id);
          if (!team) return [chat];
          const status: ChatSummary["status"] =
            working(chat) || chat.status === "failed"
              ? chat.status
              : team.busy
                ? "running"
                : team.failed
                  ? "failed"
                  : chat.status;
          return [{ ...chat, status, needs_attention: chat.needs_attention || team.attention }];
        });
  const filtered = rows.filter((chat) =>
    `${chat.title ?? "New chat"} ${chat.folder} ${chat.agent_name}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  const membership = new Map(organization?.chats.map((entry) => [entry.chat.id, entry]));
  const projects = organization
    ? [...organization.projects]
        // Leave other pickers alone. UUIDv7 breaks ties within a millisecond.
        .sort((a, b) => b.created_at - a.created_at || b.id.localeCompare(a.id))
        .map((project) => ({
          folder: project.id,
          name: project.name,
          color: project.color,
          project,
          chats: filtered
            .filter((chat) => membership.get(chat.id)?.project_id === project.id)
            .sort(
              (a, b) =>
                Number(membership.get(b.id)?.pinned) - Number(membership.get(a.id)?.pinned) ||
                Number(members?.get(b.id)?.role === "coordinator") -
                  Number(members?.get(a.id)?.role === "coordinator"),
            ),
        }))
        .filter(
          (project) =>
            !query ||
            project.chats.length > 0 ||
            project.name.toLowerCase().includes(query.toLowerCase()),
        )
    : projectsOf(filtered).map((project) => ({
        ...project,
        name: projectName(project.folder),
        color: null,
        project: null,
      }));
  const waiting = filtered.filter((chat) => chat.needs_attention);
  // A coordinator can be archived. Keep outstanding approvals reachable until replaced.
  if (!archived && !query && members?.size) {
    const present = new Set(
      rows
        .map((chat) => members.get(chat.id))
        .filter((m) => m?.role === "coordinator")
        .map((m) => m?.project_id),
    );
    for (const chat of all) {
      const member = members.get(chat.id);
      if (chat.needs_attention && member?.role === "worker" && !present.has(member.project_id))
        waiting.push(chat);
    }
  }
  const visible = visibleChatIds(projects, folded, sectionFolded);
  const shortcuts = useRef(visible);
  shortcuts.current = visible;
  useEffect(() => {
    if (!active) return;
    const keys = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !(event.metaKey || event.ctrlKey) || event.altKey) return;
      // Like Ctrl+J, none of these acts behind an open dialog (the Dashboard, the palette, a
      // sheet): what they open would land unseen under it.
      if (document.querySelector("dialog[open]")) return;
      const index = chatShortcutIndex(event);
      if (index !== null) {
        const chatId = shortcuts.current[index];
        if (chatId === undefined) return;
        event.preventDefault();
        onSelect(chatId);
      } else if (event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (onSearch) onSearch();
        else setSearching(true);
      } else if (event.key.toLowerCase() === "n") {
        event.preventDefault();
        onNewChat();
      }
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [onNewChat, onSearch, onSelect, active]);
  useEffect(() => {
    if (searching) search.current?.focus();
  }, [searching]);
  const section = archived ? "Archived" : "Projects";
  const busy = chats?.filter((chat) => chat.status === "running").length ?? 0;
  const needing = chats?.filter((chat) => chat.needs_attention).length ?? 0;
  const railed = rail ? railChats(rows, selected) : [];
  const dashboardWords = [
    "Dashboard",
    needing > 0 ? `${needing} ${needing === 1 ? "needs" : "need"} you` : null,
    busy > 0 ? `${busy} working` : null,
  ]
    .filter(Boolean)
    .join(", ");
  // Software Factory's row counts its coordinators and workers at work, as the Dashboard's does.
  const factoryBusy = all.filter((chat) => members?.has(chat.id) && working(chat)).length;
  const factoryWords =
    factoryBusy > 0 ? `Software Factory, ${factoryBusy} working` : "Software Factory";
  // The project the open chat is in: Software Factory's row opens on it.
  const selectedProject =
    organization?.projects.find(
      (project) => project.id === membership.get(selected ?? "")?.project_id,
    ) ?? null;
  return (
    <nav aria-label="Chats" className="chat-navigation" data-testid="chat-list">
      <div className="chat-nav-actions">
        <button
          type="button"
          className="g-button chat-nav-shortcut chat-nav-create"
          data-testid="new-chat-button"
          data-tour="new-chat"
          aria-label="New chat"
          aria-keyshortcuts="Control+N Meta+N"
          data-tip={`New chat (${commandKey()} N)`}
          onClick={onNewChat}
        >
          <SquarePen size={16} />
          <span>New chat</span>
        </button>
        {/* This hint is separate from the button's spoken and voice-control name. */}
        <Keys keys={[commandKey(), "N"]} />
        <button
          type="button"
          className="g-button g-button-outline g-button-icon chat-nav-shortcut chat-nav-search"
          data-tour="search"
          aria-label="Search"
          aria-keyshortcuts="Control+K Meta+K"
          data-tip={`Search (${commandKey()} K)`}
          onClick={() => (onSearch ? onSearch() : setSearching((value) => !value))}
          aria-expanded={onSearch ? undefined : searching}
        >
          <Search size={16} />
        </button>
        {onDashboard ? (
          <button
            ref={dashboardButton}
            type="button"
            className="chat-nav-action"
            onClick={onDashboard}
            data-testid="dashboard-button"
            data-tour="dashboard"
            aria-haspopup="dialog"
            aria-expanded={dashboardOpen}
            aria-label={dashboardWords}
            data-tip={dashboardWords}
          >
            <LayoutDashboard size={16} />
            <span>Dashboard</span>
            {needing > 0 || busy > 0 ? (
              <span className="chat-nav-count" aria-hidden="true">
                {needing > 0 ? <StatusDot tone="volt" /> : null}
                {busy > 0 ? busy : null}
              </span>
            ) : null}
          </button>
        ) : null}
        {onFactory ? (
          <button
            type="button"
            className="chat-nav-action"
            onClick={(event) => {
              // WebKit does not focus a clicked button; the factory hands focus back to it.
              event.currentTarget.focus();
              onFactory(selectedProject);
            }}
            data-testid="factory-button"
            data-tour="software-factory"
            aria-haspopup="dialog"
            aria-expanded={factoryOpen}
            aria-label={factoryWords}
            data-tip={factoryWords}
          >
            <Factory size={16} />
            <span>Software Factory</span>
            {factoryBusy > 0 ? (
              <span className="chat-nav-count" aria-hidden="true">
                {factoryBusy}
              </span>
            ) : null}
          </button>
        ) : null}
        {onAutomations ? (
          <button
            type="button"
            className="chat-nav-action"
            onClick={onAutomations}
            data-testid="automations-button"
            data-tour="automations"
            aria-label="Automations"
            data-tip="Automations"
          >
            <Workflow size={16} />
            <span>Automations</span>
          </button>
        ) : null}
        {onCustomize ? (
          <button
            type="button"
            className="chat-nav-action"
            onClick={onCustomize}
            data-testid="customize-button"
            data-tour="customize"
            aria-label="Customize"
            data-tip="Customize"
          >
            <SlidersHorizontal size={16} />
            <span>Customize</span>
          </button>
        ) : null}
        {searching ? (
          <input
            ref={search}
            className="g-input chat-sidebar-search"
            aria-label="Search chats"
            placeholder="Find a chat…"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                setSearching(false);
                setQuery("");
              }
            }}
          />
        ) : null}
      </div>
      {railed.length > 0 ? (
        <ul className="chat-rail" aria-label="Chats at work">
          {railed.map((chat) => (
            <li key={chat.id}>
              <RailChat chat={chat} selected={chat.id === selected} onSelect={onSelect} />
            </li>
          ))}
        </ul>
      ) : null}
      {error !== null ? (
        <p role="alert" className="ui-error chat-sidebar-error" data-testid="chats-error">
          <span>{error}</span>
          {onRetry ? (
            <button type="button" className="g-button g-button-ghost g-button-24" onClick={onRetry}>
              Retry
            </button>
          ) : null}
        </p>
      ) : null}
      {late ? (
        <p role="status" className="chat-sidebar-empty" data-testid="chats-opening">
          Finishing the last session
        </p>
      ) : null}
      <div className="chat-project-scroll">
        {waiting.length > 0 ? (
          <section className="chat-attention" aria-label="Needs you">
            <h2 className="chat-section-label">
              <span className="chat-section-title">Needs you</span>
              <span className="chat-section-count">{waiting.length}</span>
            </h2>
            {waiting.map((chat) => (
              <button
                key={chat.id}
                type="button"
                className="chat-attention-row"
                onClick={() => onSelect(chat.id)}
              >
                <span className="chat-attention-mark">
                  <StatusDot tone="volt" />
                </span>
                <span>
                  {chat.title ?? "New chat"}
                  <small>
                    {" · "}
                    {organization?.projects.find(
                      (project) => project.id === membership.get(chat.id)?.project_id,
                    )?.name ?? projectName(chat.folder)}
                  </small>
                </span>
              </button>
            ))}
          </section>
        ) : null}
        <section
          ref={sectionRef}
          className="chat-project-section"
          aria-label={section}
          aria-busy={unanswered && chats === null ? true : undefined}
        >
          <h2 className="chat-section-label" data-tour={archived ? undefined : "projects"}>
            <button
              type="button"
              className="chat-section-toggle"
              aria-expanded={!sectionFolded}
              onClick={() => setSectionFolded((value) => !value)}
            >
              <span className="chat-section-title">{section}</span>
              <ChevronDown className="chat-section-chevron" size={12} aria-hidden="true" />
            </button>
            {onNewProject && !archived ? (
              <button
                type="button"
                className="g-button g-button-ghost g-button-icon g-button-24 chat-section-action"
                title="New project"
                aria-label="New project"
                onClick={onNewProject}
              >
                <FolderPlus size={16} aria-hidden="true" />
              </button>
            ) : null}
          </h2>
          {sectionFolded ? null : (
            <>
              {chats !== null && all.length === 0 && (archived || projects.length === 0) ? (
                archived ? (
                  <p className="chat-sidebar-empty">No archived chats.</p>
                ) : (
                  // A new profile: what a project is, and the one way to make one.
                  <div className="chat-sidebar-start" data-testid="chats-empty">
                    <p>No projects yet</p>
                    <p className="chat-sidebar-start-note">
                      A project is a folder your agents work in. It and its chats will appear here.
                    </p>
                    {onNewProject ? (
                      <button
                        type="button"
                        className="g-button g-button-outline g-button-28"
                        onClick={onNewProject}
                      >
                        <Plus size={14} aria-hidden="true" />
                        New project
                      </button>
                    ) : null}
                  </div>
                )
              ) : null}
              {query && filtered.length === 0 ? (
                <p className="chat-sidebar-empty">No chats match “{query}”.</p>
              ) : null}
              {skeleton ? <SidebarSkeleton /> : null}
              <ul
                className="chat-projects"
                data-settled={followsSkeleton.current && chats !== null ? "" : undefined}
              >
                {projects.map((project) => {
                  const open = !folded.has(project.folder);
                  return (
                    <li key={project.folder}>
                      <ProjectHeading
                        name={project.name}
                        folder={project.folder}
                        project={project.project}
                        chats={project.chats}
                        open={open}
                        archived={archived}
                        onFold={(folded) => fold(project.folder, folded)}
                        onOpen={onProjectOpen}
                        onNewChat={onProjectNewChat}
                        onRemove={onProjectRemove}
                        onFactory={onFactory}
                      />
                      {open ? (
                        <ul className="chat-chats">
                          {project.chats.map((chat) => (
                            <li
                              key={chat.id}
                              className="chat-row-container"
                              data-arrived={arrived.has(chat.id) ? "" : undefined}
                              // A right-click opens what the row's ... opens, as people expect of a list.
                              onContextMenu={
                                onChatOptions
                                  ? (event) => {
                                      event.preventDefault();
                                      onChatOptions(chat);
                                    }
                                  : undefined
                              }
                            >
                              <ChatRow
                                chat={chat}
                                selected={chat.id === selected}
                                onSelect={onSelect}
                                shortcut={visible.indexOf(chat.id)}
                                member={members?.get(chat.id)}
                                workerCount={
                                  members?.get(chat.id)?.role === "coordinator"
                                    ? teams.get(project.folder)?.busy
                                    : undefined
                                }
                                pinned={membership.get(chat.id)?.pinned === true}
                                now={now}
                              />
                              {onChatOptions ? (
                                <button
                                  type="button"
                                  className="g-button g-button-ghost g-button-icon g-button-24 chat-row-menu"
                                  aria-label={`Options for ${chat.title ?? "New chat"}`}
                                  onClick={() => onChatOptions(chat)}
                                >
                                  <Ellipsis size={14} />
                                </button>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {onShowArchived ? (
            <button type="button" className="chat-see-all" onClick={onShowArchived}>
              {archived ? <ArrowLeft size={16} /> : <Archive size={16} />}
              {archived ? "Back to projects" : "Archived chats"}
            </button>
          ) : null}
        </section>
      </div>
    </nav>
  );
}

/**
 * One chat in the collapsed rail: its agent's mark in the nav's column, wearing on its shoulder what
 * its row shows at its end (a volt dot while it needs you, red when it failed, the loader while it
 * works). Its title is its tip; its name says the title and how it stands.
 */
function RailChat({
  chat,
  selected,
  onSelect,
}: {
  readonly chat: ChatSummary;
  readonly selected: boolean;
  readonly onSelect: (chatId: string) => void;
}) {
  const folder = folderStateLabel(chat.folder_state);
  const title = chat.title ?? "New chat";
  const state = chat.needs_attention
    ? "waiting for your answer"
    : (folder ?? statusWord(chat.status).toLowerCase());
  return (
    <button
      type="button"
      className="chat-rail-chat"
      aria-current={selected}
      aria-label={`${title}, ${chat.agent_name}, ${state}`}
      data-tip={title}
      data-testid="rail-chat"
      data-test-chat-id={chat.id}
      onClick={() => onSelect(chat.id)}
    >
      <span className="chat-rail-mark" aria-hidden="true">
        <AgentMark agent={chat.agent_id} size={16} />
        {chat.needs_attention ? (
          <StatusDot tone="volt" />
        ) : chat.status === "failed" || folder !== null ? (
          <StatusDot tone="red" />
        ) : working(chat) ? (
          <PixelLoader size={12} tempo="tool" />
        ) : null}
      </span>
    </button>
  );
}

/**
 * The folder folds the chats. The name opens the project and the arrow beside it opens its menu.
 * Left and Right on the name fold and unfold. A right-click opens the same menu as the arrow.
 */
function ProjectHeading({
  name,
  folder,
  project,
  chats,
  open,
  archived,
  onFold,
  onOpen,
  onNewChat,
  onRemove,
  onFactory,
}: {
  readonly name: string;
  readonly folder: string;
  /** The project, where the workspace is read; without it the heading only folds. */
  readonly project: ProjectSummary | null;
  readonly chats: readonly ChatSummary[];
  readonly open: boolean;
  readonly archived: boolean;
  readonly onFold: (folded: boolean) => void;
  readonly onOpen?: (project: ProjectSummary, tab?: ProjectTab) => void;
  readonly onNewChat?: (project: ProjectSummary) => void;
  readonly onRemove?: (project: ProjectSummary) => void;
  readonly onFactory?: (project: ProjectSummary | null) => void;
}) {
  const menu = useRef<RowMenuHandle>(null);
  const page = project && onOpen ? (tab?: ProjectTab) => onOpen(project, tab) : null;
  const items = projectMenuItems({
    project,
    archived,
    open: page,
    factory: onFactory,
    remove: onRemove,
  });
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a right-click opens what the heading's own menu button opens, and the keyboard reaches that button.
    <div
      className="chat-project-heading"
      data-open={open ? "" : undefined}
      data-tour={archived ? undefined : "project-page"}
      onContextMenu={
        items.length > 0
          ? (event) => {
              event.preventDefault();
              menu.current?.open();
            }
          : undefined
      }
    >
      {/* The folder doubles as the fold control. Its name opens the project. */}
      <button
        type="button"
        className="chat-project-fold"
        aria-label={`Chats in ${name}`}
        aria-expanded={open}
        data-tip={open ? "Fold" : "Unfold"}
        data-testid="project-fold"
        onClick={() => onFold(open)}
      >
        {open ? <FolderOpen size={16} /> : <Folder size={16} />}
        <ChevronRight className="chat-project-chevron" size={14} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="chat-project-name"
        title={page ? `Open ${name}` : folder}
        aria-keyshortcuts={items.length > 0 ? "Alt+ArrowDown" : undefined}
        aria-expanded={page ? undefined : open}
        data-testid="project-open"
        onClick={(event) => {
          // WebKit does not focus a clicked button; the page hands focus back to it on close.
          event.currentTarget.focus();
          if (page) page();
          else onFold(open);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft" && open) {
            event.preventDefault();
            onFold(true);
          } else if (event.key === "ArrowRight" && !open) {
            event.preventDefault();
            onFold(false);
          } else if (event.altKey && event.key === "ArrowDown" && menu.current) {
            event.preventDefault();
            menu.current.open();
          }
        }}
      >
        <span className="chat-project-label">{name}</span>
        {open ? null : <FoldedState chats={chats} />}
      </button>
      {items.length > 0 ? (
        <RowMenu
          label={`Manage ${name}`}
          variant="dropdown"
          items={items}
          size={24}
          className="chat-project-menu"
          testId="project-menu"
          handle={menu}
        />
      ) : null}
      {onNewChat && project && !archived ? (
        <button
          type="button"
          className="g-button g-button-ghost g-button-icon g-button-24 chat-project-new"
          aria-label={`New chat in ${name}`}
          data-tip={`New chat in ${name}`}
          data-testid="project-new-chat"
          onClick={() => onNewChat(project)}
        >
          <Plus size={14} />
        </button>
      ) : null}
    </div>
  );
}

/**
 * A folded project says what its chats are doing at the end of its name: a volt square while one
 * needs you, the loader while one works, a red square when one failed. Otherwise it is quiet.
 */
function FoldedState({ chats }: { readonly chats: readonly ChatSummary[] }) {
  if (chats.some((chat) => chat.needs_attention))
    return (
      <span className="chat-project-state">
        <StatusDot tone="volt" label="A chat needs you" />
      </span>
    );
  if (chats.some((chat) => chat.status === "running" || chat.status === "starting"))
    return (
      <span className="chat-project-state">
        <PixelLoader size={12} tempo="tool" label="A chat is working" />
      </span>
    );
  if (chats.some((chat) => chat.status === "failed"))
    return (
      <span className="chat-project-state">
        <StatusDot tone="red" label="A chat failed" />
      </span>
    );
  return null;
}

/**
 * One chat under its folder. The agent appears over the branch on hover or keyboard focus.
 * A pin, status or age stays at the end of the title.
 */
function ChatRow({
  chat,
  selected,
  onSelect,
  shortcut = -1,
  member,
  workerCount = 0,
  pinned = false,
  now,
}: {
  readonly chat: ChatSummary;
  readonly selected: boolean;
  readonly onSelect: (chatId: string) => void;
  /** The chat's part in a project's Software Factory, if it has one. */
  readonly member?: CoordinationMember;
  readonly workerCount?: number;
  /** The row's place among the visible chats: the first nine open with Ctrl+1 to Ctrl+9. */
  readonly shortcut?: number;
  readonly pinned?: boolean;
  /** The time the rows' ages are counted from. */
  readonly now: number;
}) {
  const folder = folderStateLabel(chat.folder_state);
  const label = chat.needs_attention
    ? "Waiting for your answer"
    : (folder ?? statusWord(chat.status));
  const running = chat.status === "running" || chat.status === "starting";
  const age = shortAgo(chat.updated_at, now);
  const activity = workerCount
    ? `${workerCount} ${workerCount === 1 ? "worker" : "workers"} active`
    : null;
  const details = `${member ? `${memberWords(member)} · ` : ""}${chat.agent_name} · ${activity ?? label}\n${chat.folder}`;
  return (
    <button
      type="button"
      className="chat-row"
      aria-current={selected}
      title={`${chat.title ?? "New chat"}\n${details}`}
      aria-description={details}
      data-test-role={member?.role}
      data-testid="chat-row"
      data-test-chat-id={chat.id}
      data-test-status={chat.status}
      data-test-attention={String(chat.needs_attention)}
      data-test-folder-state={chat.folder_state}
      data-running={running ? "" : undefined}
      aria-keyshortcuts={
        shortcut >= 0 && shortcut < 9 ? `Control+${shortcut + 1} Meta+${shortcut + 1}` : undefined
      }
      onClick={() => onSelect(chat.id)}
    >
      {/* The agent is named even when the branch is showing. */}
      <span className="chat-row-mark" aria-hidden="true">
        <AgentMark agent={chat.agent_id} size={16} />
      </span>
      <span className="chat-row-title" data-testid="chat-row-title">
        {chat.title ?? "New chat"}
      </span>
      {member?.role === "coordinator" ? (
        <span className="chat-row-role">
          <Factory
            size={14}
            aria-label={activity ? `Project coordinator, ${activity}` : "Project coordinator"}
          />
          {workerCount ? <span aria-hidden="true">{workerCount}</span> : null}
        </span>
      ) : null}
      {pinned ? <Pin className="chat-pin-mark" size={10} aria-label="Pinned" /> : null}
      {chat.needs_attention ? (
        <span className="chat-row-status">
          <StatusDot tone="volt" label={label} />
        </span>
      ) : chat.status === "failed" || folder !== null ? (
        <span className="chat-row-status">
          <StatusDot tone="red" label={label} />
        </span>
      ) : running ? (
        <span className="chat-row-status">
          <PixelLoader size={12} tempo="tool" label={label} />
        </span>
      ) : age ? (
        <span className="chat-row-time" aria-hidden="true">
          {age}
        </span>
      ) : null}
    </button>
  );
}
