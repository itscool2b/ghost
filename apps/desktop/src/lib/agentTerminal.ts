/**
 * The agent terminal in the window (docs/agent-terminal.md): commands an agent runs through
 * Ghost's terminal tools, shown as tabs in the chat's docked panel. Rust runs them and keeps their
 * output; the window reads it from any point, types into a command and stops it. Nothing here
 * starts one: only the agent's tools do.
 */
import { listen } from "@tauri-apps/api/event";
import {
  type AgentTerminalChunk,
  type AgentTerminalEvent,
  type AgentTerminalInfo,
  commands,
} from "../bindings";
import { settle } from "./ipc";

export const AGENT_TERMINAL_EVENT = "ghost-agent-terminal";

/** The longest one read waits for output (Rust allows 20 seconds). */
export const AGENT_READ_WAIT_MS = 20_000;

/** Everything the panel asks of the agent terminal. The fixture implements it without Rust. */
export interface AgentTerminalApi {
  /** A chat's commands, oldest first, running or ended. */
  list(chatId: string): Promise<AgentTerminalInfo[]>;
  /** Output from `offset`, waiting up to `waitMs` when there is none yet. */
  read(id: string, offset: number, waitMs: number): Promise<AgentTerminalChunk>;
  write(id: string, text: string): Promise<void>;
  stop(id: string): Promise<void>;
  /** Every command that starts or ends, in any chat; answers the unsubscribe. */
  listen(listener: (event: AgentTerminalEvent) => void): () => void;
}

const done = async (call: Promise<unknown>): Promise<void> => {
  await call;
};

export const tauriAgentTerminalApi: AgentTerminalApi = {
  list: (chatId) => settle(commands.agentTerminals(chatId)),
  read: (id, offset, waitMs) => settle(commands.agentTerminalRead(id, offset, waitMs)),
  write: (id, text) => done(settle(commands.agentTerminalWrite(id, text))),
  stop: (id) => done(settle(commands.agentTerminalStop(id))),
  listen: (listener) => {
    let stop: (() => void) | null = null;
    let stopped = false;
    void listen<AgentTerminalEvent>(AGENT_TERMINAL_EVENT, (event) => listener(event.payload)).then(
      (unlisten) => {
        if (stopped) unlisten();
        else stop = unlisten;
      },
      () => {
        // Outside the app (a fixture): no events.
      },
    );
    return () => {
      stopped = true;
      stop?.();
    };
  },
};

/** A command as one line for a tab or a status: whitespace folded, long ones cut. */
export function commandLine(command: string, limit = 60): string {
  const line = command.replace(/\s+/g, " ").trim();
  return line.length > limit ? `${line.slice(0, limit - 1).trimEnd()}…` : line;
}

/** Lines the person types are at most this long, inside Rust's 16 KB a write (UTF-8, worst case). */
export const AGENT_INPUT_LIMIT = 5000;

/**
 * The person's typing into an agent's command. Its input is a pipe, not a terminal, so nothing
 * echoes what they type: the panel shows the line as it is typed and sends it whole on Enter, as
 * a terminal's line mode does. Backspace takes back the last character, Ctrl+C stops the command,
 * and keys that send escape sequences (arrows, function keys) do nothing.
 */
export class AgentLineInput {
  #line: string[] = [];
  /** The last character was a carriage return: a pasted CRLF is one Enter, not two. */
  #afterReturn = false;

  constructor(
    private readonly echo: (text: string) => void,
    private readonly send: (line: string) => void,
    private readonly interrupt: () => void,
  ) {}

  /** What xterm's onData gives: a key, a key's escape sequence, or a paste. */
  type(data: string): void {
    // Arrows, Home, function keys: a line editor this simple has nowhere to move to.
    if (data.startsWith("\x1b")) return;
    for (const char of data) {
      const afterReturn = this.#afterReturn;
      this.#afterReturn = char === "\r";
      if (char === "\n" && afterReturn) continue;
      if (char === "\r" || char === "\n") {
        const line = this.#line.join("");
        this.#line = [];
        this.echo("\r\n");
        this.send(`${line}\n`);
      } else if (char === "\x7f" || char === "\b") {
        if (this.#line.length > 0) {
          this.#line.pop();
          this.echo("\b \b");
        }
      } else if (char === "\x03") {
        this.#line = [];
        this.echo("^C\r\n");
        this.interrupt();
      } else if (char === "\t" || char >= " ") {
        if (this.#line.length >= AGENT_INPUT_LIMIT) continue;
        this.#line.push(char);
        this.echo(char);
      }
    }
  }

  /** What is typed and not yet sent. */
  pending(): string {
    return this.#line.join("");
  }
}
