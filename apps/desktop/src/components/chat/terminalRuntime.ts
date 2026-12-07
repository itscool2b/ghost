import type { AgentTerminalChunk } from "../../bindings";
import { AGENT_READ_WAIT_MS, AgentLineInput } from "../../lib/agentTerminal";
import { errorMessage } from "../../lib/errors";
import { TerminalSession, type TerminalState } from "../../lib/terminal";
import type { AgentRuntimeFactory, RuntimeFactory, TerminalRuntime } from "../../lib/terminalPanel";
import { isMac } from "../terminalKeys";
import { createXterm, loadXterm, type XtermView } from "../xterm";

/**
 * Ctrl+` or Cmd+`: the panel's own toggle, which the shell never receives. Not with Alt: AltGr
 * (Ctrl+Alt on Windows) types the backtick on layouts such as Hungarian.
 */
export function isPanelToggle(
  event: Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "key" | "code"> &
    Partial<Pick<KeyboardEvent, "altKey">>,
) {
  return (
    (event.ctrlKey || event.metaKey) &&
    !event.altKey &&
    (event.key === "`" || event.code === "Backquote")
  );
}

/**
 * Which keys xterm handles (true) and which it leaves to the page (false). The toggle always goes
 * to the page, and so does Ctrl+1 to Ctrl+9 (Cmd on macOS), which open the sidebar's chats: xterm
 * sent some of them as old control codes and not others, so the same shortcut worked in one
 * terminal and not the next. On Windows and Linux, Ctrl+C with a selection copies it and Ctrl+V
 * pastes, as in Windows Terminal; without a selection Ctrl+C still interrupts. macOS keeps Cmd+C
 * and Cmd+V native.
 */
export function shellKeys(
  event: Pick<
    KeyboardEvent,
    "type" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "key" | "code"
  >,
  hasSelection: () => boolean,
  mac = isMac(),
): boolean {
  if (isPanelToggle(event)) return false;
  if (
    (event.ctrlKey || event.metaKey) &&
    !event.altKey &&
    !event.shiftKey &&
    /^Digit[1-9]$/.test(event.code)
  )
    return false;
  if (mac || event.type !== "keydown" || !event.ctrlKey || event.altKey || event.metaKey)
    return true;
  const key = event.key.toLowerCase();
  if (key === "v" && !event.shiftKey) return false;
  if (key === "c" && !event.shiftKey && hasSelection()) return false;
  return true;
}

/** What a view shows once it opens: a shell, or an agent's command. */
interface Connection {
  /** Ends it: the shell stops; an agent's command only stops being read. */
  close(): Promise<void>;
}

/**
 * One detached element per tab that moves into the panel while its tab shows, so a terminal
 * keeps its screen while another tab or chat is open. The first attach opens the view and fits
 * it, then `connect` starts what it shows at that size.
 */
function xtermRuntime(
  label: string,
  onStatus: (status: TerminalState) => void,
  connect: (view: XtermView) => Connection,
): TerminalRuntime {
  const host = document.createElement("div");
  host.className = "terminal-panel-host";
  let view: XtermView | null = null;
  let connection: Connection | null = null;
  let observer: ResizeObserver | null = null;
  let opening: Promise<void> | null = null;
  let disposed = false;
  let wantsFocus = false;

  const open = async () => {
    const modules = await loadXterm();
    if (disposed) return;
    // xterm measures its cells as it opens; a tab that left the page meanwhile opens on its next
    // attach instead.
    if (!host.isConnected) {
      opening = null;
      return;
    }
    const opened = createXterm(modules, host, {
      inputLabel: `${label} input`,
      keys: (event) => shellKeys(event, () => opened.term.hasSelection()),
      variant: "shell",
    });
    view = opened;
    observer = new ResizeObserver(() => {
      if (host.isConnected) opened.fit();
    });
    observer.observe(host);
    opened.fit();
    connection = connect(opened);
    if (wantsFocus && host.isConnected) opened.term.focus();
    wantsFocus = false;
  };

  return {
    attach(container) {
      if (disposed) return;
      if (host.parentElement !== container) container.appendChild(host);
      if (!opening)
        opening = open().catch(() => {
          if (!disposed)
            onStatus({ state: "failed", message: "The terminal view could not load." });
        });
      else if (view) {
        view.fit();
        view.term.refresh(0, view.term.rows - 1);
      }
    },
    detach() {
      host.remove();
    },
    focus() {
      // A focus asked for while the view still loads lands once it opens.
      if (view) view.term.focus();
      else wantsFocus = true;
    },
    async dispose() {
      if (disposed) return;
      disposed = true;
      host.remove();
      observer?.disconnect();
      const closing = connection?.close();
      view?.dispose();
      view = null;
      await closing;
    },
  };
}

