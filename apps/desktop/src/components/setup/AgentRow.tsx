import { AgentMark, StatusDot } from "@ghost/ui/graphite";
import { ArrowUpRight, Check } from "lucide-react";
import {
  type CSSProperties,
  type FocusEvent,
  Fragment,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type {
  AgentAuthStatus,
  AgentConnection,
  AgentConnections,
  AgentEntry,
  AgentInstallation,
  AgentMaintenance,
  AgentUpdateState,
} from "../../bindings";
import { authSignedIn } from "../../lib/agentAuth";
import { updateRunning } from "../../lib/agentUpdates";
import type { Transport } from "../../lib/chat/transport";
import { errorMessage } from "../../lib/errors";
import { agentVersion } from "../../lib/format";
import { harnessText } from "../../lib/plugins/format";
import { RowMenu, type RowMenuItem } from "../RowMenu";
import { Row } from "../settings/SettingsRow";
import { TerminalSheet } from "../TerminalSheet";
import "../settings/settings.css";
import {
  type AgentAccountsApi,
  accountName,
  takesAccounts,
  useAgentAccounts,
} from "../../lib/agentAccounts";
import { installsHere } from "../../lib/agentInstall";
import { Select } from "../Select";
import { AgentAccounts, AgentUsage } from "./AgentAccounts";
import { AgentInstallations } from "./AgentInstallations";
import { InstallAgent } from "./InstallAgent";

// External help links are presentation content. Rust still owns every install/update command.
// Sources checked 2026-10-26; no shell instructions are synthesized from executable names. One
// entry per agent: an adapter or a text fallback is a connection of its agent, not a row.
const INSTALL_GUIDES: Readonly<Record<string, string>> = {
  claude: "https://code.claude.com/docs/en/setup",
  codex: "https://developers.openai.com/codex/cli",
  pi: "https://pi.dev/docs/latest/quickstart",
  cursor: "https://cursor.com/docs/cli/installation",
  grok: "https://docs.x.ai/build/overview",
  omp: "https://github.com/can1357/oh-my-pi",
  opencode: "https://opencode.ai/docs",
  antigravity: "https://antigravity.google/download",
  hermes: "https://hermes-agent.nousresearch.com/docs/getting-started/installation",
};

/** A connection that cannot run here: offered disabled, unless it is already the choice. */
export function connectionUnavailable(option: AgentConnection): boolean {
  return option.availability.state === "missing" || option.availability.state === "broken";
}

/** Automatic's option, naming the connection it uses now. */
export function automaticChoice(connections: AgentConnections): string {
  const active = connections.options.find((option) => option.id === connections.active);
  return active ? `Automatic (${active.label})` : "Automatic";
}

/**
 * The Connection row's one line (6.16): that it applies to new chats, then what Automatic does, or
 * the adapter's one-time download when the connection in use needs it (its install lives here, not
 * in a row). The select's "Automatic (…)" already names what Automatic uses.
 */
export function connectionDetail(connections: AgentConnections): string {
  const used = connections.options.find(
    (option) => option.id === (connections.preferred ?? connections.active),
  );
  return used?.needs_download
    ? `Applies to new chats. The ${used.label} downloads once, with its first chat.`
    : "Applies to new chats. Automatic uses the first that can run here.";
}

/**
 * An agent's Connection setting, for an agent Ghost can run more than one way (Claude Code's
 * own protocol or its ACP adapter). Automatic is the default; the choice applies to new sessions.
 */
export function ConnectionSetting({
  agent,
  connections,
  onConnection,
  onError,
}: {
  readonly agent: AgentEntry;
  readonly connections: AgentConnections;
  readonly onConnection: (agentId: string, connection: string | null) => Promise<void>;
  readonly onError: (message: string | null) => void;
}) {
  const [saving, setSaving] = useState(false);
  return (
    <div className="agent-connection" data-testid="agent-connection">
      <Row title="Connection" detail={connectionDetail(connections)}>
        <Select
          className="g-select settings-control settings-select"
          aria-label={`${agent.name} connection`}
          data-test-agent={agent.id}
          value={connections.preferred ?? ""}
          disabled={saving}
          onChange={(event) => {
            const value = event.currentTarget.value || null;
            setSaving(true);
            onError(null);
            onConnection(agent.id, value)
              .catch((reason) => onError(errorMessage(reason)))
              .finally(() => setSaving(false));
          }}
        >
          <option value="">{automaticChoice(connections)}</option>
          {connections.options.map((option) => (
            <option
              key={option.id}
              value={option.id}
              disabled={connectionUnavailable(option) && option.id !== connections.preferred}
            >
              {option.label}
            </option>
          ))}
        </Select>
      </Row>
    </div>
  );
}

/** Where detection stands for one agent, as the row shows it. */
export type AgentPhase = "checking" | "ready" | "signin" | "missing" | "broken";

const STATUS: Record<AgentPhase, string> = {
  checking: "Looking",
  ready: "Installed",
  signin: "Needs sign-in",
  missing: "Not installed",
  broken: "Unavailable",
};

export function agentPhase(agent: AgentEntry, auth: AgentAuthStatus | null = null): AgentPhase {
  switch (agent.availability.state) {
    case "checking":
      return "checking";
    case "missing":
      return "missing";
    case "broken":
      return "broken";
    case "ready":
      return auth?.state === "sign_in_required" ? "signin" : "ready";
  }
}

function channelLabel(installation: AgentInstallation): string {
  const channel = installation.channel;
  const label =
    channel.type === "npm"
      ? "npm"
      : channel.type === "homebrew"
        ? "Homebrew"
        : channel.type === "vendor_standalone"
          ? "Standalone"
          : channel.type === "bundled"
            ? `Managed by ${channel.application}`
            : "Unknown channel";
  return installation.host.type === "wsl" ? `${label} in WSL ${installation.host.distro}` : label;
}

function authText(status: AgentAuthStatus): string {
  switch (status.state) {
    case "credentials_present":
      return "Signed in. The agent confirms access when it runs.";
    case "sign_in_required":
      return "Sign in with the agent's own login.";
    case "unknown":
      return status.reason;
    case "unsupported":
      return "This agent cannot report its sign-in.";
  }
}

/** "2026-10-26" as "Oct 26, 2026"; anything else as given. */
export function verifiedDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  const [, year, month, day] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** When Rust last changed the agent's update: queued, started or ended. */
function changedAt(run: AgentUpdateState | null): number | null {
  if (run === null) return null;
  return run.state === "queued" || run.state === "updating" ? run.since : run.at;
}

/**
 * What the row says about the agent's update in this run of Ghost, wherever it was started (the
 * notifications panel or this page), or `null` while there is nothing to say. A failure is not
 * shown once the agent reads up to date: it was updated some other way since.
 */
export function updateNote(
  agent: AgentEntry,
  run: AgentUpdateState | null,
): { readonly text: string; readonly failed: boolean } | null {
  const current = agent.harness?.state === "up_to_date";
  const latest = agent.harness?.state === "update_available" ? agent.harness.latest : null;
  switch (run?.state) {
    case "queued":
      return { text: `Waiting for the ${run.behind} update to finish.`, failed: false };
    case "updating":
      return { text: latest ? `Updating to ${latest}…` : "Updating…", failed: false };
    case "updated":
      return { text: `Updated to ${run.to}.`, failed: false };
    case "unchanged":
      return current
        ? null
        : {
            text: `${agent.name}'s updater ran and it is still ${run.version}. ${latest ?? "The newer release"} may not be out for this installation yet, or another copy of ${agent.name} was updated.`,
            failed: true,
          };
    case "failed":
      return current ? null : { text: `The update failed. ${run.message}`, failed: true };
    default:
      return null;
  }
}

/** A newer release is known and the installed version does not mention it. */
function newerRelease(agent: AgentEntry): string | null {
  // Rust compares versions when detection supplied a harness status.
  if (agent.harness)
    return agent.harness.state === "update_available" ? agent.harness.latest : null;
  const latest = agent.latest_release?.version;
  if (!latest || agent.availability.state !== "ready") return null;
  const installed = agent.installation?.version ?? agent.availability.version ?? "";
  return installed.includes(latest) ? null : latest;
}

/** The mark at the end of a row in the list: how the agent stands, at a glance. */
export type RowMark = "pulse" | "check" | "volt" | "red" | "ring";

/**
 * What a row in the Agents list says under the agent's name, and the mark beside it. What needs
 * the person wins: an update under way or failed, then detection's word, then a newer release; an
 * agent that is simply here shows its version and the account it signs in with, its check mark
 * saying it is installed.
 */
export function rowState({
  phase,
  version,
  account,
  update,
  failed,
  newer,
}: {
  readonly phase: AgentPhase;
  readonly version: string | null;
  readonly account: string | null;
  readonly update: AgentUpdateState | null;
  readonly failed: boolean;
  readonly newer: boolean;
}): { readonly parts: readonly string[]; readonly mark: RowMark } {
  const said = (line: string, mark: RowMark) => ({ parts: [line], mark });
  if (update?.state === "queued") return said("Waiting to update", "pulse");
  if (update?.state === "updating") return said("Updating…", "pulse");
  if (failed) return said("Update failed", "red");
  if (phase !== "ready") return said(STATUS[phase], ROW_MARK[phase]);
  if (newer) return said("Update available", "volt");
  const parts = [version, account].filter((part): part is string => Boolean(part));
  return { parts: parts.length ? parts : [STATUS.ready], mark: "check" };
}

/**
 * A row's name as read aloud: the agent, its line, and "Installed" where only a check mark says
 * so ("Codex, 0.162.1, Installed"). Commas, not the line's dots, and none of the stray spaces its
 * stacked name and line would put before them.
 */
export function rowName(agent: string, row: ReturnType<typeof rowState>): string {
  const spoken =
    row.mark === "check" && row.parts[0] !== STATUS.ready
      ? [...row.parts, STATUS.ready]
      : row.parts;
  return [agent, ...spoken].join(", ");
}

const ROW_MARK: Record<AgentPhase, RowMark> = {
  checking: "pulse",
  ready: "check",
  signin: "volt",
  missing: "ring",
  broken: "red",
};

/** The 16px slot's drawing for a mark: one slot, so the words beside it never move. */
function markDrawing(mark: RowMark): ReactNode {
  switch (mark) {
    case "pulse":
      return <span className="ui-pulse" />;
    case "check":
      return (
        <span className="agent-row-found">
          <Check className="agent-row-check" size={10} strokeWidth={2.5} />
        </span>
      );
    case "volt":
      return <StatusDot tone="volt" />;
    case "red":
      return <StatusDot tone="red" />;
    case "ring":
      return <span className="agent-row-hollow" />;
  }
}

/**
 * Where the Agents page shows an agent that is open: the pane beside the list (its element and
 * id), whether this agent is the one open, and how to open it.
 */
export interface AgentPane {
  readonly id: string;
  readonly element: HTMLElement | null;
  readonly open: boolean;
  readonly onOpen: () => void;
}

/**
 * One agent. On the Agents page (with a `pane`) it is a row in the list, a tab: its mark, its name
 * and one line of how it stands, the account it signs in with among it; while it is the one open,
 * its head (one action and a menu for the rest), what its actions said and its details stand in
 * the pane beside the list. Without a pane (setup's roster) it is a row that opens under itself.
 * The details say what it is, its accounts, where it runs from and which executable it uses.
 *
 * Actions are offered only when Rust verifies the exact detected installation supports them, and
 * nothing runs until it is chosen: sign-in status is checked only when asked.
 */
export function AgentRow({
  agent,
  transport,
  onRefresh,
  onConnection,
  index = 0,
  working = 0,
  onPhase,
  pane,
}: {
  readonly agent: AgentEntry;
  readonly transport: Transport;
  /** How many of this agent's chats have a turn under way: an update waits for them. */
  readonly working?: number;
  /** Detects the agents again. A promise lets an update say what it changed once it settles. */
  readonly onRefresh: () => unknown;
  /** The Agents page: the details offer the Connection setting of an agent with several. */
  readonly onConnection?: (agentId: string, connection: string | null) => Promise<void>;
  readonly index?: number;
  /** Tells the page what this row shows, and whether an action is under way, for its picture. */
  readonly onPhase?: (agentId: string, phase: AgentPhase, busy: boolean) => void;
  /** The Agents page: the row is a tab in its list and opens into this pane beside it. */
  readonly pane?: AgentPane;
}) {
  const ready = agent.availability.state === "ready";
  const installKey = `${agent.installation?.launch_path ?? ""}:${agent.installation?.version ?? ""}`;
  const [open, setOpen] = useState(false);
  const [maintenance, setMaintenance] = useState<AgentMaintenance | null>(null);
  const [auth, setAuth] = useState<AgentAuthStatus | null>(null);
  const [busy, setBusy] = useState<"auth" | "update" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signIn, setSignIn] = useState(false);
  // A failed Update offers its command in Ghost's terminal, where its output shows.
  const [updateTerminal, setUpdateTerminal] = useState(false);
  const updateExit = useRef<number | null>(null);
  // What the updater printed for the update the row shows, once it ended.
  const [printed, setPrinted] = useState<string | null>(null);
  // One action at a time, even from a menu that was opened before the last one started.
  const running = useRef(false);
  // The newest entry, for telling a refused click from an update that started and failed.
  const latest = useRef(agent);
  latest.current = agent;
  // The update is Rust's, shared with the notifications panel: queued, running or how it ended.
  const updateState = agent.update ?? null;
  const updating = updateRunning(updateState);
  const runKey = updateState ? JSON.stringify(updateState) : "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: A different installation needs its own lookup.
  useEffect(() => {
    setAuth(null);
    setMessage(null);
    setError(null);
  }, [installKey]);
  // Asked again for a different installation and once an update lets go of the agent: while it
  // updates, Rust answers only that it is updating.
  // biome-ignore lint/correctness/useExhaustiveDependencies: A different installation needs its own lookup.
  useEffect(() => {
    if (updating) return;
    setMaintenance(null);
    if (!ready) return;
    let live = true;
    void transport.agentMaintenance(agent.id).then(
      (value) => {
        if (live) setMaintenance(value);
      },
      (reason) => {
        if (live) setError(errorMessage(reason));
      },
    );
    return () => {
      live = false;
    };
  }, [transport, agent.id, ready, installKey, updating]);
  // Rust's account of the update replaces what the row said before, and brings what the updater
  // printed once it ended. A new state of the update (runKey) is the cue.
  useEffect(() => {
    if (runKey === "") return;
    setError(null);
    setMessage(null);
    if (updateRunning(latest.current.update ?? null)) {
      setPrinted(null);
      return;
    }
    let live = true;
    void transport.agentUpdateOutput?.(agent.id).then(
      (text) => {
        if (live) setPrinted(text?.trim() ? text : null);
      },
      // A failure to read it is not worth a second error.
      () => {},
    );
    return () => {
      live = false;
    };
  }, [transport, agent.id, runKey]);
  const run = async (kind: "auth" | "update", action: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(kind);
    setError(null);
    setMessage(null);
    try {
      await action();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      running.current = false;
      setBusy(null);
    }
  };
  const checkSignIn = () =>
    void run("auth", async () => {
      const status = await transport.agentAuthStatus(agent.id);
      setAuth(status);
      setMessage(authText(status));
    });
  // Sign-in is checked by itself once the agent says it can be (owner, 17 November 2026: setup's
  // agents did not show they needed a sign-in until "Check sign-in" was found in a menu). The
  // check runs the agent's own status command: no prompt, nothing spent.
  const autoChecked = useRef<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: One check per installation.
  useEffect(() => {
    if (!maintenance?.auth_status || auth !== null || autoChecked.current === installKey) return;
    autoChecked.current = installKey;
    checkSignIn();
  }, [maintenance, auth, installKey]);
  // Rust runs the update, checks the version it left and says how it went on the agent's entry,
  // which this row and the notifications panel both show. Only a refusal to start is the click's.
  const update = () =>
    void run("update", async () => {
      const clicked = Date.now();
      try {
        await transport.agentUpdate(agent.id);
      } catch (reason) {
        const changed = changedAt(latest.current.update ?? null);
        if (changed !== null && changed >= clicked) return;
        throw reason;
      }
    });
  const phase = agentPhase(agent, auth);
  useEffect(() => {
    onPhase?.(agent.id, phase, busy !== null || updating);
  }, [onPhase, agent.id, phase, busy, updating]);
  const guide = INSTALL_GUIDES[agent.id];
  const newer = newerRelease(agent);
  const canUpdate = maintenance?.update_unavailable === null;
  // Replacing an agent's files under a running turn can fail or break the turn: Update waits.
  const waits =
    working > 0
      ? `Update once its ${working === 1 ? "working chat finishes" : `${working} working chats finish`}.`
      : null;
  const canSignIn = maintenance?.login_available === true;
  const installable = installsHere(agent);
  // One action at most, and never none for an agent that cannot run: a missing agent Ghost
  // cannot install opens its guide, and a broken one opens the reason and the executable choice.
  // Both were rows with nothing to press (owner, 1 December 2026). Beside the list the reason
  // and the choice are already in view, under the action's own place.
  const primary: "install" | "guide" | "why" | "update" | "signin" | null =
    phase === "missing"
      ? installable
        ? "install"
        : guide
          ? "guide"
          : null
      : phase === "broken"
        ? pane
          ? null
          : "why"
        : phase === "checking"
          ? null
          : updating || (canUpdate && newer)
            ? "update"
            : phase === "signin" && canSignIn
              ? "signin"
              : null;
  const disabled = busy !== null || updating;
  const primaryButton =
    primary === "install" ? (
      <InstallAgent
        agentId={agent.id}
        agentName={agent.name}
        onRefresh={onRefresh}
        availability={agent.availability}
        label="Install"
        ariaLabel={`Install ${agent.name}`}
        className="g-button g-button-outline g-button-28"
        onError={setError}
      />
    ) : primary === "guide" ? (
      <a
        className="g-button g-button-outline g-button-28 agent-guide"
        href={guide}
        target="_blank"
        rel="noreferrer"
        aria-label={`Guide to installing ${agent.name}`}
      >
        Guide <ArrowUpRight size={14} aria-hidden="true" />
      </a>
    ) : primary === "why" ? (
      <button
        type="button"
        className="g-button g-button-outline g-button-28"
        aria-label={`See why ${agent.name} cannot run`}
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        See why
      </button>
    ) : primary === "update" ? (
      updating || busy === "update" ? (
        // Off, but still focusable: the keyboard stays on the button it pressed.
        <button
          type="button"
          className="g-button g-button-outline g-button-28"
          aria-disabled="true"
          aria-label={`Update ${agent.name}`}
        >
          {updateState?.state === "queued" ? "Waiting…" : "Updating…"}
        </button>
      ) : (
        <button
          type="button"
          className="g-button g-button-outline g-button-28"
          disabled={disabled || waits !== null}
          title={waits ?? undefined}
          aria-label={`Update ${agent.name}`}
          onClick={update}
        >
          Update
        </button>
      )
    ) : primary === "signin" ? (
      <button
        type="button"
        className="g-button g-button-outline g-button-28"
        disabled={disabled}
        aria-label={`Sign in to ${agent.name}`}
        onClick={() => setSignIn(true)}
      >
        Sign in
      </button>
    ) : null;
  // The rest of what the agent can do, in the order people reach for it.
  const actions: RowMenuItem[] = [];
  if (canSignIn && primary !== "signin")
    actions.push({ label: "Sign in…", onSelect: () => setSignIn(true) });
  if (maintenance?.auth_status)
    actions.push({
      label: busy === "auth" ? "Checking sign-in…" : "Check sign-in",
      onSelect: checkSignIn,
    });
  if (canUpdate && primary !== "update" && waits === null && !updating)
    actions.push({ label: "Update", onSelect: update });
  const links: RowMenuItem[] = [];
  if (guide && primary !== "guide") links.push({ label: "Installation guide", href: guide });
  if (agent.installation) {
    const path = agent.installation.launch_path;
    links.push({
      label: "Copy path",
      onSelect: () =>
        void navigator.clipboard.writeText(path).then(
          () => setMessage("Path copied."),
          () => setError("Could not copy the path. Select it in the details instead."),
        ),
    });
  }
  const items = [
    ...actions,
    ...(actions.length && links.length ? [{ label: "links", separator: true }] : []),
    ...links,
  ];
  const version = ready
    ? agent.availability.state === "ready" && agent.availability.version !== null
      ? agentVersion(agent.name, agent.availability.version)
      : "Built in"
    : null;
  // The keyboard was on something in this row that went away (Update, once the agent is up to
  // date): it lands on the row's own button, not on the page.
  const focused = useRef<Element | null>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const last = focused.current;
    if (last === null || last.isConnected) return;
    focused.current = null;
    const active = document.activeElement;
    if (active === null || active === document.body) toggle.current?.focus({ preventScroll: true });
  });
  // Rust's account of the update, then what an action here said: two notes at most.
  const told = updateNote(agent, updateState);
  const said =
    error ??
    (busy === "auth" ? "Checking sign-in…" : busy === "update" && !told ? "Updating…" : message);
  // The Agents page says a newer release at the head of the agent; its details do not repeat it.
  const updateLine = pane !== undefined && agent.harness?.state === "update_available";
  // The account it signs in with, in the list (owner's plan, 9 December 2026: "its accounts in
  // view"): the account new chats start on for an agent that takes added ones, else whether the
  // agent's own sign-in holds.
  const { accounts } = useAgentAccounts(
    agent.id,
    pane && takesAccounts(agent.id) ? transport.accounts : undefined,
  );
  const style = { "--g-row-index": index } as CSSProperties;
  // Where the keyboard is in this row, its details included wherever they stand.
  const tracking = {
    onFocus: (event: FocusEvent<HTMLElement>) => {
      focused.current = event.target;
    },
    onBlur: (event: FocusEvent<HTMLElement>) => {
      // Focus that moved on; a button taken away moves it nowhere and is caught above. Focus that
      // moved within the pane beside the list stays this row's.
      const next = event.relatedTarget;
      if (
        next instanceof Node &&
        !event.currentTarget.contains(next) &&
        !(pane?.element?.contains(next) ?? false)
      )
        focused.current = null;
    },
  };
  // Detection in one slot (agents.css): a soft circular pulse while it looks, an eased check once
  // found, a dot for what needs you or failed, a ring for what is missing.
  const status = (
    <span className="agent-row-status" data-phase={phase} key={phase}>
      <span className="agent-row-dot" aria-hidden="true">
        {markDrawing(ROW_MARK[phase])}
      </span>
      <span>{STATUS[phase]}</span>
    </span>
  );
  const notes = (
    <>
      {updateLine && agent.harness ? (
        <p className="agent-row-update" role="status">
          <StatusDot tone="volt" />
          <span>
            {harnessText(agent.name, agent.harness)}
            {/* No Update button is no explanation: say why Ghost cannot install it. */}
            {updating
              ? null
              : maintenance && maintenance.update_unavailable !== null
                ? ` ${maintenance.update_unavailable}`
                : canUpdate && waits
                  ? ` ${waits}`
                  : null}
          </span>
        </p>
      ) : null}
      {told ? (
        <p
          className={told.failed ? "agent-row-note ui-error" : "agent-row-note"}
          role="status"
          data-error={told.failed ? true : undefined}
          data-testid="agent-update-note"
        >
          {told.text}
          {told.failed && !updating && busy === null && transport.updateTerminal ? (
            <>
              {" "}
              <button
                type="button"
                className="g-button g-button-24"
                onClick={() => {
                  updateExit.current = null;
                  setUpdateTerminal(true);
                }}
              >
                Run in terminal
              </button>
            </>
          ) : null}
        </p>
      ) : null}
      {said ? (
        <p
          className={error ? "agent-row-note ui-error" : "agent-row-note"}
          role={error ? "alert" : "status"}
        >
          {said}
        </p>
      ) : null}
      {printed ? (
        <details className="agent-row-output">
          <summary>What the updater printed</summary>
          {/* Text from the vendor's command, shown as text: never markup, never run. */}
          <pre>{printed}</pre>
        </details>
      ) : null}
    </>
  );
  const sheets = (
    <>
      {updateTerminal && transport.updateTerminal ? (
        <TerminalSheet
          agentId={agent.id}
          agentName={agent.name}
          purpose="update"
          transport={transport.updateTerminal}
          autoStart
          onFinished={(code) => {
            updateExit.current = code;
          }}
          onClose={() => {
            setUpdateTerminal(false);
            // Rust forgot the failed update when this run started: detection says what it did.
            if (updateExit.current === 0) {
              setError(null);
              setMessage("Update finished.");
              onRefresh();
            }
          }}
        />
      ) : null}
      {signIn ? (
        <TerminalSheet
          agentId={agent.id}
          agentName={agent.name}
          // Sign in was the request: the sheet does not ask a second time.
          autoStart
          // With a status command the sheet notices the sign-in itself and says so; without
          // one it can only report how the command ended.
          signedIn={
            maintenance?.auth_status
              ? () => authSignedIn(transport.agentAuthStatus(agent.id))
              : undefined
          }
          onSignedIn={() => {
            setAuth({ state: "credentials_present" });
            setMessage(null);
          }}
          onClose={() => {
            setSignIn(false);
            onRefresh();
            // Whether the sign-in took: checked at once, not left to a menu.
            if (maintenance?.auth_status) checkSignIn();
          }}
          onFinished={() => setMessage("Sign-in finished.")}
        />
      ) : null}
    </>
  );
  const detail = (actions?: ReactNode) => (
    <AgentDetail
      agent={agent}
      maintenance={maintenance}
      updateLine={updateLine}
      accounts={transport.accounts}
      level={pane ? 4 : 2}
      onRefresh={onRefresh}
      onConnection={onConnection}
      onError={setError}
    >
      {actions}
    </AgentDetail>
  );
  if (pane) {
    const signedIn = auth?.state === "credentials_present" ? "Signed in" : null;
    const account =
      takesAccounts(agent.id) && accounts ? accountName(accounts, accounts.active) : signedIn;
    const row = rowState({
      phase,
      version,
      account,
      update: updateState,
      failed: told?.failed === true,
      newer: agent.harness?.state === "update_available",
    });
    return (
      <li
        className="agent-row g-enter"
        role="presentation"
        data-phase={phase}
        data-open={pane.open || undefined}
        style={style}
        {...tracking}
      >
        <button
          type="button"
          role="tab"
          id={`${pane.id}-${agent.id}`}
          className="agent-row-toggle"
          ref={toggle}
          aria-label={rowName(agent.name, row)}
          aria-selected={pane.open}
          aria-controls={pane.id}
          tabIndex={pane.open ? 0 : -1}
          data-agent={agent.id}
          onClick={pane.onOpen}
        >
          <span className="agent-row-mark" aria-hidden="true">
            <AgentMark
              agent={agent.id}
              size={24}
              ghost={phase === "missing" || phase === "broken"}
            />
          </span>
          {/* Read by its label; the space keeps the name and line two words for tools that read
              the text (the flex column draws none of it). */}
          <span className="agent-row-name">
            <strong>{agent.name}</strong>{" "}
            <small className="agent-row-line" data-tone={row.mark} key={row.parts.join(" · ")}>
              {row.parts.map((part, at) => (
                <Fragment key={part}>
                  {at > 0 ? (
                    <>
                      {" "}
                      <span aria-hidden="true">·</span>{" "}
                    </>
                  ) : null}
                  {part}
                </Fragment>
              ))}
            </small>
          </span>
          <span className="agent-row-dot" aria-hidden="true" key={row.mark}>
            {markDrawing(row.mark)}
          </span>
        </button>
        {pane.open && pane.element
          ? createPortal(
              // Keyed by the agent, so each opens fresh: its own fade, its own scroll.
              <div className="agent-pane-body" key={agent.id}>
                <header className="agent-pane-head">
                  <span className="agent-row-mark" aria-hidden="true">
                    <AgentMark
                      agent={agent.id}
                      size={32}
                      ghost={phase === "missing" || phase === "broken"}
                    />
                  </span>
                  <div className="agent-pane-title">
                    <h3>{agent.name}</h3>
                    <p>
                      {status}
                      {version ? (
                        <span className="agent-row-version" key={version}>
                          {version}
                        </span>
                      ) : null}
                      {account ? <span>{account}</span> : null}
                    </p>
                  </div>
                  {primaryButton || items.length ? (
                    <div className="agent-row-actions">
                      {primaryButton}
                      {items.length ? (
                        <RowMenu label={`${agent.name} actions`} items={items} />
                      ) : null}
                    </div>
                  ) : null}
                </header>
                {notes}
                {detail()}
              </div>,
              pane.element,
            )
          : null}
        {sheets}
      </li>
    );
  }
  // Setup's roster: the row keeps its one action in reach (Install or Sign in without opening
  // it) and opens under itself, its other actions in its details.
  return (
    <li
      className="agent-row g-enter"
      data-phase={phase}
      data-open={open || undefined}
      style={style}
      {...tracking}
    >
      <div className="agent-row-main">
        <button
          type="button"
          className="agent-row-toggle"
          ref={toggle}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {/* The name and status beside the mark say what it shows. */}
          <span className="agent-row-mark" aria-hidden="true">
            <AgentMark
              agent={agent.id}
              size={24}
              ghost={phase === "missing" || phase === "broken"}
            />
          </span>
          <span className="agent-row-name">
            <strong>{agent.name}</strong>
            {version ? (
              <small className="agent-row-version" key={version}>
                {version}
              </small>
            ) : null}
          </span>
          {status}
        </button>
        {primaryButton ? <div className="agent-row-actions">{primaryButton}</div> : null}
      </div>
      {notes}
      {open
        ? detail(
            items.length ? (
              <div className="agent-detail-actions">
                {items
                  .filter((item) => !item.separator)
                  .map((item) =>
                    item.href ? (
                      <a
                        key={item.label}
                        className="g-button g-button-ghost g-button-28 agent-guide"
                        href={item.href}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {item.label} <ArrowUpRight size={14} aria-hidden="true" />
                      </a>
                    ) : (
                      <button
                        key={item.label}
                        type="button"
                        className="g-button g-button-ghost g-button-28"
                        disabled={disabled}
                        onClick={item.onSelect}
                      >
                        {item.label}
                      </button>
                    ),
                  )}
              </div>
            ) : null,
          )
        : null}
      {sheets}
    </li>
  );
}

