/**
 * A stand-in for a paired computer, so the remote page can be looked at in development without
 * one: `/remote?fixture` on the development server, with `&theme=` (one of the desktop's themes),
 * `&appearance=light|dark`, and `&view=` for a state other than the list: `empty` (no chats yet),
 * `away`, `unpaired`, `ended`, `pair` (the question a pairing link asks), `chat` (a turn that
 * waits on a permission, with a question answered and steps run) and `chat-empty`. Nothing
 * connects anywhere, nothing is stored, and every action that would reach a computer is refused.
 * The page loads this module in development only (pages/remote.tsx), so no build ships it.
 */
import type {
  ChatSummary,
  GhostEvent,
  ProjectFolder,
  ProjectSummary,
  SessionStatus,
  WorkspaceChat,
} from "../../../desktop/src/bindings";
import { ev, numbered, snapshot } from "../../../desktop/src/lib/chat/testing";
import { applyEntries, emptyTranscript } from "../../../desktop/src/lib/chat/transcript";
import type { OpenChat, Phase, RemoteClient, State } from "./client";

const now = Date.now();

const chat = (
  id: string,
  title: string,
  agent: readonly [string, string],
  status: SessionStatus,
  minutes: number,
  needs = false,
): WorkspaceChat => {
  const summary: ChatSummary = {
    id,
    title,
    agent_id: agent[0],
    agent_host: { type: "native" },
    agent_name: agent[1],
    folder: "/Users/me/code/orbit",
    folder_state: "ok",
    status,
    needs_attention: needs,
    created_at: now - 9_000_000,
    updated_at: now - minutes * 60_000,
  };
  return {
    chat: summary,
    project_id: id.startsWith("docs") ? "docs" : "orbit",
    folder_id: null,
    pinned: false,
    archived: false,
  };
};

const folder = (projectId: string, name: string): ProjectFolder => ({
  id: `${projectId}-folder`,
  project_id: projectId,
  display_name: name,
  path: `/Users/me/code/${name}`,
  folder_state: "ok",
  unavailable_reason: null,
  kind: "git",
  git_remote_url: null,
  git_default_branch: "main",
});

const project = (id: string, name: string): ProjectSummary => ({
  id,
  name,
  color: null,
  default_agent: null,
  default_model: null,
  folders: [folder(id, name)],
  created_at: 0,
  updated_at: 0,
});

const CLAUDE = ["claude", "Claude Code"] as const;
const CODEX = ["codex", "Codex"] as const;
const PI = ["pi", "Pi"] as const;

const CHATS = [
  chat("a", "Ship the frame pacing fix", CLAUDE, "running", 2, true),
  chat("b", "Tighten the hero spacing", CODEX, "running", 4),
  chat("c", "Update the changelog", PI, "ready", 180),
  chat("d", "Find what blocks a frame", CLAUDE, "failed", 1500),
  chat("docs-a", "Rewrite the queue runbook", CODEX, "stopped", 4000),
];

/**
 * A Software Factory worker's chat, open: Ghost sent its assignment, and after a usage limit the
 * short carry-on. Both are Ghost's own words, folded to one quiet line each, never the person's.
 */
function factoryChat(): OpenChat {
  const summary = CHATS[1]?.chat as ChatSummary;
  const started = (turnId: string, origin: "project" | "continuation"): GhostEvent => ({
    type: "turn_started",
    turn_id: turnId,
    prompt_id: null,
    origin,
  });
  const events: GhostEvent[] = [
    started("t1", "project"),
    ev.user(
      "t1.u",
      '[auracode project event] Assignment for worker "hero"\n\nTighten the hero\'s spacing to the 8px grid and check it at 960 by 640.',
    ),
    ev.message("a1", "The hero now sits on the grid: its gaps are 32, 24 and 16."),
    ev.turnEnded("t1"),
    started("t2", "continuation"),
    ev.user(
      "t2.u",
      "Your usage limit stopped the last turn. The session continues now. Carry on with the request above from where you stopped.",
    ),
    ev.message("a2", "Picking up at the 960 by 640 check: the title wraps once, as it should."),
    ev.turnEnded("t2"),
  ];
  const entries = numbered(events.map((event) => [null, event] as const));
  return {
    id: summary.id,
    snapshot: snapshot(summary.id, { chat: summary, open_turn_id: null }),
    transcript: applyEntries(emptyTranscript(null), entries),
    hasMore: false,
    loadingEarlier: false,
  };
}

