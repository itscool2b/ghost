import type { Terminal } from "@xterm/xterm";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { findSetupToken } from "../lib/setupToken";
import { type SignedIn, watchSignIn } from "../lib/signInWatch";
import {
  TerminalSession,
  type TerminalState,
  type TerminalTransport,
  terminalTransport,
} from "../lib/terminal";
import { DialogBody, DialogClose, dialogClassName } from "./chat/Modal";
import { openXterm } from "./xterm";
import "@xterm/xterm/css/xterm.css";
import "./TerminalSheet.css";

export type SheetPurpose =
  | "sign-in"
  | "installation"
  | "setup"
  | "project"
  | "token"
  | "update"
  // An agent's own program, opened from Customize to change its settings (AgentCustomize.tsx).
  | "customize";

type SheetState = TerminalState | { state: "idle" };

export type SheetOutcome = "passed" | "failed";

/** What a caller found once the command ended: whether it did its job, in a sentence. */
export interface SheetVerdict {
  readonly ok: boolean;
  readonly message: string;
}

const TITLE: Record<SheetPurpose, (agent: string) => string> = {
  "sign-in": (agent) => `Sign in to ${agent}`,
  token: (agent) => `Sign in to another ${agent} account`,
  installation: (agent) => `Install ${agent}`,
  setup: (agent) => `Set up ${agent}`,
  project: (agent) => `${agent} terminal`,
  update: (agent) => `Update ${agent}`,
  customize: (agent) => agent,
};

const ABOUT: Record<SheetPurpose, string> = {
  "sign-in": "Runs the agent's own sign-in. Closing stops it.",
  token:
    "Runs claude setup-token, the agent's own sign-in. It prints a token and saves nothing; Ghost keeps the token in this computer's secure storage. Closing stops it.",
  installation: "Runs the package manager below. Closing stops it.",
  setup: "Runs the reviewed command. Closing stops it.",
  project: "Opens a shell in the reviewed project folder. Closing stops it.",
  update: "Runs the agent's own update command, the one Update runs. Closing stops it.",
  customize: "This is the agent's own program, signed in as you. Closing stops it.",
};

const START: Record<SheetPurpose, string> = {
  "sign-in": "Start sign-in",
  token: "Start sign-in",
  installation: "Start installation",
  setup: "Start setup",
  project: "Start project terminal",
  update: "Start update",
  customize: "Open",
};

const IDLE: Record<SheetPurpose, string> = {
  "sign-in": "Ready to sign in.",
  token: "Ready to get a token.",
  installation: "Review the installation before starting.",
  setup: "Review the command before starting.",
  project: "Review the folder and shell before starting.",
  update: "Ready to run the update.",
  customize: "Ready to open.",
};

const STARTING: Record<SheetPurpose, string> = {
  "sign-in": "Opening the sign-in…",
  token: "Opening the sign-in…",
  installation: "Checking the reviewed installer…",
  setup: "Checking the reviewed setup…",
  project: "Checking the reviewed project folder…",
  update: "Starting the agent's update…",
  customize: "Opening…",
};

const FINISHED: Record<SheetPurpose, string> = {
  "sign-in": "The sign-in finished.",
  token: "The token did not show up. Copy it from above and paste it into Add account.",
  installation: "The installer finished.",
  setup: "The setup command finished.",
  project: "The project shell finished.",
  update: "The update finished. Ghost checks the new version when you close this.",
  customize: "Closed. New chats use what you changed.",
};

/** What the command is, where a sentence names the thing that ended. */
const NAMED: Record<SheetPurpose, string> = {
  "sign-in": "sign-in",
  token: "sign-in",
  installation: "installer",
  setup: "setup command",
  project: "project shell",
  update: "update",
  customize: "program",
};

/** Where the command stands, as the one line above the terminal. */
function statusText(purpose: SheetPurpose, state: SheetState, watching: boolean): string {
  switch (state.state) {
    case "idle":
      return IDLE[purpose];
    case "starting":
      return STARTING[purpose];
    case "running":
      if (purpose === "token")
        return "Approve it in your browser. If it shows a code, paste it below and choose Continue.";
      if (purpose === "sign-in")
        return watching
          ? "Finish signing in in your browser. Ghost notices by itself when you are done."
          : "Finish signing in in your browser, then follow what it says below.";
      if (purpose === "update") return "The update is running. Answer any prompt it asks below.";
      if (purpose === "customize") return "Type a command below. Closing this window stops it.";
      return purpose === "setup"
        ? "The setup command is running."
        : purpose === "project"
          ? "The project shell is running."
          : "The installer is running.";
    case "failed":
      return state.message;
    case "finished":
      if (state.exitCode === 0) return FINISHED[purpose];
      if (state.exitCode === null) return "The terminal closed without an exit status.";
      return `The ${NAMED[purpose]} ended with code ${state.exitCode}. Its output below says why.`;
  }
}

