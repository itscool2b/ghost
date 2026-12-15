/**
 * Settings' pages, in the order and groups the navigation shows them (owner, 9 December 2026:
 * "overall organization also needs to be better"): the app itself; the agents and what they are
 * told; the tools beside a chat; reaching this computer from elsewhere; then what is still being
 * shaped, the person's data and the app's own facts. The search reads the index below;
 * check-settings.mjs keeps it in step with the rows the pages draw.
 */
export type Page =
  | "general"
  | "appearance"
  | "chats"
  | "voice"
  | "shortcuts"
  | "agents"
  | "factory"
  | "plugins"
  | "browser"
  | "mobile"
  | "game"
  | "terminal"
  | "instructions"
  | "memory"
  | "experiments"
  | "remote"
  | "privacy"
  | "about";

export const PAGE_GROUPS: readonly (readonly Page[])[] = [
  ["general", "appearance", "chats", "voice", "shortcuts"],
  ["agents", "factory", "plugins", "instructions", "memory"],
  ["browser", "mobile", "game", "terminal"],
  ["remote"],
  ["experiments", "privacy", "about"],
];

export const PAGE_LABELS: Readonly<Record<Page, string>> = {
  general: "General",
  appearance: "Appearance",
  chats: "Chats",
  voice: "Voice",
  shortcuts: "Shortcuts",
  agents: "Agents",
  factory: "Software Factory",
  plugins: "Customize",
  browser: "Browser",
  mobile: "Mobile",
  game: "Game",
  terminal: "Terminal",
  instructions: "Instructions",
  memory: "Project memory",
  experiments: "Experiments",
  remote: "Remote access",
  privacy: "Data & privacy",
  about: "About",
};

/**
 * The one line under a page's title: what the page is for, in a sentence. A page says the rest in
 * its sections. About has none: its head is the logo, the name and the version.
 */
export const PAGE_LEADS: Readonly<Record<Page, string | null>> = {
  general: "How new chats start, and what Ghost does while agents work.",
  appearance: "Light or dark, the theme Ghost wears, motion and text size.",
  chats: "How a chat opens, folds its steps and keeps its changes.",
  voice: "Dictation and reading aloud, both done on this computer.",
  shortcuts: "Every key Ghost answers to.",
  agents: "The agents on this computer: what is installed, what is signed in, what is new.",
  factory: "Which agent and model each kind of work runs on: your rules, then the router.",
  plugins: "Each agent manages its own plugins and MCP servers. Ghost opens its program for you.",
  instructions: "Tell agents how to work. Review the files and who reads them before applying.",
  memory: "What every chat in a project is told before it starts.",
  browser: "The browser beside your chats, and the tools agents use it with.",
  mobile: "The phone beside your chats, and the tools agents use it with.",
  game: "The game beside your chats, and the tools agents play it with.",
  terminal: "The terminal agents run commands in, the tools they use it with, and its text.",
  remote: "Reach this computer's chats from your phone, your assistants and your automations.",
  experiments:
    "Features still finding their shape. Each is off until you turn it on, and turning one off keeps what you made with it.",
  privacy: "Where Ghost keeps what it knows, and how to remove it.",
  about: null,
};

/**
 * A setting the search can find: its page, the row's own title, and other words for it.
 */
export interface SettingEntry {
  readonly page: Page;
  readonly title: string;
  readonly words?: string;
}

