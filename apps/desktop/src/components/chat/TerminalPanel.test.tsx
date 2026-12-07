import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { AgentTerminalEvent } from "../../bindings";
import type { ProjectToolsApi } from "../../lib/projectTools";
import type { TerminalTransport } from "../../lib/terminal";
import { TerminalPanels } from "../../lib/terminalPanel";
import { TerminalPanel, tabStatusLine } from "./TerminalPanel";
import { isPanelToggle, shellKeys } from "./terminalRuntime";

const key = (init: Partial<KeyboardEvent>) =>
  ({
    type: "keydown",
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    key: "",
    code: "",
    ...init,
  }) as KeyboardEvent;

function panels(terminalReview: ProjectToolsApi["terminalReview"]) {
  const api: ProjectToolsApi = {
    review: vi.fn(),
    terminalReview,
    openEditor: vi.fn(async () => {}),
    terminal: () => ({}) as TerminalTransport,
  };
  return new TerminalPanels(api, () => ({
    attach: vi.fn(),
    detach: vi.fn(),
    focus: vi.fn(),
    dispose: vi.fn(async () => {}),
  }));
}

describe("the terminal panel", () => {
  it("renders nothing while hidden", () => {
    const store = panels(vi.fn());
    expect(renderToStaticMarkup(<TerminalPanel chatId="chat" panels={store} />)).toBe("");
  });

  it("shows quiet tabs, the reviewed folder and its controls once a terminal opens", async () => {
    const store = panels(async () => ({
      folder: "C:/auracode/worktrees/sidebar-scan",
      shells: [
        { id: "power_shell", label: "PowerShell", program: "powershell.exe", args: [] },
        { id: "command_prompt", label: "Command Prompt", program: "cmd.exe", args: [] },
      ],
    }));
    await store.newTab("chat");
    const html = renderToStaticMarkup(<TerminalPanel chatId="chat" panels={store} />);
    expect(html).toContain('role="tablist" aria-label="Terminals"');
    expect(html).toContain('role="tab"');
    expect(html).toContain(">PowerShell<");
    expect(html).toContain("C:/auracode/worktrees/sidebar-scan");
    for (const label of ["New terminal", "Close PowerShell", "Hide terminal"])
      expect(html).toContain(`aria-label="${label}"`);
    expect(html).toContain('aria-label="Resize terminal panel"');
    expect(html).toContain("Starting PowerShell…");
    // Two shells offer the shell choice beside New terminal.
    expect(html).toContain("New terminal with");
  });

  it("says where a shell stands in one line and nothing while it runs", () => {
    const tab = {
      id: "t",
      chatId: "chat",
      title: "PowerShell 2",
      named: false,
      shell: null,
      folder: null,
    };
    expect(tabStatusLine({ ...tab, status: { state: "running" } })).toBeNull();
    expect(
      tabStatusLine({ ...tab, status: { state: "finished", exitCode: 0, truncated: false } }),
    ).toBe("PowerShell 2 exited. Output is not saved.");
    expect(
      tabStatusLine({ ...tab, status: { state: "finished", exitCode: 3, truncated: false } }),
    ).toBe("PowerShell 2 exited with code 3. Output is not saved.");
    expect(tabStatusLine({ ...tab, status: { state: "failed", message: "Refused." } })).toBe(
      "Refused.",
    );
  });

  it("says how an agent's command ended, and that it was stopped", () => {
    const agent = {
      terminal: "x",
      name: "t2",
      command: "pnpm test",
      shell: "Git Bash",
      stopped: false,
    };
    const tab = {
      id: "agent-1",
      chatId: "chat",
      purpose: "agent" as const,
      title: "pnpm test",
      named: false,
      shell: null,
      folder: "C:/worktrees/sidebar",
      agent,
    };
    const finished = (exitCode: number | null) =>
      ({ state: "finished", exitCode, truncated: false }) as const;
    expect(tabStatusLine({ ...tab, status: { state: "running" } })).toBeNull();
    expect(tabStatusLine({ ...tab, status: finished(0) })).toBe("pnpm test finished.");
    expect(tabStatusLine({ ...tab, status: finished(1) })).toBe("pnpm test exited with code 1.");
    expect(tabStatusLine({ ...tab, status: finished(null) })).toBe("pnpm test ended.");
    expect(
      tabStatusLine({ ...tab, agent: { ...agent, stopped: true }, status: finished(null) }),
    ).toBe("pnpm test was stopped.");
  });

  it("marks the agent's tabs and offers Stop while a command runs", () => {
    const store = panels(vi.fn());
    let listener: ((event: AgentTerminalEvent) => void) | null = null;
    store.connectAgents(
      {
        list: async () => [],
        read: vi.fn(),
        write: vi.fn(),
        stop: vi.fn(),
        listen: (next) => {
          listener = next;
          return () => {};
        },
      },
      () => ({
        attach: vi.fn(),
        detach: vi.fn(),
        focus: vi.fn(),
        dispose: vi.fn(async () => {}),
      }),
    );
    const terminal = {
      id: "x",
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
    };
    (listener as unknown as (event: AgentTerminalEvent) => void)({
      news: { terminal, started: true },
      opens: true,
    });
    const html = renderToStaticMarkup(
      <TerminalPanel chatId="chat" panels={store} agent={{ id: "claude", name: "Claude Code" }} />,
    );
    expect(html).toContain(">pnpm dev<");
    expect(html).toContain("run by Claude Code as t1");
    expect(html).toContain('title="t1: pnpm dev (Git Bash)"');
    expect(html).toContain('aria-label="Stop pnpm dev"');
    expect(html).toContain('title="Close pnpm dev and stop it"');
    expect(html).toContain('class="terminal-panel-tab-mark"');
  });
});

