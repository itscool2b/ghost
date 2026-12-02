import { BotMark } from "@ghost/ui/bot-mark";
import { BOTS, type BotId, botNamed } from "@ghost/ui/graphite";
import { Bot, Coffee, LogIn, Monitor, MonitorSmartphone, Smartphone, Webhook } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { encode } from "uqr";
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
  type CallbackKind,
  levelName,
  linkLabel,
  linkTone,
  type RemoteApi,
  type RemoteProject,
  remaining,
  remoteApi,
} from "../../lib/remote";
import { Modal } from "../chat/Modal";
import { Select } from "../Select";
import { RemoteAccount } from "./RemoteAccount";
import { Row, State, Switch } from "./SettingsRow";
import "./remote.css";

const message = (error: unknown): string =>
  error instanceof Error && error.message ? error.message : "Something went wrong.";

/**
 * Settings' Remote access page: the switch, the devices paired with this computer and the bots
 * linked to it (docs/remote-sessions.md). Pairing and linking each show their secret once, in a
 * dialog; the lists never repeat it. Where the site has accounts, the Ghost account leads the
 * page (docs/accounts.md): a relay that counts connections takes new ones only from a computer
 * that is signed in, and says which it paused. The page shows what the site and the relay said
 * and decides none of it.
 */
