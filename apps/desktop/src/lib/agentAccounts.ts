import { useEffect, useSyncExternalStore } from "react";
import {
  type AccountSwitch,
  type AccountUsage,
  type AgentAccounts,
  type AgentUsage,
  type ConfigOption,
  commands,
  type LimitWindow,
  type SessionStatus,
} from "../bindings";
import { errorMessage } from "./errors";
import { settle } from "./ipc";
import { type TerminalTransport, terminalTransport } from "./terminal";

/** Added agent accounts (docs/agent-accounts.md). Rust owns the tokens: none comes back here. */
export interface AgentAccountsApi {
  list(agentId: string): Promise<AgentAccounts>;
  /** Adds an account from the token `claude setup-token` printed. It is not used until chosen. */
  add(agentId: string, name: string, token: string): Promise<AgentAccounts>;
  remove(agentId: string, accountId: string): Promise<AgentAccounts>;
  /** The account the agent's next starts sign in with; `null`: its own sign-in. */
  use(agentId: string, accountId: string | null): Promise<AgentAccounts>;
  /** Chooses the account, then starts this chat again on it and sends what was held. */
  switchChat(chatId: string, agentId: string, accountId: string | null): Promise<AgentAccounts>;
  /** What each of the agent's accounts last reported about its usage limits. */
  usage(agentId: string): Promise<AgentUsage>;
  /** The terminal sheet's transport for `claude setup-token`. */
  readonly tokenTerminal: TerminalTransport;
}

export const agentAccountsApi: AgentAccountsApi = {
  list: (agentId) => settle(commands.agentAccounts(agentId)),
  add: (agentId, name, token) => settle(commands.agentAccountAdd(agentId, name, token)),
  remove: (agentId, accountId) => settle(commands.agentAccountRemove(agentId, accountId)),
  use: (agentId, accountId) => settle(commands.agentAccountUse(agentId, accountId)),
  switchChat: (chatId, agentId, accountId) =>
    settle(commands.chatSwitchAccount(chatId, agentId, accountId)),
  usage: (agentId) => settle(commands.agentUsage(agentId)),
  tokenTerminal: {
    ...terminalTransport,
    start: (id, agentId, size) =>
      settle(commands.agentTokenStart(id, agentId, size.rows, size.cols)),
  },
};

/** The agents that take added accounts. Rust says why the others cannot. */
export function takesAccounts(agentId: string): boolean {
  return agentId === "claude" || agentId.startsWith("claude-");
}

/** What the agent's own sign-in (`claude /login`) is called beside the added accounts. */
export const MAIN_ACCOUNT = "Main account";

/** The name of the account an id names, or the agent's own sign-in for `null`. */
export function accountName(accounts: AgentAccounts | null, id: string | null): string {
  if (id === null) return MAIN_ACCOUNT;
  return accounts?.accounts.find((account) => account.id === id)?.name ?? "A removed account";
}

/** "Account 2", "Account 3": the first free default name, the main account being the first. */
export function nextAccountName(accounts: AgentAccounts | null): string {
  const taken = new Set(accounts?.accounts.map((account) => account.name.toLowerCase()) ?? []);
  let index = (accounts?.accounts.length ?? 0) + 2;
  while (taken.has(`account ${index}`)) index += 1;
  return `Account ${index}`;
}

/** "resets at 5:30 PM", in the person's own clock; `null` without a time. */
export function resetText(resetsAt: number | null, now = Date.now()): string | null {
  if (resetsAt === null) return null;
  const at = new Date(resetsAt);
  const time = at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const sameDay = new Date(now).toDateString() === at.toDateString();
  return sameDay
    ? `Resets at ${time}.`
    : `Resets ${at.toLocaleDateString([], { weekday: "long" })} at ${time}.`;
}

export interface AccountsState {
  readonly accounts: AgentAccounts | null;
  readonly error: string | null;
  /** What each account last reported about its usage limits, if anything yet. */
  readonly usage: AgentUsage | null;
}

const EMPTY: AccountsState = { accounts: null, error: null, usage: null };

/** The usage an account (`null`: the agent's own sign-in) last reported. */
export function accountUsage(
  usage: AgentUsage | null,
  accountId: string | null,
): AccountUsage | null {
  return usage?.accounts.find((entry) => (entry.account_id ?? null) === accountId) ?? null;
}

/**
 * One api's accounts per agent, shared by every surface that shows them (the composer, the limit
 * card, the Agents page), so a change made in one shows in all of them at once.
 */
export class AccountsCache {
  private readonly entries = new Map<string, AccountsState>();
  private readonly listeners = new Set<() => void>();
  private readonly loads = new Map<string, Promise<void>>();

