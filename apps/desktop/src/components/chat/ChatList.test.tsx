import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { WorkspaceSnapshot } from "../../bindings";
import { chatSummary } from "../../lib/chat/testing";
import { ChatList, railChats } from "./ChatList";

const noop = () => {};
const workspace = {
  projects: [{ id: "p1", name: "Ghost", color: null, folders: [], created_at: 1, updated_at: 1 }],
  chats: [
    {
      chat: chatSummary("a", { title: "Fix login" }),
      project_id: "p1",
      folder_id: null,
      pinned: false,
      archived: false,
    },
  ],
} as unknown as WorkspaceSnapshot;

describe("the sidebar while the app opens", () => {
  it("shows the lists kept from the last launch as its rows, at once and without a note", () => {
    const html = renderToStaticMarkup(
      <ChatList
        chats={[chatSummary("a", { title: "Fix login" })]}
        organization={workspace}
        error={null}
        selected={null}
        onSelect={noop}
        onNewChat={noop}
        opening
      />,
    );
    expect(html).toContain("Fix login");
    expect(html).toContain("Ghost");
    expect(html).not.toContain("chats-skeleton");
    expect(html).not.toContain("chats-opening");
    expect(html).not.toContain("chats-error");
    expect(html).not.toContain("aria-busy");
  });

  it("draws no placeholder on its first frame: a list that answers at once never flashes one", () => {
    const html = renderToStaticMarkup(
      <ChatList
        chats={null}
        error={null}
        selected={null}
        onSelect={noop}
        onNewChat={noop}
        opening
      />,
    );
    expect(html).not.toContain("chats-skeleton");
    expect(html).not.toContain("chats-opening");
    expect(html).toContain('aria-busy="true"');
    // Nothing claims the profile is empty before the database has said so.
    expect(html).not.toContain("will appear here");
  });

  it("keeps a real fault as an error, with the way to read the lists again", () => {
    const html = renderToStaticMarkup(
      <ChatList
        chats={null}
        error="Ghost's database is not available: The disk is full."
        selected={null}
        onSelect={noop}
        onNewChat={noop}
        opening
        onRetry={noop}
      />,
    );
    expect(html).toContain('data-testid="chats-error"');
    expect(html).toContain("The disk is full.");
    expect(html).toContain(">Retry<");
    expect(html).not.toContain("aria-busy");
  });
});

describe("sidebar project order", () => {
  it("puts new and empty projects first without reordering pickers or promoting edits", () => {
    const [base] = workspace.projects;
    const [entry] = workspace.chats;
    if (!base || !entry) throw new Error("Expected a project and a chat");
    const projects = [
      { ...base, name: "Alpha", updated_at: 50 },
      { ...base, id: "p2", name: "Beta", created_at: 20 },
      { ...base, id: "p3", name: "Zulu", created_at: 20 },
    ];
    const chats = [chatSummary("a"), chatSummary("b")];
    const html = renderToStaticMarkup(
      <ChatList
        chats={chats}
        organization={{
          projects,
          chats: chats.map((chat, index) => ({
            ...entry,
            project_id: index === 0 ? "p1" : "p2",
            chat,
          })),
        }}
        error={null}
        selected={null}
        onSelect={noop}
        onNewChat={noop}
      />,
    );
    expect(html).toMatch(/>Zulu<.*>Beta<.*>Alpha</s);
    expect(html).toMatch(/data-test-chat-id="b".*?aria-keyshortcuts="Control\+1 Meta\+1"/s);
    expect(projects.map((p) => p.name)).toEqual(["Alpha", "Beta", "Zulu"]);
  });
});

describe("the collapsed rail", () => {
  const chats = [
    chatSummary("idle", { title: "Idle" }),
    chatSummary("broken", { title: "Broken", status: "failed" }),
    chatSummary("busy", { title: "Busy", status: "running" }),
    chatSummary("asking", { title: "Asking", status: "running", needs_attention: true }),
    chatSummary("starting", { title: "Starting", status: "starting" }),
    chatSummary("lost", { title: "Lost", folder_state: "missing" }),
  ];
  const ids = (list: readonly { id: string }[]) => list.map((chat) => chat.id);

  it("keeps what asks for something: those that need you, then those at work, then those that failed", () => {
    expect(ids(railChats(chats, null))).toEqual(["asking", "busy", "starting", "broken", "lost"]);
  });

  it("always keeps the open chat, last when it asks for nothing, even when more ask than it holds", () => {
    expect(ids(railChats(chats, "idle"))).toEqual([
      "asking",
      "busy",
      "starting",
      "broken",
      "lost",
      "idle",
    ]);
    expect(ids(railChats(chats, "busy"))).toEqual(["asking", "busy", "starting", "broken", "lost"]);
    expect(ids(railChats(chats, "idle", 3))).toEqual(["asking", "busy", "idle"]);
    expect(ids(railChats(chats, null, 3))).toEqual(["asking", "busy", "starting"]);
    expect(railChats([chatSummary("calm")], null)).toEqual([]);
  });

  it("names each chat by its title, its agent and how it stands; its tip is the title", () => {
    const html = renderToStaticMarkup(
      <ChatList chats={chats} error={null} selected="idle" onSelect={noop} onNewChat={noop} rail />,
    );
    expect(html).toContain('aria-label="Chats at work"');
    expect(html).toContain('aria-label="Asking, Demo agent, waiting for your answer"');
    expect(html).toContain('aria-label="Busy, Demo agent, working"');
    expect(html).toContain('aria-label="Broken, Demo agent, couldn&#x27;t start"');
    expect(html).toContain('aria-label="Lost, Demo agent, folder missing"');
    expect(html).toMatch(
      /aria-current="true" aria-label="Idle, Demo agent, ready" data-tip="Idle"/,
    );
    expect(html.match(/data-testid="rail-chat"/g)).toHaveLength(6);
  });

  it("draws no rail while nothing asks and no chat is open, nor while the sidebar is open", () => {
    const calm = renderToStaticMarkup(
      <ChatList
        chats={[chatSummary("calm", { title: "Calm" })]}
        error={null}
        selected={null}
        onSelect={noop}
        onNewChat={noop}
        rail
      />,
    );
    expect(calm).not.toContain("chat-rail");
    const open = renderToStaticMarkup(
      <ChatList chats={chats} error={null} selected="idle" onSelect={noop} onNewChat={noop} />,
    );
    expect(open).not.toContain("chat-rail");
    expect(open.match(/aria-current="true"/g)).toHaveLength(1);
  });
});
