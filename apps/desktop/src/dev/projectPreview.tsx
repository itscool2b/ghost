/**
 * Scripted project page fixture (`?preview=project`): a project's page open over an empty inset
 * pane, as it opens over the chats in the app, with a button to open it again once closed.
 * `&tab=chats` or `&tab=environment` opens on that tab; `&case=empty` is a project with no chats,
 * `&case=error` fails its overview, `&case=loading` never answers, `&case=unavailable` has no
 * secure storage for variables. Variables live in the page only, and secrets are never returned,
 * as the core does.
 */
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import type {
  ActivityBucket,
  ChatSummary,
  ProjectEnvEntry,
  ProjectEnvironment,
  ProjectOverview,
  ProjectSummary,
} from "../bindings";
import { ProjectPanel, type ProjectTab } from "../components/project/ProjectPanel";
import type { AppStore } from "../lib/chat/appStore";
import type { ProjectEnvApi } from "../lib/projectEnv";
import type { ProjectOverviewApi } from "../lib/projectOverview";
import type { WorkspaceStore } from "../lib/workspace";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const PROJECT: ProjectSummary = {
  id: "project-ghost",
  name: "ghost",
  color: null,
  default_agent: null,
  default_model: null,
  folders: [],
  created_at: Date.now() - 90 * DAY,
  updated_at: Date.now() - DAY,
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
    project_id: PROJECT.id,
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

function envOf(kind: string | null): ProjectEnvApi {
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
  const read = (): ProjectEnvironment => ({
    project_id: PROJECT.id,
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
  tab,
}: {
  readonly app: AppStore;
  readonly workspace: WorkspaceStore;
  readonly overviewApi: ProjectOverviewApi;
  readonly envApi: ProjectEnvApi;
  readonly tab: ProjectTab;
}) {
  const [open, setOpen] = useState(true);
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
          project={PROJECT}
          overviewApi={overviewApi}
          envApi={envApi}
          initialTab={tab}
          onClose={() => setOpen(false)}
          onOpenChat={(id) => {
            document.body.dataset.openedChat = id;
          }}
          onNewChat={(project) => {
            document.body.dataset.newChatIn = project.id;
          }}
          onSettings={(project) => {
            document.body.dataset.settingsFor = project.id;
          }}
        />
      ) : null}
    </div>
  );
}

export function mountProjectPreview(container: HTMLElement) {
  const params = new URLSearchParams(location.search);
  const kind = params.get("case");
  const chats = chatsOf(kind);
  const overview = overviewOf(kind, chats);
  const organization = {
    data: {
      projects: [PROJECT],
      chats: chats.map((chat) => ({
        chat,
        project_id: PROJECT.id,
        folder_id: "folder-ghost",
        pinned: false,
        archived: chat.id === "chat-old",
        roles: [],
      })),
    },
    error: null,
    cached: false,
    pending: 0,
  };
  const workspace = {
    subscribe: () => () => {},
    getSnapshot: () => organization,
  } as unknown as WorkspaceStore;
  const state = { chats };
  const app = {
    subscribe: () => () => {},
    getSnapshot: () => state,
  } as unknown as AppStore;
  const tabParam = params.get("tab");
  const tab: ProjectTab =
    tabParam === "chats" ? "Chats" : tabParam === "environment" ? "Environment" : "Overview";
  container.style.height = "100vh";
  createRoot(container).render(
    <StrictMode>
      <ProjectPreview
        app={app}
        workspace={workspace}
        overviewApi={overviewApiOf(kind, overview)}
        envApi={envOf(kind)}
        tab={tab}
      />
    </StrictMode>,
  );
}
