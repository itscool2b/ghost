import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AgentConnections, AgentEntry } from "../../bindings";
import {
  automaticChoice,
  ConnectionSetting,
  connectionDetail,
  rowName,
  rowState,
} from "./AgentRow";

const ready = { state: "ready", version: "Claude Code 2.1.310", path: "/bin/claude" } as const;
const missing = {
  state: "missing",
  reason: "Node.js 22 or newer is required (found none).",
} as const;

const connections: AgentConnections = {
  preferred: null,
  active: "claude",
  options: [
    {
      id: "claude",
      label: "Direct",
      description: "Your Claude Code, driven directly through its native control protocol.",
      availability: ready,
      launch: "claude -p",
      needs_download: false,
    },
    {
      id: "claude-acp",
      label: "ACP adapter",
      description: "Your Claude Code, driven through the claude-agent-acp adapter.",
      availability: ready,
      launch: "@agentclientprotocol/claude-agent-acp 0.95.0 with your claude",
      needs_download: true,
    },
  ],
};

const claude: AgentEntry = {
  id: "claude",
  name: "Claude Code",
  description: "Your Claude Code, driven directly through its native control protocol.",
  availability: ready,
  launch: "claude -p",
  needs_download: false,
  last_verified: "2026-10-26",
  connections,
};

const noop = async (): Promise<void> => {};

/** The choices the closed dropdown offers: its unseen labels carry each one's value and state. */
function options(html: string): [string, string, boolean][] {
  return [...html.matchAll(/<span data-value="([^"]*)"([^>]*)>([^<]*)<\/span>/g)].map((match) => [
    match[1] ?? "",
    match[3] ?? "",
    (match[2] ?? "").includes("data-disabled"),
  ]);
}

describe("the Connection setting", () => {
  it("is one row: Automatic first, naming what it uses, then each connection", () => {
    const html = renderToStaticMarkup(
      <ConnectionSetting
        agent={claude}
        connections={connections}
        onConnection={noop}
        onError={() => {}}
      />,
    );
    expect(html).toContain('data-testid="agent-connection"');
    expect(html).toContain("<strong>Connection</strong>");
    expect(html).toContain("Applies to new chats. Automatic uses the first that can run here.");
    expect(html).toContain('aria-label="Claude Code connection"');
    expect(options(html)).toEqual([
      ["", "Automatic (Direct)", false],
      ["claude", "Direct", false],
      ["claude-acp", "ACP adapter", false],
    ]);
  });

  it("says when the adapter in use downloads, and offers no connection that cannot run", () => {
    const adapter = { ...connections, active: "claude-acp" };
    expect(automaticChoice(adapter)).toBe("Automatic (ACP adapter)");
    expect(connectionDetail(adapter)).toBe(
      "Applies to new chats. The ACP adapter downloads once, with its first chat.",
    );
    const noNode: AgentConnections = {
      ...connections,
      options: connections.options.map((option) =>
        option.id === "claude-acp" ? { ...option, availability: missing } : option,
      ),
    };
    const html = renderToStaticMarkup(
      <ConnectionSetting
        agent={claude}
        connections={noNode}
        onConnection={noop}
        onError={() => {}}
      />,
    );
    expect(options(html)[2]).toEqual(["claude-acp", "ACP adapter", true]);
    // A choice already made stays selectable, so the select can show it.
    const chosen = renderToStaticMarkup(
      <ConnectionSetting
        agent={claude}
        connections={{ ...noNode, preferred: "claude-acp", active: null }}
        onConnection={noop}
        onError={() => {}}
      />,
    );
    expect(options(chosen)[0]).toEqual(["", "Automatic", false]);
    expect(options(chosen)[2]).toEqual(["claude-acp", "ACP adapter", false]);
  });
});

describe("a row on the Agents page", () => {
  const state = (over: Partial<Parameters<typeof rowState>[0]> = {}) =>
    rowState({
      phase: "ready",
      version: "0.162.1",
      account: null,
      update: null,
      failed: false,
      newer: false,
      ...over,
    });

  it("says its version and account, and reads as installed", () => {
    const row = state({ account: "Work" });
    expect(row).toEqual({ parts: ["0.162.1", "Work"], mark: "check" });
    expect(rowName("Codex", row)).toBe("Codex, 0.162.1, Work, Installed");
    expect(rowName("Codex", state({ version: null }))).toBe("Codex, Installed");
  });

  it("puts what is under way or wrong before the version", () => {
    expect(state({ newer: true })).toEqual({ parts: ["Update available"], mark: "volt" });
    expect(state({ newer: true, failed: true })).toEqual({ parts: ["Update failed"], mark: "red" });
    expect(state({ failed: true, update: { state: "updating", since: 0 } }).parts).toEqual([
      "Updating…",
    ]);
    expect(state({ update: { state: "queued", behind: "Codex", since: 0 } })).toEqual({
      parts: ["Waiting to update"],
      mark: "pulse",
    });
    expect(rowName("Claude Code", state({ newer: true }))).toBe("Claude Code, Update available");
  });

  it("says what an agent that cannot run needs", () => {
    expect(rowName("Hermes", state({ phase: "missing", version: null }))).toBe(
      "Hermes, Not installed",
    );
    expect(state({ phase: "broken" }).mark).toBe("red");
  });
});
