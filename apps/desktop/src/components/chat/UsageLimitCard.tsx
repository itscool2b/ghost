import { useState } from "react";
import type {
  AccountSwitch,
  AgentAccounts,
  AgentUsage,
  ConfigOption,
  SessionStatus,
  UsageLimit,
} from "../../bindings";
import {
  type AgentAccountsApi,
  accountName,
  accountUsage,
  modelMatches,
  resetText,
  useAgentAccounts,
} from "../../lib/agentAccounts";
import { errorMessage } from "../../lib/errors";
import { AddAccountDialog } from "../setup/AddAccountDialog";
import { usageBinding } from "./AccountPicker";

/** Another agent the conversation can move to, with what waits in the queue. */
export interface OtherAgent {
  readonly id: string;
  readonly name: string;
}

/**
 * The accounts a limited chat can continue on, roomiest first: the ones whose window that limits
 * this chat has the most left, then the ones that never reported, then the used up ones. The
 * account at the limit is left out.
 */
export function continueOrder(
  accounts: AgentAccounts | null,
  usage: AgentUsage | null,
  limited: string | null,
  model: string | null,
  now = Date.now(),
): { readonly id: string | null; readonly used: number | null }[] {
  if (!accounts) return [];
  const ids: (string | null)[] = [null, ...accounts.accounts.map((account) => account.id)];
  const rank = (used: number | null) => (used === null ? 100 : used >= 100 ? 200 + used : used);
  return ids
    .filter((id) => id !== limited)
    .map((id) => ({
      id,
      used: usageBinding(accountUsage(usage, id), model, now)?.used_percent ?? null,
    }))
    .sort((a, b) => rank(a.used) - rank(b.used));
}

/**
 * Another model of the chat's agent to continue on when only one model's own allowance ran out
 * (Fable's week): the first choice the limit does not name, past the agent's `default` alias.
 */
export function otherModel(
  option: ConfigOption | null | undefined,
  limited: string | null | undefined,
): { readonly optionId: string; readonly value: string; readonly name: string } | null {
  if (!limited || !option || option.kind.type !== "select") return null;
  const choice = option.kind.choices.find(
    (entry) =>
      entry.value !== "default" &&
      !modelMatches(
        limited,
        [entry.value, entry.name, entry.description].filter(Boolean).join(" "),
      ),
  );
  return choice ? { optionId: option.id, value: choice.value, name: choice.name } : null;
}

/**
 * The agent said its usage limit is reached, or (`refused`) it refused an added account's token.
 * Its own words, when it resets, then the way on in one click with nothing to type: another model
 * of the same account when only the chat's model ran out, else the account with the most room
 * (filled), another account, a new one, or another agent. Each picks up where the turn stopped:
 * the agent goes on in the same session and Ghost sends a short continuation, since the session
 * holds the request. While the agent starts again the card is one live line; a start that fails
 * brings the card back under the reason, with Retry on the account it was starting on. Waiting for
 * the reset needs nothing here: Send in the queue carries on then.
 */
