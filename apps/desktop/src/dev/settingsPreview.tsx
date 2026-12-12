/** Development-only settings harness. No native process, updater or network request. */
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import type {
  AgentEntry,
  AppInfo,
  FactoryKind,
  InstructionsTarget,
  LargerEvent,
  RouteChoice,
  SetupSnapshot,
  UpdateStatus,
} from "../bindings";
import { withAction } from "../components/settings/preferences";
import { type Page, SettingsScreen } from "../components/settings/SettingsScreen";
import {
  getAppearancePreference,
  getTextSizePreference,
  getThemePreference,
  rememberPreviewTheme,
} from "../lib/appearance";
import { AppStore } from "../lib/chat/appStore";
import { FakeTransport } from "../lib/chat/testing";
import type { CoordinatorApi } from "../lib/coordinator";
import type { DictationApi } from "../lib/dictation";
import { FACTORY_KINDS, KIND_LABELS } from "../lib/factory";
import { DEFAULT_GENERAL, type GeneralApi, type SetupApi } from "../lib/setup";
import { speechPlayer } from "../lib/speech";
import type { UpdatesApi } from "../lib/updates";
import { accountFixture } from "./accountFixture";
import { createCustomizeFixture } from "./customizePreview";
import { oneProfile } from "./profilesFixture";
import { remoteFixture } from "./remoteFixture";
import { speechFixture } from "./speechFixture";