/** The first chat, open: a turn that ran its steps, had a question answered, and now waits. */
function openChat(empty: boolean): OpenChat {
  const summary = CHATS[0]?.chat as ChatSummary;
  const events: GhostEvent[] = empty
    ? []
    : [
        ev.turnStarted("t1"),
        ev.user("u1", "The frame pacing regressed on the settings page. Find why and fix it."),
        ev.toolCall("read", {
          kind: "read",
          title: "Read FramePacer.ts",
          status: "completed",
          tool_name: "Read",
        }),
        ev.toolCall("grep", {
          kind: "search",
          title: "Search requestAnimationFrame",
          status: "completed",
          tool_name: "Grep",
        }),
        ev.message(
          "m1",
          "The settings page schedules **two** animation frames per scroll event, so the pacer drops every other frame. One `requestAnimationFrame` per event fixes it.",
        ),
        ev.messageDone("m1"),
        {
          type: "ui_request",
          request_id: "q1",
          prompt: { type: "confirm", message: "Run the frame tests after the fix?" },
        },
        ev.questionResolved("q1", { type: "confirm", yes: true }),
        ev.toolCall("edit", {
          kind: "edit",
          title: "Edit FramePacer.ts",
          status: "completed",
          tool_name: "Edit",
        }),
        ev.toolCall("test", {
          kind: "execute",
          title: "pnpm test -- frame",
          status: "pending",
          tool_name: "Bash",
        }),
        {
          type: "permission_requested",
          request_id: "p1",
          tool_call_id: "test",
          title: "pnpm test -- frame",
          kind: "execute",
          raw_input: { command: "pnpm test -- frame" },
          content: [],
          locations: [],
          options: [
            { option_id: "once", kind: "allow_once", label: "Allow once" },
            { option_id: "always", kind: "allow_always", label: "Always allow" },
            { option_id: "reject", kind: "reject_once", label: "Reject" },
          ],
          truncated: null,
        },
      ];
  const entries = numbered(events.map((event) => [empty ? null : "t1", event] as const));
  return {
    id: summary.id,
    snapshot: snapshot(summary.id, { chat: summary, open_turn_id: empty ? null : "t1" }),
    transcript: applyEntries(emptyTranscript(null), entries),
    hasMore: false,
    loadingEarlier: false,
  };
}

function phaseOf(view: string | null): Phase {
  switch (view) {
    case "unpaired":
      return { name: "empty" };
    case "away":
      return { name: "away" };
    case "ended":
      return {
        name: "ended",
        reason: "This link was already used. Pair again from Ghost on your computer.",
        back: "fixture",
      };
    default:
      return { name: "ready" };
  }
}

export function fixtureClient(search: URLSearchParams): RemoteClient {
  const appearance = search.get("appearance");
  const view = search.get("view");
  const open =
    view === "chat" || view === "chat-empty"
      ? openChat(view === "chat-empty")
      : view === "chat-factory"
        ? factoryChat()
        : null;
  const state: State = {
    phase: phaseOf(view),
    hosts: [{ hostId: "fixture", hostName: "Studio" } as State["hosts"][number]],
    host: { id: "fixture", name: "Studio" },
    overview: {
      host_name: "Studio",
      projects: [project("orbit", "orbit"), project("docs", "orbit-docs")],
      chats: view === "empty" ? [] : CHATS,
      agents: [
        { id: "claude", name: "Claude Code", available: true },
        { id: "codex", name: "Codex", available: true },
        { id: "pi", name: "Pi", available: false },
      ],
      default_agent: "claude",
    },
    opening: null,
    chat: open,
    features: ["pickers"],
    look: {
      theme: search.get("theme") ?? "aura",
      appearance: appearance === "light" || appearance === "dark" ? appearance : "system",
    },
  };
  const refuse = async (): Promise<never> => {
    throw new Error("This is a fixture: no computer is connected.");
  };
  const nothing = () => {};
  const stub = {
    getState: () => state,
    subscribe: () => nothing,
    start: async () => {},
    pair: async () => {},
    stop: nothing,
    wake: nothing,
    use: nothing,
    forget: refuse,
    discard: refuse,
    open: refuse,
    close: nothing,
    create: refuse,
    send: refuse,
    options: refuse,
    interrupt: refuse,
    permission: refuse,
    answer: refuse,
    loadEarlier: refuse,
  };
  // The page only calls the methods above; the client's sealed channel is never built.
  return stub as unknown as RemoteClient;
}