export function UsageLimitCard({
  limit,
  chatId,
  agentId,
  agentName,
  accountId,
  api,
  refused = false,
  status = "ready",
  pending = null,
  model = null,
  modelOption = null,
  onModel,
  otherAgent = null,
  onOtherAgent,
  startError = null,
}: {
  readonly limit: UsageLimit;
  readonly chatId: string;
  readonly agentId: string;
  readonly agentName: string;
  /** The added account the agent last started on; `null`: its own sign-in. */
  readonly accountId: string | null;
  /** Absent for an agent that takes no added accounts. */
  readonly api?: AgentAccountsApi;
  readonly refused?: boolean;
  readonly status?: SessionStatus;
  /** The account a continue is on its way to (`SessionInfo.account_switch`). */
  readonly pending?: AccountSwitch | null;
  /** The chat's model ([`modelText`]), for the window that limits it on each account. */
  readonly model?: string | null;
  /** The chat's Model option: a limit of one model's own allowance offers another of its models. */
  readonly modelOption?: ConfigOption | null;
  /** Puts the chat on another model and carries on where the limit stopped it. */
  readonly onModel?: (optionId: string, value: string) => Promise<void>;
  /** A ready agent the conversation can move to, with what waits in the queue. */
  readonly otherAgent?: OtherAgent | null;
  readonly onOtherAgent?: (agentId: string) => void;
  /** Why the last start failed, while the chat is Failed after one. */
  readonly startError?: string | null;
}) {
  const { accounts, usage, error: loadError, cache } = useAgentAccounts(agentId, api);
  const [busy, setBusy] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const error = failure ?? startError ?? loadError;
  const resets = /\breset/i.test(limit.message) ? null : resetText(limit.resets_at);
  const addable = api !== undefined && accounts?.unavailable === null;
  // A continue whose start failed: Retry goes back to that account, so it is not offered twice.
  const retry = status === "failed" && pending !== null && !pending.waiting && api !== undefined;
  // Added accounts only where they can be used here; the agent's own sign-in always is one.
  const choices = api
    ? continueOrder(accounts, usage, accountId, model).filter(
        (choice) =>
          (choice.id === null || addable) &&
          !(retry && choice.id === (pending?.account_id ?? null)),
      )
    : [];
  const alternative = refused || !onModel ? null : otherModel(modelOption, limit.model);
  const modelOnly = !refused && limit.kind === "model" && limit.model != null;
  const live =
    pending !== null && (pending.waiting || status === "starting" || status === "stopping");
  const pendingName =
    pending === null ? null : (pending.name ?? accountName(accounts, pending.account_id ?? null));
  const switchTo = (id: string | null) => {
    if (!api || !cache) throw new Error("Accounts are not available here.");
    return cache.change(agentId, () => api.switchChat(chatId, agentId, id));
  };
  const run = async (key: string, work: () => Promise<unknown>) => {
    setBusy(key);
    setFailure(null);
    try {
      await work();
    } catch (reason) {
      setFailure(errorMessage(reason));
    } finally {
      setBusy(null);
    }
  };

  if (live && pendingName !== null) {
    return (
      <div
        className="chat-block"
        data-kind="usage-limit"
        data-state="switching"
        data-testid="usage-limit-card"
      >
        <p className="chat-limit-live" role="status" data-testid="usage-limit-switching">
          <span className="ui-pulse" aria-hidden="true" />
          {pending?.waiting
            ? `Continues on ${pendingName} when this turn ends.`
            : `Starting ${agentName} on ${pendingName}…`}
        </p>
      </div>
    );
  }

  const best = choices[0];
  // One filled answer: Retry after a failed start, another model when only the chat's model ran
  // out, else the roomiest account that has room, else another agent.
  const primary: "retry" | "model" | "account" | "agent" | null = retry
    ? "retry"
    : modelOnly && alternative
      ? "model"
      : best && (best.used === null || best.used < 100)
        ? "account"
        : otherAgent && onOtherAgent
          ? "agent"
          : null;
  const lead = refused
    ? `Continue on another account and ${agentName} picks up where it stopped.`
    : modelOnly
      ? `Only ${limit.model}'s own allowance is used up. Other models on this account still work, and ${agentName} picks up where it stopped.`
      : choices.length > 0
        ? `Continue on another account and ${agentName} picks up where it stopped.`
        : otherAgent && onOtherAgent
          ? `Continue with ${otherAgent.name}, or wait for the reset: Send in the queue carries on then.`
          : "Once it resets, Send in the queue carries on where it stopped.";
  const filled = (yes: boolean) => (yes ? "g-button g-button-primary" : "g-button");
  return (
    <div
      className="chat-block"
      data-kind={refused ? "account-refused" : "usage-limit"}
      data-model-only={modelOnly ? "" : undefined}
      data-testid={refused ? "account-refused-card" : "usage-limit-card"}
    >
      <div className="chat-block-head">
        <span className="chat-block-title" data-testid="usage-limit-message">
          {limit.message}
        </span>
      </div>
      <p className="chat-limit-text">
        {resets ? `${resets} ` : ""}
        {lead}
      </p>
      {retry || alternative || choices.length > 0 || addable || (otherAgent && onOtherAgent) ? (
        <div className="ui-row chat-limit-actions">
          {retry && pendingName !== null ? (
            <button
              type="button"
              className={filled(primary === "retry")}
              data-testid="usage-limit-retry"
              data-account={pending?.account_id ?? "main"}
              disabled={busy !== null}
              onClick={() => void run("retry", () => switchTo(pending?.account_id ?? null))}
            >
              {busy === "retry" ? "Retrying…" : `Retry on ${pendingName}`}
            </button>
          ) : null}
          {alternative && onModel ? (
            <button
              type="button"
              className={filled(primary === "model")}
              data-testid="usage-limit-model"
              disabled={busy !== null}
              onClick={() =>
                void run("model", () => onModel(alternative.optionId, alternative.value))
              }
            >
              {busy === "model"
                ? `Moving to ${alternative.name}…`
                : `Continue on ${alternative.name}`}
            </button>
          ) : null}
          {choices.map((choice, index) => {
            const key = `account:${choice.id ?? "main"}`;
            return (
              <button
                key={key}
                type="button"
                className={filled(primary === "account" && index === 0)}
                data-testid="usage-limit-account"
                data-account={choice.id ?? "main"}
                data-full={choice.used !== null && choice.used >= 100 ? "" : undefined}
                disabled={busy !== null}
                onClick={() => void run(key, () => switchTo(choice.id))}
              >
                {busy === key ? "Continuing…" : `Continue on ${accountName(accounts, choice.id)}`}
              </button>
            );
          })}
          {otherAgent && onOtherAgent ? (
            <button
              type="button"
              className={filled(primary === "agent")}
              data-testid="usage-limit-agent"
              disabled={busy !== null}
              onClick={() => onOtherAgent(otherAgent.id)}
            >
              Continue with {otherAgent.name}
            </button>
          ) : null}
          {addable ? (
            <button
              type="button"
              className="g-button g-button-ghost"
              data-testid="usage-limit-add"
              disabled={busy !== null}
              onClick={() => setAdding(true)}
            >
              Add account…
            </button>
          ) : null}
        </div>
      ) : null}
      {choices.length > 0 &&
      choices.every((choice) => choice.used !== null && choice.used >= 100) ? (
        <p className="chat-limit-note">Every other account is at its limit too.</p>
      ) : null}
      {accounts?.unavailable ? <span className="ui-muted">{accounts.unavailable}</span> : null}
      {error ? (
        <span role="alert" className="ui-error" data-testid="usage-limit-error">
          {error}
        </span>
      ) : null}
      {adding && api ? (
        <AddAccountDialog
          agentId={agentId}
          agentName={agentName}
          api={api}
          onClose={() => setAdding(false)}
          accounts={accounts}
          after="switch"
          onAdded={async (_next, id) => {
            await switchTo(id);
            setAdding(false);
          }}
        />
      ) : null}
    </div>
  );
}