/**
 * The panel's xterm runtime for a shell: the first attach starts the reviewed shell at the
 * view's size; Rust runs it, never the renderer.
 */
export const createXtermRuntime: RuntimeFactory = ({ transport, label, onStatus }) =>
  xtermRuntime(label, onStatus, ({ term }) => {
    let closed = false;
    const session = new TerminalSession(
      transport,
      (bytes) => new Promise<void>((resolve) => term.write(bytes, resolve)),
      (next) => {
        if (closed) return;
        term.options.disableStdin = next.state !== "running";
        onStatus(next);
      },
    );
    const encoder = new TextEncoder();
    const listeners = [
      term.onData((text) => session.write(encoder.encode(text))),
      term.onBinary((text) =>
        session.write(Uint8Array.from(text, (char) => char.charCodeAt(0) & 255)),
      ),
      term.onResize(({ rows, cols }) => {
        void session.resize({ rows, cols });
      }),
    ];
    void session.start("project", { rows: term.rows, cols: term.cols });
    return {
      close: async () => {
        closed = true;
        for (const listener of listeners) listener.dispose();
        await session.close();
      },
    };
  });

/** A note from Ghost in an agent tab, dim so it never reads as the command's own output. */
function note(text: string): string {
  return `\x1b[2m${text}\x1b[22m\r\n`;
}

/**
 * An agent tab's xterm runtime: reads the command's output from its start (so a tab shown
 * mid-run replays it), waiting in Rust between reads, and sends what the person types a line at
 * a time (lib/agentTerminal.ts). Its input is a pipe, so the view shows what is typed. Disposing
 * it stops the reading; closing the tab is what stops the command (lib/terminalPanel.ts).
 */
export const createAgentXtermRuntime: AgentRuntimeFactory = ({ api, terminal, label, onStatus }) =>
  xtermRuntime(label, onStatus, ({ term }) => {
    let closed = false;
    let ended = false;
    // Programs writing to a pipe end lines with a bare line feed.
    term.options.convertEol = true;
    term.options.disableStdin = false;
    const write = (text: string | Uint8Array) =>
      new Promise<void>((resolve) => term.write(text, resolve));
    const input = new AgentLineInput(
      (text) => term.write(text),
      (line) => {
        api.write(terminal, line).catch((error: unknown) => {
          if (!closed && !ended)
            term.write(note(errorMessage(error, "Ghost could not send that.")));
        });
      },
      () => {
        void api.stop(terminal).catch(() => {});
      },
    );
    const listener = term.onData((data) => {
      if (!closed && !ended) input.type(data);
    });
    void (async () => {
      let offset = 0;
      while (!closed) {
        let chunk: AgentTerminalChunk;
        try {
          chunk = await api.read(terminal, offset, AGENT_READ_WAIT_MS);
        } catch (error) {
          if (!closed)
            onStatus({
              state: "failed",
              message: errorMessage(error, "This command's output could not be read."),
            });
          return;
        }
        if (closed) return;
        // The ring kept the newest megabyte: say so where the kept part begins.
        if (chunk.truncated && chunk.from > offset)
          await write(note("Earlier output was not kept."));
        if (chunk.bytes.length > 0) await write(Uint8Array.from(chunk.bytes));
        offset = chunk.next;
        if (chunk.done) {
          ended = true;
          term.options.disableStdin = true;
          onStatus({ state: "finished", exitCode: chunk.exit_code, truncated: chunk.truncated });
          return;
        }
      }
    })();
    return {
      close: async () => {
        closed = true;
        listener.dispose();
      },
    };
  });
