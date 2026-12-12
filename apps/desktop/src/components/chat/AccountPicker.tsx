import { Check, Plus, Settings2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { AccountSwitch, AccountUsage, LimitWindow, SessionStatus } from "../../bindings";
import {
  type AgentAccountsApi,
  accountName,
  accountUsage,
  bindingWindow,
  chatAccount,
  chooseChatAccount,
  liveWindows,
  MAIN_ACCOUNT,
  switchWaits,
  useAgentAccounts,
  windowWarns,
  windowWords,
} from "../../lib/agentAccounts";
import { errorMessage } from "../../lib/errors";
import { AccountUsageMeters } from "../setup/AccountUsageMeters";
import { AddAccountDialog } from "../setup/AddAccountDialog";
import { movePickerFocus } from "./PickerChoices";
import { closePopover, Popover } from "./Popover";

/**
 * The window that limits a chat on `model` on this account (docs/agent-accounts.md), or `null`
 * before any report: the session and the week every model shares always count, a model's own week
 * only for a chat on that model. A window whose reset has passed counts as empty.
 */
export function usageBinding(
  usage: AccountUsage | null,
  model: string | null,
  now = Date.now(),
): LimitWindow | null {
  if (!usage?.windows.length) return null;
  return bindingWindow(liveWindows(usage.windows, now), model);
}

const RING_RADIUS = 10;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

/**
 * The chip's face: the account's initial in a disc, ringed by the usage window that limits the
 * chat, so the composer says which account answers and how much of it is left without spelling
 * either out. The ring takes the warning colour once that window's agent says it is filling, or it
 * is full.
 */
export function AccountAvatar({
  name,
  peak,
  warns = false,
}: {
  readonly name: string;
  readonly peak: number | null;
  /** The window that limits the chat is nearly or wholly used up ([`windowWarns`]). */
  readonly warns?: boolean;
}) {
  const initial = Array.from(name.trim())[0]?.toLocaleUpperCase() ?? "?";
  const share = peak === null ? null : Math.min(1, Math.max(0, peak / 100));
  const full = share !== null && share >= 1;
  return (
    <span
      className="chat-account-avatar"
      data-full={full ? "" : undefined}
      data-warns={full || (share !== null && warns) ? "" : undefined}
      aria-hidden="true"
    >
      <svg
        className="chat-account-rings"
        viewBox="0 0 24 24"
        width="24"
        height="24"
        focusable="false"
        aria-hidden="true"
      >
        <circle className="chat-account-ring-track" cx="12" cy="12" r={RING_RADIUS} />
        {share ? (
          <circle
            className="chat-account-ring"
            cx="12"
            cy="12"
            r={RING_RADIUS}
            strokeDasharray={`${share * RING_LENGTH} ${RING_LENGTH}`}
            transform="rotate(-90 12 12)"
          />
        ) : null}
      </svg>
      <span className="chat-account-initial">{initial}</span>
    </span>
  );
}

/**
 * The account this chat's agent signs in with (docs/agent-accounts.md), beside the access and
 * model pickers. It opens on the account's usage, the window that limits this chat first, then
 * the accounts to move to. Choosing one starts the agent again on it and resumes the same
 * conversation (after the turn under way, if one is); the chip shows the chosen account at once,
 * as pending, until the agent runs on it, and takes no other choice meanwhile. Adding one signs
 * in to it and moves the chat there straight away.
 */
export function AccountPicker({
  chatId,
  agentId,
  agentName,
  status,
  runningAccount,
  pending = null,
  model = null,
  limits = null,
  held,
  api,
  onManage,
}: {
  readonly chatId: string;
  readonly agentId: string;
  readonly agentName: string;
  readonly status: SessionStatus;
  /** The account the chat's process started on; `null`: the agent's own sign-in. */
  readonly runningAccount: string | null | undefined;
  /** The account the chat chose and does not run on yet (`SessionInfo.account_switch`). */
  readonly pending?: AccountSwitch | null;
  /** The chat's model ([`modelText`]), for the window that limits it. */
  readonly model?: string | null;
  /** The windows the chat's agent last reported: a new report reads the accounts' usage again. */
  readonly limits?: readonly LimitWindow[] | null;
  /** Messages wait in the queue for the agent (a limit, a refused token). */
  readonly held: boolean;
  readonly api: AgentAccountsApi;
  readonly onManage?: () => void;
}) {
  const { accounts, error: loadError, usage, cache } = useAgentAccounts(agentId, api);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The agent reported its windows: the accounts' usage is read again, so the ring follows.
  useEffect(() => {
    if (limits) void cache?.refreshUsage(agentId);
  }, [cache, agentId, limits]);
  if (!cache || accounts?.unavailable) return null;
  const current = chatAccount(accounts, status, runningAccount, pending);
  const name = pending?.name ?? (accounts ? accountName(accounts, current) : MAIN_ACCOUNT);
  const waits = switchWaits(status);
  // A switch on its way while the agent runs: shown at once, and no second one meanwhile.
  const live = status === "starting" || status === "ready" || waits;
  const switching = pending !== null && live;
  /** The popover stays open while the switch runs, so its error shows where it was asked. */
  const choose = async (id: string | null, from?: Element) => {
    setBusy(true);
    setError(null);
    try {
      await chooseChatAccount(cache, { chatId, agentId, status, held }, id);
      if (from) closePopover(from, true);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  };
  const rows: (string | null)[] = [
    null,
    ...(accounts?.accounts.map((account) => account.id) ?? []),
  ];
  const currentUsage = accountUsage(usage, current);
  const binding = usageBinding(currentUsage, model);
  const peak = binding?.used_percent ?? null;
  return (
    <>
      <Popover
        label="Account"
        triggerLabel={`Account: ${name}`}
        tip={`Account: ${name}${
          switching
            ? pending?.waiting
              ? " · switches when this turn ends"
              : " · starting on it"
            : binding && peak !== null
              ? ` · ${windowWords(binding)} ${Math.round(peak)}% used`
              : ""
        }`}
        className={`chat-account-popover${busy || switching ? " chat-account-busy" : ""}`}
        onOpenChange={(open) => {
          if (open) {
            setError(null);
            void cache.refresh(agentId);
          }
        }}
        trigger={
          <>
            <AccountAvatar
              name={name}
              peak={switching ? null : peak}
              warns={binding !== null && windowWarns(binding)}
            />
            {busy ? (
              <span className="chat-control-pending">Switching…</span>
            ) : switching ? (
              <span className="chat-control-pending" data-testid="account-pending">
                {pending?.waiting ? "After this turn" : "Starting…"}
              </span>
            ) : null}
          </>
        }
      >
        <header className="chat-control-heading">
          <strong>{agentName} account</strong>
          <p>
            {switching
              ? pending?.waiting
                ? `Moves to ${name} when this turn ends.`
                : `Starting ${agentName} on ${name}.`
              : waits
                ? "Switching waits for this turn to end, then resumes this conversation on the other account."
                : "Switching resumes this conversation on the other account. New chats use it too."}
          </p>
        </header>
        <section className="chat-account-usage" aria-label={`${name} usage`}>
          <AccountUsageMeters usage={currentUsage} model={model} />
        </section>
        <fieldset
          className="picker-choices"
          aria-label={`${agentName} accounts`}
          onKeyDown={movePickerFocus}
        >
          {rows.map((id) => (
            <button
              key={id ?? "main"}
              type="button"
              aria-pressed={id === current}
              data-testid="picker-account-choice"
              data-picker-value={id ?? "main"}
              disabled={busy || switching || accounts === null}
              onClick={(event) => {
                if (id !== current) void choose(id, event.currentTarget);
              }}
            >
              <span className="picker-choice-copy">
                <strong>{accountName(accounts, id)}</strong>
                {accountUsage(usage, id) ? (
                  <AccountUsageMeters compact usage={accountUsage(usage, id)} model={model} />
                ) : id === null ? (
                  <small>The account {agentName} is signed in to</small>
                ) : null}
              </span>
              {id === current ? <Check size={14} aria-label="Selected" /> : null}
            </button>
          ))}
        </fieldset>
        <div className="chat-account-actions">
          <button
            type="button"
            className="g-button g-button-28"
            disabled={busy || switching || accounts === null}
            onClick={(event) => {
              closePopover(event.currentTarget);
              setAdding(true);
            }}
          >
            <Plus size={14} aria-hidden="true" />
            Add account
          </button>
          {onManage ? (
            <button
              type="button"
              className="g-button g-button-ghost g-button-28"
              onClick={(event) => {
                closePopover(event.currentTarget);
                onManage();
              }}
            >
              <Settings2 size={14} aria-hidden="true" />
              Manage
            </button>
          ) : null}
        </div>
        {error || loadError ? (
          <p className="chat-account-error ui-error" role="alert">
            {error ?? loadError}
          </p>
        ) : null}
      </Popover>
      {adding ? (
        <AddAccountDialog
          agentId={agentId}
          agentName={agentName}
          api={api}
          accounts={accounts}
          after="switch"
          onClose={() => setAdding(false)}
          onAdded={async (next, id) => {
            cache.set(agentId, next);
            await chooseChatAccount(cache, { chatId, agentId, status, held }, id);
            setAdding(false);
          }}
        />
      ) : null}
    </>
  );
}
