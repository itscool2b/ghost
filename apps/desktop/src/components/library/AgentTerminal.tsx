import type { Terminal } from "@xterm/xterm";
import { X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { TerminalSession, type TerminalState, type TerminalTransport } from "../../lib/terminal";
import { openXterm } from "../xterm";
import "@xterm/xterm/css/xterm.css";

/** How long the agent must be quiet before a command is typed into it. */
const SETTLED_MS = 700;
/** The longest a command waits for the agent to settle before it is typed anyway. */
const AT_MOST_MS = 8_000;

/**
 * What an agent asks before it lets anyone in: Claude Code's "Do you trust the files in this
 * folder?" and the like. A command is never typed into one of these, since its Enter would answer
 * it for the person; it waits until they have answered themselves.
 */
const ASKING = /\btrust\b|safety check|do you want to|\(y\/n\)|\[y\/n\]|press enter to continue/i;

const ESC = String.fromCharCode(27);
const BEL = String.fromCharCode(7);

/** What the agent has printed, as words: escape sequences and box drawing taken out. */
export function plainText(raw: string): string {
  // Built from strings, since the escape and bell characters are the point of the pattern.
  return raw
    .replace(
      new RegExp(
        String.raw`${ESC}\[[0-9;?]*[ -/]*[@-~]|${ESC}\][^${BEL}]*${BEL}|${ESC}[()][A-Z0-9]|\r`,
        "g",
      ),
      "",
    )
    .replace(/[\u2500-\u257f\u2800-\u28ff]/g, " ")
    .replace(/\s+/g, " ");
}

/** Whether what the agent printed last is a question for the person. */
export function asksFirst(printed: string): boolean {
  return ASKING.test(plainText(printed).slice(-1200));
}

/**
 * An agent's own program, in the page rather than over it: what typing its name in a terminal
 * starts. It opens at once, because the press that opened it was the request. When `typed` is
 * given (`/mcp`, `/plugin`), it is typed into the agent once it has drawn its prompt and gone
 * quiet, so one press takes the person where they meant to go.
 */
export function AgentTerminal({
  agentId,
  agentName,
  transport,
  typed,
  place,
  onClose,
}: {
  readonly agentId: string;
  readonly agentName: string;
  readonly transport: TerminalTransport;
  readonly typed?: string;
  /** Where it opened, in words ("your home folder", a project's name). */
  readonly place?: string;
  readonly onClose: () => void;
}) {
  const container = useRef<HTMLElement>(null);
  const terminal = useRef<Terminal | null>(null);
  const session = useRef<TerminalSession | null>(null);
  const [state, setState] = useState<TerminalState | { state: "idle" }>({ state: "idle" });
  /** The agent asked the person something before the command could be typed. */
  const [asking, setAsking] = useState(false);
  const heading = useId();

  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    void (async () => {
      const element = container.current;
      if (disposed || !element) return;
      const view = await openXterm(element, { inputLabel: `${agentName} terminal input` });
      if (disposed) {
        view.dispose();
        return;
      }
      const term = view.term;
      // The command waits for the agent's own first screen, then for a moment without output.
      // If that screen asks the person something, it waits for their answer and for the agent to
      // settle again: an Enter of ours must never answer for them.
      let lastOutput = 0;
      let printed = "";
      let answered = false;
      let typing: ReturnType<typeof setTimeout> | null = null;
      const typeWhenSettled = (connection: TerminalSession, since: number) => {
        const now = Date.now();
        const quiet = lastOutput > 0 && now - lastOutput >= SETTLED_MS;
        if (quiet && asksFirst(printed)) {
          if (!answered) {
            setAsking(true);
            typing = setTimeout(() => typeWhenSettled(connection, now), 300);
            return;
          }
          // Answered, and asked again (or still showing the question): wait for the next answer.
          answered = false;
          printed = "";
          typing = setTimeout(() => typeWhenSettled(connection, now), 300);
          return;
        }
        if (quiet || (now - since >= AT_MOST_MS && !asksFirst(printed))) {
          setAsking(false);
          void connection.write(new TextEncoder().encode(`${typed}\r`));
          return;
        }
        typing = setTimeout(() => typeWhenSettled(connection, since), 150);
      };
      const connection = new TerminalSession(
        transport,
        (bytes) =>
          new Promise<void>((resolve) => {
            lastOutput = Date.now();
            printed = (printed + new TextDecoder().decode(bytes)).slice(-8000);
            term.write(bytes, resolve);
          }),
        (next) => {
          if (disposed) return;
          term.options.disableStdin = next.state !== "running";
          setState(next);
          if (next.state === "running") {
            term.focus();
            if (typed) typeWhenSettled(connection, Date.now());
          }
        },
      );
      terminal.current = term;
      session.current = connection;
      const encoder = new TextEncoder();
      const textInput = term.onData((text) => {
        // The person answered: what the agent shows next is read afresh.
        if (text.includes("\r")) {
          answered = true;
          printed = "";
        }
        void connection.write(encoder.encode(text));
      });
      const binaryInput = term.onBinary((text) =>
        connection.write(Uint8Array.from(text, (char) => char.charCodeAt(0) & 255)),
      );
      const resize = term.onResize(({ rows, cols }) => {
        void connection.resize({ rows, cols });
      });
      const observer = new ResizeObserver(view.fit);
      observer.observe(element);
      view.fit();
      void connection.start(agentId, { rows: term.rows, cols: term.cols });
      cleanup = () => {
        if (typing) clearTimeout(typing);
        void connection.close();
        observer.disconnect();
        textInput.dispose();
        binaryInput.dispose();
        resize.dispose();
        view.dispose();
      };
    })().catch(() => {
      if (!disposed) setState({ state: "failed", message: "The terminal could not load." });
    });
    return () => {
      disposed = true;
      cleanup();
    };
  }, [agentId, agentName, transport, typed]);

  const close = () => {
    void session.current?.close();
    onClose();
  };
  const status =
    state.state === "failed"
      ? state.message
      : state.state === "finished"
        ? state.exitCode === 0 || state.exitCode === null
          ? `${agentName} closed. New chats use what you changed.`
          : `${agentName} ended with code ${state.exitCode}. What it printed is above.`
        : state.state === "running"
          ? asking && typed
            ? `${agentName} asks something first. Answer it below; Ghost types ${typed} after.`
            : null
          : `Opening ${agentName}…`;
  return (
    <section
      className="agent-terminal"
      aria-labelledby={heading}
      data-testid="agent-terminal"
      data-state={state.state}
      onKeyDown={(event) => {
        // Escape belongs to the agent while it runs; once it ended, it closes the terminal.
        if (event.key === "Escape" && (state.state === "finished" || state.state === "failed"))
          close();
      }}
    >
      <header className="agent-terminal-head">
        <div>
          <h3 id={heading}>{agentName}</h3>
          <p>
            {place ? `Opened in ${place}. ` : null}Changes here are {agentName}'s own. New chats use
            them; restart an open chat to pick them up.
          </p>
        </div>
        <button
          type="button"
          className="g-button g-button-ghost g-button-28"
          aria-label={`Close ${agentName}`}
          onClick={close}
        >
          <X size={14} aria-hidden="true" />
          Close
        </button>
      </header>
      {status ? (
        <p
          className="agent-terminal-status"
          role={state.state === "failed" ? "alert" : "status"}
          data-tone={state.state === "failed" ? "error" : undefined}
        >
          {status}
        </p>
      ) : null}
      <section
        ref={container}
        className="agent-terminal-view"
        aria-label={`${agentName} terminal`}
      />
    </section>
  );
}