// `?media=off`: Linux without GStreamer's plugins, where the window makes no sound.
const mediaOff = new URLSearchParams(location.search).get("media") === "off";
// `?factory`: the Software Factory experiment is on, so its page is offered. `&routes=fail`
// cannot read what the router picks; `&routes=slow` is still reading it. `&agents=none`: no agent
// is ready.
const search = new URLSearchParams(location.search);
const factoryOn = search.has("factory");
const noAgents = search.get("agents") === "none";
const info: AppInfo = {
  app_version: "0.1.0",
  tauri_version: "2.12.5",
  os: mediaOff ? "linux" : "windows",
  os_version: mediaOff ? "Omarchy" : "11",
  arch: "x86_64",
  data_dir: "C:/fixture/auracode",
  device: null,
  profile: null,
  profile_switching: false,
  db: null,
  glass: "none",
  launch: { type: "normal" },
  notices: [],
  recovery_notice: null,
  fatal: null,
  media: !mediaOff,
  media_notice: mediaOff
    ? "Audio and video are off here: GStreamer's base and good plugins are missing. Install gst-plugins-base and gst-plugins-good, then restart Ghost."
    : null,
};
const calls: string[] = [];
const preferences: SetupSnapshot = {
  cold_start: false,
  notice: null,
  preferences: {
    revision: 0,
    step: "motion",
    motion: "full",
    appearance: getAppearancePreference(),
    theme: getThemePreference(),
    text_size: getTextSizePreference(),
    completed: true,
    first_project_id: null,
    tour_seen: [],
    general: { ...DEFAULT_GENERAL, coordinated_projects: factoryOn },
  },
};
const setup: SetupApi = {
  snapshot: async () => structuredClone(preferences),
  apply: async (revision, action) => {
    calls.push("save");
    // A slow disk: lets a check choose again while a save is still in flight.
    if (sessionStorage.getItem("settings-slow-save"))
      await new Promise((done) => setTimeout(done, 400));
    if (sessionStorage.getItem("settings-fail-save"))
      throw new Error("Preferences could not be saved. Your previous setting is unchanged.");
    if (revision !== preferences.preferences.revision)
      throw new Error("Preferences changed. Reload and retry.");
    const general = preferences.preferences.general;
    if (action.type === "motion") preferences.preferences.motion = action.value;
    if (action.type === "appearance") preferences.preferences.appearance = action.value;
    if (action.type === "theme") {
      preferences.preferences.theme = action.value;
      rememberPreviewTheme(action.value);
    }
    if (action.type === "text_size") preferences.preferences.text_size = action.value;
    if (action.type === "default_agent") {
      if (general.default_agent !== action.agent_id) {
        general.default_model = null;
        general.default_effort = null;
      }
      general.default_agent = action.agent_id;
    }
    if (action.type === "default_model") {
      if (general.default_model !== action.model) general.default_effort = null;
      general.default_model = action.model;
    }
    if (action.type === "default_effort") general.default_effort = action.effort;
    if (action.type === "default_autonomy") general.default_autonomy = action.value;
    if (action.type === "automatic_checkpoints") general.automatic_checkpoints = action.enabled;
    if (action.type === "notifications") general.notifications = action.enabled;
    if (action.type === "sounds") general.sounds = action.enabled;
    if (action.type === "editor") general.editor = action.editor;
    if (action.type === "keep_awake") general.keep_awake = action.enabled;
    if (action.type === "close_to_tray") general.close_to_tray = action.enabled;
    if (action.type === "copy_instructions_to_worktrees")
      general.copy_instructions_to_worktrees = action.enabled;
    if (action.type === "agent_memory_writes") general.agent_memory_writes = action.enabled;
    if (action.type === "browser") general.browser = action.enabled;
    if (action.type === "browser_passwords") general.browser_passwords = action.enabled;
    if (action.type === "mobile") general.mobile = action.enabled;
    if (action.type === "game") general.game = action.enabled;
    if (action.type === "terminal") general.terminal = action.enabled;
    if (action.type === "terminal_opens") general.terminal_opens = action.enabled;
    if (action.type === "automatic_updates") general.automatic_updates = action.enabled;
    if (action.type === "coordinated_projects") general.coordinated_projects = action.enabled;
    if (action.type === "speech_voice") general.speech_voice = action.voice;
    // Software Factory's rules and router, and continuing on another account, as the window
    // shows them (Rust checks them the same way: onboarding.rs).
    if (
      action.type === "continue_on_another_account" ||
      action.type === "factory_mode" ||
      action.type === "factory_route" ||
      action.type === "factory_avoid_near_limit" ||
      action.type === "factory_agent"
    )
      preferences.preferences = withAction(preferences.preferences, action);
    preferences.preferences.revision++;
    return structuredClone(preferences);
  },
};
const agent = (id: string, name: string, ready: boolean): AgentEntry => ({
  id,
  name,
  description: name,
  availability: ready
    ? { state: "ready", version: "1.0.0", path: `/usr/local/bin/${id}` }
    : { state: "missing", reason: "Not installed." },
  launch: id,
  needs_download: false,
  last_verified: "",
  installation: null,
  latest_release: null,
});
// Codex has reported its models in this run; Claude Code has not started a chat yet.
const general: GeneralApi = {
  agents: async () => [
    agent("claude", "Claude Code", !noAgents),
    agent("codex", "Codex", !noAgents),
    agent("pi", "Pi", false),
  ],
  models: async (agentId) =>
    agentId === "codex"
      ? [
          { value: "gpt-5.5-codex", name: "GPT-5.5 Codex", description: null, group: null },
          { value: "gpt-5.5-mini", name: "GPT-5.5 mini", description: null, group: null },
        ]
      : [],
  // Codex ran its default model and GPT-5.5 mini here; their levels are known.
  thinking: async (agentId, model) =>
    agentId === "codex" && model !== "gpt-5.5-codex"
      ? ["default", "low", "medium", "high"].map((value) => ({
          value,
          name: value === "default" ? "Default" : value,
          description: null,
          group: null,
        }))
      : [],
  // Cursor and Zed are installed; files open in Cursor until Settings picks another.
  editors: async () => ({ editors: ["cursor", "zed"], opens_in: "cursor" }),
};
/**
 * What each kind runs on now, as Rust's router would say it for these agents: the person's rule
 * when its agent is ready, else Auto (Codex for design and writing, Claude Code for the rest).
 */
