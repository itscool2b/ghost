import { AgentMark, StatusDot } from "@ghost/ui/graphite";
import { ArrowUpRight, Check, Ellipsis } from "lucide-react";
import {
  type CSSProperties,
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
import { Row } from "../settings/SettingsRow";
import { TerminalSheet } from "../TerminalSheet";
import "../settings/settings.css";
import { type AgentAccountsApi, takesAccounts } from "../../lib/agentAccounts";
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

/**
 * The row's short word on how far Ghost has tested this integration: the catalog's note is a
 * sentence ("Codex 0.162.1 free controls and fixtures (Windows); ..."), which the details show in
 * full. The row says "Tested on 0.162.1" (the last version the note names), "Untested" for an
 * unverified integration, and nothing for a note without a version (the built-in demo).
 */
export function verifiedSummary(note: string): string {
  if (/^unverified\b/i.test(note.trim())) return "Untested";
  const date = verifiedDate(note);
  if (date !== note) return `Tested ${date}`;
  const versions = note.match(/\b\d+\.\d+(?:\.\d+)?\b/g);
  return versions ? `Tested on ${versions[versions.length - 1]}` : "";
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

interface MenuItem {
  readonly label: string;
  readonly href?: string;
  readonly onSelect?: () => void;
  readonly separator?: boolean;
}

/**
 * The row's kebab: plain rows and at most one divider (Vercel's project menu). It owns the
 * keyboard while open: arrows move, Home and End jump, Escape and Tab close and return focus.
 */
function RowMenu({
  label,
  items,
}: {
  readonly label: string;
  readonly items: readonly MenuItem[];
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<CSSProperties>({});
  const close = (focus = true) => {
    setOpen(false);
    if (focus) trigger.current?.focus();
  };
  useLayoutEffect(() => {
    if (!open) return;
    const box = trigger.current?.getBoundingClientRect();
    if (!box) return;
    const height = menu.current?.offsetHeight ?? 0;
    const below = box.bottom + 4 + height <= window.innerHeight - 8;
    setPlace({
      top: below ? box.bottom + 4 : Math.max(8, box.top - 4 - height),
      right: Math.max(8, window.innerWidth - box.right),
    });
    menu.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menu.current?.contains(target) && !trigger.current?.contains(target)) close(false);
    };
    const dismiss = () => close(false);
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", dismiss);
    window.addEventListener("scroll", dismiss, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("scroll", dismiss, true);
    };
  });
  const move = (event: React.KeyboardEvent) => {
    const entries = [...(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const at = entries.indexOf(document.activeElement as HTMLElement);
    const go = (index: number) => entries[(index + entries.length) % entries.length]?.focus();
    if (event.key === "ArrowDown") go(at + 1);
    else if (event.key === "ArrowUp") go(at - 1);
    else if (event.key === "Home") go(0);
    else if (event.key === "End") go(entries.length - 1);
    else if (event.key === "Escape") close();
    // Tab leaves from the trigger, so focus continues to the next row instead of the page's end.
    else if (event.key === "Tab") close();
    else return;
    if (event.key !== "Tab") event.preventDefault();
    event.stopPropagation();
  };
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="g-button g-button-ghost g-button-icon g-button-28 agent-menu-trigger"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <Ellipsis size={16} aria-hidden="true" />
      </button>
      {open
        ? createPortal(
            <div
              ref={menu}
              role="menu"
              aria-label={label}
              className="g-root g-menu agent-menu"
              style={place}
              onKeyDown={move}
            >
              {items.map((item) =>
                item.separator ? (
                  <hr key={`${item.label}-separator`} className="g-menu-separator" />
                ) : item.href ? (
                  <a
                    key={item.label}
                    role="menuitem"
                    tabIndex={-1}
                    className="g-menu-item"
                    href={item.href}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => close()}
                  >
                    {item.label}
                    <ArrowUpRight className="agent-menu-out" size={14} aria-hidden="true" />
                  </a>
                ) : (
                  <button
                    key={item.label}
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    className="g-menu-item"
                    onClick={() => {
                      close();
                      item.onSelect?.();
                    }}
                  >
                    {item.label}
                  </button>
                ),
              )}
            </div>,
            // Into the page's landmark, so the menu belongs to it; fixed, so the list cannot clip it.
            trigger.current?.closest("main") ?? document.body,
          )
        : null}
    </>
  );
}

/**
 * One agent as a row (Vercel's project list): its mark, name and version, what detection found,
 * the date Ghost last verified the integration, one action and a menu for the rest. Choosing the
 * row opens its details: what it is, where it runs from and which executable it uses.
 *
 * Actions are offered only when Rust verifies the exact detected installation supports them, and
 * nothing runs until it is chosen: sign-in status is checked only when asked.
 */
export function AgentRow({
  agent,
  transport,
  onRefresh,
  onConnection,
  compact = false,
  index = 0,
  working = 0,
  onPhase,
}: {
  readonly agent: AgentEntry;
  readonly transport: Transport;
  /** How many of this agent's chats have a turn under way: an update waits for them. */
  readonly working?: number;
  /** Detects the agents again. A promise lets an update say what it changed once it settles. */
  readonly onRefresh: () => unknown;
  /** The Agents page: the details offer the Connection setting of an agent with several. */
  readonly onConnection?: (agentId: string, connection: string | null) => Promise<void>;
  /** Setup's roster: no date or menu on the row; the actions sit in the details. */
  readonly compact?: boolean;
  readonly index?: number;
  /** Tells the page what this row shows, and whether an action is under way, for its picture. */
  readonly onPhase?: (agentId: string, phase: AgentPhase, busy: boolean) => void;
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
  // printed once it ended.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new state of the update is the cue.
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
  // Both were rows with nothing to press (owner, 1 December 2026).
  const primary: "install" | "guide" | "why" | "update" | "signin" | null =
    phase === "missing"
      ? installable
        ? "install"
        : guide
          ? "guide"
          : null
      : phase === "broken"
        ? "why"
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
  const actions: MenuItem[] = [];
  if (canSignIn && primary !== "signin")
    actions.push({ label: "Sign in…", onSelect: () => setSignIn(true) });
  if (maintenance?.auth_status)
    actions.push({
      label: busy === "auth" ? "Checking sign-in…" : "Check sign-in",
      onSelect: checkSignIn,
    });
  if (canUpdate && primary !== "update" && waits === null && !updating)
    actions.push({ label: "Update", onSelect: update });
  const links: MenuItem[] = [];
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
  // The Agents page says a newer release under the row; its details do not repeat the line.
  const updateLine = !compact && agent.harness?.state === "update_available";
  const style = { "--g-row-index": index } as CSSProperties;
  return (
    <li
      className="agent-row g-enter"
      data-phase={phase}
      data-open={open || undefined}
      style={style}
      onFocus={(event) => {
        focused.current = event.target;
      }}
      onBlur={(event) => {
        // Focus that moved on; a button taken away moves it nowhere and is caught above.
        if (
          event.relatedTarget instanceof Node &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          focused.current = null;
      }}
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
              size={compact ? 24 : 32}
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
          <span className="agent-row-status" data-phase={phase} key={phase}>
            {/*
              Detection in one slot (agents.css): a soft circular pulse while it looks, an eased
              check once found, a dot for what needs you or failed, a ring for what is missing.
            */}
            <span className="agent-row-dot" aria-hidden="true">
              {phase === "checking" ? (
                <span className="ui-pulse" />
              ) : phase === "ready" ? (
                <span className="agent-row-found">
                  <Check className="agent-row-check" size={10} strokeWidth={2.5} />
                </span>
              ) : phase === "signin" ? (
                <StatusDot tone="volt" />
              ) : phase === "broken" ? (
                <StatusDot tone="red" />
              ) : phase === "missing" ? (
                <span className="agent-row-hollow" />
              ) : null}
            </span>
            <span>{STATUS[phase]}</span>
          </span>
          {compact ? null : phase === "missing" ? (
            // An agent that is not here has nothing to test yet: the column keeps its width, so
            // the rows' words stay aligned, and the details still say when Ghost verified it.
            <span className="agent-row-verified" />
          ) : (
            <span
              className="agent-row-verified"
              title={`Last verified: ${verifiedDate(agent.last_verified)}`}
            >
              {verifiedSummary(agent.last_verified)}
            </span>
          )}
        </button>
        {compact ? (
          // Setup's rows keep their one action in reach: Install or Sign in without opening them.
          primaryButton ? (
            <div className="agent-row-actions">{primaryButton}</div>
          ) : null
        ) : (
          <div className="agent-row-actions">
            {primaryButton}
            {items.length ? (
              <RowMenu label={`${agent.name} actions`} items={items} />
            ) : (
              <span className="agent-menu-spacer" aria-hidden="true" />
            )}
          </div>
        )}
      </div>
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
          className="agent-row-note"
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
          className="agent-row-note"
          role={error ? "alert" : "status"}
          data-error={error ? true : undefined}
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
      {open ? (
        <AgentDetail
          agent={agent}
          maintenance={maintenance}
          updateLine={updateLine}
          accounts={transport.accounts}
          onRefresh={onRefresh}
          onConnection={onConnection}
          onError={setError}
        >
          {compact && items.length ? (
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
          ) : null}
        </AgentDetail>
      ) : null}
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
  onRefresh,
  onConnection,
  onError,
  children,
}: {
  readonly agent: AgentEntry;
  readonly maintenance: AgentMaintenance | null;
  readonly accounts?: AgentAccountsApi;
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
      {accounts && takesAccounts(agent.id) ? (
        <AgentAccounts agentId={agent.id} agentName={agent.name} api={accounts} />
      ) : accounts ? (
        <AgentUsage agentId={agent.id} agentName={agent.name} api={accounts} />
      ) : null}
      {children}
      {agent.id !== "demo" ? <AgentInstallations agentId={agent.id} onChanged={onRefresh} /> : null}
    </div>
  );
}