export const SETTINGS_INDEX: readonly SettingEntry[] = [
  {
    page: "experiments",
    title: "Software Factory",
    words:
      "coordinator coordinated projects workers subagents board tasks context routines experimental labs beta",
  },
  {
    page: "experiments",
    title: "Software Factory rules",
    words: "who does what routing agents models thinking kinds of work",
  },
  { page: "general", title: "Agent", words: "default new chat harness" },
  { page: "general", title: "Model", words: "default new chat" },
  { page: "general", title: "Thinking", words: "effort reasoning level default" },
  { page: "general", title: "Autonomy", words: "permissions ask auto-edit full auto approve" },
  { page: "general", title: "Notifications", words: "alerts background finished" },
  { page: "general", title: "Sounds", words: "audio chime tone finished needs you" },
  { page: "general", title: "Keep awake", words: "sleep power" },
  {
    page: "general",
    title: "Keep running in the background",
    words: "tray menu bar close quit window",
  },
  {
    page: "general",
    title: "Welcome and setup",
    words: "onboarding run setup again first project",
  },
  { page: "general", title: "Tour", words: "walkthrough guide show me around wing help" },
  { page: "voice", title: "Read aloud", words: "speak speech tts text to speech listen audio" },
  { page: "voice", title: "Voice", words: "speaker narrator accent read aloud sound" },
  { page: "appearance", title: "Mode", words: "appearance dark light system night day" },
  {
    page: "appearance",
    title: "Theme",
    words:
      "palette colours colors colorway colorways classic classics ghost void bone obsidian moss orchid gruvbox retro groove claude codex grok pi antigravity cursor opencode oh-my-pi hermes",
  },
  { page: "appearance", title: "Motion", words: "animation reduced off" },
  { page: "appearance", title: "Text size", words: "font density compact comfortable" },
  {
    page: "chats",
    title: "Open new chats in",
    words: "terminal tui gui interface claude code codex own cli new chat default",
  },
  {
    page: "chats",
    title: "Keep steps open",
    words: "worked for fold folding thinking tools interim messages",
  },
  { page: "chats", title: "Automatic checkpoints", words: "undo files changes snapshot" },
  {
    page: "chats",
    title: "Open files in",
    words: "editor cursor vs code visual studio zed jetbrains intellij line links",
  },
  { page: "voice", title: "Dictation", words: "speech voice talk parakeet transcribe" },
  {
    page: "voice",
    title: "Larger model",
    words: "dictation accuracy better download parakeet ultra languages spanish french german",
  },
  { page: "voice", title: "Microphone", words: "input audio device mic" },
  { page: "voice", title: "Test your microphone", words: "mic level check speech" },
  { page: "shortcuts", title: "Shortcuts", words: "keyboard keys hotkeys" },
  { page: "agents", title: "Agents", words: "install update claude code codex pi cursor harness" },
  {
    page: "agents",
    title: "Continue on another account",
    words: "usage limit rate limit accounts switch automatically auto continue out of usage",
  },
  {
    page: "factory",
    title: "Coordinator",
    words: "plans starts workers reports rule route kind of work agent model thinking",
  },
  {
    page: "factory",
    title: "Logic and architecture",
    words: "architecture data models hard parts rule route kind of work agent model thinking",
  },
  {
    page: "factory",
    title: "Implementation",
    words: "code writes changes rule route kind of work agent model thinking",
  },
  {
    page: "factory",
    title: "Design",
    words: "screens styling visual polish ui rule route kind of work agent model thinking",
  },
  {
    page: "factory",
    title: "Infrastructure",
    words: "builds deploys ci environments devops rule route kind of work agent model thinking",
  },
  {
    page: "factory",
    title: "Writing",
    words: "copy docs marketing text rule route kind of work agent model thinking",
  },
  {
    page: "factory",
    title: "Review and tests",
    words: "review tests testing qa rule route kind of work agent model thinking",
  },
  {
    page: "factory",
    title: "Research",
    words: "reads docs compares options rule route kind of work agent model thinking",
  },
  {
    page: "factory",
    title: "Router mode",
    words: "auto router lowest cost cheapest balanced best quality routing",
  },
  {
    page: "factory",
    title: "Avoid accounts near their limit",
    words: "usage limit headroom accounts router skip",
  },
  {
    page: "factory",
    title: "Agents it may pick",
    words: "router exclude leave out agents harnesses allowed",
  },
  {
    page: "plugins",
    title: "Customize",
    words: "manage plugins mcp servers marketplaces skills extensions tools",
  },
  {
    page: "browser",
    title: "Browser use",
    words: "browser universal plugin built-in web pages annotate agents tools turn off",
  },
  {
    page: "browser",
    title: "Tools for agents",
    words: "browser tools exposed agents navigate click screenshot",
  },
  { page: "browser", title: "Save passwords", words: "browser sign-ins sign in autofill" },
  { page: "browser", title: "Browsing history", words: "browser pages visited" },
  {
    page: "browser",
    title: "Clear browsing data",
    words: "browser cookies cache history passwords sign out",
  },
  {
    page: "mobile",
    title: "Mobile",
    words:
      "mobile universal plugin built-in phone app android emulator device agents tools turn off",
  },
  {
    page: "mobile",
    title: "Device tools for agents",
    words: "mobile phone tools agents tap swipe screenshot install launch logs",
  },
  { page: "mobile", title: "Android", words: "mobile sdk emulator adb set up download google" },
  { page: "mobile", title: "iPhone", words: "ios simulator xcode mac apple axe" },
  {
    page: "game",
    title: "Game",
    words: "game universal plugin built-in games godot engine play pane agents tools turn off",
  },
  {
    page: "game",
    title: "Game tools for agents",
    words: "game tools agents run play act freeze filmstrip scene inspect logs eval code",
  },
  { page: "game", title: "Godot", words: "godot engine download get fetch version installed" },
  {
    page: "game",
    title: "Other engines",
    words: "unity unreal roblox web three phaser engine connect",
  },
  {
    page: "terminal",
    title: "Terminal",
    words:
      "terminal universal plugin built-in agent commands shell run dev server agents tools turn off",
  },
  {
    page: "terminal",
    title: "Terminal tools for agents",
    words: "terminal tools agents run start read write stop list env shell bash powershell wsl",
  },
  {
    page: "terminal",
    title: "Show the agent's commands",
    words: "terminal panel open pop up automatically agent command watch",
  },
  {
    page: "terminal",
    title: "Terminal font",
    words: "monospace typeface kitty alacritty ghostty foot nerd font system terminal appearance",
  },
  {
    page: "terminal",
    title: "Terminal size",
    words: "font size points pixels terminal text appearance",
  },
  { page: "instructions", title: "Instructions", words: "agents.md claude.md rules prompt" },
  { page: "instructions", title: "Applies to", words: "scope folder project global chat" },
  {
    page: "instructions",
    title: "Copy into new worktree chats",
    words: "worktree gitignored local instruction files",
  },
  { page: "memory", title: "Project memory", words: "context notes shared" },
  {
    page: "memory",
    title: "Let agents edit memory",
    words: "agent edits write update read only",
  },
  {
    page: "remote",
    title: "Remote access",
    words: "phone mobile browser relay connect away sessions",
  },
  {
    page: "remote",
    title: "Open at sign-in",
    words: "start login launch startup boot restart background tray remote",
  },
  {
    page: "remote",
    title: "Keep this computer awake",
    words: "sleep power idle awake reachable remote",
  },
  {
    page: "remote",
    title: "Ghost account",
    words: "sign in email code plan plus upgrade subscription billing connections computers remote",
  },
  { page: "remote", title: "Pair a device", words: "phone qr code link scan remote" },
  { page: "remote", title: "Devices", words: "paired phone browser remove unpair remote" },
  { page: "remote", title: "Link a bot", words: "grok bot mcp connector assistant remote" },
  { page: "remote", title: "Bots", words: "linked bot remove level full control remote" },
  {
    page: "remote",
    title: "New automation",
    words: "automation webhook hook trigger ci github alert issue remote",
  },
  { page: "remote", title: "Automations", words: "automation webhook address remove renew remote" },
  { page: "privacy", title: "Data folder", words: "files location storage" },
  { page: "privacy", title: "What stays on this device", words: "privacy local audio" },
  {
    page: "privacy",
    title: "Delete all Ghost data",
    words: "reset remove uninstall erase",
  },
  { page: "about", title: "Updates", words: "version upgrade release" },
  {
    page: "about",
    title: "Check for updates automatically",
    words: "update upgrade version release new",
  },
  { page: "about", title: "Diagnostics", words: "logs troubleshooting startup" },
  { page: "about", title: "Third-party notices", words: "licenses open source" },
  { page: "about", title: "Terms of Service", words: "legal terms agreement bash.ai" },
  { page: "about", title: "Privacy Policy", words: "legal privacy data personal information" },
  { page: "about", title: "This device", words: "operating system version windows macos" },
];

/**
 * The settings matching `query`, best first: titles that start with it, then titles containing
 * it, then other words or the page's name. Every word of the query must match somewhere.
 */
export function searchSettings(query: string): SettingEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const scored: { entry: SettingEntry; score: number; index: number }[] = [];
  SETTINGS_INDEX.forEach((entry, index) => {
    const title = entry.title.toLowerCase();
    const haystack = `${title} ${entry.words ?? ""} ${PAGE_LABELS[entry.page].toLowerCase()}`;
    if (!words.every((word) => haystack.includes(word))) return;
    const phrase = words.join(" ");
    const score = title.startsWith(phrase) ? 0 : title.includes(phrase) ? 1 : 2;
    scored.push({ entry, score, index });
  });
  return scored.sort((a, b) => a.score - b.score || a.index - b.index).map((match) => match.entry);
}
