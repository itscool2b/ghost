# The agent terminal

A chat's agent runs commands in a terminal of Ghost's own, through the `ghost_terminal` tools.
Each command runs in the chat's folder, in a tab of the chat's terminal panel that the person
watches, types into and stops. A command keeps running after the agent's call returns, so a dev
server or a watcher stays up while the agent works on. The owner chose this on 5 December 2026
("Agent terminal"): an agent-usable terminal beside the browser, the device and Changes, which
opens by itself when the agent runs something.

The registry of commands is `crates/ghost-core/src/agent_terminals.rs`, the tools are
`terminal_service.rs` (the server) and `session/agent_terminal.rs` (what each call does), and the
window's side is `lib/agentTerminal.ts`, `lib/terminalPanel.ts` and
`components/chat/terminalRuntime.ts`.

## What a person sees

- **The Terminal button** in the chat header, beside Run (Ctrl+\`), shows and hides the chat's
  terminal panel. It carries a dot while the agent runs a command and the panel is hidden.
- **The agent's tabs** sit in the same docked panel as the person's own terminals, marked with the
  agent's mark and named by the command. The tab's tooltip names the agent, the command and the
  shell. Its status line says whether the command runs, how it ended (its exit code) or that it was
  stopped. Agent tabs never count against the person's eight terminals.
- **The panel opens by itself** when the agent starts a command, unless the person hid it during
  the agent's stretch of work (a stretch ends after a minute with no command running, as the
  Device pane's does), or turned off "Show the agent's commands" in Settings > Terminal. A panel
  that is already open moves to the new tab only from another of the agent's tabs, never away
  from one of the person's own shells.
- **Typing into a command** works a line at a time, because commands run on pipes rather than a
  pseudo-console: what the person types shows as they type it, Backspace edits, Enter sends the
  line, and Ctrl+C stops the command. A program that needs a real terminal (a full-screen program,
  a password prompt) cannot be driven this way; the agent is told so too.
- **Stop** ends the command and everything it started. Closing an agent tab stops its command
  first, and the tab does not come back.
- **A window that opens later** (a reload, a second window) shows each command's output from the
  start, from the last megabyte Ghost keeps of it, and says when earlier output was not kept.
- Output is never saved: commands end when Ghost quits, and their tabs are not offered back after
  a restart.

## The tools

| Tool | What it does |
|---|---|
| `terminal_run` | Runs a command and answers with its output and exit code. It waits up to 50 seconds; a command still running then keeps running, and the answer names its terminal (`t3`) to read on. |
| `terminal_start` | Starts a command that keeps running, such as a dev server. Answers once `wait_for` text shows, the command ends, or `wait_s` passes. |
| `terminal_read` | New output since the agent last read that terminal, with optional waiting for text or for the end. |
| `terminal_write` | Types into a running command, with Enter unless `enter` is false. |
| `terminal_stop` | Stops a command and everything it started. |
| `terminal_list` | The chat's commands: name, command, running or not, exit code. |
| `terminal_env` | The folder commands run in, the shells this computer has, and the names of the project's variables, secret ones marked. Never a value. |

- **Folder.** Always the folder the chat's session started in (its worktree, for a worktree chat).
  No tool names a chat or a folder. While a command runs it holds the folder, as the person's
  terminals do, so removing or moving a worktree waits for it.
- **Shells.** On Windows, Git Bash when Git for Windows is installed, else PowerShell 7, else
  Windows PowerShell; WSL when asked for. On macOS and Linux, Bash, then zsh, then sh. The agent
  can name one (`bash`, `powershell`, `wsl`, `zsh`, `sh`). Bash starts without startup files, so
  a command runs the same each time. PowerShell gets its command encoded, so quotes survive, and
  exits with the status of the command's last step, as Bash does.
- **Environment.** The environment every agent gets (Ghost's own variables and sign-in names
  removed), then `PAGER=cat`, `GIT_PAGER=cat`, `GIT_TERMINAL_PROMPT=0` and `PYTHONUNBUFFERED=1` so
  nothing waits on a pager or a prompt, then the worktree's `GHOST_PORT`, then the project's
  variables as they are at that moment ([project-environment.md](project-environment.md)). A
  variable added mid-chat reaches the next command with nothing restarted. In WSL, `WSLENV` names
  the project's variables so they cross over.
- **What the agent reads.** Plain text: colour and cursor codes removed, a progress bar as its last
  state, at most 30,000 characters with the start and the end kept, and the project's secret values
  replaced by `[secret NAME]`.
- **Limits.** Four commands run at once per chat and twelve in the app. A chat lists its last
  eight ended commands. A command or one write is at most 16 KB. Ghost keeps the last megabyte of
  each command's output.
- **Waiting.** No call waits more than 50 seconds on a command: Codex gives up on a tool after a
  minute. Ghost tells Codex to wait up to 15 minutes for this server's calls, so a card the person
  has not answered yet does not fail the call.

## Who may run what

Codex never asks before an MCP tool, and Claude Code's own mode would decide for Claude, so Ghost
asks itself before every `terminal_run`, `terminal_start` and `terminal_write`. Reading, listing
and stopping need no answer.

| The chat's access | A command, or typing into one |
|---|---|
| Full access, or planning on Full access | Runs |
| Auto-edit, Ask, or a plan on anything less than Full access | Ghost's card: Run or Don't run |

The card is Ghost's own (`ghost-terminal-…` request ids), answered through the same path as the
agent's requests, on the desktop or the phone, and never sent to the agent. Dismissing it is
Don't run, and the agent is told not to run the command another way. Claude Code starts with
`--allowedTools mcp__ghost_terminal`, so it does not ask a second time.

Plan mode asks rather than refusing: a plan often needs a read-only command (the tests, a build),
and the card puts that choice with the person.

**Turned off.** Settings > Terminal turns the agent terminal off: the tools answer that it is
off, and every command that runs stops. Agents that start while it is off are not given the
tools.

**Who gets the tools.** The same sessions that get the browser's and the device's tools: an agent
on this computer (not in WSL) that takes Ghost's own MCP servers, in a session that is not
headless. Agents that take no Ghost tools today still take none. The phone has no terminal panel,
but it shows Ghost's cards and can answer them.

## How it is built

- **Plain pipes.** Each command runs through `Spawner::spawn_raw` in its own job (Windows) or
  process group (Unix), with the scrubbed environment every agent gets. Ending it ends what it
  started. Two pumps copy stdout and stderr into the command's output; when the shell exits they
  get two more seconds to drain, for something it started that still holds a pipe.
- **One ring per command, many readers.** The output is a ring of 1 MiB that every reader reads at
  an offset of its own: the agent through its tools (`take_for_agent`), each window through
  `agent_terminal_read(id, offset, wait_ms)`. A read waits up to 20 seconds for new output, so a
  window's tab is a loop of long reads rather than a stream that stalls when nobody reads.
- **News.** The registry tells the app when a command starts or ends; the app sends each window
  `ghost-agent-terminal` with the command and whether the panel should open for it (the "Show the
  agent's commands" preference, read in Rust), so the window reads no preference itself. The
  start is always told before the end, however fast the command.
- **The server.** As with the browser, the device and the game, the app's own executable runs as
  the stdio MCP server (`--ghost-terminal-helper --mcp`) the agent starts. It reaches the running
  app over a loopback listener with a random token per session. Calls run side by side, so a
  `terminal_read` waiting on a dev server holds up nothing else. The grant ends with the session;
  the commands belong to the chat and keep running.
- **Lifetime.** A command ends when the person or the agent stops it, when its chat is deleted or
  archived, when the person turns the terminal off, or when Ghost quits.

## Verification

- `cargo test -p ghost-core agent_terminals`: real processes in the computer's default shell
  (output and exit code, a second reader from the start, input, the per-chat limit, stopping,
  turning off, keeping the newest eight, a removed chat letting go of its folder, quitting, a shell
  that cannot start).
- `cargo test -p ghost-drivers mcp`: the server is Ghost's own, Claude is told not to ask, Codex
  waits for the card.
- `corepack pnpm --filter @ghost/desktop test -- terminalPanel agentTerminal TerminalPanel`: agent
  tabs, opening by itself and respecting a hide, the backlog after a reload, line input.
- `node apps/desktop/scripts/check-terminal-panel.mjs`: the panel and the header's Terminal button
  in a real browser.
