/**
 * Development-only fixture of the tour (`?preview=tour`): the real chats screen over invented
 * projects and chats, with a browser and a device that are stand-ins. No native command runs.
 *
 * `&offer` lets the screen offer the tour by itself, as the app does; `&go` takes it at once;
 * `&seen=a,b` starts from a profile that has seen those stops; `&nochats` is a profile without a
 * chat; `&arrive` flies the wing in as setup's end does. `window.tourFixture` reports what the
 * profile has seen and which controls the tour names, for `scripts/check-tour.mjs`.
 * `&sidebar` lets you create and manage projects in memory. Choose folder supplies a sample folder.
 */
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import type { AppInfo, ProjectFolder, ProjectSummary, WorkspaceSnapshot } from "../bindings";
import { ChatsScreen } from "../components/chat/ChatsScreen";
import {
  getAppearancePreference,
  getTextSizePreference,
  getThemePreference,
} from "../lib/appearance";
import { BrowserStore } from "../lib/browser";
import { AppStore } from "../lib/chat/appStore";
import {
  attachResult,
  chatSummary,
  ev,
  FakeTransport,
  historyPage,
  items,
  numbered,
  sessionInfo,
} from "../lib/chat/testing";
import { GameStore } from "../lib/game";
import { MobileStore } from "../lib/mobile";
import { type ProjectEnvApi, projectEnvApi } from "../lib/projectEnv";
import { projectOverviewApi } from "../lib/projectOverview";
import { DEFAULT_GENERAL, type SetupApi } from "../lib/setup";
import { speechPlayer } from "../lib/speech";
import { NOT_TOURED, TOUR_STOPS } from "../lib/tour/stops";
import { type WorkspaceApi, WorkspaceStore } from "../lib/workspace";
import { worktreeRecoveryApi } from "../lib/worktreeRecovery";
import { FixtureBrowser } from "./browserPreview";
import { fakeCoordinator } from "./coordinatorFixture";
import { fixtureFolderMatches } from "./folderMatches";
import { FakeGame } from "./gameFixture";
import { FakeMobile } from "./mobileFixture";
import { withPreviewContext } from "./previewContext";
import { envOf } from "./projectPreview";
import { speechFixture } from "./speechFixture";
import { terminalPanelFixture } from "./terminalPanelFixture";

declare global {
  interface Window {
    tourFixture?: {
      /** The stops the fixture's profile has saved as seen. */
      readonly seen: () => readonly string[];
      readonly stops: readonly string[];
      readonly notToured: Readonly<Record<string, string>>;
    };
  }
}

const params = new URLSearchParams(location.search);
const sidebar = params.has("sidebar");
const folder = (id: string, project: string, name: string): ProjectFolder => ({
  id,
  project_id: project,
  display_name: name,
  path: `C:/Projects/${name}`,
  folder_state: "ok",
  unavailable_reason: null,
  kind: "git",
  git_remote_url: null,
  git_default_branch: "main",
});
const project = (id: string, name: string): ProjectSummary => ({
  id,
  name,
  folders: [folder(`${id}-folder`, id, name)],
  color: null,
  default_agent: null,
  default_model: null,
  created_at: 1,
  updated_at: 1,
});
const projects = [project("shop", "storefront"), project("docs", "handbook")];
if (sidebar && params.has("long")) {
  for (let i = 0; i < 12; i++) projects.push(project(`demo-${i}`, `Example ${i + 1}`));
}
const chats = params.has("nochats")
  ? []
  : [
      chatSummary("tour-checkout", {
        title: "Fix the checkout total",
        updated_at: Date.now() - 4 * 60_000,
        folder: "C:/Projects/storefront",
        status: "ready",
        agent_id: "claude",
        agent_name: "Claude Code",
      }),
      chatSummary("tour-search", {
        title: "Add search to the catalogue",
        updated_at: Date.now() - 2 * 3_600_000,
        folder: "C:/Projects/storefront",
        status: "stopped",
        agent_id: "codex",
        agent_name: "Codex",
      }),
      chatSummary("tour-guide", {
        title: "Rewrite the onboarding guide",
        updated_at: Date.now() - 86_400_000,
        folder: "C:/Projects/handbook",
        status: "stopped",
        agent_id: "claude",
        agent_name: "Claude Code",
      }),
    ];
