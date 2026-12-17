import type {
  ChatSummary,
  CoordinationMember,
  ProjectSummary,
  WorkspaceSnapshot,
} from "../bindings";
import { chatSummary } from "../lib/chat/testing";

/**
 * `?sidebar=busy`: a sidebar with every state a chat shows, for looking at the list and the
 * collapsed rail. Three projects; chats that need you, work, failed and lost their folder; a pinned
 * chat; a coordinator and its worker; a title too long for its row. `open` is the preview's own
 * chat, which stays first in its project.
 */
export function busySidebar(open: ChatSummary): {
  readonly chats: readonly ChatSummary[];
  readonly organization: WorkspaceSnapshot;
  readonly members: ReadonlyMap<string, CoordinationMember>;
} {
  const now = Date.now();
  const minutes = (count: number) => now - count * 60_000;
  const chat = (id: string, overrides: Partial<ChatSummary>) =>
    chatSummary(id, { folder: "/workspace/auracode", updated_at: minutes(30), ...overrides });
  const chats = [
    open,
    chat("busy-login", {
      title: "Fix the flaky sign-in test",
      agent_id: "codex",
      agent_name: "Codex",
      status: "running",
      needs_attention: true,
      updated_at: minutes(1),
    }),
    chat("busy-vite", {
      title: "Upgrade the build to Vite 7",
      agent_id: "claude",
      agent_name: "Claude Code",
      status: "running",
      updated_at: minutes(2),
    }),
    chat("busy-tour", {
      title: "Plan the onboarding tour",
      agent_id: "cursor",
      agent_name: "Cursor",
      updated_at: minutes(60 * 26),
    }),
    chat("busy-long", {
      title:
        "Refactor the relay so a phone reconnects after sleep without asking for a new pairing link",
      agent_id: "opencode",
      agent_name: "OpenCode",
      updated_at: minutes(60 * 5),
    }),
    chat("busy-coordinator", {
      title: "Ship the release notes",
      agent_id: "claude",
      agent_name: "Claude Code",
      folder: "/workspace/site",
      status: "running",
      updated_at: minutes(3),
    }),
    chat("busy-worker", {
      title: "Write the download page copy",
      agent_id: "grok",
      agent_name: "Grok Build",
      folder: "/workspace/site",
      updated_at: minutes(12),
    }),
    chat("busy-failed", {
      title: "Try the new agent",
      agent_id: "pi",
      agent_name: "Pi",
      folder: "/workspace/site",
      status: "failed",
      updated_at: minutes(40),
    }),
    chat("busy-missing", {
      title: "Profile the relay's memory",
      agent_id: "hermes",
      agent_name: "Hermes",
      folder: "/workspace/relay",
      folder_state: "missing",
      updated_at: minutes(60 * 24 * 3),
    }),
  ];
  const project = (id: string, name: string, path: string, created: number): ProjectSummary => ({
    id,
    name,
    color: null,
    default_agent: "claude",
    default_model: null,
    created_at: created,
    updated_at: created,
    folders: [
      {
        id: `${id}-folder`,
        project_id: id,
        display_name: name,
        path,
        folder_state: "ok",
        unavailable_reason: null,
        kind: "local",
        git_remote_url: null,
        git_default_branch: "main",
      },
    ],
  });
  const projects = [
    project("project-auracode", "auracode", "/workspace/auracode", 3),
    project("project-site", "site", "/workspace/site", 2),
    project("project-relay", "relay", "/workspace/relay", 1),
  ];
  const projectOf = (item: ChatSummary) =>
    item.folder === "/workspace/site"
      ? "project-site"
      : item.folder === "/workspace/relay"
        ? "project-relay"
        : "project-auracode";
  return {
    chats,
    organization: {
      projects,
      chats: chats.map((item) => ({
        chat: item,
        project_id: projectOf(item),
        folder_id: `${projectOf(item)}-folder`,
        pinned: item.id === "busy-tour",
        archived: false,
      })),
    },
    members: new Map<string, CoordinationMember>([
      [
        "busy-coordinator",
        {
          chat_id: "busy-coordinator",
          project_id: "project-site",
          role: "coordinator",
          name: "coordinator",
        },
      ],
      [
        "busy-worker",
        { chat_id: "busy-worker", project_id: "project-site", role: "worker", name: "copy" },
      ],
    ]),
  };
}