/** One fact on its hairline: a 36px row, the label's baseline on the value's first line. */
function Fact({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="agent-fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function AgentDetail({
  agent,
  maintenance,
  updateLine,
  accounts,
  level,
  onRefresh,
  onConnection,
  onError,
  children,
}: {
  readonly agent: AgentEntry;
  readonly maintenance: AgentMaintenance | null;
  readonly accounts?: AgentAccountsApi;
  /** Its headings' level: under the agent's heading in the Agents page's pane, else the page's. */
  readonly level: 2 | 4;
  /** The row already says a newer release is available, so Updates keeps only the rest. */
  readonly updateLine: boolean;
  readonly onRefresh: () => void;
  readonly onConnection?: (agentId: string, connection: string | null) => Promise<void>;
  readonly onError: (message: string | null) => void;
  readonly children?: ReactNode;
}) {
  const reason =
    agent.availability.state === "missing" || agent.availability.state === "broken"
      ? agent.availability.reason
      : null;
  const installation = agent.installation;
  const release = agent.latest_release;
  // One Updates fact: where the release stands, then why Ghost cannot update it, if it cannot.
  const updates = [
    ...new Set([
      agent.harness && !updateLine ? harnessText(agent.name, agent.harness) : null,
      maintenance?.update_unavailable ?? null,
    ]),
  ].filter((line): line is string => Boolean(line));
  return (
    <div className="agent-detail">
      <p className="agent-detail-lead">{agent.description}</p>
      {reason ? <p className="agent-detail-reason">{reason}</p> : null}
      {/* Its accounts first, where they are in view (owner's plan, 9 December 2026). */}
      {accounts && takesAccounts(agent.id) ? (
        <AgentAccounts agentId={agent.id} agentName={agent.name} api={accounts} level={level} />
      ) : accounts ? (
        <AgentUsage agentId={agent.id} agentName={agent.name} api={accounts} level={level} />
      ) : null}
      <dl className="agent-facts">
        {installation ? (
          <>
            <Fact label="Runs from">
              <code>{installation.launch_path}</code>
            </Fact>
            <Fact label="Installed with">{channelLabel(installation)}</Fact>
          </>
        ) : null}
        {release?.version ? (
          <Fact label="Latest release">
            <code>{release.version}</code>
            {release.stale ? <span className="agent-facts-aside"> · cached</span> : null}
          </Fact>
        ) : null}
        {updates.length ? (
          <Fact label="Updates">
            {updates.map((line, at) => (
              <span key={line} className="agent-fact-line" data-aside={at > 0 || undefined}>
                {line}
              </span>
            ))}
          </Fact>
        ) : null}
        {agent.last_verified.trim() ? (
          <Fact label="Verified">
            {verifiedDate(agent.last_verified)}
            <span className="agent-facts-aside"> · a newer release may differ</span>
          </Fact>
        ) : null}
      </dl>
      {onConnection && agent.connections ? (
        <ConnectionSetting
          agent={agent}
          connections={agent.connections}
          onConnection={onConnection}
          onError={onError}
        />
      ) : null}
      {children}
      {agent.id !== "demo" ? <AgentInstallations agentId={agent.id} onChanged={onRefresh} /> : null}
    </div>
  );
}