const snapshot: WorkspaceSnapshot = {
  projects,
  chats: chats.map((chat, index) => ({
    chat,
    project_id: index === 2 ? "docs" : "shop",
    folder_id: index === 2 ? "docs-folder" : "shop-folder",
    pinned: false,
    archived: false,
  })),
};
const info: AppInfo = {
  app_version: "0.1.0",
  tauri_version: "2.12.5",
  os: "windows",
  os_version: "11",
  arch: "x86_64",
  data_dir: "C:/fixture/ghost",
  device: null,
  profile: { id: "local", kind: "local", display_name: "Local", created_at: 1 },
  profile_switching: false,
  db: null,
  glass: "none",
  launch: { type: "normal" },
  notices: [],
  recovery_notice: null,
  fatal: null,
  media: true,
  media_notice: null,
};
// One finished turn in every chat, so an answer's own controls (the speaker) are there to visit.
const answered = [
  ev.turnStarted("tour-turn"),
  ev.user("tour-turn.u", "Why is the checkout total a cent off?"),
  ev.message(
    "tour-answer",
    "The total was rounded per line before tax. It now rounds once, at the end, and the three totals that were a cent off match the receipts.",
  ),
  ev.turnEnded("tour-turn"),
];
const unavailable = async (): Promise<never> => {
  throw new Error("This fixture only shows the tour.");
};

// The profile's saved setup: finished, with whatever the address says it has seen of the tour.
let revision = 1;
let seen: string[] = (params.get("seen") ?? "").split(",").filter(Boolean);
const saved = () => ({
  cold_start: false,
  notice: null,
  preferences: {
    revision,
    step: "project" as const,
    motion: "full" as const,
    appearance: getAppearancePreference(),
    theme: getThemePreference(),
    text_size: getTextSizePreference(),
    completed: true,
    first_project_id: "shop",
    tour_seen: [...seen],
    // Software Factory is on, so its row in the sidebar is flown to as well.
    general: { ...DEFAULT_GENERAL, coordinated_projects: true },
  },
});
const setup: SetupApi = {
  snapshot: async () => saved(),
  apply: async (at, action) => {
    if (at !== revision) throw new Error("Setup changed in another view.");
    if (action.type !== "tour_seen") throw new Error("This fixture only saves the tour.");
    seen = [...new Set([...seen, ...action.stops])];
    revision += 1;
    return saved();
  },
};

/** One stand-in browser and device for the page (StrictMode builds the state twice). */
let browser: FixtureBrowser | null = null;
let mobile: FakeMobile | null = null;
let game: FakeGame | null = null;