const AGENT_NAMES: Readonly<Record<string, string>> = {
  claude: "Claude Code",
  codex: "Codex",
  pi: "Pi",
};
const MODEL_NAMES: Readonly<Record<string, string>> = {
  "gpt-5.5-codex": "GPT-5.5 Codex",
  "gpt-5.5-mini": "GPT-5.5 mini",
};
const factoryRoutes: CoordinatorApi["routes"] = async () => {
  if (search.get("routes") === "fail")
    throw new Error("The agents could not be read. Try again in a moment.");
  if (search.get("routes") === "slow") await new Promise(() => {});
  const factory = preferences.preferences.general.factory;
  const auto = (kind: FactoryKind, before = ""): RouteChoice => {
    const codex = kind === "design" || kind === "writing";
    const mode = factory.mode.replace("_", " ");
    const work = KIND_LABELS[kind].toLowerCase();
    return {
      kind,
      agent: codex ? "codex" : "claude",
      agent_name: codex ? "Codex" : "Claude Code",
      model: codex ? "gpt-5.5-codex" : null,
      model_name: codex ? "GPT-5.5 Codex" : null,
      effort: factory.mode === "lowest_cost" ? "low" : "high",
      effort_name: factory.mode === "lowest_cost" ? "Low" : "High",
      source: "auto",
      note: `${before}Auto, ${mode}: it rates highest for ${work}.`,
    };
  };
  return FACTORY_KINDS.map((kind) => {
    const rule = factory.routes[kind];
    if (!rule) return auto(kind);
    const name = AGENT_NAMES[rule.agent] ?? rule.agent;
    if (rule.agent === "pi" || noAgents)
      return auto(kind, `Your rule for ${kind} names ${name}, which is not ready here. `);
    return {
      kind,
      agent: rule.agent,
      agent_name: name,
      model: rule.model,
      model_name: rule.model ? (MODEL_NAMES[rule.model] ?? rule.model) : null,
      effort: rule.effort,
      effort_name: null,
      source: "rule",
      note: `Your rule for ${kind}.`,
    };
  });
};
let status: UpdateStatus = {
  channel: new URLSearchParams(location.search).has("staging") ? "staging" : "stable",
  phase: new URLSearchParams(location.search).has("unsigned") ? "disabled" : "idle",
  current_version: "0.1.1570",
  automatic: true,
  version: null,
  notes: null,
  downloaded_bytes: 0,
  total_bytes: null,
  message: null,
};
const updates: UpdatesApi = {
  status: async () => {
    calls.push("status");
    return structuredClone(status);
  },
  check: async () => {
    calls.push("check");
    status = {
      ...status,
      phase: "available",
      version: "0.2.0",
      notes: "Synthetic update fixture. No release is downloaded.",
    };
    return structuredClone(status);
  },
  download: async () => {
    calls.push("download");
    status = { ...status, phase: "downloading", total_bytes: 2048, downloaded_bytes: 1024 };
    await new Promise((done) => setTimeout(done, 800));
    status = { ...status, phase: "ready", downloaded_bytes: 2048 };
    return structuredClone(status);
  },
  install: async () => {
    calls.push("install");
    status = {
      ...status,
      phase: "waiting_for_idle",
      message: "A project terminal is open. Close it, then retry when ready.",
    };
    return structuredClone(status);
  },
};
Object.assign(window, {
  settingsFixture: {
    calls: () => [...calls],
    motion: () => preferences.preferences.motion,
    theme: () => preferences.preferences.theme,
    textSize: () => preferences.preferences.text_size,
    general: () => structuredClone(preferences.preferences.general),
  },
});
// Settings > Agents lists these through the same store the chats use; nothing is installed.
function agentsFixture() {
  const listed = [
    agent("claude", "Claude Code", true),
    agent("codex", "Codex", true),
    agent("pi", "Pi", false),
  ];
  const transport = new FakeTransport({
    agentsList: async () => listed,
    agentsRefresh: async () => listed,
    agentSetConnection: async () => listed,
    agentMaintenance: async () => ({
      auth_status: false,
      login_available: false,
      update_unavailable: "Synthetic fixture: no vendor command can run here.",
    }),
  });
  const app = new AppStore(transport);
  app.start();
  return { app, transport };
}

// Voice's microphone test: the words of one sentence, then what finishing heard. No audio.
let heard: (event: Parameters<Parameters<DictationApi["start"]>[1]>[0]) => void = () => {};
// The larger model: `?larger=ready` starts with it downloaded and chosen, `?larger=downloaded`
// with it downloaded and the built-in model in use (a copy that fetched it by itself before it
// became the person's choice), `?larger=none` on a copy with nowhere to keep one. Its download
// arrives a quarter at a time and waits at three quarters for the check to finish it, fail it or
// cancel it.
const LARGER_BYTES = 486280096;
const wantedLarger = new URLSearchParams(location.search).get("larger");
let largerState: "absent" | "downloading" | "ready" =
  wantedLarger === "ready" || wantedLarger === "downloaded" ? "ready" : "absent";