describe("keys inside a panel terminal", () => {
  it("leaves Ctrl+` and Cmd+` to the panel on every platform", () => {
    for (const mac of [false, true]) {
      expect(shellKeys(key({ ctrlKey: true, key: "`", code: "Backquote" }), () => false, mac)).toBe(
        false,
      );
      expect(shellKeys(key({ metaKey: true, key: "`", code: "Backquote" }), () => false, mac)).toBe(
        false,
      );
    }
    expect(isPanelToggle(key({ ctrlKey: true, shiftKey: true, key: "~", code: "Backquote" }))).toBe(
      true,
    );
    expect(isPanelToggle(key({ key: "`", code: "Backquote" }))).toBe(false);
    // AltGr+7 types the backtick on a Hungarian layout; it is text, not the toggle.
    expect(isPanelToggle(key({ ctrlKey: true, altKey: true, key: "`", code: "Digit7" }))).toBe(
      false,
    );
  });

  it("copies a selection and pastes with Ctrl on Windows, and keeps Ctrl+C an interrupt", () => {
    expect(shellKeys(key({ ctrlKey: true, key: "v" }), () => false, false)).toBe(false);
    expect(shellKeys(key({ ctrlKey: true, key: "c" }), () => true, false)).toBe(false);
    expect(shellKeys(key({ ctrlKey: true, key: "c" }), () => false, false)).toBe(true);
    expect(shellKeys(key({ ctrlKey: true, key: "j" }), () => false, false)).toBe(true);
    expect(shellKeys(key({ type: "keyup", ctrlKey: true, key: "v" }), () => false, false)).toBe(
      true,
    );
    // macOS keeps Cmd+C and Cmd+V native; Ctrl+V reaches the shell.
    expect(shellKeys(key({ ctrlKey: true, key: "v" }), () => true, true)).toBe(true);
  });

  it("leaves Ctrl+1 to Ctrl+9 to the sidebar's chats in every terminal", () => {
    for (const digit of [1, 2, 3, 5, 8, 9]) {
      const code = `Digit${digit}`;
      expect(shellKeys(key({ ctrlKey: true, key: String(digit), code }), () => false, false)).toBe(
        false,
      );
      expect(shellKeys(key({ metaKey: true, key: String(digit), code }), () => false, true)).toBe(
        false,
      );
    }
    // Shift and Alt chords and the bare digits are the program's.
    expect(
      shellKeys(
        key({ ctrlKey: true, shiftKey: true, key: "#", code: "Digit3" }),
        () => false,
        false,
      ),
    ).toBe(true);
    expect(shellKeys(key({ key: "3", code: "Digit3" }), () => false, false)).toBe(true);
  });
});
