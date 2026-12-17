/**
 * Scripted project page fixture (`?preview=project`): a project's page open over an empty inset
 * pane, as it opens over the chats in the app, with a button to open it again once closed.
 * `&tab=chats`, `&tab=variables` or `&tab=settings` opens on that tab; `&case=empty` is a
 * project with no chats, `&case=error` fails its overview, `&case=loading` never answers,
 * `&case=unavailable` has no secure storage for variables, `&case=bare` has no colour, no
 * defaults and no folders. `&factory` turns Software Factory on, with a coordinator and two
 * workers here. `?preview=project-settings` is the Settings tab with a worktree to review.
 * Variables and settings live in the page only, and secrets are never returned, as the core does.
 */
import { StrictMode, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import type {
  ActivityBucket,
  AgentEntry,
  ChatSummary,
  CoordinationMember,
  ManagedWorktree,
  ProjectEnvEntry,
  ProjectEnvironment,
  ProjectFolder,
  ProjectOverview,
  ProjectSummary,
} from "../bindings";
import { ProjectPanel } from "../components/project/ProjectPanel";
import type { AppStore } from "../lib/chat/appStore";
import type { Transport } from "../lib/chat/transport";
import type { ProjectEnvApi } from "../lib/projectEnv";
import type { ProjectOverviewApi } from "../lib/projectOverview";
import type { ProjectTab } from "../lib/projectTabs";
import { WorkspaceStore } from "../lib/workspace";
import { type WorktreeRecoveryApi, worktreeRecoveryApi } from "../lib/worktreeRecovery";
import { fixtureFolderMatches } from "./folderMatches";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const folder = (id: string, name: string, path: string | null): ProjectFolder => ({
  id,
  project_id: "project-ghost",
  display_name: name,
  path,
  folder_state: path ? "ok" : "missing",
  unavailable_reason: path ? null : "This folder has not been found on this device.",
  kind: path ? "git" : "local",
  git_remote_url: null,
  git_default_branch: path ? "main" : null,
});

function projectOf(kind: string | null): ProjectSummary {
  const bare = kind === "bare";
  return {
    id: "project-ghost",
    name: "ghost",
    color: bare ? null : "#8c9c88",
    default_agent: bare ? null : "codex",
    default_model: bare ? null : "gpt-5.5-codex",
    folders: bare
      ? []
      : [
          folder("folder-ghost", "ghost", "C:\\work\\ghost"),
          folder("folder-docs", "ghost-docs", null),
        ],
    created_at: Date.now() - 90 * DAY,
    updated_at: Date.now() - DAY,
  };
}

const AGENTS = [
  { id: "claude", name: "Claude Code" },
  { id: "codex", name: "Codex" },
  { id: "grok", name: "Grok Build" },
] as unknown as AgentEntry[];

/** Codex has listed its models, as an agent does once a chat of it has run; the others have not. */
const listedModels = (agentId: string) =>
  agentId === "codex"
    ? Promise.resolve([
        { value: "gpt-5.5-codex", name: "GPT-5.5 Codex", description: null, group: null },
        { value: "gpt-5.5", name: "GPT-5.5", description: null, group: null },
      ])
    : Promise.reject(new Error("not listed"));

/** A worktree whose merge stopped half way, kept for review (`?preview=project-settings`). */
const RETAINED: ManagedWorktree = {
  id: "worktree-retained",
  chat_id: "chat-gone",
  source: "C:/work/ghost",
  path: "C:/work/worktrees/ghost-sidebar",
  branch: "ghost/sidebar-scan",
  base_commit: "0000000000000000000000000000000000000000",
  state: "recovery_required",
  detail: "A merge into main stopped before it finished.",
  created_at: 0,
};

const summary = (
  id: string,
  title: string,
  agent: [string, string],
  status: ChatSummary["status"],
  minutesAgo: number,
  extra: Partial<ChatSummary> = {},
): ChatSummary =>
  ({
    id,
    title,
    agent_id: agent[0],
    agent_name: agent[1],
    folder: "C:\\work\\ghost",
    folder_state: "ok",
    status,
    needs_attention: false,
    created_at: Date.now() - (minutesAgo + 30) * MINUTE,
    updated_at: Date.now() - minutesAgo * MINUTE,
    ...extra,
  }) as ChatSummary;

const CLAUDE: [string, string] = ["claude", "Claude Code"];
const CODEX: [string, string] = ["codex", "Codex"];
const GROK: [string, string] = ["grok", "Grok Build"];

function chatsOf(kind: string | null): ChatSummary[] {
  if (kind === "empty") return [];
  return [
    summary("chat-billing", "Stripe billing webhooks", CLAUDE, "running", 2),
    summary("chat-review", "Review the pull request", CODEX, "ready", 25, {
      needs_attention: true,
    }),
    summary("chat-site", "Website dark theme pass", CLAUDE, "ready", 3 * 60),
    summary("chat-tests", "Flaky macOS check", GROK, "failed", 26 * 60),
    summary("chat-docs", "Write the environment docs", CLAUDE, "ready", 4 * 24 * 60),
    summary("chat-old", "First prototype", CODEX, "stopped", 40 * 24 * 60),
  ];
}

function overviewOf(kind: string | null, chats: readonly ChatSummary[]): ProjectOverview {
  const now = Date.now();
  const activity: ActivityBucket[] = [];
  if (kind !== "empty") {
    for (let back = 0; back < 30; back += 1) {
      // Quiet weekends, a busy last week.
      const turns =
        back % 7 === 5 || back % 7 === 6
          ? 0
          : Math.round(4 + ((back * 7) % 11) + (back < 7 ? 9 : 0));
      if (turns > 0) activity.push({ at: now - back * DAY - 2 * 60 * MINUTE, turns });
    }
  }
  const turns = activity.reduce((sum, bucket) => sum + bucket.turns, 0);
  return {
    project_id: "project-ghost",
    chats: chats.length,
    active_this_week: kind === "empty" ? 0 : 4,
    turns,
    worked_ms: kind === "empty" ? 0 : (14 * 60 + 23) * MINUTE,
    lines: kind === "empty" ? 0 : 18_342,
    lines_complete: true,
    tokens: kind === "empty" ? 0 : 48_200_000,
    agents:
      kind === "empty"
        ? []
        : [
            { agent: "claude", turns: Math.round(turns * 0.62), chats: 3 },
            { agent: "codex", turns: Math.round(turns * 0.27), chats: 2 },
            {
              agent: "grok",
              turns: turns - Math.round(turns * 0.62) - Math.round(turns * 0.27),
              chats: 1,
            },
          ],
    chat_turns: chats.map((chat, index) => ({
      chat_id: chat.id,
      turns: 40 - index * 6,
      last_turn_at: chat.updated_at,
    })),
    activity,
  };
}

export function envOf(kind: string | null, projectId = "project-ghost"): ProjectEnvApi {
  const max_entries = 48;
  const max_bytes = 48 * 1024;
  const unavailable =
    kind === "unavailable"
      ? "This computer has no secure storage Ghost can keep account tokens in. Project variables need it to keep their key."
      : null;
  const values = new Map<string, { value: string; secret: boolean; at: number }>([
    [
      "DATABASE_URL",
      { value: "postgres://localhost:5432/ghost", secret: false, at: Date.now() - 2 * DAY },
    ],
    // Not the name field's own example (STRIPE_SECRET_KEY), so the form does not repeat a row.
    ["GITHUB_TOKEN", { value: "hidden", secret: true, at: Date.now() - 3 * 60 * MINUTE }],
    ["NODE_ENV", { value: "development", secret: false, at: Date.now() - 9 * DAY }],
  ]);
  if (kind === "empty") values.clear();
  const read = (): ProjectEnvironment => ({
    project_id: projectId,
    entries: [...values]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(
        ([name, entry]): ProjectEnvEntry => ({
          name,
          secret: entry.secret,
          value: entry.secret ? null : entry.value,
          unreadable: false,
          updated_at: entry.at,
        }),
      ),
    unavailable,
    max_entries,
    max_bytes,
  });
  const refused =
    /^(PATH|HOME|USERPROFILE|SYSTEMROOT|COMSPEC|NODE_OPTIONS|BASH_ENV|CLAUDE_ENV_FILE)$|^(LD_|DYLD_|GHOST_|O7_|AURACODE_)/i;
  return {
    read: async () => {
      await new Promise((done) => setTimeout(done, 150));
      return read();
    },
    set: async (_project, entries) => {
      await new Promise((done) => setTimeout(done, 200));
      for (const entry of entries) {
        if (refused.test(entry.name))
          throw new Error(
            `${entry.name} is kept by Ghost or by the agents, so a project cannot set it.`,
          );
      }
      if (new Set([...values.keys(), ...entries.map((entry) => entry.name)]).size > max_entries)
        throw new Error(
          `A project holds at most ${max_entries} variables. Delete one to add another.`,
        );
      for (const entry of entries)
        values.set(entry.name, { value: entry.value, secret: entry.secret, at: Date.now() });
      return read();
    },
    remove: async (_project, name) => {
      await new Promise((done) => setTimeout(done, 150));
      values.delete(name);
      return read();
    },
  };
}

function overviewApiOf(kind: string | null, overview: ProjectOverview): ProjectOverviewApi {
  return {
    read: async () => {
      if (kind === "loading") return new Promise(() => {});
      await new Promise((done) => setTimeout(done, 250));
      if (kind === "error") throw new Error("Ghost's database is not available: the disk is full.");
      return overview;
    },
  };
}

function ProjectPreview({
  app,
  workspace,
  overviewApi,
  envApi,
  recoveryApi,
  members,
  tab,
}: {
  readonly app: AppStore;
  readonly workspace: WorkspaceStore;
  readonly overviewApi: ProjectOverviewApi;
  readonly envApi: ProjectEnvApi;
  readonly recoveryApi: WorktreeRecoveryApi;
  readonly members: ReadonlyMap<string, CoordinationMember> | null;
  readonly tab: ProjectTab;
}) {
  const [open, setOpen] = useState(true);
  // The page follows the project as saved, as the app's does: a rename shows in its title.
  const snapshot = useSyncExternalStore(
    workspace.subscribe,
    workspace.getSnapshot,
    workspace.getSnapshot,
  );
  const project = snapshot.data?.projects[0] ?? projectOf(null);
  return (
    <div className="pane-shell g-root">
      <main
        style={{
          flex: 1,
          padding: "var(--g-space-24)",
          borderRadius: "var(--ui-pane-radius)",
          background: "var(--ui-pane-fill)",
        }}
      >
        <button
          type="button"
          className="g-button g-button-ghost g-button-28"
          data-testid="project-open"
          onClick={() => setOpen(true)}
        >
          Open ghost
        </button>
      </main>
      {open ? (
        <ProjectPanel
          app={app}
          workspace={workspace}
          project={project}
          transport={TRANSPORT}
          agents={AGENTS}
          overviewApi={overviewApi}
          envApi={envApi}
          models={listedModels}
          recoveryApi={recoveryApi}
          members={members ?? undefined}
          initialTab={tab}
          onClose={() => setOpen(false)}
          onOpenChat={(id) => {
            document.body.dataset.openedChat = id;
          }}
          onNewChat={(chosen) => {
            document.body.dataset.newChatIn = chosen.id;
          }}
          onInstructions={(folderId) => {
            document.body.dataset.instructionsFor = folderId;
          }}
          onFactory={
            members
              ? (chosen, task) => {
                  document.body.dataset.factoryFor = `${chosen.id}${task ? ":task" : ""}`;
                }
              : undefined
          }
        />
      ) : null}
    </div>
  );
}

/** Picking a folder in the preview picks this one. */
const TRANSPORT = {
  pickFolder: async () => "C:\\work\\ghost-site",
} as unknown as Transport;

const unsupported = async (): Promise<never> => {
  throw new Error("Unavailable in this UI fixture.");
};

/** The workspace the page reads and its Settings tab changes, in memory. */
function workspaceOf(project: ProjectSummary, chats: readonly ChatSummary[]): WorkspaceStore {
  const projects = [project];
  const snapshot = () => ({
    projects: projects.map((entry) => ({ ...entry, folders: [...entry.folders] })),
    chats: chats.map((chat) => ({
      chat,
      project_id: project.id,
      folder_id: "folder-ghost",
      pinned: false,
      archived: chat.id === "chat-old",
    })),
  });
  return new WorkspaceStore({
    snapshot: async () => snapshot(),
    folderMatches: fixtureFolderMatches(snapshot),
    createProject: unsupported,
    updateProject: async (id, input) => {
      await new Promise((done) => setTimeout(done, 200));
      const at = projects.findIndex((entry) => entry.id === id);
      const current = projects[at];
      if (!current) throw new Error("This project is gone.");
      const next = { ...current, ...input, updated_at: Date.now() };
      projects[at] = next;
      return next;
    },
    addFolder: async (id, path) => {
      const current = projects.find((entry) => entry.id === id);
      if (!current) throw new Error("This project is gone.");
      if (current.folders.some((entry) => entry.path === path))
        throw new Error("This folder is already in the project.");
      const name = path.split(/[\\/]/).filter(Boolean).pop() ?? path;
      const added = folder(`folder-${current.folders.length + 1}`, name, path);
      current.folders.push(added);
      return added;
    },
    rename: unsupported,
    pin: unsupported,
    setRole: unsupported,
    archive: unsupported,
    move: unsupported,
    preview: unsupported,
    createChat: unsupported,
  });
}

/** Software Factory with a coordinator and two workers in this project, one of them working. */
const MEMBERS: ReadonlyMap<string, CoordinationMember> = new Map(
  [
    { chat_id: "chat-review", role: "coordinator" as const, name: "coordinator" },
    { chat_id: "chat-billing", role: "worker" as const, name: "billing" },
    { chat_id: "chat-site", role: "worker" as const, name: "site" },
  ].map((member) => [member.chat_id, { ...member, project_id: "project-ghost" }]),
);

const TABS: Record<string, ProjectTab> = {
  overview: "Overview",
  chats: "Chats",
  variables: "Variables",
  environment: "Variables",
  settings: "Settings",
};

export function mountProjectPreview(container: HTMLElement) {
  const params = new URLSearchParams(location.search);
  const settingsPage = params.get("preview") === "project-settings";
  const kind = params.get("case");
  const chats = chatsOf(kind);
  const overview = overviewOf(kind, chats);
  const workspace = workspaceOf(projectOf(kind), chats);
  void workspace.refresh();
  const state = { chats };
  const app = {
    subscribe: () => () => {},
    getSnapshot: () => state,
  } as unknown as AppStore;
  const recoveryApi: WorktreeRecoveryApi = {
    ...worktreeRecoveryApi,
    list: async () => (settingsPage ? [RETAINED] : []),
    open: async () => {},
  };
  const tab = settingsPage ? "Settings" : (TABS[params.get("tab") ?? ""] ?? "Overview");
  container.style.height = "100vh";
  createRoot(container).render(
    <StrictMode>
      <ProjectPreview
        app={app}
        workspace={workspace}
        overviewApi={overviewApiOf(kind, overview)}
        envApi={envOf(kind)}
        recoveryApi={recoveryApi}
        members={params.has("factory") ? MEMBERS : null}
        tab={tab}
      />
    </StrictMode>,
  );
}
