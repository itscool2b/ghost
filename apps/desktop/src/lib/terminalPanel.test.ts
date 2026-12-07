import { describe, expect, it, vi } from "vitest";
import type {
  AgentTerminalEvent,
  AgentTerminalInfo,
  ProjectShellChoice,
  ProjectTerminalReview,
} from "../bindings";
import type { AgentTerminalApi } from "./agentTerminal";
import type { ProjectToolsApi } from "./projectTools";
import type { TerminalState, TerminalTransport } from "./terminal";
import type { RememberedPanel, TerminalMemory } from "./terminalMemory";
import {
  AGENT_QUIET_MS,
  type AgentRuntimeFactory,
  clampHeight,
  holdsShell,
  nextTitle,
  PANEL_HEIGHT_DEFAULT,
  PANEL_HEIGHT_MAX,
  PANEL_HEIGHT_MIN,
  type RuntimeFactory,
  shellTitle,
  TerminalPanels,
  type TerminalRuntime,
} from "./terminalPanel";

const SHELLS: ProjectShellChoice[] = [
  { id: "power_shell", label: "PowerShell", program: "powershell.exe", args: ["-NoProfile"] },
  { id: "command_prompt", label: "Command Prompt", program: "cmd.exe", args: ["/D"] },
];

function review(shells = SHELLS): ProjectTerminalReview {
  return { folder: "C:/worktrees/sidebar", shells };
}

interface FakeRuntime extends TerminalRuntime {
  readonly label: string;
  readonly transport: TerminalTransport;
  status(status: TerminalState): void;
  disposed: boolean;
}

/** Remembered panels in memory, as the window's storage would keep them. */
function memory(initial: Record<string, RememberedPanel> = {}) {
  const kept = new Map(Object.entries(initial));
  const writes: string[] = [];
  const store: TerminalMemory = {
    read: (chatId) => kept.get(chatId) ?? null,
    write: (chatId, panel) => {
      writes.push(chatId);
      if (panel) kept.set(chatId, panel);
      else kept.delete(chatId);
    },
  };
  return { store, kept, writes };
}

function rig(
  options: {
    reviews?: (() => Promise<ProjectTerminalReview>)[];
    limit?: number;
    memory?: TerminalMemory;
    now?: () => number;
  } = {},
) {
  const reviews = options.reviews ?? [];
  const api: ProjectToolsApi = {
    review: vi.fn(async () => {
      throw new Error("The panel never asks for a review that holds a token.");
    }),
    terminalReview: vi.fn(async () => {
      const next = reviews.shift();
      return next ? next() : review();
    }),
    openEditor: vi.fn(async () => {}),
    terminal: vi.fn(
      (chatId: string, shell: string) =>
        ({
          chatId,
          shell,
          start: vi.fn(async (id: string) => id),
        }) as unknown as TerminalTransport,
    ),
  };
  const runtimes: FakeRuntime[] = [];
  const factory: RuntimeFactory = ({ transport, label, onStatus }) => {
    const runtime: FakeRuntime = {
      label,
      transport,
      disposed: false,
      status: onStatus,
      attach: vi.fn(),
      detach: vi.fn(),
      focus: vi.fn(),
      dispose: vi.fn(async () => {
        runtime.disposed = true;
      }),
    };
    runtimes.push(runtime);
    return runtime;
  };
  const panels = new TerminalPanels(api, factory, options.limit, options.memory, options.now);
  const tab = (id: string | null) => (id ? panels.getSnapshot().tabs.get(id) : undefined);
  return { api, panels, runtimes, tab };
}