  constructor(readonly api: AgentAccountsApi) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  snapshot(agentId: string): AccountsState {
    return this.entries.get(agentId) ?? EMPTY;
  }

  /** Takes an answer the api gave, from any surface. */
  set(agentId: string, accounts: AgentAccounts): void {
    this.entries.set(agentId, { ...this.snapshot(agentId), accounts, error: null });
    this.emit();
    void this.refreshUsage(agentId);
  }

  /** Usage changes as chats run: every surface that shows it asks again when it opens. */
  refreshUsage(agentId: string): Promise<void> {
    if (typeof this.api.usage !== "function") return Promise.resolve();
    return this.api.usage(agentId).then(
      (usage) => {
        this.entries.set(agentId, { ...this.snapshot(agentId), usage });
        this.emit();
      },
      () => {},
    );
  }

  refresh(agentId: string): Promise<void> {
    const running = this.loads.get(agentId);
    if (running) return running;
    const load = this.api
      .list(agentId)
      .then(
        (accounts) => this.set(agentId, accounts),
        (reason) => {
          this.entries.set(agentId, { ...this.snapshot(agentId), error: errorMessage(reason) });
          this.emit();
          void this.refreshUsage(agentId);
        },
      )
      .finally(() => this.loads.delete(agentId));
    this.loads.set(agentId, load);
    return load;
  }

  /** Runs a change and shares its answer. A failure is the caller's to show. */
  async change(agentId: string, work: () => Promise<AgentAccounts>): Promise<AgentAccounts> {
    const accounts = await work();
    this.set(agentId, accounts);
    return accounts;
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}

const caches = new WeakMap<AgentAccountsApi, AccountsCache>();

export function accountsCache(api: AgentAccountsApi): AccountsCache {
  let cache = caches.get(api);
  if (!cache) {
    cache = new AccountsCache(api);
    caches.set(api, cache);
  }
  return cache;
}

const noSubscribe = () => () => {};

/** The agent's accounts, loaded on first use and kept current across surfaces. */
export function useAgentAccounts(
  agentId: string,
  api: AgentAccountsApi | undefined,
): AccountsState & { readonly cache: AccountsCache | null } {
  const cache = api ? accountsCache(api) : null;
  const state = useSyncExternalStore(
    cache?.subscribe ?? noSubscribe,
    () => cache?.snapshot(agentId) ?? EMPTY,
    () => EMPTY,
  );
  useEffect(() => {
    void cache?.refresh(agentId);
  }, [cache, agentId]);
  return { ...state, cache };
}

/** A turn is under way: Claude Code cannot start again on another account until it ends. */
export function switchWaits(status: SessionStatus): boolean {
  return status === "running" || status === "cancelling" || status === "stopping";
}

/**
 * The account a chat is on: the one it chose and does not run on yet (a continue on its way, or a
 * stopped chat's own choice), else the one its process started with while it has one, else the
 * one its next start uses: its last start's added account, or the agent's.
 */
export function chatAccount(
  accounts: AgentAccounts | null,
  status: SessionStatus,
  running: string | null | undefined,
  pending?: AccountSwitch | null,
): string | null {
  if (pending) return pending.account_id ?? null;
  const live = status === "starting" || status === "ready" || switchWaits(status);
  return live ? (running ?? null) : (running ?? accounts?.active ?? null);
}

/**
 * Moves a chat to an account, which then becomes the account new chats use. The chat keeps it as
 * its own: one with a process starts again on it and resumes the same conversation (after the
 * turn under way, if one is), and so does one with messages held for an account; a stopped one
 * starts on it when it next starts (Rust decides: `continue_on_account`).
 */
export function chooseChatAccount(
  cache: AccountsCache,
  chat: {
    readonly chatId: string;
    readonly agentId: string;
    readonly status: SessionStatus;
    readonly held: boolean;
  },
  accountId: string | null,
): Promise<AgentAccounts> {
  return cache.change(chat.agentId, () =>
    cache.api.switchChat(chat.chatId, chat.agentId, accountId),
  );
}

/** "42%", "100%": a window's share used, whole; "unknown" when the agent gave no number. */
export function usedText(percent: number | null): string {
  return percent === null ? "unknown" : `${Math.round(Math.max(0, Math.min(100, percent)))}%`;
}

/** "just now", "5 min ago", "3 h ago", "Nov 1": when an account last reported its usage. */
export function seenText(at: number, now = Date.now()): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(at).toLocaleDateString([], { month: "short", day: "numeric" });
}

/** A model name's words, lower case, as Rust's `model_matches` reads them. */
const modelWords = (text: string): string[] =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/u)
    .filter(Boolean);

/**
 * Whether the model a window names ("Fable", "Opus 5.5") is the model a chat runs (`fable`,
 * "Fable 5.2"): every word of the window's name that holds a letter is a word of the chat's
 * model. As Rust's `model_matches` (ghost-protocol), so the window and Rust agree.
 */
