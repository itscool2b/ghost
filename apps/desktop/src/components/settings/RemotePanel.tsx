import { BotMark } from "@ghost/ui/bot-mark";
import { BOTS } from "@ghost/ui/graphite";
import {
  ChevronRight,
  CirclePause,
  Coffee,
  Lock,
  LogIn,
  Monitor,
  Smartphone,
  Webhook,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useId, useLayoutEffect, useState } from "react";
import type {
  AccountStatus,
  LoginStart,
  RemoteAutomation,
  RemoteBot,
  RemoteBotLink,
  RemoteDevice,
  RemotePairing,
  RemoteStatus,
} from "../../bindings";
import { type AccountApi, accountApi, FREE_FOR_NOW, freeForNow } from "../../lib/account";
import {
  ago,
  type BotRights,
  levelName,
  linkLabel,
  linkTone,
  type RemoteApi,
  type RemoteProject,
  remoteApi,
} from "../../lib/remote";
import { AutomationsDrawing, BotsDrawing, DevicesDrawing, RemoteDrawing } from "../art/Drawings";
import { RemoteAccount } from "./RemoteAccount";
import { AutomationDialog, ReaddressedDialog } from "./RemoteAutomation";
import { type BotChoice, BotDialog, LinkMark, RenewedDialog } from "./RemoteBotDialog";
import { CallbackDialog } from "./RemoteCallback";
import { PairingDialog } from "./RemotePairing";
import { message } from "./RemoteParts";
import { Empty, Notice, Row, State, Switch } from "./SettingsRow";
import "./remote.css";

/** What reaches this computer, a tab a kind. */
type Tab = "devices" | "bots" | "automations";

const TABS: readonly { readonly id: Tab; readonly label: string }[] = [
  { id: "devices", label: "Devices" },
  { id: "bots", label: "Bots" },
  { id: "automations", label: "Automations" },
];

/** The tab a row Settings' search can find is on (settingsIndex.ts). */
const TAB_OF: Readonly<Record<string, Tab>> = {
  "Pair a device": "devices",
  Devices: "devices",
  "Link a bot": "bots",
  Bots: "bots",
  "New automation": "automations",
  Automations: "automations",
};

/** What a bot link's level lets it do, as its opened row says it: the link dialog's own words. */
const CAN: Readonly<Record<BotRights["level"], string>> = {
  read: "List and read your chats and projects, and wait for a chat to finish. It sends nothing and changes nothing.",
  chats: "Read your chats and projects, send messages, start chats and tasks, and stop turns.",
  full: "What Chats can, and what you do in this window: projects, a chat's model, thinking and access, file changes and project memory. It has no tool for Settings, sign-in, installing software or deleting data.",
};

/**
 * A row that opens. Closed it is a mark, a name and one line of how it stands; opened it says what
 * the thing may do and offers its actions by name. The whole closed row is the button.
 */