let largerHears: ((event: LargerEvent) => void) | null = null;
let largerKept = 0;
// Whether the person chose the larger model.
let largerChosen = wantedLarger === "ready";
let largerReceived = 0;
const largerLog: string[] = [];
const endLarger = (event: LargerEvent) => {
  const hears = largerHears;
  largerHears = null;
  largerState = event.state === "ready" ? "ready" : "absent";
  hears?.(event);
};
const dictation: DictationApi = {
  model: async () => ({
    installed: true,
    name: largerState === "ready" && largerChosen ? "Parakeet Ultra" : "Parakeet TDT-CTC 110M",
    bytes: 113552320,
    supported: true,
    larger: {
      name: "Parakeet Ultra",
      bytes: LARGER_BYTES,
      state: largerState,
      available: wantedLarger !== "none",
      received: largerState === "downloading" ? largerReceived : 0,
      chosen: largerChosen,
    },
  }),
  larger: {
    download: async (hears) => {
      if (largerState !== "absent") throw new Error("The larger model is already downloading.");
      largerLog.push(`download from ${largerKept}`);
      largerChosen = true;
      largerState = "downloading";
      largerHears = hears;
      for (const share of [largerKept, 0.25, 0.5, 0.75]) {
        if (share < largerKept) continue;
        hears({
          state: "downloading",
          received: Math.round(LARGER_BYTES * share),
          total: LARGER_BYTES,
        });
      }
      largerKept = 0.75;
    },
    cancel: async () => {
      largerLog.push("cancel");
      if (largerHears) endLarger({ state: "cancelled" });
      // One no page is listening to (the page was reloaded while it ran): it just stops.
      else if (largerState === "downloading") largerState = "absent";
    },
    use: async (larger) => {
      largerLog.push(larger ? "use larger" : "use built-in");
      largerChosen = larger;
    },
    remove: async () => {
      largerLog.push("remove");
      largerChosen = false;
      largerState = "absent";
      largerKept = 0;
    },
  },
  start: async (_id, receive) => {
    heard = receive;
    receive({ state: "preparing" });
    receive({
      state: "listening",
      seconds: 1,
      level: 0.4,
      speaking: true,
      text: { settled: "", stable: "Testing one", tentative: "two" },
    });
  },
  // As the engine does: finishing settles the words, cancelling ends the recording.
  stop: async () => {
    heard({ state: "finishing", text: { settled: "Testing one two", stable: "", tentative: "" } });
  },
  cancel: async () => {
    heard({ state: "cancelled" });
  },
};
Object.assign(window, {
  largerFixture: {
    log: () => [...largerLog],
    state: () => largerState,
    /** A download no page is listening to (one started before a reload) has this share of it. */
    begin: (share: number) => {
      largerState = "downloading";
      largerReceived = Math.round(LARGER_BYTES * share);
    },
    /** All of it arrived and matched. */
    finish: () => {
      largerHears?.({ state: "verifying" });
      largerKept = 0;
      endLarger({ state: "ready" });
    },
    fail: (message: string) => endLarger({ state: "failed", message }),
  },
  dictationFixture: {
    complete: () => heard({ state: "complete", text: "Testing one, two, three." }),
  },
});

const remote = remoteFixture();
const account = accountFixture();
// Voice's read aloud: a built-in model that makes no sound (speechFixture.ts).
window.speechFixture = speechFixture();
speechPlayer.use(window.speechFixture.api);

function Preview() {
  const params = new URLSearchParams(location.search);
  const legacy = params.has("legacy-instructions");
  const [closed, setClosed] = useState(false);
  const [customize] = useState(() => createCustomizeFixture());
  const [agents] = useState(() => agentsFixture());
  const target: InstructionsTarget =
    params.get("scope") === "chat"
      ? { type: "chat", chat_id: "fixture-chat" }
      : params.get("scope") === "folder"
        ? { type: "folder", folder_id: "fixture-folder" }
        : { type: "global" };
  if (closed)
    return (
      <main className="g-root">
        <h1>Back to workspace</h1>
      </main>
    );
  const page = (params.get("page") as Page | null) ?? (legacy ? "instructions" : "general");
  return (
    <SettingsScreen
      profiles={oneProfile}
      initialPage={page}
      initialSetting={params.get("setting") ?? undefined}
      instructionsTarget={target}
      info={info}
      setup={setup}
      general={general}
      updates={updates}
      dictation={dictation}
      speech={window.speechFixture?.api}
      remote={remote}
      account={account}
      workspace={customize.workspace}
      projectId={target.type === "global" ? null : "fixture-project"}
      chatLabel={target.type === "chat" ? "Fixture chat folder" : undefined}
      services={customize.services}
      agents={agents}
      factoryRoutes={factoryRoutes}
      reveal={async () => {
        calls.push("reveal");
      }}
      onBack={() => setClosed(true)}
      onSetup={() => {
        calls.push("setup");
      }}
      onDiagnostics={() => {
        calls.push("diagnostics");
      }}
    />
  );
}
export function mountSettingsPreview(container: HTMLElement): void {
  createRoot(container).render(
    <StrictMode>
      <Preview />
    </StrictMode>,
  );
}