export function modelMatches(limited: string, model: string): boolean {
  const named = modelWords(limited).filter((word) => /[a-z]/u.test(word));
  if (named.length === 0) return false;
  const words = new Set(modelWords(model));
  return named.every((word) => words.has(word));
}

/**
 * Whether a window limits a chat on `model` (`null`: unknown). Windows every model shares always
 * do; a model's own window only for a chat on that model, so Fable's full week does not stop a
 * chat on Opus. As Rust's `LimitWindow::binds`.
 */
export function binds(window: LimitWindow, model: string | null): boolean {
  if (window.kind !== "model") return true;
  return window.model != null && model !== null && modelMatches(window.model, model);
}

/** A window whose reset has passed since it was reported counts as empty, and its grade with it. */
export function liveWindows(windows: readonly LimitWindow[], now = Date.now()): LimitWindow[] {
  return windows.map((window) =>
    window.resets_at !== null && window.resets_at <= now
      ? { ...window, used_percent: 0, severity: "normal" }
      : window,
  );
}

/**
 * Whether a window says it is nearly or wholly used up: full, or graded so by its agent (Claude
 * warns as a window fills; Codex only once one is reached). Only the window that limits the chat
 * takes the warning colour for it ([`bindingWindow`]).
 */
export function windowWarns(window: LimitWindow): boolean {
  return (window.used_percent ?? 0) >= 100 || (window.severity ?? "normal") !== "normal";
}

/**
 * The window that limits a chat on `model` the most, of those that bind it: the one the account's
 * ring, its tooltip and its warning follow. As Rust's `binding_window`.
 */
export function bindingWindow(
  windows: readonly LimitWindow[],
  model: string | null,
): LimitWindow | null {
  let most: LimitWindow | null = null;
  for (const window of windows) {
    if (!binds(window, model)) continue;
    if (most === null || (window.used_percent ?? 0) > (most.used_percent ?? 0)) most = window;
  }
  return most;
}

/**
 * What a chat's model is called, for `binds`: the Model option's value and its choice's name, and
 * for Claude's `default` (an alias) its description too, which names the model it stands for.
 * As Rust's `model_text`. `null` without a Model option.
 */
export function modelText(options: readonly ConfigOption[] | null | undefined): string | null {
  const option = options?.find((entry) => entry.category === "model");
  if (!option || option.kind.type !== "select") return null;
  const { current, choices } = option.kind;
  const choice = choices.find((entry) => entry.value === current);
  if (!choice) return current;
  return [current, choice.name, current === "default" ? choice.description : null]
    .filter(Boolean)
    .join(" ");
}

const RANK: Readonly<Record<string, number>> = { session: 0, week: 1, model: 2, other: 3 };

/**
 * What a window limits, in words: "5-hour session", "This week, all models", "This week, Fable
 * only". A window Ghost cannot place keeps the agent's label.
 */
export function windowWords(window: LimitWindow): string {
  const minutes = /\((\d+) min\)/u.exec(window.label)?.[1];
  const hours =
    /(\d+) hours?/u.exec(window.label)?.[1] ?? (minutes ? String(Number(minutes) / 60) : null);
  const weekly = /7 days|10080 min/u.test(window.label);
  switch (window.kind) {
    case "session":
      return hours && Number.isInteger(Number(hours)) ? `${hours}-hour session` : "Session";
    case "week":
      return "This week, all models";
    case "model":
      return window.model
        ? weekly
          ? `This week, ${window.model} only`
          : `${window.model} only`
        : window.label;
    default:
      return window.label;
  }
}

/**
 * An account's windows as its meters list them: the one binding a chat on `model` first, then
 * sessions, weeks, models' own and the rest.
 */
export function meterOrder(windows: readonly LimitWindow[], model: string | null): LimitWindow[] {
  const binding = bindingWindow(windows, model);
  return [...windows].sort((a, b) => {
    if (a === binding) return -1;
    if (b === binding) return 1;
    return (RANK[a.kind ?? "other"] ?? 3) - (RANK[b.kind ?? "other"] ?? 3);
  });
}

/**
 * The model whose own window is used up while the windows every model shares are not: another
 * model on the same account still works ("Fable used up this week; other models available").
 */
export function modelUsedUp(windows: readonly LimitWindow[], model: string | null): string | null {
  const shared = windows.filter((window) => window.kind !== "model");
  if (shared.some((window) => (window.used_percent ?? 0) >= 100)) return null;
  const full = windows.find(
    (window) =>
      window.kind === "model" && (window.used_percent ?? 0) >= 100 && !binds(window, model),
  );
  return full?.model ?? null;
}