describe("the docked terminal panels", () => {
  it("shows setup output in a docked tab and leaves completion to the Rust owner", async () => {
    const { panels, runtimes, api, tab } = rig();
    const transport = {} as TerminalTransport;
    panels.setupTab("chat", transport, "C:/worktrees/setup");
    expect(tab(panels.panel("chat").active)).toMatchObject({
      title: "Setup",
      folder: "C:/worktrees/setup",
      shell: null,
    });
    expect(api.terminalReview).not.toHaveBeenCalled();
    expect(runtimes[0]?.transport).toBe(transport);
    panels.hide("chat");
    expect(runtimes[0]?.disposed).toBe(false);
    await panels.closeTab(panels.panel("chat").active as string);
    expect(runtimes[0]?.disposed).toBe(true);
  });
  it("runs Run in one tab of its own per chat, with its address, until it stops", async () => {
    const { panels, runtimes, api, tab } = rig({ limit: 2 });
    const transport = {} as TerminalTransport;
    panels.runTab("chat", transport, "C:/worktrees/run", "http://localhost:25040");
    const id = panels.panel("chat").active as string;
    expect(tab(id)).toMatchObject({
      purpose: "run",
      title: "Run",
      folder: "C:/worktrees/run",
      url: "http://localhost:25040",
      status: { state: "starting" },
    });
    expect(api.terminalReview).not.toHaveBeenCalled();
    expect(runtimes[0]?.transport).toBe(transport);
    expect(panels.runningTab("chat")).toBe(id);
    expect(panels.runningTab("other")).toBeNull();
    // Asking again while it runs shows that tab instead of starting another.
    await panels.newTab("chat");
    panels.runTab("chat", transport, "C:/worktrees/run", "http://localhost:25040");
    expect(panels.panel("chat").active).toBe(id);
    expect(runtimes).toHaveLength(2);
    // Renamed and cleared, it is Run again.
    panels.rename(id, "Dev server");
    panels.rename(id, " ");
    expect(tab(id)?.title).toBe("Run");
    // Once it exits it no longer counts as running, and the app's limit holds for a new one.
    runtimes[0]?.status({ state: "finished", exitCode: 1, truncated: false });
    expect(panels.runningTab("chat")).toBeNull();
    panels.runTab("other", transport, "C:/worktrees/other", "http://localhost:25050");
    // Shown, the shell and the other Run start and hold their slots.
    runtimes[1]?.status({ state: "running" });
    runtimes[2]?.status({ state: "running" });
    panels.runTab("third", transport, "C:/worktrees/third", "http://localhost:25060");
    expect(panels.panel("third").notice).toBe(
      "2 terminals are open. Close one before starting Run.",
    );
    await panels.closeTab(id);
    expect(runtimes[0]?.disposed).toBe(true);
  });
  it("remembers a chat's open terminals from the person's actions, never from a shell's exit", async () => {
    const { store, kept } = memory();
    const { panels, runtimes } = rig({ memory: store });
    await panels.newTab("chat", "power_shell");
    await panels.newTab("chat", "command_prompt");
    const [first, second] = panels.panel("chat").tabs as [string, string];
    panels.rename(second, "Tests");
    panels.runTab(
      "chat",
      {} as TerminalTransport,
      "C:/worktrees/sidebar",
      "http://localhost:25000",
    );
    expect(kept.get("chat")?.tabs).toEqual([
      { kind: "shell", shell: "power_shell", title: "PowerShell", named: false },
      { kind: "shell", shell: "command_prompt", title: "Tests", named: true },
      { kind: "run" },
    ]);
    expect(kept.get("chat")?.open).toBe(true);
    // Quitting stops every shell; that is no reason to forget them.
    for (const runtime of runtimes) runtime.status({ state: "failed", message: "closed" });
    expect(kept.get("chat")?.tabs).toHaveLength(3);
    // Closing a tab or hiding the panel is the person's choice and is kept.
    runtimes[0]?.status({ state: "running" });
    await panels.closeTab(second);
    panels.hide("chat");
    expect(kept.get("chat")).toMatchObject({
      tabs: [{ kind: "shell", shell: "power_shell", title: "PowerShell", named: false }],
      open: false,
    });
    await panels.closeTab(first);
    expect(kept.has("chat")).toBe(false);
  });

  it("offers a chat's remembered terminals once, starts them only on Resume, and forgets on Not now", async () => {
    const remembered: RememberedPanel = {
      tabs: [
        { kind: "shell", shell: "command_prompt", title: "Tests", named: true },
        { kind: "run" },
        { kind: "shell", shell: "power_shell", title: "PowerShell", named: false },
      ],
      open: true,
      savedAt: 1,
    };
    const { store, kept } = memory({ chat: remembered, other: remembered });
    const { panels, api, runtimes, tab } = rig({ memory: store });
    panels.restore("chat");
    expect(panels.panel("chat")).toMatchObject({ open: true, resume: remembered.tabs, tabs: [] });
    expect(api.terminalReview).not.toHaveBeenCalled();
    // Showing the panel shows the offer, not a new shell.
    panels.hide("chat");
    panels.show("chat");
    expect(api.terminalReview).not.toHaveBeenCalled();
    // A second look in the same run offers nothing new.
    panels.restore("chat");
    const onRun = vi.fn(() =>
      panels.runTab(
        "chat",
        {} as TerminalTransport,
        "C:/worktrees/sidebar",
        "http://localhost:25000",
      ),
    );
    await panels.resume("chat", onRun);
    expect(panels.panel("chat").resume).toBeNull();
    expect(onRun).toHaveBeenCalledTimes(1);
    expect(panels.panel("chat").tabs.map((id) => tab(id)?.title)).toEqual([
      "Tests",
      "Run",
      "PowerShell",
    ]);
    expect(runtimes).toHaveLength(3);
    // Not now forgets the other chat's panel and starts nothing.
    panels.restore("other");
    panels.dismissResume("other");
    expect(panels.panel("other").resume).toBeNull();
    expect(kept.has("other")).toBe(false);
    expect(runtimes).toHaveLength(3);
  });

  it("shows a reviewed shell in the chat's folder on the first toggle, and only then", async () => {
    const { api, panels, runtimes, tab } = rig();
    expect(panels.panel("chat").open).toBe(false);
    expect(api.terminalReview).not.toHaveBeenCalled();
    panels.toggle("chat");
    const panel = panels.panel("chat");
    expect(panel.open).toBe(true);
    expect(tab(panel.active)?.status).toEqual({ state: "reviewing" });
    await vi.waitFor(() => expect(runtimes).toHaveLength(1));
    expect(api.terminalReview).toHaveBeenCalledWith("chat");
    expect(api.terminal).toHaveBeenCalledWith("chat", "power_shell");
    const opened = tab(panels.panel("chat").active);
    expect(opened).toMatchObject({
      title: "PowerShell",
      folder: "C:/worktrees/sidebar",
      shell: SHELLS[0],
      status: { state: "starting" },
    });
    expect(runtimes[0]?.label).toBe("PowerShell terminal");
    expect(panels.panel("chat").shells).toEqual(SHELLS);
  });

  it("hides without stopping the shell and shows the same tab again", async () => {
    const { api, panels, runtimes } = rig();
    panels.show("chat");
    await vi.waitFor(() => expect(runtimes).toHaveLength(1));
    panels.toggle("chat");
    expect(panels.panel("chat")).toMatchObject({ open: false });
    expect(panels.panel("chat").tabs).toHaveLength(1);
    expect(runtimes[0]?.disposed).toBe(false);
    panels.toggle("chat");
    expect(panels.panel("chat").open).toBe(true);
    expect(api.terminalReview).toHaveBeenCalledTimes(1);
  });

  it("asks for focus when the person shows, adds or picks a terminal, never when hiding", async () => {
    const { panels, runtimes } = rig();
    panels.show("chat");
    const shown = panels.panel("chat").focus;
    await vi.waitFor(() => expect(runtimes).toHaveLength(1));
    expect(shown).toBeGreaterThan(0);
    await panels.newTab("chat");
    const added = panels.panel("chat").focus;
    expect(added).toBeGreaterThan(shown);
    panels.hide("chat");
    expect(panels.panel("chat").focus).toBe(added);
    const first = panels.panel("chat").tabs[0] ?? "";
    panels.select("chat", first);
    expect(panels.panel("chat")).toMatchObject({ active: first, focus: added + 1 });
    // Arrow keys on the tabs move the selection and leave focus on the tabs.
    panels.select("chat", panels.panel("chat").tabs[1] ?? "", false);
    expect(panels.panel("chat").focus).toBe(added + 1);
  });

  it("numbers tabs per chat, takes a chosen shell and keeps chats apart", async () => {
    const { api, panels, tab } = rig();
    await panels.newTab("chat");
    await panels.newTab("chat");
    await panels.newTab("chat", "command_prompt");
    await panels.newTab("other");
    const titles = panels.panel("chat").tabs.map((id) => tab(id)?.title);
    expect(titles).toEqual(["PowerShell", "PowerShell 2", "Command Prompt"]);
    expect(api.terminal).toHaveBeenLastCalledWith("other", "power_shell");
    expect(panels.panel("other").tabs.map((id) => tab(id)?.title)).toEqual(["PowerShell"]);
    expect(nextTitle("PowerShell", ["PowerShell", "PowerShell 3"])).toBe("PowerShell 2");
  });

  it("names the person's own shell by its program, as their terminal app does", () => {
    const own = { id: "login", label: "Your shell (fish)", program: "/usr/bin/fish" } as const;
    expect(shellTitle(own)).toBe("fish");
    expect(shellTitle({ ...own, program: "C:\\tools\\nu.exe" })).toBe("nu.exe");
    expect(shellTitle({ ...own, program: "" })).toBe("Your shell (fish)");
    expect(shellTitle({ id: "bash", label: "Plain Bash", program: "/usr/bin/bash" })).toBe(
      "Plain Bash",
    );
  });

  it("refuses a terminal past the app's limit before asking Rust, counting only started shells", async () => {
    const { api, panels, runtimes, tab } = rig({ limit: 2 });
    await panels.newTab("chat");
    await panels.newTab("other");
    // Neither tab was shown yet, so neither shell started: they hold no slot.
    await panels.newTab("third");
    expect(panels.panel("third").notice).toBeNull();
    await panels.closeTab(panels.panel("third").active ?? "");
    // Shown, their shells start and count.
    runtimes[0]?.status({ state: "running" });
    runtimes[1]?.status({ state: "starting" });
    await panels.newTab("chat");
    expect(api.terminalReview).toHaveBeenCalledTimes(3);
    expect(panels.panel("chat").notice).toBe(
      "2 terminals are open. Close one before opening another.",
    );
    expect(panels.panel("chat").tabs).toHaveLength(1);
    // An exited shell keeps its output but no longer holds a Rust slot.
    runtimes[0]?.status({ state: "finished", exitCode: 0, truncated: false });
    expect(tab(panels.panel("chat").active)?.status.state).toBe("finished");
    await panels.newTab("chat");
    expect(api.terminalReview).toHaveBeenCalledTimes(4);
    expect(panels.panel("chat").notice).toBeNull();
    expect(holdsShell({ state: "finished", exitCode: 0, truncated: false })).toBe(false);
    expect(holdsShell({ state: "running" })).toBe(true);
  });

  it("a tab first shown after ten minutes starts", async () => {
    vi.useFakeTimers();
    try {
      const { api, panels, runtimes } = rig();
      await panels.newTab("chat");
      await panels.newTab("chat");
      // The second tab waits unseen well past any review's lifetime...
      await vi.advanceTimersByTimeAsync(11 * 60 * 1000);
      const transport = runtimes[1]?.transport;
      // ...and opens in one step when it shows: Rust checks the folder and the shell then, so
      // nothing it carries can have expired.
      expect(api.terminal).toHaveBeenLastCalledWith("chat", "power_shell");
      await expect(transport?.start("terminal-2", "", { rows: 24, cols: 80 })).resolves.toBe(
        "terminal-2",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("closes a tab by stopping its shell, picks its neighbour, and hides with the last one", async () => {
    const { panels, runtimes } = rig();
    await panels.newTab("chat");
    await panels.newTab("chat");
    await panels.newTab("chat");
    const [first, second, third] = panels.panel("chat").tabs;
    panels.select("chat", second ?? "");
    await panels.closeTab(second ?? "");
    expect(runtimes[1]?.disposed).toBe(true);
    expect(panels.panel("chat")).toMatchObject({ active: third, tabs: [first, third] });
    await panels.closeTab(third ?? "");
    expect(panels.panel("chat").active).toBe(first);
    await panels.closeTab(first ?? "");
    expect(panels.panel("chat")).toMatchObject({ open: false, tabs: [], active: null });
    expect(runtimes.every((runtime) => runtime.disposed)).toBe(true);
  });

  it("shows Rust's refusal on the tab and starts nothing", async () => {
    const { panels, runtimes, tab } = rig({
      reviews: [
        async () => {
          throw new Error("Locate this chat's folder before opening project tools.");
        },
        async () => review([]),
      ],
    });
    await panels.newTab("chat");
    expect(tab(panels.panel("chat").active)?.status).toEqual({
      state: "failed",
      message: "Locate this chat's folder before opening project tools.",
    });
    await panels.newTab("chat");
    expect(tab(panels.panel("chat").active)?.status).toEqual({
      state: "failed",
      message: "No supported native shell was found.",
    });
    expect(runtimes).toHaveLength(0);
  });

  it("never creates a shell for a tab closed while its review was pending", async () => {
    let finish: (value: ProjectTerminalReview) => void = () => {};
    const { api, panels, runtimes } = rig({
      reviews: [() => new Promise((resolve) => (finish = resolve))],
    });
    const opening = panels.newTab("chat");
    await vi.waitFor(() => expect(api.terminalReview).toHaveBeenCalled());
    await panels.closeTab(panels.panel("chat").active ?? "");
    finish(review());
    await opening;
    expect(runtimes).toHaveLength(0);
    expect(api.terminal).not.toHaveBeenCalled();
    expect(panels.panel("chat").tabs).toEqual([]);
  });

  it("renames a tab in up to 40 characters and gives an emptied name back to its shell", async () => {
    const { panels, tab } = rig();
    await panels.newTab("chat");
    await panels.newTab("chat");
    const second = panels.panel("chat").tabs[1] ?? "";
    panels.rename(second, `  dev   server ${"x".repeat(60)}`);
    expect(tab(second)).toMatchObject({ named: true });
    expect(tab(second)?.title).toHaveLength(40);
    expect(tab(second)?.title.startsWith("dev server x")).toBe(true);
    panels.rename(second, "   ");
    expect(tab(second)).toMatchObject({ title: "PowerShell 2", named: false });
  });

  it("keeps heights on the 4px grid, inside the bounds and the room the view has", () => {
    const { panels } = rig();
    expect(panels.panel("chat").height).toBe(PANEL_HEIGHT_DEFAULT);
    panels.setHeight("chat", 333.7);
    expect(panels.panel("chat").height).toBe(332);
    panels.setHeight("chat", 10);
    expect(panels.panel("chat").height).toBe(PANEL_HEIGHT_MIN);
    panels.setHeight("chat", 5000);
    expect(panels.panel("chat").height).toBe(PANEL_HEIGHT_MAX);
    panels.setHeight("chat", 600, 401);
    expect(panels.panel("chat").height).toBe(400);
    expect(clampHeight(500, 50)).toBe(PANEL_HEIGHT_MIN);
    expect(clampHeight(Number.NaN)).toBe(PANEL_HEIGHT_MIN);
  });

  it("stops every shell on dispose and stays usable for the next mount", async () => {
    const { panels, runtimes } = rig();
    await panels.newTab("chat");
    await panels.newTab("other");
    await panels.dispose();
    expect(runtimes.every((runtime) => runtime.disposed)).toBe(true);
    expect(panels.panel("chat").tabs).toEqual([]);
    await panels.newTab("chat");
    expect(panels.panel("chat").tabs).toHaveLength(1);
  });
});

/** A command as Rust lists it: `pnpm dev` running in the chat's worktree. */
function command(id: string, change: Partial<AgentTerminalInfo> = {}): AgentTerminalInfo {
  return {
    id,
    chat_id: "chat",
    name: "t1",
    command: "pnpm dev",
    shell: "Git Bash",
    folder: "C:/worktrees/sidebar",
    started_at: 1,
    ended_at: null,
    exit_code: null,
    running: true,
    stopped: false,
    ...change,
  };
}

/** The agent terminal without Rust: its listing, its news and what the panel asked of it. */
function agentTerminal(listed: AgentTerminalInfo[] = []) {
  let listener: ((event: AgentTerminalEvent) => void) | null = null;
  const api: AgentTerminalApi = {
    list: vi.fn(async (chatId: string) => listed.filter((info) => info.chat_id === chatId)),
    read: vi.fn(async () => {
      throw new Error("The fake views never read.");
    }),
    write: vi.fn(async () => {}),
    stop: vi.fn(async () => {}),
    listen: vi.fn((next: (event: AgentTerminalEvent) => void) => {
      listener = next;
      return () => {
        listener = null;
      };
    }),
  };
  const views: (TerminalRuntime & { terminal: string; label: string; disposed: boolean })[] = [];
  const factory: AgentRuntimeFactory = ({ terminal, label }) => {
    const view = {
      terminal,
      label,
      disposed: false,
      attach: vi.fn(),
      detach: vi.fn(),
      focus: vi.fn(),
      dispose: vi.fn(async () => {
        view.disposed = true;
      }),
    };
    views.push(view);
    return view;
  };
  const started = (info: AgentTerminalInfo, opens = true) =>
    listener?.({ news: { terminal: info, started: true }, opens });
  const ended = (info: AgentTerminalInfo) =>
    listener?.({
      news: {
        terminal: { ...info, running: false, ended_at: 2, exit_code: info.exit_code ?? 0 },
        started: false,
      },
      opens: true,
    });
  return { api, factory, views, started, ended, listening: () => listener !== null };
}

/** Lets the listing the panel asked for arrive. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the agent's commands in the panels", () => {
  it("opens the chat's panel on a command as it starts, without taking the person's focus", () => {
    const { panels, tab } = rig();
    const agents = agentTerminal();
    panels.connectAgents(agents.api, agents.factory);
    agents.started(command("a"));
    const panel = panels.panel("chat");
    expect(panel.open).toBe(true);
    expect(panel.focus).toBe(0);
    expect(tab(panel.active)).toMatchObject({
      purpose: "agent",
      title: "pnpm dev",
      folder: "C:/worktrees/sidebar",
      status: { state: "running" },
      agent: { terminal: "a", name: "t1", shell: "Git Bash", stopped: false },
    });
    expect(agents.views[0]).toMatchObject({ terminal: "a", label: "pnpm dev terminal" });
    expect(panels.agentRunning("chat")).toBe(true);
    agents.ended(command("a", { exit_code: 2 }));
    expect(panels.panel("chat").tabs).toHaveLength(1);
    expect(tab(panels.panel("chat").active)?.status).toEqual({
      state: "finished",
      exitCode: 2,
      truncated: false,
    });
    expect(panels.agentRunning("chat")).toBe(false);
  });

  it("never counts the agent's commands against the person's own shells", async () => {
    const { panels } = rig({ limit: 1 });
    const agents = agentTerminal();
    panels.connectAgents(agents.api, agents.factory);
    agents.started(command("a"));
    expect(await panels.newTab("chat")).not.toBeNull();
    expect(panels.panel("chat").notice).toBeNull();
    expect(panels.panel("chat").tabs).toHaveLength(2);
  });

  it("keeps a panel hidden during the stretch the person hid it in, then opens for a new one", () => {
    let now = 0;
    const { panels, tab } = rig({ now: () => now });
    const agents = agentTerminal();
    panels.connectAgents(agents.api, agents.factory);
    agents.started(command("a"));
    now = 10_000;
    panels.hide("chat");
    now = 30_000;
    agents.started(command("b", { name: "t2", command: "pnpm test" }));
    expect(panels.panel("chat").open).toBe(false);
    expect(tab(panels.panel("chat").active)?.agent?.terminal).toBe("a");
    now = 40_000;
    agents.ended(command("a"));
    agents.ended(command("b", { name: "t2", command: "pnpm test" }));
    now = 40_000 + AGENT_QUIET_MS;
    agents.started(command("c", { name: "t3", command: "pnpm lint" }));
    expect(panels.panel("chat").open).toBe(true);
    expect(tab(panels.panel("chat").active)?.agent?.terminal).toBe("c");
  });

  it("adds the tab without opening the panel when the person turned that off", () => {
    const { panels } = rig();
    const agents = agentTerminal();
    panels.connectAgents(agents.api, agents.factory);
    agents.started(command("a"), false);
    expect(panels.panel("chat").open).toBe(false);
    expect(panels.panel("chat").tabs).toHaveLength(1);
    expect(panels.agentRunning("chat")).toBe(true);
  });

  it("never takes the place of the person's own shell", async () => {
    const { panels, tab } = rig();
    const agents = agentTerminal();
    panels.connectAgents(agents.api, agents.factory);
    const shell = await panels.newTab("chat");
    agents.started(command("a"));
    expect(panels.panel("chat").active).toBe(shell);
    expect(panels.panel("chat").tabs).toHaveLength(2);
    // An ended command's tab gives way to the next command.
    await panels.closeTab(shell as string);
    agents.ended(command("a"));
    agents.started(command("b", { name: "t2" }));
    expect(tab(panels.panel("chat").active)?.agent?.terminal).toBe("b");
  });

  it("shows what ran before the window saw it, in each chat as it shows, opening nothing", async () => {
    const { panels, tab } = rig();
    const agents = agentTerminal([
      command("old", { running: false, exit_code: 1, ended_at: 2 }),
      command("live", { name: "t2", command: "pnpm dev --port 3000" }),
      command("elsewhere", { chat_id: "other" }),
    ]);
    // A chat shown before the panels connected is listed as they do.
    panels.restore("chat");
    panels.connectAgents(agents.api, agents.factory);
    await settle();
    const panel = panels.panel("chat");
    expect(panel.open).toBe(false);
    expect(panel.tabs.map((id) => tab(id)?.agent?.terminal)).toEqual(["old", "live"]);
    expect(tab(panel.tabs[0] as string)?.status).toEqual({
      state: "finished",
      exitCode: 1,
      truncated: false,
    });
    expect(agents.api.list).toHaveBeenCalledWith("chat");
    expect(agents.api.list).not.toHaveBeenCalledWith("other");
    // News of a listed command updates its tab instead of adding one.
    agents.ended(command("live", { name: "t2", command: "pnpm dev --port 3000" }));
    expect(panels.panel("chat").tabs).toHaveLength(2);
    panels.restore("other");
    await settle();
    expect(panels.panel("other").tabs).toHaveLength(1);
  });

  it("leaves the offer of the person's remembered shells standing beside the agent's tabs", () => {
    const kept = memory({
      chat: {
        tabs: [{ kind: "shell", shell: "power_shell", title: "PowerShell", named: false }],
        open: false,
        savedAt: 1,
      },
    });
    const { panels } = rig({ memory: kept.store });
    const agents = agentTerminal();
    panels.connectAgents(agents.api, agents.factory);
    agents.started(command("a"));
    panels.restore("chat");
    expect(panels.panel("chat").resume).toHaveLength(1);
    expect(panels.panel("chat").open).toBe(true);
  });

  it("stops a command when its tab closes, and the tab never comes back", async () => {
    const { panels } = rig();
    const agents = agentTerminal([command("a")]);
    panels.connectAgents(agents.api, agents.factory);
    agents.started(command("a"));
    await panels.closeTab(panels.panel("chat").active as string);
    expect(agents.api.stop).toHaveBeenCalledWith("a");
    expect(agents.views[0]?.disposed).toBe(true);
    agents.ended(command("a"));
    panels.restore("chat");
    await settle();
    expect(panels.panel("chat").tabs).toEqual([]);
  });

  it("closes an ended command's tab without stopping anything", async () => {
    const { panels } = rig();
    const agents = agentTerminal();
    panels.connectAgents(agents.api, agents.factory);
    agents.started(command("a"));
    agents.ended(command("a"));
    await panels.closeTab(panels.panel("chat").active as string);
    expect(agents.api.stop).not.toHaveBeenCalled();
  });

  it("stops a command from its tab and keeps the tab with its output", async () => {
    const { panels } = rig();
    const agents = agentTerminal();
    panels.connectAgents(agents.api, agents.factory);
    agents.started(command("a"));
    const id = panels.panel("chat").active as string;
    await panels.stopAgent(id);
    expect(agents.api.stop).toHaveBeenCalledWith("a");
    expect(panels.panel("chat").tabs).toEqual([id]);
    expect(agents.views[0]?.disposed).toBe(false);
  });

  it("does not let the person rename the agent's commands", () => {
    const { panels, tab } = rig();
    const agents = agentTerminal();
    panels.connectAgents(agents.api, agents.factory);
    agents.started(command("a"));
    const id = panels.panel("chat").active as string;
    panels.rename(id, "server");
    expect(tab(id)?.title).toBe("pnpm dev");
  });

  it("leaves the agent's commands running when the panels go, and stops listening", async () => {
    const { panels } = rig();
    const agents = agentTerminal();
    const disconnect = panels.connectAgents(agents.api, agents.factory);
    agents.started(command("a"));
    await panels.dispose();
    disconnect();
    expect(agents.api.stop).not.toHaveBeenCalled();
    expect(agents.views[0]?.disposed).toBe(true);
    expect(agents.listening()).toBe(false);
  });
});
