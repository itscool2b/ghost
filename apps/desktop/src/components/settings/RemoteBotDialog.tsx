import { BotMark } from "@ghost/ui/bot-mark";
import { BOTS, type BotId, botNamed } from "@ghost/ui/graphite";
import { Bot, KeyRound, ShieldAlert } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { RemoteBotLink } from "../../bindings";
import type { BotRights } from "../../lib/remote";
import { Modal } from "../chat/Modal";
import { CopyField, Kinds, message, StepDots } from "./RemoteParts";
import { Notice, State } from "./SettingsRow";

/** A named assistant, or any other that takes an MCP server. */
export type BotChoice = BotId | "other";

/** A bot link's mark: its assistant's, when its name names one of the four. */
export function LinkMark({ name }: { readonly name: string }) {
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

/** How an assistant takes a link's address: the field to copy, then where it goes, in order. */
function Handing({ bot, url }: { readonly bot: BotChoice; readonly url: string }) {
  const setup = SETUP[bot];
  return (
    <div className="remote-group">
      <CopyField value={setup.paste(url)} label={setup.label} />
      <ol className="g-numbered remote-steps">
        {setup.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </div>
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
    <details className="g-fold remote-more">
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
 * A link's new address after renewing it, shown once with its assistant's steps: the old one
 * already stopped working.
 */
export function RenewedDialog({
  link,
  onClose,
}: {
  readonly link: RemoteBotLink;
  readonly onClose: () => void;
}) {
  const bot = botNamed(link.name) ?? "other";
  return (
    <Modal title={`A new address for ${link.name}`} size="md" onClose={onClose}>
      <div className="remote-step">
        <Notice tone="warning" icon={<KeyRound size={16} aria-hidden="true" />}>
          The old address stopped working. Put this one where the old one was; it is shown once and
          works like a password.
        </Notice>
        {bot === "hermes" ? (
          <p className="remote-note">
            A Hermes on this computer that you set up with Ghost's command already has the new
            address: there is nothing to change.
          </p>
        ) : null}
        <Handing bot={bot} url={link.url} />
      </div>
      <div className="g-dialog-actions">
        <button className="g-button g-button-primary" type="button" onClick={onClose}>
          Done
        </button>
      </div>
    </Modal>
  );
}

/** What a link's level lets its bot do, each level adding to the one before. */
const LEVELS: readonly (readonly [BotRights["level"], string, string])[] = [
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
];

/**
 * What a link asks for, from what its dialog shows: approving is no read-only link's, and full
 * access is full control's alone, whatever was ticked before the level changed. The service holds
 * the same line when it makes the link (`bot::Rights::coherent`); this keeps the boxes on screen
 * true to what is asked, so nobody reads a tick that the link will not have.
 */
export function asked(level: BotRights["level"], approve: boolean, fullAccess: boolean): BotRights {
  return {
    level,
    approve: level !== "read" && approve,
    fullAccess: level === "full" && fullAccess,
  };
}

/** What each step of the dialog settles, in order. */
const STEPS = ["Your assistant", "What it can do", "What it may approve", "Its address"] as const;

const ASSISTANTS: readonly BotChoice[] = [...BOTS.map((kind) => kind.id), "other"];

const named = (choice: BotChoice): string =>
  BOTS.find((kind) => kind.id === choice)?.name ?? "My assistant";

/**
 * The dialog that makes a bot link, a step a decision: which assistant and what the link is
 * called; what it can do; what it may approve, with what that trust amounts to, where the link is
 * made; then its address, shown once, the way that assistant takes it. Nothing is made, and
 * nothing turns on, before Create link. There is no way back from the address: it is not shown
 * again. Setup opens the dialog too.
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
  const [name, setName] = useState(() => named(initial));
  // What the link may do is chosen here and is the link's for good: a wider one is a new link.
  const [level, setLevel] = useState<BotRights["level"]>("chats");
  const [approve, setApprove] = useState(false);
  const [fullAccess, setFullAccess] = useState(false);
  const [step, setStep] = useState(0);
  const [link, setLink] = useState<RemoteBotLink | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useId();
  const choose = (choice: BotChoice) => {
    // The name follows the assistant until its owner writes one of their own.
    if (name === named(bot)) setName(named(choice));
    setBot(choice);
  };
  // What the boxes show is what is asked for.
  const rights = asked(level, approve, fullAccess);
  const approving = rights.approve;
  const accessing = rights.fullAccess;
  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      setLink(await create(name, rights));
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  };
  const here = useHermesHere(
    link,
    bot === "hermes" ? program : undefined,
    bot === "hermes" ? linkFile : undefined,
  );
  const hermesHere = bot === "hermes" && here !== null && here !== "none" ? here : null;

  // A new step takes the keyboard to what it asks: the choice that stands, so Enter goes on. The
  // address takes it to the step itself and never to Done, so a key pressed once too often cannot
  // close what is shown once.
  const at = link ? STEPS.length - 1 : step;
  const body = useRef<HTMLDivElement>(null);
  const shown = useRef(at);
  useEffect(() => {
    if (shown.current === at) return;
    shown.current = at;
    const node = body.current;
    if (!node) return;
    const control =
      at === STEPS.length - 1
        ? null
        : (node.querySelector<HTMLElement>('input[type="radio"]:checked') ??
          node.querySelector<HTMLElement>("input:not(:disabled)"));
    (control ?? node).focus();
  }, [at]);

  return (
    <Modal title="Link a bot" size="md" className="g-dialog-stepped" onClose={onClose}>
      {link ? (
        <>
          <div className="remote-step" ref={body} tabIndex={-1}>
            <Notice tone="warning" icon={<KeyRound size={16} aria-hidden="true" />}>
              This is {link.name}'s address. It is shown once and works like a password: anyone who
              has it can read your chats and direct your agents. Removing the link here stops it.
            </Notice>
            {hermesHere ? (
              <div className="remote-group">
                <CopyField
                  value={hermesCommand(hermesHere.program, hermesHere.file)}
                  label="Command for Hermes"
                  whole
                />
                <ol className="g-numbered remote-steps">
                  <li>Run this command in a terminal on this computer.</li>
                  <li>
                    Hermes lists Ghost's tools and asks which to turn on. Press Enter for all of
                    them.
                  </li>
                  <li>Ask it to list your Ghost chats.</li>
                </ol>
                <p className="remote-note">
                  Its calls stay on this computer and never pass through the relay. The address is
                  kept in a file only you can read, not in Hermes' settings: removing this link
                  removes the file, and renewing the link changes nothing for Hermes.
                </p>
              </div>
            ) : bot === "hermes" && here === null ? (
              <p className="remote-note" role="status">
                Getting Hermes' command ready…
              </p>
            ) : (
              <Handing bot={bot} url={link.url} />
            )}
            <div className="remote-group">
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
            </div>
            {hermesHere ? (
              <details className="g-fold remote-more">
                <summary>If Hermes runs on another computer</summary>
                <Handing bot={bot} url={link.url} />
              </details>
            ) : program && bot !== "hermes" ? (
              <OnThisComputer address={link.url} program={program} />
            ) : null}
            {called ? (
              <p className="remote-called" role="status" data-testid="remote-bot-called">
                {called(link.id) ? (
                  <State tone="green">Connected: {link.name} just called this computer.</State>
                ) : (
                  <State tone="amber">
                    Waiting for {link.name}'s first call. This line changes when it arrives.
                  </State>
                )}
              </p>
            ) : null}
          </div>
          <div className="g-dialog-actions">
            <StepDots steps={STEPS} at={at} />
            <button className="g-button g-button-primary" type="button" onClick={onClose}>
              Done
            </button>
          </div>
        </>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (step < 2) setStep(step + 1);
            else void submit();
          }}
        >
          <div className="remote-step" ref={body} tabIndex={-1}>
            {step === 0 ? (
              <>
                <Kinds
                  legend="Your assistant"
                  name="remote-bot-kind"
                  value={bot}
                  focus
                  choices={ASSISTANTS.map((choice) => ({
                    id: choice,
                    label: choice === "other" ? "Another" : named(choice),
                    mark:
                      choice === "other" ? (
                        <span className="remote-kind-glyph" aria-hidden="true">
                          <Bot size={18} />
                        </span>
                      ) : (
                        <BotMark bot={choice} size={28} />
                      ),
                  }))}
                  onChange={choose}
                />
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
              </>
            ) : step === 1 ? (
              <fieldset className="remote-levels">
                <legend>What it can do</legend>
                {LEVELS.map(([value, title, words]) => (
                  <label key={value} className="g-choice">
                    <input
                      type="radio"
                      name="remote-bot-level"
                      checked={level === value}
                      onChange={() => setLevel(value)}
                    />
                    <span className="g-choice-text">
                      <strong className="g-choice-name">{title}</strong>
                      <span className="g-choice-line">{words}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
            ) : (
              <>
                <fieldset className="remote-levels">
                  <legend>What it may approve</legend>
                  <label className="g-choice">
                    <input
                      type="checkbox"
                      checked={approving}
                      disabled={level === "read"}
                      onChange={(event) => setApprove(event.currentTarget.checked)}
                    />
                    <span className="g-choice-text">
                      <strong className="g-choice-name">Answer what agents ask</strong>
                      <span className="g-choice-line">
                        Permission requests (run a command, edit a file) and questions, and
                        loosening a chat's access. Off, the bot can decline but not answer, and you
                        answer in Ghost or on your phone. The bot reads what agents write, so with
                        this on, what it reads could talk it into saying yes.
                      </span>
                    </span>
                  </label>
                  <label className="g-choice">
                    <input
                      type="checkbox"
                      checked={accessing}
                      disabled={level !== "full"}
                      onChange={(event) => setFullAccess(event.currentTarget.checked)}
                    />
                    <span className="g-choice-text">
                      <strong className="g-choice-name">Full access in a chat</strong>
                      <span className="g-choice-line">
                        Let it switch a chat to full access, where the agent runs without asking.
                        Full control only.
                      </span>
                    </span>
                  </label>
                </fieldset>
                <Notice tone="warning" icon={<ShieldAlert size={16} aria-hidden="true" />}>
                  A bot that can send directs your agents, and agents can edit files and run
                  commands. So it is as much trust as handing someone this computer: the choices
                  above limit the bot's own tools, not what an agent it directs can do. A link
                  unused for 90 days stops working until you renew it.
                </Notice>
              </>
            )}
          </div>
          {error ? (
            <p className="settings-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="g-dialog-actions">
            <StepDots steps={STEPS} at={at} />
            {step === 0 ? (
              <button className="g-button" type="button" onClick={onClose}>
                Cancel
              </button>
            ) : (
              <button
                className="g-button"
                type="button"
                disabled={busy}
                onClick={() => {
                  setError(null);
                  setStep(step - 1);
                }}
              >
                Back
              </button>
            )}
            <button className="g-button g-button-primary" type="submit" disabled={busy}>
              {step === 2 ? "Create link" : "Next"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