/**
 * The caller opens this sheet; only its Start button launches a command, unless the person already
 * asked for exactly that (`autoStart`). No theme or command picker is exposed. Keep it mounted
 * until onClose to retain the terminal's local view.
 */
export function TerminalSheet({
  agentId,
  agentName,
  onClose,
  onFinished,
  transport = terminalTransport,
  purpose = "sign-in",
  review,
  autoStart = false,
  onToken,
  verify,
  onRetry,
  signedIn,
  onSignedIn,
}: {
  readonly agentId: string;
  readonly agentName: string;
  /**
   * The sheet is closing. `outcome` is how its command ended, as the sheet showed it: by a check
   * where there is one, else by the exit code; `undefined` when it was closed before the end.
   */
  readonly onClose: (outcome?: SheetOutcome) => void;
  readonly onFinished?: (exitCode: number | null) => void;
  readonly transport?: TerminalTransport;
  readonly purpose?: SheetPurpose;
  readonly review?: ReactNode;
  /** Starts the command once the terminal is ready: the person already asked for it. */
  readonly autoStart?: boolean;
  /** `purpose="token"`: the token `claude setup-token` printed, once, as soon as it is whole. */
  readonly onToken?: (token: string) => void;
  /**
   * Looks at what the finished command left behind (an installation: is the agent there now?).
   * The sheet says "Checking…" until it answers, then shows its sentence in place of the exit
   * code's. A rejection reads as a failed check.
   */
  readonly verify?: (exitCode: number | null) => Promise<SheetVerdict>;
  /** Offered beside Close when the command or its check failed. A sign-in retries by itself. */
  readonly onRetry?: () => void;
  /**
   * `purpose="sign-in"`: the agent's own status check. With it the sheet finishes by itself the
   * moment the person is signed in, instead of waiting for a command that may never end, and a
   * command that ends is checked before the sheet calls it a success.
   */
  readonly signedIn?: SignedIn;
  /** The status check said "signed in": once per sheet, before the person closes it. */
  readonly onSignedIn?: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const container = useRef<HTMLElement>(null);
  const terminal = useRef<Terminal | null>(null);
  const session = useRef<TerminalSession | null>(null);
  const callbacks = useRef({ onClose, onFinished, onToken, verify, signedIn, onSignedIn });
  callbacks.current = { onClose, onFinished, onToken, verify, signedIn, onSignedIn };
  const started = useRef(false);
  const answer = useRef<HTMLButtonElement>(null);
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<SheetState>({ state: "idle" });
  const [link, setLink] = useState<string | null>(null);
  const [copyMessage, setCopyMessage] = useState("");
  const [verdict, setVerdict] = useState<SheetVerdict | "checking" | null>(null);
  // A sign-in that did not take starts again in a new terminal, in the same sheet.
  const [round, setRound] = useState(0);
  const title = useId();
  const description = useId();
  const watching = purpose === "sign-in" && signedIn !== undefined;

  useEffect(() => {
    const sheet = dialog.current;
    sheet?.showModal();
    return () => sheet?.close();
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `round` starts a new terminal.
  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    let stopWatching = () => {};
    started.current = false;
    setReady(false);
    setState({ state: "idle" });
    setVerdict(null);
    void (async () => {
      const element = container.current;
      if (disposed || !element) return;
      // Command output cannot set the OS clipboard. Copying requires the explicit button below.
      const view = await openXterm(element, {
        inputLabel: `${agentId} ${purpose} terminal input`,
        onLink: setLink,
      });
      if (disposed) {
        view.dispose();
        return;
      }
      const term = view.term;
      let token: string | null = null;
      // The token is read off the rendered screen, so wrapping and redraws are already resolved.
      const scan = (finished: boolean) => {
        if (purpose !== "token" || token !== null || !callbacks.current.onToken) return;
        token = findSetupToken(screenLines(term), finished);
        if (token !== null) callbacks.current.onToken(token);
      };
      const signedInNow = () => {
        setVerdict({ ok: true, message: `You are signed in to ${agentName}.` });
        callbacks.current.onSignedIn?.();
      };
      /** A command's own end, judged by what it left rather than by its exit code. */
      const judge = (exitCode: number | null) => {
        const check = callbacks.current.verify;
        const status = purpose === "sign-in" ? callbacks.current.signedIn : undefined;
        if (!check && !status) return;
        setVerdict("checking");
        const found: Promise<SheetVerdict | null> = check
          ? check(exitCode)
          : (status as SignedIn)().then((signed) =>
              signed === false
                ? {
                    ok: false,
                    message: `The sign-in ended, but ${agentName} is still signed out.`,
                  }
                : signed === true
                  ? { ok: true, message: `You are signed in to ${agentName}.` }
                  : null,
            );
        void found.then(
          (result) => {
            if (disposed) return;
            if (result?.ok && !check) signedInNow();
            else setVerdict(result);
          },
          (reason: unknown) => {
            if (disposed) return;
            // A status check that failed says nothing about the sign-in: the exit code stands.
            setVerdict(
              check
                ? {
                    ok: false,
                    message:
                      reason instanceof Error && reason.message
                        ? reason.message
                        : "Ghost could not check the result.",
                  }
                : null,
            );
          },
        );
      };
      const connection = new TerminalSession(
        transport,
        (bytes) =>
          new Promise<void>((resolve) =>
            term.write(bytes, () => {
              scan(false);
              resolve();
            }),
          ),
        (next) => {
          if (disposed) return;
          term.options.disableStdin = next.state !== "running";
          setState(next);
          if (next.state === "running") {
            term.focus();
            const status = purpose === "sign-in" ? callbacks.current.signedIn : undefined;
            if (status)
              stopWatching = watchSignIn({
                signedIn: status,
                screen: () => screenLines(term),
                done: () => {
                  // Signed in while the command still waits: stop it, there is nothing to wait for.
                  void connection.close().then(() => {
                    if (disposed) return;
                    term.options.disableStdin = true;
                    setState({ state: "finished", exitCode: 0, truncated: false });
                    signedInNow();
                  });
                },
              });
          } else stopWatching();
          if (next.state === "finished") {
            scan(true);
            callbacks.current.onFinished?.(next.exitCode);
            judge(next.exitCode);
          }
        },
      );
      terminal.current = term;
      session.current = connection;
      const encoder = new TextEncoder();
      const textInput = term.onData((text) => connection.write(encoder.encode(text)));
      const binaryInput = term.onBinary((text) =>
        connection.write(Uint8Array.from(text, (char) => char.charCodeAt(0) & 255)),
      );
      const resize = term.onResize(({ rows, cols }) => {
        void connection.resize({ rows, cols });
      });
      const observer = new ResizeObserver(view.fit);
      observer.observe(element);
      view.fit();
      setReady(true);
      cleanup = () => {
        void connection.close();
        observer.disconnect();
        textInput.dispose();
        binaryInput.dispose();
        resize.dispose();
        view.dispose();
        if (session.current === connection) session.current = null;
        if (terminal.current === term) terminal.current = null;
      };
    })().catch(() => {
      if (!disposed) setState({ state: "failed", message: "The terminal view could not load." });
    });
    return () => {
      disposed = true;
      stopWatching();
      cleanup();
    };
  }, [agentId, agentName, purpose, transport, round]);

  useEffect(() => {
    // A second round was asked for by Try again: it starts as the first did once pressed.
    if (!(autoStart || round > 0) || !ready || started.current || state.state !== "idle") return;
    const term = terminal.current;
    if (!term) return;
    started.current = true;
    void session.current?.start(agentId, { rows: term.rows, cols: term.cols });
  }, [autoStart, round, ready, state.state, agentId]);

  const ended = state.state === "finished" || state.state === "failed";
  // Once the command is over the keyboard is on the answer, not in a terminal that takes no keys.
  const settled = ended && verdict !== "checking";
  useEffect(() => {
    if (settled) answer.current?.focus();
  }, [settled]);
  const status =
    verdict === "checking"
      ? purpose === "sign-in"
        ? "Checking the sign-in…"
        : "Checking what the command left…"
      : verdict
        ? verdict.message
        : statusText(purpose, state, watching);
  // A check decides the outcome when there is one: npm can exit cleanly and still leave an agent
  // Ghost cannot start, and a sign-in can end without having signed anyone in.
  const outcome: SheetOutcome | undefined =
    verdict === "checking"
      ? undefined
      : verdict
        ? verdict.ok
          ? "passed"
          : "failed"
        : state.state === "failed" || (state.state === "finished" && state.exitCode !== 0)
          ? "failed"
          : state.state === "finished"
            ? "passed"
            : undefined;
  const close = () => {
    void session.current?.close();
    callbacks.current.onClose(outcome);
  };
  const retry = onRetry ?? (purpose === "sign-in" ? () => setRound((at) => at + 1) : undefined);
  const content = (
    <dialog
      ref={dialog}
      className={dialogClassName("lg", "terminal-sheet")}
      data-purpose={purpose}
      data-state={state.state}
      data-outcome={outcome}
      aria-labelledby={title}
      aria-describedby={description}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <header className="g-dialog-header terminal-sheet__header">
        <div>
          <h2 id={title} className="g-dialog-title">
            {TITLE[purpose](agentName)}
          </h2>
          <p id={description}>{ABOUT[purpose]} Terminal output is not saved.</p>
        </div>
        <DialogClose label={`Close ${purpose} terminal`} onClick={close} />
      </header>
      <DialogBody>
        {review}
        <div className="terminal-sheet__status" role="status">
          {status}
        </div>
        {purpose === "sign-in" && state.state === "running" ? (
          <p className="terminal-sheet__note">
            If the page gives you a code, paste it below and press Enter.
          </p>
        ) : null}
        {state.state === "finished" && state.truncated ? (
          <p role="status" className="terminal-sheet__note">
            Some output could not be drained before the terminal closed.
          </p>
        ) : null}
        <section
          ref={container}
          className="terminal-sheet__viewport"
          aria-label={`${agentName} ${purpose} terminal`}
        />
        {link ? (
          <p className="terminal-sheet__link">
            <a href={link} target="_blank" rel="noreferrer noopener">
              {purpose === "sign-in" || purpose === "token" ? "Open the sign-in page" : "Open link"}
              : {link}
            </a>
          </p>
        ) : null}
        <footer className="g-dialog-actions terminal-sheet__footer">
          <span className="terminal-sheet__copied" role="status">
            {copyMessage}
          </span>
          <button
            type="button"
            className="g-button"
            disabled={!ready}
            onClick={() => {
              const selected = terminal.current?.getSelection();
              if (!selected) {
                setCopyMessage("Select terminal text to copy.");
                return;
              }
              void navigator.clipboard.writeText(selected).then(
                () => setCopyMessage("Copied selection."),
                () => setCopyMessage("Could not copy the selection."),
              );
            }}
          >
            Copy selection
          </button>
          {purpose === "token" && state.state === "running" ? (
            // The browser's code is pasted into the terminal; Continue is its Enter.
            <button
              type="button"
              className="g-button g-button-primary terminal-sheet__button--primary"
              onClick={() => {
                void session.current?.write(new TextEncoder().encode("\r"));
                terminal.current?.focus();
              }}
            >
              Continue
            </button>
          ) : ended ? (
            // The command is over: nothing is left to start, so the filled answer closes the sheet.
            // After a failure that can be retried, trying again is the answer and Close steps back.
            retry && outcome === "failed" ? (
              <>
                <button type="button" className="g-button" onClick={close}>
                  Close
                </button>
                <button
                  ref={answer}
                  type="button"
                  className="g-button g-button-primary terminal-sheet__button--primary"
                  onClick={retry}
                >
                  Try again
                </button>
              </>
            ) : (
              <button
                ref={answer}
                type="button"
                className="g-button g-button-primary terminal-sheet__button--primary"
                disabled={verdict === "checking"}
                onClick={close}
              >
                {outcome === "failed" ? "Close" : "Done"}
              </button>
            )
          ) : state.state !== "idle" ? (
            // Under way: nothing is left to start, and the one thing to do here is stop it.
            <button type="button" className="g-button" onClick={close}>
              {purpose === "customize" ? "Close" : "Cancel"}
            </button>
          ) : (
            <button
              type="button"
              className="g-button g-button-primary terminal-sheet__button--primary"
              disabled={!ready}
              onClick={() => {
                const term = terminal.current;
                started.current = true;
                if (term)
                  void session.current?.start(agentId, { rows: term.rows, cols: term.cols });
              }}
            >
              {START[purpose]}
            </button>
          )}
        </footer>
      </DialogBody>
    </dialog>
  );
  return typeof document === "undefined" ? content : createPortal(content, document.body);
}

/** The terminal's lines, screen and scrollback, with lines it wrapped itself joined again. */
function screenLines(term: Terminal): string[] {
  const buffer = term.buffer.active;
  const lines: string[] = [];
  for (let index = 0; index < buffer.length; index += 1) {
    const line = buffer.getLine(index);
    if (!line) continue;
    const text = line.translateToString(true);
    if (line.isWrapped && lines.length) lines[lines.length - 1] += text;
    else lines.push(text);
  }
  return lines;
}