export function RemotePanel({
  api = remoteApi,
  account = accountApi,
}: {
  readonly api?: RemoteApi;
  readonly account?: AccountApi;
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

  // The Ghost account, with why nothing new can be made and what is paused. Signed out, it leads
  // the page: nothing here works until someone signs in.
  const signedOut = who?.available === true && !who.signed_in;
  const accountSection = who?.available ? (
    <RemoteAccount api={account} status={who} plan={plan} onChange={setWho}>
      {blocked ? (
        <p className="settings-lead" role="status" data-testid="remote-blocked">
          {blocked}
        </p>
      ) : null}
      {anyPaused ? (
        <p className="settings-lead" role="status" data-testid="remote-paused">
          Paused connections are over your plan's limit. Nothing was deleted: they work again when
          there is room.
        </p>
      ) : null}
    </RemoteAccount>
  ) : null;

  return (
    <>
      <p className="settings-lead">
        See and steer this computer's chats from your phone, or let a bot work with them. Ghost
        connects out to its relay; nothing on this computer listens for connections.
      </p>
      {freeForNow(who) ? (
        <p className="settings-lead" data-testid="remote-free-for-now">
          {FREE_FOR_NOW}
        </p>
      ) : null}
      {error ? (
        <p className="settings-error" role="alert">
          {error}
        </p>
      ) : null}
      {signedOut ? accountSection : null}
      <div className={signedOut ? "settings-group remote-after-account" : "settings-group"}>
        <Row
          title="Remote access"
          mark={<MonitorSmartphone size={18} />}
          detail={status ? <State tone={linkTone(status)}>{linkLabel(status)}</State> : "Checking…"}
        >
          <Switch
            label="Remote access"
            checked={enabled}
            disabled={status === null}
            testId="remote-enabled"
            onChange={(value) => void run(() => api.setEnabled(value))}
          />
        </Row>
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

      {signedOut ? null : accountSection}

      <section className="settings-section" aria-labelledby="settings-remote-devices">
        <div className="settings-heading" data-setting="Pair a device">
          <h2 id="settings-remote-devices">Devices</h2>
          <button
            className="g-button g-button-outline g-button-28"
            type="button"
            data-testid="remote-pair"
            disabled={status === null || blocked !== null}
            onClick={() => void pair()}
          >
            Pair a device
          </button>
        </div>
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
          <div className="settings-group">
            {devices.map((device) => (
              <Row
                key={device.id}
                title={device.name}
                setting="Devices"
                badge={paused(device.id) ? <span className="g-chip">Paused</span> : undefined}
                mark={
                  device.kind === "ios" || handheld(device.name) ? (
                    <Smartphone size={18} />
                  ) : (
                    <Monitor size={18} />
                  )
                }
                detail={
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
                <div className="remote-row-actions">
                  {device.kind === "ios" && device.notifications ? (
                    <button
                      className="g-button g-button-ghost g-button-28"
                      type="button"
                      data-testid="remote-test-notification"
                      aria-label={`Send test notification, ${device.name}`}
                      onClick={() => void testNotification(device)}
                    >
                      Send test notification
                    </button>
                  ) : null}
                  <button
                    className="g-button g-button-ghost g-button-28"
                    type="button"
                    aria-label={`Remove ${device.name}`}
                    onClick={() => void run(() => api.removeDevice(device.id))}
                  >
                    Remove
                  </button>
                </div>
              </Row>
            ))}
          </div>
        ) : (
          <p className="settings-empty" data-setting="Devices">
            <strong>No devices yet</strong>
            Pair your phone to read your chats, send messages and answer requests from it.
          </p>
        )}
        {tested ? (
          <p className="settings-lead" role="status">
            A test notification is on its way to {tested}. It arrives in a few seconds.
          </p>
        ) : null}
      </section>

      <section className="settings-section" aria-labelledby="settings-remote-bots">
        <div className="settings-heading" data-setting="Link a bot">
          <h2 id="settings-remote-bots">Bots</h2>
          <button
            className="g-button g-button-outline g-button-28"
            type="button"
            data-testid="remote-link-bot"
            disabled={status === null || blocked !== null}
            onClick={() => link("grok")}
          >
            Link a bot
          </button>
        </div>
        <p className="settings-lead">
          Hand your assistant a goal from wherever you are. It starts your coding agents here,
          answers what they ask and brings back the result. With a call back, Ghost tells it when
          the work is done.
        </p>
        {bots.length ? (
          <div className="settings-group">
            {bots.map((bot) => (
              <Row
                key={bot.id}
                title={bot.name}
                setting="Bots"
                mark={<LinkMark name={bot.name} />}
                badge={
                  <span className="g-chip">
                    {levelName(bot)}
                    {bot.approve ? " · answers agents" : ""}
                    {bot.full_access ? " · full access" : ""}
                    {paused(bot.id) ? " · paused" : ""}
                  </span>
                }
                detail={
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
                <div className="remote-row-actions">
                  <button
                    className="g-button g-button-ghost g-button-28"
                    type="button"
                    data-testid="remote-bot-callback"
                    aria-label={`${bot.callback ? "Call back: on" : "Call back"}, ${bot.name}`}
                    onClick={() => setTelling(bot.id)}
                  >
                    {bot.callback ? "Call back: on" : "Call back"}
                  </button>
                  <button
                    className="g-button g-button-ghost g-button-28"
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
                    className="g-button g-button-ghost g-button-28"
                    type="button"
                    aria-label={`Remove ${bot.name}`}
                    onClick={() => void run(() => api.removeBot(bot.id))}
                  >
                    Remove
                  </button>
                </div>
              </Row>
            ))}
          </div>
        ) : (
          <div className="settings-empty remote-bots" data-setting="Bots">
            <p>
              <strong>No bots linked</strong>
              Pick yours to link it. Any other assistant that takes an MCP server works too.
            </p>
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
          </div>
        )}
      </section>
      <section className="settings-section" aria-labelledby="settings-remote-automations">
        <div className="settings-heading" data-setting="New automation">
          <h2 id="settings-remote-automations">Automations</h2>
          <button
            className="g-button g-button-outline g-button-28"
            type="button"
            data-testid="remote-new-automation"
            disabled={status === null || blocked !== null}
            onClick={() => {
              setError(null);
              setAutomating(true);
            }}
          >
            New automation
          </button>
        </div>
        <p className="settings-lead">
          Start a task from outside Ghost: a failed build, a new issue, an alert. A service sends to
          the automation's address, and an agent gets your instruction with what was sent, as data
          it does not obey.
        </p>
        {automations.length ? (
          <div className="settings-group">
            {automations.map((automation: RemoteAutomation) => (
              <Row
                key={automation.id}
                title={automation.name}
                setting="Automations"
                badge={paused(automation.id) ? <span className="g-chip">Paused</span> : undefined}
                mark={<Webhook size={18} />}
                detail={
                  automation.expires_at <= now ? (
                    <State tone="off">
                      Expired after 90 days unused. Renew it to use it again.
                    </State>
                  ) : automation.last_error ? (
                    <State tone="red">Could not start the last task: {automation.last_error}</State>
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
                <div className="remote-row-actions">
                  <button
                    className="g-button g-button-ghost g-button-28"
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
                    className="g-button g-button-ghost g-button-28"
                    type="button"
                    aria-label={`Remove ${automation.name}`}
                    onClick={() => void run(() => api.removeBot(automation.id))}
                  >
                    Remove
                  </button>
                </div>
              </Row>
            ))}
          </div>
        ) : (
          <p className="settings-empty" data-setting="Automations">
            <strong>No automations</strong>
            Make one for a webhook from GitHub, your CI or a monitor.
          </p>
        )}
      </section>

      <details className="settings-more">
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
        <Modal title={`A new address for ${readdressed.name}`} onClose={() => setReaddressed(null)}>
          <p className="remote-note">
            The old address stopped working. Put this one where the old one was; it is shown once
            and works like a password.
          </p>
          <CopyField value={readdressed.url} label="Automation address" />
          <div className="g-dialog-actions">
            <button
              className="g-button g-button-primary"
              type="button"
              onClick={() => setReaddressed(null)}
            >
              Done
            </button>
          </div>
        </Modal>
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

/**
 * For an assistant that runs on this computer (Hermes, OpenClaw): Ghost's own helper as its MCP
 * server, started with the link's address, so its calls never leave the computer.
 */
function OnThisComputer({
  address,
  program,
}: {
  readonly address: string;
  readonly program: () => Promise<string>;
}) {
  const [path, setPath] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    program().then(
      (value) => {
        if (live) setPath(value);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [program]);
  if (path === null) return null;
  return (
    <details className="settings-more">
      <summary>If your assistant runs on this computer</summary>
      <p>
        It can start Ghost's helper as a local MCP server instead of using the address above: its
        calls then stay on this computer and never pass through the relay. Give it this command,
        with the address in the environment variable GHOST_LINK.
      </p>
      <CopyField value={`"${path}" --ghost-bot-helper`} label="Command" />
      <CopyField value={`GHOST_LINK=${address}`} label="Environment" />
    </details>
  );
}

/**
 * The command that installs Ghost's skill in Hermes, from the page every assistant is pointed at.
 * Hermes reads that page as a skill as it stands (the Hermes watch installs it every day).
 */
export const HERMES_SKILL = "hermes skills install https://onghost.dev/skill.md";

/** The command that registers Ghost's helper with Hermes, as one line for a terminal. */
export function hermesCommand(program: string, file: string): string {
  return `hermes mcp add ghost --command "${program}" --args --ghost-bot-helper --link-file "${file}"`;
}

/**
 * Hermes on this computer, in one step: what the command that registers Ghost's helper with
 * Hermes needs (`hermes mcp add`, which the Hermes watch runs every day, docs/hermes.md). The
 * helper reads the link's address from a file Ghost keeps, so the address never sits in Hermes'
 * own settings, the calls never leave this computer, and a renewed link needs nothing from its
 * owner. `null` while the file is being made, and `"none"` when it cannot be (or when this is
 * not asked for): the link is then given the way a Hermes on another computer takes it.
 */
function useHermesHere(
  link: RemoteBotLink | null,
  program: (() => Promise<string>) | undefined,
  linkFile: ((id: string, url: string) => Promise<string>) | undefined,
): { readonly program: string; readonly file: string } | "none" | null {
  const [here, setHere] = useState<{ program: string; file: string } | "none" | null>(null);
  const id = link?.id;
  const url = link?.url;
  useEffect(() => {
    if (!id || !url || !program || !linkFile) {
      setHere(id && url ? "none" : null);
      return;
    }
    let live = true;
    setHere(null);
    Promise.all([program(), linkFile(id, url)]).then(
      ([path, file]) => {
        if (live) setHere({ program: path, file });
      },
      () => {
        if (live) setHere("none");
      },
    );
    return () => {
      live = false;
    };
  }, [id, url, program, linkFile]);
  return here;
}

/**
 * Makes an automation: a name, the project its tasks start in and what its agent does with what
 * is sent; then its address, shown once, with how a service sends to it.
 */
export function AutomationDialog({
  projects,
  create,
  onClose,
}: {
  readonly projects: readonly RemoteProject[];
  readonly create: (name: string, project: string, instruction: string) => Promise<RemoteBotLink>;
  readonly onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [project, setProject] = useState(projects[0]?.id ?? "");
  const [instruction, setInstruction] = useState("");
  const [link, setLink] = useState<RemoteBotLink | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fields = useId();
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      setLink(await create(name, project, instruction));
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="New automation" onClose={onClose}>
      {link ? (
        <>
          <p className="remote-note">
            This is {link.name}'s address. It is shown once and works like a password: whoever has
            it can start tasks in this project. Removing the automation here stops it.
          </p>
          <CopyField value={link.url} label="Automation address" />
          <ol className="remote-steps">
            <li>
              Give the address to the service as its webhook. In GitHub: the repository's Settings,
              Webhooks, Add webhook, with this as the Payload URL and the events you choose.
            </li>
            <li>Or send to it yourself: curl --data-binary @event.json followed by the address.</li>
            <li>
              Each thing sent starts a task on a branch of its own, at most three at once and twenty
              a day. Its agent asks before changing anything, as any chat's does.
            </li>
          </ol>
          <div className="g-dialog-actions">
            <button className="g-button g-button-primary" type="button" onClick={onClose}>
              Done
            </button>
          </div>
        </>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <label className="settings-field" htmlFor={`${fields}-name`}>
            <span>Name</span>
            <input
              id={`${fields}-name`}
              className="g-input"
              value={name}
              maxLength={48}
              placeholder="CI failures"
              onChange={(event) => setName(event.currentTarget.value)}
            />
          </label>
          <label className="settings-field" htmlFor={`${fields}-project`}>
            <span>Project</span>
            <Select
              id={`${fields}-project`}
              className="g-select"
              value={project}
              onChange={(event) => setProject(event.currentTarget.value)}
            >
              {projects.map((choice) => (
                <option key={choice.id} value={choice.id}>
                  {choice.name}
                </option>
              ))}
            </Select>
          </label>
          <label className="settings-field" htmlFor={`${fields}-instruction`}>
            <span>What its agent does with what is sent</span>
            <textarea
              id={`${fields}-instruction`}
              className="g-textarea"
              rows={4}
              maxLength={4000}
              value={instruction}
              placeholder="Fix what the failed check reports, run the tests and commit on the branch."
              onChange={(event) => setInstruction(event.currentTarget.value)}
            />
          </label>
          {error ? (
            <p className="settings-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="g-dialog-actions">
            <button className="g-button" type="button" onClick={onClose}>
              Cancel
            </button>
            <button
              className="g-button g-button-primary"
              type="submit"
              disabled={busy || !project || !instruction.trim()}
            >
              Create automation
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

/**
 * A link's new address after renewing it, shown once with its assistant's steps: the old one
 * already stopped working.
 */
function RenewedDialog({
  link,
  onClose,
}: {
  readonly link: RemoteBotLink;
  readonly onClose: () => void;
}) {
  const bot = botNamed(link.name) ?? "other";
  const setup = SETUP[bot];
  return (
    <Modal title={`A new address for ${link.name}`} onClose={onClose}>
      <p className="remote-note">
        The old address stopped working. Put this one where the old one was; it is shown once and
        works like a password.
      </p>
      {bot === "hermes" ? (
        <p className="remote-note">
          A Hermes on this computer that you set up with Ghost's command already has the new
          address: there is nothing to change.
        </p>
      ) : null}
      <CopyField value={setup.paste(link.url)} label={setup.label} />
      <ol className="remote-steps">
        {setup.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <div className="g-dialog-actions">
        <button className="g-button g-button-primary" type="button" onClick={onClose}>
          Done
        </button>
      </div>
    </Modal>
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

/** A QR code as one SVG path: dark modules on white, whatever the app's appearance. */
export function QrCode({ text, label }: { readonly text: string; readonly label: string }) {
  const { size, path } = useMemo(() => {
    // Four modules of quiet space on every side, as scanners expect.
    const code = encode(text, { ecc: "M", border: 4 });
    let d = "";
    code.data.forEach((row, y) => {
      row.forEach((dark, x) => {
        if (dark) d += `M${x} ${y}h1v1h-1z`;
      });
    });
    return { size: code.size, path: d };
  }, [text]);
  return (
    <svg
      className="remote-qr"
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
    >
      <rect width={size} height={size} fill="white" />
      <path d={path} fill="black" />
    </svg>
  );
}

/** A named assistant, or any other that takes an MCP server. */
export type BotChoice = BotId | "other";

/** A bot link's mark: its assistant's, when its name names one of the four. */
function LinkMark({ name }: { readonly name: string }) {
  const bot = botNamed(name);
  return bot ? <BotMark bot={bot} size={36} /> : <Bot size={18} />;
}

/**
 * How each assistant takes the address, in its own words. `paste` is what goes on the
 * clipboard: the address alone, or the lines or command that carry it. Hermes' and OpenClaw's
 * set a tool's timeout to five minutes whatever their defaults are: a bot that may wait longer
 * for a turn asks less often, and each time it asks costs it.
 */
const SETUP: Readonly<
  Record<
    BotChoice,
    {
      readonly label: string;
      readonly paste: (url: string) => string;
      readonly steps: readonly string[];
    }
  >
> = {
  grok: {
    label: "Bot address",
    paste: (url) => url,
    steps: [
      "In the Grok Bot app, open Connect apps in the sidebar and choose Add a custom connector.",
      "Name it Ghost, choose Remote HTTPS, paste this address as the Server URL, then choose Add plugin.",
      "Ask your bot to list your Ghost chats.",
    ],
  },
  muse: {
    label: "Bot address",
    paste: (url) => url,
    steps: [
      "In Muse, ask it to add a custom connector.",
      "Paste this address when it asks for the server's URL.",
      "Ask it to list your Ghost chats.",
    ],
  },
  hermes: {
    label: "Lines for Hermes' config",
    paste: (url) => `mcp_servers:\n  ghost:\n    url: "${url}"\n    timeout: 300`,
    steps: [
      "Add these lines to ~/.hermes/config.yaml (under mcp_servers, if you have one already).",
      "Run /reload-mcp in Hermes.",
      "Ask it to list your Ghost chats.",
    ],
  },
  openclaw: {
    label: "Command for OpenClaw",
    paste: (url) => `openclaw mcp add ghost --url ${url} --transport streamable-http --timeout 300`,
    steps: [
      "Run this command on the computer OpenClaw runs on.",
      "Ask it to list your Ghost chats.",
    ],
  },
  other: {
    label: "Bot address",
    paste: (url) => url,
    steps: [
      "Add this address wherever your assistant takes a remote MCP server (streamable HTTP).",
      "Ask it to list your Ghost chats.",
    ],
  },
};

/** About how many characters of the dialog's monospace type fit on one of its lines. */
const COMMAND_LINE = 50;

function CopyField({
  value,
  label,
  whole = false,
}: {
  readonly value: string;
  readonly label: string;
  /**
   * A command to run: shown whole and wrapped, so all of it can be read before it is run. What
   * is copied is still the one line.
   */
  readonly whole?: boolean;
}) {
  const [state, setState] = useState<"ready" | "copied" | "failed">("ready");
  const reset = useRef<ReturnType<typeof setTimeout> | null>(null);
  const field = useId();
  useEffect(
    () => () => {
      if (reset.current !== null) clearTimeout(reset.current);
    },
    [],
  );
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      setState("failed");
    }
    if (reset.current !== null) clearTimeout(reset.current);
    reset.current = setTimeout(() => setState("ready"), 1600);
  };
  // Lines to paste (a config entry) are shown whole, with Copy under them.
  const lines = value.includes("\n");
  const wrapped = whole && !lines && value.length > COMMAND_LINE;
  return (
    <div
      className="remote-copy"
      data-lines={lines || wrapped ? "" : undefined}
      data-wrapped={wrapped ? "" : undefined}
    >
      <label className="sr-only" htmlFor={field}>
        {label}
      </label>
      {lines || wrapped ? (
        <textarea
          id={field}
          className="g-input remote-secret"
          readOnly
          rows={wrapped ? Math.ceil(value.length / COMMAND_LINE) : value.split("\n").length}
          wrap={wrapped ? "soft" : "off"}
          value={value}
          spellCheck={false}
          onFocus={(event) => event.currentTarget.select()}
        />
      ) : (
        <input
          id={field}
          className="g-input remote-secret"
          readOnly
          value={value}
          spellCheck={false}
          onFocus={(event) => event.currentTarget.select()}
        />
      )}
      <button className="g-button g-button-outline" type="button" onClick={() => void copy()}>
        <span aria-live="polite">
          {state === "copied" ? "Copied" : state === "failed" ? "Could not copy" : "Copy"}
        </span>
      </button>
    </div>
  );
}

function PairingDialog({
  pairing,
  paired,
  onRenew,
  onClose,
}: {
  readonly pairing: RemotePairing;
  readonly paired: RemoteDevice | null;
  readonly onRenew: () => void;
  readonly onClose: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const expired = pairing.expires_at <= now;
  return (
    <Modal title="Pair a device" onClose={onClose}>
      {paired ? (
        <>
          <p className="remote-result" role="status">
            Paired with {paired.name}. It can open your chats from now on, without another link.
          </p>
          <div className="g-dialog-actions">
            {/* The next device needs a link of its own: a link opens once. */}
            <button className="g-button" type="button" onClick={onRenew}>
              Pair another device
            </button>
            <button className="g-button g-button-primary" type="button" onClick={onClose}>
              Done
            </button>
          </div>
        </>
      ) : expired ? (
        <>
          <p className="remote-result" role="status">
            This link expired before a device opened it.
          </p>
          <div className="g-dialog-actions">
            <button className="g-button" type="button" onClick={onClose}>
              Close
            </button>
            <button className="g-button g-button-primary" type="button" onClick={onRenew}>
              New link
            </button>
          </div>
        </>
      ) : (
        <>
          <QrCode text={pairing.url} label="Pairing code" />
          <p className="remote-note">
            Scan it with your phone's camera, or open the link in the browser of the device you want
            to pair.
          </p>
          <CopyField value={pairing.url} label="Pairing link" />
          <p className="remote-note" data-testid="remote-pairing-time">
            Opens once, for another {remaining(pairing.expires_at, now)}. Whoever opens it first can
            read and steer this computer's chats, so keep it to yourself.
          </p>
        </>
      )}
    </Modal>
  );
}

/**
 * How each assistant is woken from outside, in its own words (their documentation, read
 * 23 November 2026): where its address and key come from. `message` is the field of what Ghost
 * sends that holds the text.
 */
const CALLBACK: Readonly<
  Record<
    CallbackKind,
    {
      readonly name: string;
      readonly address: string;
      readonly key: string;
      readonly steps: readonly string[];
      /**
       * For an assistant whose route takes a secret of the caller's choosing: the steps and the
       * command for a first setup, with a key Ghost makes and fills in, so its owner copies no
       * secret out of the assistant's files.
       */
      readonly fresh?: {
        readonly steps: readonly string[];
        readonly command: (secret: string) => string;
      };
    }
  >
> = {
  grok: {
    name: "Grok Bot",
    address: "The routine's POST to address",
    key: "The routine's key",
    steps: [
      "Ask your Bot to make a routine with a webhook trigger and this instruction: “This is a message from Ghost about one of my coding chats. Read it, act on it with your Ghost tools, and tell me only what I need to know.”",
      "Open the routine on desktop: click the Bot's name above the chat, then Details. Its Webhook section shows POST to and key.",
      "Paste both here. Each message starts a run of that routine, which spends your Bot's usage.",
    ],
  },
  hermes: {
    name: "Hermes",
    address: "The route's address, such as http://127.0.0.1:8644/webhooks/ghost",
    key: "The route's secret",
    steps: [
      "Turn the webhook platform on (WEBHOOK_ENABLED=true in ~/.hermes/.env, or hermes gateway setup).",
      'Run: hermes webhook subscribe ghost --deliver telegram --deliver-chat-id <your chat> --deliver-only --mirror-to-session --prompt "{message}"',
      "It prints the address; the secret is under ghost in ~/.hermes/webhook_subscriptions.json. Paste both here. Hermes sends you the message without spending a model turn.",
    ],
    fresh: {
      steps: [
        "Turn the webhook platform on (WEBHOOK_ENABLED=true in ~/.hermes/.env, or hermes gateway setup).",
        "Run the command below, with your own chat in place of <your chat>. The secret in it is new and already filled in as the key here.",
        "It prints the address. Paste it here. Hermes sends you the message without spending a model turn.",
      ],
      command: (secret) =>
        `hermes webhook subscribe ghost --deliver telegram --deliver-chat-id <your chat> --deliver-only --mirror-to-session --prompt "{message}" --secret ${secret}`,
    },
  },
  openclaw: {
    name: "OpenClaw",
    address: "Your Gateway's address ending /hooks/agent",
    key: "hooks.token",
    steps: [
      "In OpenClaw's config, set hooks.enabled to true and hooks.token to a long random value of its own.",
      "The address is your Gateway's, ending /hooks/agent: http://127.0.0.1:18789/hooks/agent on this computer.",
      "To have its answer sent to you, name the channel and who to send to. Without them the answer stays in OpenClaw.",
    ],
  },
  webhook: {
    name: "Another",
    address: "An https address that takes Standard Webhooks",
    key: "Its signing secret",
    steps: [
      "Ghost posts a small JSON message with the text in message, and signs it with the key: webhook-id, webhook-timestamp and webhook-signature.",
    ],
  },
};

const KINDS: readonly CallbackKind[] = ["grok", "hermes", "openclaw", "webhook"];

/** A new secret for a call-back route: 24 random bytes as hex, from the system's generator. */
export function newSecret(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(24)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

/** The assistant a link's name names, as a call-back kind; Muse and others have no way in yet. */
const kindOf = (name: string): CallbackKind => {
  const bot = botNamed(name);
  return bot === "grok" || bot === "hermes" || bot === "openclaw" ? bot : "webhook";
};

/**
 * Where a bot link is told that a chat it acted on finished, failed or asks for an answer, so
 * its assistant can hand Ghost a task and stop, instead of holding a call open or asking again.
 * The key is typed here and kept in this computer's secure storage; it is never shown again.
 */
export function CallbackDialog({
  bot,
  api,
  onStatus,
  onClose,
}: {
  readonly bot: RemoteBot;
  readonly api: Pick<RemoteApi, "setBotCallback" | "clearBotCallback" | "testBotCallback">;
  readonly onStatus: (status: RemoteStatus) => void;
  readonly onClose: () => void;
}) {
  const set = bot.callback;
  const [kind, setKind] = useState<CallbackKind>(
    () => (KINDS.find((known) => known === set?.kind) ?? kindOf(bot.name)) as CallbackKind,
  );
  const [url, setUrl] = useState("");
  // A first setup with an assistant that takes the caller's secret gets one made here, shown in
  // the command and kept as the key. Changing a kept call-back makes none: its key stays unless
  // one is typed.
  const [secret] = useState(newSecret);
  const [key, setKey] = useState(() => (!set && CALLBACK[kind].fresh ? secret : ""));
  const choose = (choice: CallbackKind) => {
    setKind(choice);
    if (set) return;
    if (CALLBACK[choice].fresh) setKey(secret);
    else if (key === secret) setKey("");
  };
  const [channel, setChannel] = useState(set?.channel ?? "");
  const [to, setTo] = useState(set?.to ?? "");
  const [busy, setBusy] = useState<"save" | "test" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  // An address that is kept is not shown again (its path can be a secret) and not asked for
  // again: the dialog is then its state and what can be done with it.
  const [editing, setEditing] = useState(!set);
  const fields = useId();
  const words = CALLBACK[kind];
  const fresh = set ? undefined : words.fresh;
  const act = async (what: "save" | "test" | "remove", action: () => Promise<RemoteStatus>) => {
    setBusy(what);
    setError(null);
    try {
      onStatus(await action());
      if (what === "save") {
        setSaved(true);
        setEditing(false);
        setKey("");
        setUrl("");
      }
      if (what === "remove") onClose();
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(null);
    }
  };
  const failure = error ? (
    <p className="settings-error" role="alert">
      {error}
    </p>
  ) : null;
  return (
    <Modal title={`Tell ${bot.name} when a chat is done`} size="md" onClose={onClose}>
      <p className="remote-note">
        When a chat this bot started or answered finishes, fails or asks for an answer, Ghost sends
        its assistant one short message, so the bot can hand Ghost a task and stop instead of
        waiting on it. Ghost sends only to the address you give here, and only about chats this bot
        acted on.
      </p>
      {set && !editing ? (
        <>
          <p className="remote-result" role="status" data-testid="remote-callback-state">
            {set.last
              ? set.last.ok
                ? `${CALLBACK[kind].name} is told at ${set.address}. The last message was delivered ${ago(set.last.at, Date.now())}.`
                : `${CALLBACK[kind].name} is told at ${set.address}. The last message was not delivered: ${set.last.detail}`
              : `${CALLBACK[kind].name} is told at ${set.address}.${saved ? " Send a test to check it." : ""}`}
          </p>
          {failure}
          <div className="g-dialog-actions">
            <button
              className="g-button g-button-ghost"
              type="button"
              disabled={busy !== null}
              onClick={() => void act("remove", () => api.clearBotCallback(bot.id))}
            >
              Stop telling it
            </button>
            <button
              className="g-button"
              type="button"
              disabled={busy !== null}
              onClick={() => setEditing(true)}
            >
              Change
            </button>
            <button
              className="g-button"
              type="button"
              data-testid="remote-callback-test"
              disabled={busy !== null}
              onClick={() => void act("test", () => api.testBotCallback(bot.id))}
            >
              {busy === "test" ? "Sending…" : "Send a test"}
            </button>
            <button className="g-button g-button-primary" type="button" onClick={onClose}>
              Done
            </button>
          </div>
        </>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void act("save", () =>
              api.setBotCallback(bot.id, {
                kind,
                url: url.trim(),
                key: key.trim() === "" ? null : key.trim(),
                channel: kind === "openclaw" && channel.trim() ? channel.trim() : null,
                to: kind === "openclaw" && to.trim() ? to.trim() : null,
              }),
            );
          }}
        >
          <fieldset className="remote-kinds">
            <legend>Its assistant</legend>
            {KINDS.map((choice) => (
              <label key={choice} className="remote-kind">
                <input
                  type="radio"
                  name="remote-callback-kind"
                  checked={kind === choice}
                  onChange={() => choose(choice)}
                />
                {choice === "webhook" ? (
                  <span className="remote-kind-glyph" aria-hidden="true">
                    <Bot size={18} />
                  </span>
                ) : (
                  <BotMark bot={choice} size={28} />
                )}
                <span>{CALLBACK[choice].name}</span>
              </label>
            ))}
          </fieldset>
          <ol className="remote-steps">
            {(fresh?.steps ?? words.steps).map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          {fresh ? (
            <CopyField value={fresh.command(secret)} label={`Command for ${words.name}`} whole />
          ) : null}
          <label className="settings-field" htmlFor={`${fields}-url`}>
            <span>Address</span>
            <input
              id={`${fields}-url`}
              className="g-input"
              value={url}
              maxLength={2048}
              placeholder={words.address}
              autoComplete="off"
              spellCheck={false}
              required
              onChange={(event) => setUrl(event.currentTarget.value)}
            />
          </label>
          <label className="settings-field" htmlFor={`${fields}-key`}>
            <span>Key</span>
            <input
              id={`${fields}-key`}
              className="g-input"
              type="password"
              value={key}
              maxLength={1024}
              placeholder={set ? "Kept on this computer. Type one to replace it." : words.key}
              autoComplete="off"
              required={!set}
              onChange={(event) => setKey(event.currentTarget.value)}
            />
          </label>
          {kind === "openclaw" ? (
            <>
              <label className="settings-field" htmlFor={`${fields}-channel`}>
                <span>Channel</span>
                <input
                  id={`${fields}-channel`}
                  className="g-input"
                  value={channel}
                  maxLength={200}
                  placeholder="telegram"
                  onChange={(event) => setChannel(event.currentTarget.value)}
                />
              </label>
              <label className="settings-field" htmlFor={`${fields}-to`}>
                <span>Send to</span>
                <input
                  id={`${fields}-to`}
                  className="g-input"
                  value={to}
                  maxLength={200}
                  placeholder="Your chat's id on that channel"
                  onChange={(event) => setTo(event.currentTarget.value)}
                />
              </label>
            </>
          ) : null}
          <p className="remote-note remote-fine">
            The key stays in this computer's secure storage and is not shown again. What Ghost sends
            names the chat and quotes a line of the agent's last words, so the address learns that
            much about your work.
          </p>
          {failure}
          <div className="g-dialog-actions">
            <button
              className="g-button"
              type="button"
              onClick={() => (set ? setEditing(false) : onClose())}
            >
              Cancel
            </button>
            <button
              className="g-button g-button-primary"
              type="submit"
              data-testid="remote-callback-save"
              disabled={busy !== null || url.trim() === ""}
            >
              {busy === "save" ? "Saving…" : "Save"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

/**
 * The dialog that makes a bot link: which assistant, what it may do and its name, then the
 * address, shown once, the way that assistant takes it. Setup opens it too.
 */
export function BotDialog({
  initial,
  create,
  called,
  program,
  linkFile,
  onClose,
}: {
  readonly initial: BotChoice;
  /** This program's path, for an assistant on this computer that starts Ghost's helper. */
  readonly program?: () => Promise<string>;
  /** Keeps a link's address in a file of its own and says where, for Hermes on this computer. */
  readonly linkFile?: (id: string, url: string) => Promise<string>;
  readonly create: (name: string, rights: BotRights) => Promise<RemoteBotLink>;
  /** Whether the link with this id has made a call yet: the dialog then says it is connected. */
  readonly called?: (id: string) => boolean;
  readonly onClose: () => void;
}) {
  const [bot, setBot] = useState<BotChoice>(initial);
  const named = (choice: BotChoice) =>
    BOTS.find((kind) => kind.id === choice)?.name ?? "My assistant";
  const [name, setName] = useState(() => named(initial));
  // What the link may do is chosen here and is the link's for good: a wider one is a new link.
  const [level, setLevel] = useState<BotRights["level"]>("chats");
  const [approve, setApprove] = useState(false);
  const [fullAccess, setFullAccess] = useState(false);
  const [link, setLink] = useState<RemoteBotLink | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useId();
  const choose = (choice: BotChoice) => {
    // The name follows the assistant until its owner writes one of their own.
    if (name === named(bot)) setName(named(choice));
    setBot(choice);
  };
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      setLink(await create(name, { level, approve, fullAccess }));
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  };
  const setup = SETUP[bot];
  // How the assistant takes the address over the relay: all of it for most, and for Hermes what a
  // Hermes on another computer takes.
  const remote = link ? (
    <>
      <CopyField value={setup.paste(link.url)} label={setup.label} />
      <ol className="remote-steps">
        {setup.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </>
  ) : null;
  const here = useHermesHere(
    link,
    bot === "hermes" ? program : undefined,
    bot === "hermes" ? linkFile : undefined,
  );
  const hermesHere = bot === "hermes" && here !== null && here !== "none" ? here : null;
  return (
    <Modal title="Link a bot" onClose={onClose}>
      {link ? (
        <>
          <p className="remote-note">
            This is {link.name}'s address. It is shown once and works like a password: anyone who
            has it can read your chats and direct your agents. Removing the link here stops it.
          </p>
          {hermesHere ? (
            <>
              <CopyField
                value={hermesCommand(hermesHere.program, hermesHere.file)}
                label="Command for Hermes"
                whole
              />
              <ol className="remote-steps">
                <li>Run this command in a terminal on this computer.</li>
                <li>
                  Hermes lists Ghost's tools and asks which to turn on. Press Enter for all of them.
                </li>
                <li>Ask it to list your Ghost chats.</li>
              </ol>
              <p className="remote-note">
                Its calls stay on this computer and never pass through the relay. The address is
                kept in a file only you can read, not in Hermes' settings: removing this link
                removes the file, and renewing the link changes nothing for Hermes.
              </p>
            </>
          ) : bot === "hermes" && here === null ? (
            <p className="remote-note" role="status">
              Getting Hermes' command ready…
            </p>
          ) : (
            remote
          )}
          <p className="remote-note">
            {bot === "hermes"
              ? "Then teach it Ghost: run this. Hermes asks for a category (press Enter for none) and whether to install (answer y), then keeps Ghost's skill with its others."
              : "Then teach it Ghost: ask it to read this and keep it as a skill."}{" "}
            Try "Have Ghost fix the failing login test", "What needs me in Ghost?" or "Queue the
            README cleanup for tonight".
          </p>
          <CopyField
            value={bot === "hermes" ? HERMES_SKILL : "https://onghost.dev/skill.md"}
            label="Ghost's skill"
            whole={bot === "hermes"}
          />
          {hermesHere ? (
            <details className="settings-more">
              <summary>If Hermes runs on another computer</summary>
              {remote}
            </details>
          ) : program && bot !== "hermes" ? (
            <OnThisComputer address={link.url} program={program} />
          ) : null}
          {called ? (
            <p className="remote-note" role="status" data-testid="remote-bot-called">
              {called(link.id)
                ? `Connected: ${link.name} just called this computer.`
                : `Waiting for ${link.name}'s first call. This line changes when it arrives.`}
            </p>
          ) : null}
          <div className="g-dialog-actions">
            <button className="g-button g-button-primary" type="button" onClick={onClose}>
              Done
            </button>
          </div>
        </>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <fieldset className="remote-kinds">
            <legend>Your assistant</legend>
            {[...BOTS.map((kind) => kind.id), "other" as const].map((choice) => (
              <label key={choice} className="remote-kind">
                <input
                  type="radio"
                  name="remote-bot-kind"
                  checked={bot === choice}
                  onChange={() => choose(choice)}
                />
                {choice === "other" ? (
                  <span className="remote-kind-glyph" aria-hidden="true">
                    <Bot size={18} />
                  </span>
                ) : (
                  <BotMark bot={choice} size={28} />
                )}
                <span>{choice === "other" ? "Another" : named(choice)}</span>
              </label>
            ))}
          </fieldset>
          <fieldset className="remote-levels">
            <legend>What it can do</legend>
            {(
              [
                [
                  "read",
                  "Read only",
                  "List and read your chats and projects, and wait for a chat to finish. It sends nothing and changes nothing.",
                ],
                [
                  "chats",
                  "Chats",
                  "Also send messages, start chats and tasks, stop turns, and answer what an agent asks you.",
                ],
                [
                  "full",
                  "Full control",
                  "Also what you do in this window: make a project from a folder on this computer, choose a chat's model, thinking and access, start a stopped agent, hand a chat to another agent, rename and archive chats, read a turn's file changes, see a chat's browser or emulator as a picture, and read and write project memory. It has no tool for Settings, sign-in, installing software or deleting data.",
                ],
              ] as const
            ).map(([value, title, words]) => (
              <label key={value} className="remote-level">
                <input
                  type="radio"
                  name="remote-bot-level"
                  checked={level === value}
                  onChange={() => setLevel(value)}
                />
                <span>
                  <strong>{title}</strong>
                  <span>{words}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <fieldset className="remote-levels">
            <legend>What it may approve</legend>
            <label className="remote-level">
              <input
                type="checkbox"
                checked={level !== "read" && approve}
                disabled={level === "read"}
                onChange={(event) => setApprove(event.currentTarget.checked)}
              />
              <span>
                <strong>Answer what agents ask</strong>
                <span>
                  Permission requests (run a command, edit a file) and questions, and loosening a
                  chat's access. Off, the bot can decline but not answer, and you answer in Ghost or
                  on your phone. The bot reads what agents write, so with this on, what it reads
                  could talk it into saying yes.
                </span>
              </span>
            </label>
            <label className="remote-level">
              <input
                type="checkbox"
                checked={level === "full" && fullAccess}
                disabled={level !== "full"}
                onChange={(event) => setFullAccess(event.currentTarget.checked)}
              />
              <span>
                <strong>Full access in a chat</strong>
                <span>
                  Let it switch a chat to full access, where the agent runs without asking. Full
                  control only.
                </span>
              </span>
            </label>
          </fieldset>
          <label className="settings-field" htmlFor={field}>
            <span>Name</span>
            <input
              id={field}
              className="g-input"
              value={name}
              maxLength={48}
              onChange={(event) => setName(event.currentTarget.value)}
            />
          </label>
          <p className="remote-note remote-fine">
            A bot that can send directs your agents, and agents can edit files and run commands. So
            it is as much trust as handing someone this computer: the choices above limit the bot's
            own tools, not what an agent it directs can do. A link unused for 90 days stops working
            until you renew it.
          </p>
          {error ? (
            <p className="settings-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="g-dialog-actions">
            <button className="g-button" type="button" onClick={onClose}>
              Cancel
            </button>
            <button className="g-button g-button-primary" type="submit" disabled={busy}>
              Create link
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