function OpenRow({
  id,
  name,
  mark,
  chip,
  state,
  open,
  onToggle,
  children,
}: {
  readonly id: string;
  readonly name: string;
  readonly mark: ReactNode;
  readonly chip?: ReactNode;
  readonly state: ReactNode;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly children: ReactNode;
}) {
  const panel = useId();
  return (
    <div className="settings-row remote-item" data-setting={id} data-open={open ? "" : undefined}>
      <button
        type="button"
        className="g-card-open"
        aria-expanded={open}
        aria-controls={panel}
        onClick={onToggle}
      >
        <span className="g-card-text">
          <span className="g-tile-mark" aria-hidden="true">
            {mark}
          </span>
          <span className="remote-item-text">
            <span className="g-card-name">
              <span>{name}</span>
              {chip}
            </span>
            <span className="g-card-line">{state}</span>
          </span>
        </span>
        <span className="g-card-open-end">
          <ChevronRight size={14} aria-hidden="true" />
        </span>
      </button>
      {open ? (
        <div className="g-card-detail" id={panel}>
          {children}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Settings' Remote access page (docs/remote-sessions.md), to the Ghost standard. Its head says how
 * remote access stands, drawn and in words, beside its switch, with what keeps this computer
 * reachable under it. Then what reaches it, a tab a kind: the devices paired with this computer,
 * the bots linked to it and its automations, each with its count and its one action. A row opens
 * to say what the thing may do and to offer its actions by name. Pairing and linking each show
 * their secret once, in a dialog; the lists never repeat it. Where the site has accounts, the
 * Ghost account is a section of the page and leads it when nobody is signed in (docs/accounts.md):
 * a relay that counts connections takes new ones only from a computer that is signed in, and says
 * which it paused. The page shows what the site and the relay said and decides none of it.
 */
export function RemotePanel({
  api = remoteApi,
  account = accountApi,
  reveal = null,
}: {
  readonly api?: RemoteApi;
  readonly account?: AccountApi;
  /** A row Settings' search found on this page: its tab opens before Settings shows the row. */
  readonly reveal?: { readonly title: string; readonly id: number } | null;
}) {
  const [status, setStatus] = useState<RemoteStatus | null>(null);
  /** The Ghost account as the site last said; nothing is shown of it until it has. */
  const [who, setWho] = useState<AccountStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pairing, setPairing] = useState<RemotePairing | null>(null);
  /** The devices that were paired when the pairing dialog opened: a new one ends it. */
  const [before, setBefore] = useState<readonly string[]>([]);
  /** The link dialog, opened for one assistant or with none chosen yet. */
  const [linking, setLinking] = useState<{ readonly bot: BotChoice } | null>(null);
  /** The bot link whose call-back dialog is open, by id: its row follows the status. */
  const [telling, setTelling] = useState<string | null>(null);
  /** A link's new address, shown once after renewing it. */
  const [renewed, setRenewed] = useState<RemoteBotLink | null>(null);
  const [now, setNow] = useState(() => Date.now());
  /** Whether Ghost opens at sign-in: the system's own record, read when the page opens. */
  const [loginStart, setLoginStart] = useState<LoginStart | null>(null);
  /** The workspace's projects, for an automation's; read when the page opens. */
  const [projects, setProjects] = useState<readonly RemoteProject[]>([]);
  /** The new automation dialog is open. */
  const [automating, setAutomating] = useState(false);
  /** An automation's new address, shown once after renewing it. */
  const [readdressed, setReaddressed] = useState<RemoteBotLink | null>(null);
  /** Which phone a test notification was last sent to, for the list to say. */
  const [tested, setTested] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(
    () => (reveal ? TAB_OF[reveal.title] : undefined) ?? "devices",
  );
  /** The rows that are open, by id. */
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = (id: string) =>
    setOpened((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  // Before the paint, so the row Settings is about to show is there to be shown. A search for
  // the same row again opens its tab again (the id), and nothing else ever moves the tab.
  const revealed = reveal?.id;
  const sought = reveal?.title;
  useLayoutEffect(() => {
    void revealed;
    const found = sought ? TAB_OF[sought] : undefined;
    if (found) setTab(found);
  }, [revealed, sought]);

  useEffect(() => {
    let live = true;
    api.loginStart().then(
      (value) => {
        if (live) setLoginStart(value);
      },
      () => {},
    );
    api.projects().then(
      (value) => {
        if (live) setProjects(value);
      },
      () => {},
    );
    api.status().then(
      (value) => {
        if (live) setStatus(value);
      },
      (failure) => {
        if (live) setError(message(failure));
      },
    );
    const stop = api.subscribe((value) => {
      if (live) setStatus(value);
    });
    return () => {
      live = false;
      stop();
    };
  }, [api]);
  // "Last seen 3 min ago" keeps telling the truth while the page stays open.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  // The account is asked for when the page opens and when the window comes back to the front:
  // paying happens in the browser, and coming back is when the plan may have changed.
  useEffect(() => {
    let live = true;
    const ask = () =>
      account.status().then(
        (value) => {
          if (live) setWho(value);
        },
        () => {},
      );
    void ask();
    const stop = account.subscribe((value) => {
      if (live) setWho(value);
    });
    window.addEventListener("focus", ask);
    return () => {
      live = false;
      stop();
      window.removeEventListener("focus", ask);
    };
  }, [account]);

  const run = useCallback(async (action: () => Promise<RemoteStatus>) => {
    setError(null);
    try {
      setStatus(await action());
    } catch (failure) {
      setError(message(failure));
    }
  }, []);

  /**
   * Pairing and linking need remote access on. A pairing link exists from the moment its dialog
   * opens, so asking for one turns it on; a bot link turns it on only when the link is created,
   * so reading what a link allows and closing the dialog connects this computer to nothing.
   */
  const ensureOn = useCallback(async () => {
    if (status?.enabled) return;
    setStatus(await api.setEnabled(true));
  }, [api, status]);

  const pair = async () => {
    setError(null);
    try {
      await ensureOn();
      setBefore((status?.devices ?? []).map((device) => device.id));
      setPairing(await api.pair());
    } catch (failure) {
      setError(message(failure));
    }
  };

  const link = (bot: BotChoice) => {
    setError(null);
    setLinking({ bot });
  };

  /** A test notification to a phone now, through the relay and Apple. */
  const testNotification = async (device: RemoteDevice) => {
    setError(null);
    setTested(null);
    try {
      setStatus(await api.testNotification(device.id));
      setTested(device.name);
    } catch (failure) {
      setError(message(failure));
    }
  };

  const enabled = status?.enabled ?? false;
  const plan = status?.plan ?? null;
  /** The relay paused this connection: it is over the plan's limit. */
  const paused = (id: string) => plan?.settled === true && plan.paused.includes(id);
  // Why no new connection can be made now, where the site has accounts: nobody is signed in,
  // or the relay said the plan is full. The relay would pause it anyway; this says so before
  // it is made. What is already paired or linked is never touched here.
  const blocked =
    who?.available !== true
      ? null
      : !who.signed_in
        ? "Sign in to your Ghost account to pair a device, link a bot or make an automation."
        : plan?.settled === true && plan.used >= plan.limit
          ? `All ${plan.limit} connections of your plan are in use. Remove one${who.plan === "plus" ? "" : ", or upgrade"} to add another.`
          : null;
  const anyPaused =
    plan?.settled === true && (plan.paused.length > 0 || plan.pairing_paused === true);
  const devices = status?.devices ?? [];
  const bots = status?.bots ?? [];
  const automations = status?.automations ?? [];
  const projectName = (id: string) =>
    projects.find((project) => project.id === id)?.name ?? "a project that is gone";
  const paired = pairing
    ? (status?.devices.find((device) => !before.includes(device.id)) ?? null)
    : null;
  // Connected to a relay that never said it sends notifications, with a phone that wants them.
  const quietRelay =
    enabled &&
    status?.link.state === "online" &&
    status.notifications !== true &&
    devices.some((device) => device.kind === "ios");

  // The Ghost account. Signed out, it leads the page: nothing here works until someone signs in.
  // Signed in, it follows what reaches this computer, which is what the page is for.
  const signedOut = who?.available === true && !who.signed_in;
  const accountSection = who?.available ? (
    <RemoteAccount api={account} status={who} plan={plan} onChange={setWho} />
  ) : null;

  // What the head's drawing shows: off, on, or on with someone there.
  const reach =
    !enabled || status?.link.state !== "online"
      ? "off"
      : devices.some((device) => device.connected)
        ? "live"
        : "on";
  const makers: Readonly<
    Record<Tab, { readonly label: string; readonly testId: string; readonly make: () => void }>
  > = {
    devices: { label: "Pair a device", testId: "remote-pair", make: () => void pair() },
    bots: { label: "Link a bot", testId: "remote-link-bot", make: () => link("grok") },
    automations: {
      label: "New automation",
      testId: "remote-new-automation",
      make: () => {
        setError(null);
        setAutomating(true);
      },
    },
  };
  const counts: Readonly<Record<Tab, number>> = {
    devices: devices.length,
    bots: bots.length,
    automations: automations.length,
  };
  const maker = makers[tab];
  const date = (at: number) => new Date(at).toLocaleDateString(undefined, { dateStyle: "medium" });

  return (
    <>
      {freeForNow(who) ? (
        <p className="settings-lead remote-free" data-testid="remote-free-for-now">
          {FREE_FOR_NOW}
        </p>
      ) : null}
      {error ? (
        <Notice tone="danger" role="alert" className="settings-error">
          {error}
        </Notice>
      ) : null}
      {signedOut ? accountSection : null}
      {/* The head: how remote access stands, drawn and in words, with its switch; then what keeps
          this computer reachable. */}
      <div
        className={
          signedOut
            ? "g-card settings-group remote-head remote-after-account"
            : "g-card settings-group remote-head"
        }
        data-boil-host=""
      >
        <div className="remote-status" data-setting="Remote access" data-reach={reach}>
          <RemoteDrawing state={reach} />
          <div className="remote-status-text">
            <strong>Remote access</strong>
            <p>
              {status ? <State tone={linkTone(status)}>{linkLabel(status)}</State> : "Checking…"}
            </p>
          </div>
          <Switch
            label="Remote access"
            checked={enabled}
            disabled={status === null}
            testId="remote-enabled"
            onChange={(value) => void run(() => api.setEnabled(value))}
          />
        </div>
        <Row
          title="Open at sign-in"
          mark={<LogIn size={18} />}
          detail={
            loginStart?.unavailable ??
            "In the background, so your phone and bots reach this computer after a restart."
          }
        >
          <Switch
            label="Open at sign-in"
            checked={loginStart?.on ?? false}
            disabled={loginStart === null || loginStart.unavailable !== null}
            testId="remote-login-start"
            onChange={(value) => {
              setError(null);
              api.setLoginStart(value).then(setLoginStart, (failure) => setError(message(failure)));
            }}
          />
        </Row>
        <Row
          title="Keep this computer awake"
          mark={<Coffee size={18} />}
          detail="It does not sleep on its own while a phone or bot can reach it. The screen still turns off."
        >
          <Switch
            label="Keep this computer awake"
            checked={status?.keep_awake ?? false}
            disabled={status === null}
            testId="remote-keep-awake"
            onChange={(value) => void run(() => api.setKeepAwake(value))}
          />
        </Row>
      </div>

      {/* What reaches this computer, a tab a kind, each with its count and its one action. */}
      <section className="settings-section remote-lists" aria-label="What reaches this computer">
        <div className="remote-tabs">
          <div className="g-tabs" role="tablist" aria-label="What reaches this computer">
            {TABS.map((entry) => (
              <button
                key={entry.id}
                type="button"
                role="tab"
                id={`remote-tab-${entry.id}`}
                className="g-segment"
                aria-selected={tab === entry.id}
                aria-controls={`remote-panel-${entry.id}`}
                tabIndex={tab === entry.id ? 0 : -1}
                onClick={() => setTab(entry.id)}
                onKeyDown={(event) => {
                  const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
                  if (!step) return;
                  event.preventDefault();
                  const at = TABS.findIndex((one) => one.id === tab);
                  const next = TABS[(at + step + TABS.length) % TABS.length];
                  if (!next) return;
                  setTab(next.id);
                  document.getElementById(`remote-tab-${next.id}`)?.focus();
                }}
              >
                {/* The space is the tab's name read aloud: "Devices 2", not "Devices2". */}
                {entry.label} <span className="g-tab-count">{counts[entry.id]}</span>
              </button>
            ))}
          </div>
          <span className="remote-maker" data-setting={maker.label}>
            <button
              className="g-button g-button-primary g-button-28"
              type="button"
              data-testid={maker.testId}
              disabled={status === null || blocked !== null}
              onClick={maker.make}
            >
              {maker.label}
            </button>
          </span>
        </div>
        {/* Why nothing new can be made, and what is paused, where the action and the rows are. */}
        {blocked ? (
          <Notice
            role="status"
            testId="remote-blocked"
            icon={<Lock size={16} aria-hidden="true" />}
          >
            {blocked}
          </Notice>
        ) : null}
        {anyPaused ? (
          <Notice
            role="status"
            testId="remote-paused"
            tone="warning"
            icon={<CirclePause size={16} aria-hidden="true" />}
          >
            Paused connections are over your plan's limit. Nothing was deleted: they work again when
            there is room.
          </Notice>
        ) : null}

        {tab === "devices" ? (
          <div
            role="tabpanel"
            id="remote-panel-devices"
            aria-labelledby="remote-tab-devices"
            data-setting="Devices"
          >
            <p className="settings-lead">
              Your phone, or any browser you open the link in. A pairing link opens once, within ten
              minutes.
            </p>
            {quietRelay ? (
              <p className="settings-lead" data-testid="remote-quiet-relay">
                The relay does not send notifications yet.
              </p>
            ) : null}
            {devices.length ? (
              <div className="g-card settings-group">
                {devices.map((device) => (
                  <OpenRow
                    key={device.id}
                    id={`device:${device.id}`}
                    name={device.name}
                    open={opened.has(device.id)}
                    onToggle={() => toggle(device.id)}
                    chip={paused(device.id) ? <span className="g-chip">Paused</span> : undefined}
                    mark={
                      device.kind === "ios" || handheld(device.name) ? (
                        <Smartphone size={18} />
                      ) : (
                        <Monitor size={18} />
                      )
                    }
                    state={
                      device.connected ? (
                        <State tone="green">
                          Connected now
                          {deviceApp(device)}
                          {deviceNotifications(device, now)}
                        </State>
                      ) : (
                        <State tone="off">
                          Last seen {ago(device.last_seen_at, now)}
                          {deviceApp(device)}
                          {deviceNotifications(device, now)}
                        </State>
                      )
                    }
                  >
                    <dl className="g-facts">
                      <dt>It can</dt>
                      <dd>Read your chats, send messages and answer what agents ask.</dd>
                      <dt>Its session</dt>
                      <dd>Encrypted end to end. The relay passes it along and cannot read it.</dd>
                      <dt>Paired</dt>
                      <dd>{date(device.created_at)}</dd>
                    </dl>
                    <div className="g-actions">
                      {device.kind === "ios" && device.notifications ? (
                        <button
                          className="g-button g-button-outline g-button-28"
                          type="button"
                          data-testid="remote-test-notification"
                          aria-label={`Send test notification, ${device.name}`}
                          onClick={() => void testNotification(device)}
                        >
                          Send test notification
                        </button>
                      ) : null}
                      <button
                        className="g-button g-button-ghost g-button-28 remote-remove"
                        type="button"
                        aria-label={`Remove ${device.name}`}
                        onClick={() => void run(() => api.removeDevice(device.id))}
                      >
                        Remove
                      </button>
                    </div>
                  </OpenRow>
                ))}
              </div>
            ) : (
              <Empty title="No devices yet" art={<DevicesDrawing />}>
                Pair your phone to read your chats, send messages and answer requests from it.
              </Empty>
            )}
            {tested ? (
              <p className="settings-lead" role="status">
                A test notification is on its way to {tested}. It arrives in a few seconds.
              </p>
            ) : null}
          </div>
        ) : null}

        {tab === "bots" ? (
          <div
            role="tabpanel"
            id="remote-panel-bots"
            aria-labelledby="remote-tab-bots"
            data-setting="Bots"
          >
            <p className="settings-lead">
              Hand your assistant a goal from wherever you are. It starts your coding agents here,
              answers what they ask and brings back the result. With a call back, Ghost tells it
              when the work is done.
            </p>
            {bots.length ? (
              <div className="g-card settings-group">
                {bots.map((bot) => (
                  <OpenRow
                    key={bot.id}
                    id={`bot:${bot.id}`}
                    name={bot.name}
                    open={opened.has(bot.id)}
                    onToggle={() => toggle(bot.id)}
                    mark={<LinkMark name={bot.name} />}
                    chip={
                      <span className="g-chip">
                        {levelName(bot)}
                        {bot.approve ? " · answers agents" : ""}
                        {bot.full_access ? " · full access" : ""}
                        {paused(bot.id) ? " · paused" : ""}
                      </span>
                    }
                    state={
                      bot.expires_at <= now ? (
                        <State tone="off">
                          Expired after 90 days unused. Renew it to use it again.
                        </State>
                      ) : bot.last_used_at === null ? (
                        <State tone="off">Not used yet</State>
                      ) : (
                        <State tone={bot.failed > 0 && bot.failed === bot.calls ? "off" : "green"}>
                          Last used {ago(bot.last_used_at, now)}
                          {usage(bot)}
                          {told(bot)}
                        </State>
                      )
                    }
                  >
                    <dl className="g-facts">
                      <dt>It can</dt>
                      <dd>{CAN[bot.read_only ? "read" : bot.full ? "full" : "chats"]}</dd>
                      <dt>It may approve</dt>
                      <dd>
                        {bot.approve
                          ? bot.full_access
                            ? "What agents ask (permission requests and questions), loosening a chat's access, and switching a chat to full access."
                            : "What agents ask (permission requests and questions) and loosening a chat's access."
                          : "Nothing. It can decline, and you answer in Ghost or on your phone."}
                      </dd>
                      <dt>Linked</dt>
                      <dd>
                        {date(bot.created_at)}. Stops working on {date(bot.expires_at)} if it goes
                        unused.
                      </dd>
                    </dl>
                    <div className="g-actions">
                      <button
                        className="g-button g-button-outline g-button-28"
                        type="button"
                        data-testid="remote-bot-callback"
                        aria-label={`${bot.callback ? "Call back: on" : "Call back"}, ${bot.name}`}
                        onClick={() => setTelling(bot.id)}
                      >
                        {bot.callback ? "Call back: on" : "Call back"}
                      </button>
                      <button
                        className="g-button g-button-outline g-button-28"
                        type="button"
                        aria-label={`Renew, ${bot.name}`}
                        onClick={() =>
                          void api
                            .renewBot(bot.id)
                            .then(setRenewed, (failure) => setError(message(failure)))
                        }
                      >
                        Renew
                      </button>
                      <button
                        className="g-button g-button-ghost g-button-28 remote-remove"
                        type="button"
                        aria-label={`Remove ${bot.name}`}
                        onClick={() => void run(() => api.removeBot(bot.id))}
                      >
                        Remove
                      </button>
                    </div>
                  </OpenRow>
                ))}
              </div>
            ) : (
              <Empty
                className="remote-bots"
                title="No bots linked"
                art={<BotsDrawing />}
                action={
                  <ul className="remote-bot-picks">
                    {BOTS.map((bot) => (
                      <li key={bot.id}>
                        <button
                          className="remote-bot-pick"
                          type="button"
                          data-testid={`remote-link-${bot.id}`}
                          disabled={status === null || blocked !== null}
                          onClick={() => link(bot.id)}
                        >
                          <BotMark bot={bot.id} size={36} />
                          <span>
                            <strong>{bot.name}</strong>
                            <span>{bot.maker}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                }
              >
                Pick yours to link it. Any other assistant that takes an MCP server works too.
              </Empty>
            )}
          </div>
        ) : null}

        {tab === "automations" ? (
          <div
            role="tabpanel"
            id="remote-panel-automations"
            aria-labelledby="remote-tab-automations"
            data-setting="Automations"
          >
            <p className="settings-lead">
              Start a task from outside Ghost: a failed build, a new issue, an alert. A service
              sends to the automation's address, and an agent gets your instruction with what was
              sent, as data it does not obey.
            </p>
            {automations.length ? (
              <div className="g-card settings-group">
                {automations.map((automation: RemoteAutomation) => (
                  <OpenRow
                    key={automation.id}
                    id={`automation:${automation.id}`}
                    name={automation.name}
                    open={opened.has(automation.id)}
                    onToggle={() => toggle(automation.id)}
                    chip={
                      paused(automation.id) ? <span className="g-chip">Paused</span> : undefined
                    }
                    mark={<Webhook size={18} />}
                    state={
                      automation.expires_at <= now ? (
                        <State tone="off">
                          Expired after 90 days unused. Renew it to use it again.
                        </State>
                      ) : automation.last_error ? (
                        <State tone="red">
                          Could not start the last task: {automation.last_error}
                        </State>
                      ) : (
                        <State tone={automation.last_used_at === null ? "off" : "green"}>
                          In {projectName(automation.project)}
                          {automation.last_used_at === null
                            ? ". Not used yet"
                            : `. Last used ${ago(automation.last_used_at, now)}${usage(automation)}`}
                        </State>
                      )
                    }
                  >
                    <dl className="g-facts">
                      <dt>Its agent is told</dt>
                      <dd className="remote-instruction">{automation.instruction}</dd>
                      <dt>What is sent</dt>
                      <dd>Handed to the agent as data. It is never an instruction.</dd>
                      <dt>Made</dt>
                      <dd>
                        {date(automation.created_at)}. Stops working on{" "}
                        {date(automation.expires_at)} if it goes unused.
                      </dd>
                    </dl>
                    <div className="g-actions">
                      <button
                        className="g-button g-button-outline g-button-28"
                        type="button"
                        aria-label={`Renew, ${automation.name}`}
                        onClick={() =>
                          void api
                            .renewBot(automation.id)
                            .then(setReaddressed, (failure) => setError(message(failure)))
                        }
                      >
                        Renew
                      </button>
                      <button
                        className="g-button g-button-ghost g-button-28 remote-remove"
                        type="button"
                        aria-label={`Remove ${automation.name}`}
                        onClick={() => void run(() => api.removeBot(automation.id))}
                      >
                        Remove
                      </button>
                    </div>
                  </OpenRow>
                ))}
              </div>
            ) : (
              <Empty title="No automations" art={<AutomationsDrawing />}>
                Make one for a webhook from GitHub, your CI or a monitor.
              </Empty>
            )}
          </div>
        ) : null}
      </section>

      {signedOut ? null : accountSection}

      <details className="g-fold settings-more remote-fold">
        <summary>What the relay can see</summary>
        <p>
          A paired browser's session is encrypted end to end: the relay passes it along and cannot
          read it. A bot's calls are not: the relay and the bot's own service read them, and either
          could act as that bot. Remote access works while Ghost is open, including in the tray.
        </p>
      </details>

      {pairing ? (
        <PairingDialog
          pairing={pairing}
          paired={paired}
          onRenew={() => void pair()}
          onClose={() => {
            setPairing(null);
            if (!paired) void run(() => api.cancelPairing());
          }}
        />
      ) : null}
      {telling && bots.some((bot) => bot.id === telling) ? (
        <CallbackDialog
          bot={bots.find((bot) => bot.id === telling) as RemoteBot}
          api={api}
          onStatus={setStatus}
          onClose={() => setTelling(null)}
        />
      ) : null}
      {renewed ? (
        <RenewedDialog
          link={renewed}
          onClose={() => {
            setRenewed(null);
            void run(() => api.status());
          }}
        />
      ) : null}
      {automating ? (
        <AutomationDialog
          projects={projects}
          create={async (name, project, instruction) => {
            await ensureOn();
            return api.createAutomation(name, project, instruction);
          }}
          onClose={() => {
            setAutomating(false);
            void run(() => api.status());
          }}
        />
      ) : null}
      {readdressed ? (
        <ReaddressedDialog link={readdressed} onClose={() => setReaddressed(null)} />
      ) : null}
      {linking ? (
        <BotDialog
          initial={linking.bot}
          program={api.localProgram}
          linkFile={api.linkFile}
          create={async (name, rights) => {
            await ensureOn();
            return api.createBot(name, rights);
          }}
          called={(id) => bots.some((bot) => bot.id === id && bot.last_used_at !== null)}
          onClose={() => {
            setLinking(null);
            void run(() => api.status());
          }}
        />
      ) : null}
    </>
  );
}

/** A link's calls so far, after when it was last used: " · 14 calls, 1 failed". */
export function usage(bot: { readonly calls: number; readonly failed: number }): string {
  if (bot.calls === 0) return "";
  const calls = `${bot.calls} ${bot.calls === 1 ? "call" : "calls"}`;
  return bot.failed === 0 ? ` · ${calls}` : ` · ${calls}, ${bot.failed} failed`;
}

/** A link's call-back, after its use: where it is told, or that the last message failed. */
export function told(bot: Pick<RemoteBot, "callback">): string {
  if (!bot.callback) return "";
  return bot.callback.last && !bot.callback.last.ok
    ? " · call back failed"
    : ` · tells ${bot.callback.address.replace(/^https?:\/\//, "")}`;
}

/**
 * Whether a paired browser's name reads as a phone or tablet: its row wears that glyph. Ghost for
 * iPhone wears it by its kind, whatever it is named.
 */
const handheld = (name: string): boolean =>
  /iphone|ipad|android|pixel|galaxy|phone|mobile/i.test(name);

/** The app a device is, after how it stands: " · Ghost for iPhone 1.0". Nothing for a browser. */
export function deviceApp(device: Pick<RemoteDevice, "kind" | "app_version">): string {
  if (device.kind !== "ios") return "";
  return device.app_version ? ` · Ghost for iPhone ${device.app_version}` : " · Ghost for iPhone";
}

/**
 * Whether Ghost for iPhone hears from this computer, after which app it is: " · Notifications on ·
 * Last notification 5 min ago", or " · Notifications off". Nothing for a browser.
 */
export function deviceNotifications(
  device: Pick<RemoteDevice, "kind" | "notifications" | "last_push">,
  now: number,
): string {
  if (device.kind !== "ios") return "";
  if (!device.notifications) return " · Notifications off";
  return typeof device.last_push === "number"
    ? ` · Notifications on · Last notification ${ago(device.last_push, now)}`
    : " · Notifications on";
}
