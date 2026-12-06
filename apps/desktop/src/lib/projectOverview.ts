import {
  type ActivityBucket,
  type ChatSummary,
  commands,
  type ProjectAgentUse,
  type ProjectOverview,
  type WorkspaceSnapshot,
} from "../bindings";
import { settle } from "./ipc";

/**
 * A project's page (owner, 5 December 2026: "if you go into projects, that you can see every chat
 * that you made in that project ... your most use harnesses. Just basic analytics"): its figures
 * come from the core, which reads them off the writer; its chats are the sidebar's.
 */
export interface ProjectOverviewApi {
  read(projectId: string): Promise<ProjectOverview>;
}

export const projectOverviewApi: ProjectOverviewApi = {
  read: (projectId) => settle(commands.projectOverview(projectId)),
};

/** How many days the activity strip shows, today last. */
export const ACTIVITY_DAYS = 30;

const NUMBER = new Intl.NumberFormat("en-US");
const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const DAY_LONG = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  month: "long",
  day: "numeric",
});

/** "Under a minute", "45 min", "3 h 12 min", "214 h": the time agents worked. */
export function formatWorked(ms: number): string {
  const minutes = Math.round(Math.max(0, ms) / 60_000);
  if (minutes < 1) return ms > 0 ? "Under a minute" : "None yet";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours >= 10 || rest === 0) return `${NUMBER.format(Math.round(minutes / 60))} h`;
  return `${hours} h ${rest} min`;
}

/** 950, 12,480: whole numbers with separators. */
export function formatWhole(count: number): string {
  return NUMBER.format(Math.max(0, Math.round(count)));
}

/** One day of the strip: local midnight and the turns begun that day. */
export interface ActivityDay {
  readonly date: Date;
  readonly turns: number;
}

/**
 * The last `days` local days, today last, each with the turns begun in it. The core counts by
 * quarter hour, so each lands in this window's own day.
 */
export function activityDays(
  buckets: readonly ActivityBucket[],
  now: number,
  days = ACTIVITY_DAYS,
): ActivityDay[] {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const strip: { date: Date; turns: number }[] = [];
  for (let back = days - 1; back >= 0; back -= 1) {
    const date = new Date(today);
    date.setDate(today.getDate() - back);
    strip.push({ date, turns: 0 });
  }
  const first = strip[0]?.date.getTime() ?? 0;
  for (const bucket of buckets) {
    if (bucket.at < first) continue;
    const day = new Date(bucket.at);
    day.setHours(0, 0, 0, 0);
    const slot = strip.find((entry) => entry.date.getTime() === day.getTime());
    if (slot) slot.turns += bucket.turns;
  }
  return strip;
}

/** "Dec 5". */
export function formatShortDay(date: Date): string {
  return DAY.format(date);
}

/** What a day's bar says: "12 turns on Friday, December 5". */
export function activityLabel(day: ActivityDay): string {
  const when = DAY_LONG.format(day.date);
  if (day.turns === 0) return `No turns on ${when}`;
  return `${formatWhole(day.turns)} ${day.turns === 1 ? "turn" : "turns"} on ${when}`;
}

/** Each agent's share of the project's turns, in whole percent; the largest takes the rounding. */
export function agentShares(agents: readonly ProjectAgentUse[]): number[] {
  const total = agents.reduce((sum, agent) => sum + agent.turns, 0);
  if (total === 0) return agents.map(() => 0);
  const shares = agents.map((agent) => Math.round((agent.turns / total) * 100));
  const drift = 100 - shares.reduce((sum, share) => sum + share, 0);
  if (shares.length > 0) shares[0] = (shares[0] ?? 0) + drift;
  return shares;
}

/** One chat in the project's list. */
export interface ProjectChat {
  readonly chat: ChatSummary;
  readonly archived: boolean;
  readonly turns: number;
  /** When it was last used: its last turn, or when it changed. */
  readonly lastActive: number;
}

/**
 * The project's chats, most recently used first: the workspace says which are the project's and
 * which are archived; the live list says what each is doing now; the overview counts their turns.
 */
export function projectChats(
  projectId: string,
  organization: WorkspaceSnapshot | null,
  live: readonly ChatSummary[] | null,
  overview: ProjectOverview | null,
): ProjectChat[] {
  const now = new Map((live ?? []).map((chat) => [chat.id, chat]));
  const turns = new Map((overview?.chat_turns ?? []).map((entry) => [entry.chat_id, entry]));
  return (organization?.chats ?? [])
    .filter((entry) => entry.project_id === projectId)
    .map((entry) => {
      const chat = now.get(entry.chat.id) ?? entry.chat;
      const counted = turns.get(chat.id);
      return {
        chat,
        archived: entry.archived,
        turns: counted?.turns ?? 0,
        lastActive: Math.max(chat.updated_at, counted?.last_turn_at ?? 0),
      };
    })
    .sort((a, b) => b.lastActive - a.lastActive || a.chat.id.localeCompare(b.chat.id));
}

/** Whether a chat's title, agent or folder has `query` in it, ignoring case. */
export function chatMatches(entry: ProjectChat, query: string): boolean {
  const words = query.trim().toLowerCase();
  if (words === "") return true;
  return `${entry.chat.title ?? "New chat"} ${entry.chat.agent_name} ${entry.chat.folder}`
    .toLowerCase()
    .includes(words);
}

/** The panel's header line: "12 chats, 3 active this week". */
export function overviewSummary(chats: number, activeThisWeek: number): string {
  if (chats === 0) return "No chats yet";
  const counted = `${formatWhole(chats)} ${chats === 1 ? "chat" : "chats"}`;
  return activeThisWeek > 0
    ? `${counted}, ${formatWhole(activeThisWeek)} active this week`
    : counted;
}
