import type { Terminal } from "@xterm/xterm";
import { X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { TerminalSession, type TerminalState, type TerminalTransport } from "../../lib/terminal";
import { openXterm } from "../xterm";
import "@xterm/xterm/css/xterm.css";

/**
 * An agent's own program, in the page rather than over it: what typing its name in a terminal
 * starts. It opens at once, because the press that opened it was the request. Ghost types
 * nothing into it: the head says what to type (`hint`), and the person goes where they meant.
 */
export function AgentTerminal({
  agentId,
  agentName,
  transport,
  hint,
  onClose,
}: {
  readonly agentId: string;
  readonly agentName: string;
  readonly transport: TerminalTransport;
  /** What to type in it for its MCP servers and plugins. */
  readonly hint?: string;
  readonly onClose: () => void;
}) {
  const container = useRef<HTMLElement>(null);
  const terminal = useRef<Terminal | null>(null);
  const session = useRef<TerminalSession | null>(null);
  const [state, setState] = useState<TerminalState | { state: "idle" }>({ state: "idle" });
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
      const connection = new TerminalSession(
        transport,
        (bytes) => new Promise<void>((resolve) => term.write(bytes, resolve)),
        (next) => {
          if (disposed) return;
          term.options.disableStdin = next.state !== "running";
          setState(next);
          if (next.state === "running") term.focus();
        },
      );
      terminal.current = term;
      session.current = connection;
      const encoder = new TextEncoder();
      const textInput = term.onData((text) => {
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
  }, [agentId, agentName, transport]);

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
          ? null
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
          <h2 id={heading}>{agentName}</h2>
          <p>
            {hint ? `${hint} ` : null}Changes here are {agentName}'s own. New chats use them;
            restart an open chat to pick them up.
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
