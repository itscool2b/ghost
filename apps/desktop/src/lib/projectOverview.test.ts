import { describe, expect, it } from "vitest";
import type { ChatSummary, ProjectOverview, WorkspaceSnapshot } from "../bindings";
import {
  activityDays,
  activityLabel,
  agentShares,
  chatMatches,
  formatWorked,
  overviewSummary,
  projectChats,
} from "./projectOverview";

const DAY = 24 * 60 * 60 * 1000;

describe("a project's figures", () => {
  it("says how long agents worked", () => {
    expect(formatWorked(0)).toBe("None yet");
    expect(formatWorked(20_000)).toBe("Under a minute");
    expect(formatWorked(45 * 60_000)).toBe("45 min");
    expect(formatWorked((3 * 60 + 12) * 60_000)).toBe("3 h 12 min");
    expect(formatWorked(2 * 60 * 60_000)).toBe("2 h");
    expect(formatWorked(214 * 60 * 60_000)).toBe("214 h");
  });

  it("gives each agent its share, the rounding to the first", () => {
    const shares = agentShares([
      { agent: "claude", turns: 1, chats: 1 },
      { agent: "codex", turns: 1, chats: 1 },
      { agent: "grok", turns: 1, chats: 1 },
    ]);
    expect(shares).toEqual([34, 33, 33]);
    expect(agentShares([{ agent: "claude", turns: 0, chats: 0 }])).toEqual([0]);
  });

  it("puts quarter hours into this window's own days, today last", () => {
    const now = new Date(2026, 11, 5, 15, 0).getTime();
    const today = new Date(2026, 11, 5, 0, 0).getTime();
    const days = activityDays(
      [
        { at: today + 60_000, turns: 3 },
        { at: today + 2 * 60 * 60_000, turns: 2 },
        { at: today - DAY + 60_000, turns: 1 },
        { at: today - 40 * DAY, turns: 9 },
      ],
      now,
    );
    expect(days).toHaveLength(30);
    expect(days.at(-1)?.turns).toBe(5);
    expect(days.at(-2)?.turns).toBe(1);
    expect(days.reduce((sum, day) => sum + day.turns, 0)).toBe(6);
    expect(activityLabel(days.at(-1) ?? { date: new Date(today), turns: 0 })).toBe(
      "5 turns on Saturday, December 5",
    );
  });

  it("says the chats and this week's", () => {
    expect(overviewSummary(0, 0)).toBe("No chats yet");
    expect(overviewSummary(1, 0)).toBe("1 chat");
    expect(overviewSummary(12, 3)).toBe("12 chats, 3 active this week");
  });
});

describe("a project's chats", () => {
  const chat = (id: string, updated: number, extra: Partial<ChatSummary> = {}) =>
    ({
      id,
      title: id,
      agent_id: "claude",
      agent_name: "Claude Code",
      folder: "C:\\work\\app",
      updated_at: updated,
      ...extra,
    }) as ChatSummary;
  const organization = {
    projects: [],
    chats: [
      {
        chat: chat("a", 10),
        project_id: "p",
        folder_id: null,
        pinned: false,
        archived: false,
        roles: [],
      },
      {
        chat: chat("b", 30),
        project_id: "p",
        folder_id: null,
        pinned: false,
        archived: true,
        roles: [],
      },
      {
        chat: chat("c", 50),
        project_id: "other",
        folder_id: null,
        pinned: false,
        archived: false,
        roles: [],
      },
    ],
  } as unknown as WorkspaceSnapshot;
  const overview = {
    chat_turns: [{ chat_id: "a", turns: 4, last_turn_at: 90 }],
  } as unknown as ProjectOverview;

  it("lists only the project's, most recently used first, live state over saved", () => {
    const live = [chat("a", 10, { title: "Live title" })];
    const listed = projectChats("p", organization, live, overview);
    expect(listed.map((entry) => entry.chat.id)).toEqual(["a", "b"]);
    expect(listed[0]?.chat.title).toBe("Live title");
    expect(listed[0]?.turns).toBe(4);
    expect(listed[0]?.lastActive).toBe(90);
    expect(listed[1]?.archived).toBe(true);
  });

  it("finds chats by title, agent or folder", () => {
    const [first] = projectChats("p", organization, null, overview);
    if (!first) throw new Error("no chat");
    expect(chatMatches(first, "")).toBe(true);
    expect(chatMatches(first, "CLAUDE")).toBe(true);
    expect(chatMatches(first, "work\\app")).toBe(true);
    expect(chatMatches(first, "codex")).toBe(false);
  });
});