function Preview() {
  const [fixture] = useState(() => {
    browser ??= new FixtureBrowser();
    mobile ??= new FakeMobile();
    // The tour's chat is a game's, so the header shows the Game button the tour stops at.
    game ??= Object.assign(new FakeGame(), { everyChat: true });
    const transport = withPreviewContext(
      new FakeTransport({
        pickFolder: async () => (sidebar ? `C:/Projects/sample-${projects.length + 1}` : null),
        chatsList: async () => structuredClone(chats),
        attach: async (id) => {
          const chat = chats.find((entry) => entry.id === id);
          if (!chat) throw new Error("Unknown fixture chat.");
          return attachResult(
            id,
            answered.length,
            historyPage(id, items(numbered(answered.map((event) => [null, event])))),
            {
              chat,
              session: sessionInfo({ status: chat.status === "ready" ? "ready" : "stopped" }),
            },
          );
        },
        send: unavailable,
        chatCreate: unavailable,
        start: unavailable,
      }),
    );
    const api: WorkspaceApi = {
      snapshot: async () => structuredClone(snapshot),
      createProject: async ({ project: input, folder: path }) => {
        if (!sidebar) return unavailable();
        const now = Date.now();
        const entry = project(`sample-${projects.length + 1}`, input.name);
        const added = {
          ...entry,
          ...input,
          folders: entry.folders.map((item) => ({ ...item, path })),
          created_at: now,
          updated_at: now,
        };
        projects.push(added);
        return added;
      },
      updateProject: async (id, input) => {
        const at = projects.findIndex((entry) => entry.id === id);
        const current = projects[at];
        if (!sidebar || !current) return unavailable();
        const updated = { ...current, ...input, updated_at: Date.now() };
        projects[at] = updated;
        return updated;
      },
      addFolder: unavailable,
      rename: unavailable,
      pin: unavailable,
      setRole: unavailable,
      archive: unavailable,
      move: unavailable,
      preview: unavailable,
      folderMatches: fixtureFolderMatches(() => snapshot),
      createChat: unavailable,
    };
    worktreeRecoveryApi.list = async () => [];
    const whole = Object.assign(transport, {
      browser: new BrowserStore(browser),
      mobile: new MobileStore(mobile),
      game: new GameStore(game),
      // The chat's folder has its shells, as every chat in the app does: the header's Terminal.
      projectTools: terminalPanelFixture(),
    });
    return {
      transport: whole,
      app: new AppStore(whole),
      workspace: new WorkspaceStore(api),
      coordinator: fakeCoordinator("empty"),
    };
  });
  // In the tour check, Settings replays the tour. In sidebar previews it opens Settings.
  const [request, setRequest] = useState(params.has("go") ? { id: "go" } : undefined);
  return (
    <ChatsScreen
      app={fixture.app}
      transport={fixture.transport}
      workspace={fixture.workspace}
      coordinator={fixture.coordinator}
      info={info}
      setup={setup}
      offersTour={params.has("offer")}
      tourArrive={params.has("arrive")}
      tourRequest={request}
      openChatRequest={params.has("open") ? { id: "tour-checkout" } : undefined}
      onDiagnostics={() => {}}
      onRecoveryDismissed={() => {}}
      onSettings={() => {
        if (sidebar) location.href = "/?preview=settings";
        else setRequest({ id: String(Date.now()) });
      }}
      onCustomize={() => {
        if (sidebar) location.href = "/?preview=customize";
      }}
      onDashboard={() => {
        if (sidebar) location.href = "/?preview=dashboard";
      }}
      onAutomations={() => {
        if (sidebar) location.href = "/?preview=settings&page=remote&setting=New+automation";
      }}
    />
  );
}

export function mountTourPreview(container: HTMLElement): void {
  if (sidebar) {
    // Each example chat has one finished turn. New projects start empty.
    projectOverviewApi.read = async (projectId) => {
      const own = snapshot.chats.filter((row) => row.project_id === projectId);
      return {
        project_id: projectId,
        chats: own.length,
        active_this_week: own.length,
        turns: own.length,
        worked_ms: 0,
        lines: 0,
        lines_complete: true,
        tokens: 0,
        agents: own.map(({ chat }) => ({ agent: chat.agent_id, chats: 1, turns: 1 })),
        chat_turns: own.map(({ chat }) => ({
          chat_id: chat.id,
          turns: 1,
          last_turn_at: chat.updated_at,
        })),
        activity: own.map(({ chat }) => ({ at: chat.updated_at, turns: 1 })),
      };
    };
    const environments = new Map<string, ProjectEnvApi>();
    const environment = (id: string) => {
      const stored = environments.get(id);
      if (stored) return stored;
      const api = envOf(id === "shop" ? null : "empty", id);
      environments.set(id, api);
      return api;
    };
    projectEnvApi.read = (id) => environment(id).read(id);
    projectEnvApi.set = (id, entries) => environment(id).set(id, entries);
    projectEnvApi.remove = (id, name) => environment(id).remove(id, name);
  }
  window.speechFixture = speechFixture();
  speechPlayer.use(window.speechFixture.api);
  window.tourFixture = {
    seen: () => [...seen],
    stops: TOUR_STOPS.map((stop) => stop.id),
    notToured: NOT_TOURED,
  };
  createRoot(container).render(
    <StrictMode>
      <Preview />
    </StrictMode>,
  );
}
