import { BotMark } from "@ghost/ui/bot-mark";
import { botNamed } from "@ghost/ui/graphite";
import { Bot, Check, CircleAlert, Send } from "lucide-react";
import { useId, useState } from "react";
import type { RemoteBot, RemoteStatus } from "../../bindings";
import { ago, type CallbackKind, type RemoteApi } from "../../lib/remote";
import { Modal } from "../chat/Modal";
import { CopyField, Kinds, message } from "./RemoteParts";
import { Notice } from "./SettingsRow";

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
  const about = (
    <p className="remote-note">
      When a chat this bot started or answered finishes, fails or asks for an answer, Ghost sends
      its assistant one short message, so the bot can hand Ghost a task and stop instead of waiting
      on it. Ghost sends only to the address you give here, and only about chats this bot acted on.
    </p>
  );
  return (
    <Modal title={`Tell ${bot.name} when a chat is done`} size="md" onClose={onClose}>
      {set && !editing ? (
        <>
          <div className="remote-step">
            {about}
            <Notice
              role="status"
              testId="remote-callback-state"
              tone={set.last ? (set.last.ok ? "done" : "danger") : undefined}
              icon={
                set.last ? (
                  set.last.ok ? (
                    <Check size={16} aria-hidden="true" />
                  ) : (
                    <CircleAlert size={16} aria-hidden="true" />
                  )
                ) : (
                  <Send size={16} aria-hidden="true" />
                )
              }
            >
              {set.last
                ? set.last.ok
                  ? `${CALLBACK[kind].name} is told at ${set.address}. The last message was delivered ${ago(set.last.at, Date.now())}.`
                  : `${CALLBACK[kind].name} is told at ${set.address}. The last message was not delivered: ${set.last.detail}`
                : `${CALLBACK[kind].name} is told at ${set.address}.${saved ? " Send a test to check it." : ""}`}
            </Notice>
            {failure}
          </div>
          <div className="g-dialog-actions">
            <button
              className="g-button g-button-ghost remote-stop"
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
          className="remote-form"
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
          {about}
          <Kinds
            legend="Its assistant"
            name="remote-callback-kind"
            value={kind}
            choices={KINDS.map((choice) => ({
              id: choice,
              label: CALLBACK[choice].name,
              mark:
                choice === "webhook" ? (
                  <span className="remote-kind-glyph" aria-hidden="true">
                    <Bot size={18} />
                  </span>
                ) : (
                  <BotMark bot={choice} size={28} />
                ),
            }))}
            onChange={choose}
          />
          <ol className="g-numbered remote-steps">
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
            <div className="remote-pair-fields">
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
            </div>
          ) : null}
          <p className="remote-fine">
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
