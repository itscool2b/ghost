# Project variables and secrets

Each project keeps environment variables and secrets that its chats' agents and terminals get,
set on the project's page (Variables). The owner asked for it on 5 December 2026: "open up the
dashboard, add an env variable and live, it will give it to it", and on 11 December asked for it to
be "very accessible on the UI... intuitive". A change reaches agents without a new chat and without
the person restarting anything.

The sealing and the rules are `crates/ghost-core/src/project_env.rs`; storage is
`chatstore/project_env.rs` (migration `0023_projects.sql`); how starts, changes and terminals get
them is `session/project_env.rs` and the actor; the page's tab is
`apps/desktop/src/components/project/VariablesTab.tsx` and the one form for a variable is
`VariableForm.tsx`, with `lib/projectEnv.ts`.

## Where to find them

- **The sidebar:** a project heading's menu has Variables and secrets.
- **The project's page:** its Variables tab, with the count of what is set.
- **A chat:** its header's project name opens the page, and its More menu has Project variables.
- **The message box:** its + menu has Add a variable or secret, a small dialog with the same form
  that saves to the chat's project.
- **The palette:** Project variables and secrets for the open chat's project; typing env, secret or
  key finds a project's variables.
- **A key pasted into the message box.** When what is pasted has the shape of a known key (a Claude
  Code sign-in token; an Anthropic, OpenAI, Google or xAI API key; a GitHub, Slack or Hugging Face
  token; a Stripe secret key; an AWS access key id), a notice over the box offers to keep it as the
  project's secret instead (`lib/secretShapes.ts`: a prefix and a length each, nothing guessed from
  the text around it). Save as a secret… opens the dialog with a suggested name and the key filled
  in; saving takes the key out of the draft and puts the variable's name where it was. Keep in
  message leaves the draft as it is. Nothing leaves the computer to decide.

## On the page

- **The list.** One section of rows: each variable's name in mono, its value, or dots for a secret
  with no way to read it back, and its menu: Replace value, Delete.
- **Add variable** is the view's one filled button and opens the form in place: a name, a value and
  a Secret switch. The switch follows the name until it is touched: on when the name reads like a
  secret's (it holds KEY, TOKEN, SECRET, PASSWORD, PASSWD, CREDENTIAL or PRIVATE).
- **Paste a .env file** folds under the list and adds many at once: the person pastes the lines and
  presses Add. Lines are read
  as dotenv reads them: `NAME=value`, an optional `export `, `#` comments, single quotes as they
  are, double quotes with `\n`, `\t`, `\"` and `\\` (and running over lines), an unquoted value's
  trailing ` # comment` cut off. A name that cannot be used stops the whole paste; lines that held
  no variable are named afterwards. Names that read like a secret's are kept as secrets.
- **Delete** asks first.
- **Closing the page** with a variable half written or .env lines not added asks first.
- **Coverage, in one line:** Claude Code and the agent terminal get a change at once; other agents
  before their next message.
- **A short secret.** A secret under six characters is kept and given to agents, but a chat cannot
  hide it without hiding ordinary words too; the page says so when one is saved.

## Names and sizes

- A name is letters, digits and underscores, not starting with a digit, at most 128 characters.
- Refused, ignoring case, because they decide where programs, homes and repositories are, what a
  shell runs before a command, or are Ghost's own: `PATH`, `PATHEXT`, `HOME`, `USERPROFILE`,
  `SYSTEMROOT`, `WINDIR`, `COMSPEC`, `SHELL`, `PWD`, `TEMP`, `TMP`, `TMPDIR`, `WSLENV`, `GIT_DIR`,
  `GIT_WORK_TREE`, `GIT_INDEX_FILE`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `PI_CODING_AGENT_DIR`,
  `GROK_HOME`, `CLAUDE_ENV_FILE`, `BASH_ENV`, `ENV`, `PROMPT_COMMAND`, `NODE_OPTIONS`, and every
  name starting `LD_`, `DYLD_`, `GHOST_`, `O7_`, `AURACODE_` or `AURA_`.
- **Sign-in names** (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `XAI_API_KEY`, `CLAUDE_CODE_OAUTH_TOKEN`
  and the others in `AGENT_SIGN_IN`) may be kept, for the person's own programs, but they reach
  only commands, never an agent's own process. A project's `ANTHROPIC_API_KEY` never turns Claude
  Code onto that key.
- At most 48 variables and 48 KB of names and values per project. Agents in WSL take at most 64
  variables and 64 KB from Ghost in all, and this leaves room for Ghost's own. The Variables tab
  says how many more fit once eight or fewer remain, and that the project is full when it is.
- A value cannot hold a null character.

## Where values are kept

- Every value is sealed with AES-256-GCM before it reaches the database, bound to its project and
  its name (so a sealed value cannot be moved to another project or name), under one random key
  per profile.
- The key lives in the system's secure storage (Windows Credential Manager, the macOS Keychain,
  the Secret Service on Linux), the same vault as agent accounts. The profile's
  `project-env.json` only names it. Uninstalling removes the key.
- Nothing in `aura.db` is plaintext. A key that is gone from secure storage leaves the variables
  unreadable; the page says so, and deleting them and adding them again starts over.
- No plaintext value goes into the workspace snapshot the window and the phone read, the remote
  wire, exports or logs. Only the person at this computer reads or changes them: no remote
  operation and no agent tool does. Agents learn names through `terminal_env`, never values.

## How agents get them

| Who | When | How |
|---|---|---|
| Claude Code on this computer | Before each of its commands | `CLAUDE_ENV_FILE` points at a script Ghost writes, which Claude Code runs before every Bash command. That script reads a second file with the values, which a change rewrites at once. |
| Every other agent | At its start | Its process's environment. When a variable changes, the agent starts again before its next message, resuming its session. |
| The agent terminal | At each command | Read as the command starts ([agent-terminal.md](agent-terminal.md)). |
| The person's terminals, Run, worktree setup | At their start | Their process's environment, before the worktree's ports (the ports win a clash). |

- **Claude Code's script.** Two files per start, outside every project, readable by this user only
  (0700 folder, 0600 files on macOS and Linux; the user's own AppData on Windows). Claude Code keeps
  the text of `CLAUDE_ENV_FILE` from its first command and runs that same text before each later
  one, so a change written there would never reach it: that file only reads the second, and the
  second holds the values. It reads the person's own `CLAUDE_ENV_FILE` first when they have one,
  then exports what is set; a variable removed is gone from the next command, since each of
  Claude's commands starts in a new shell. It is written whole each time, so Claude never reads
  half of one. Both files are removed when the session ends, and the folder is swept when Ghost
  starts and when it quits. Claude Code's PowerShell tool gets none of the values (it copies them
  only from a file of plain assignments); its Bash tool and the agent terminal get them all.
- **Starting again for a change.** Only right before the agent's next message, never mid-turn,
  and never while the agent has work running in the background or the chat is open in Terminal
  view: then it waits for the next message after that. Moving a chat to another project counts as
  a change.
- **The agent is told.** The next message carries one line naming what was added, changed or
  removed (names only, secrets marked), after the project memory, so the agent knows to use them.
  The first message of a session names what is set.
- **A project whose variables cannot be opened.** An agent does not start (the chat says why), so
  it never runs without secrets it was meant to have. A terminal, Run or setup starts without
  them.

## What a chat shows

A per-chat masker replaces each secret value of six characters or more with `[secret NAME]` in
everything the chat shows and keeps: the agent's messages and tool calls, permission cards, the
rows stored in the database, frames sent to the window and to the phone, the agent terminal's
output to the agent, and a Terminal-view session's handoff. A secret replaced or removed stays
hidden in a chat whose agent was given it, until Ghost quits: the agent still has it until it starts
again, and has read it either way. The protocol logs hide the same
values (those of twelve characters or more, the log redactor's floor) wherever a frame holds one
whole. The terminal panel is the exception: its tabs, the agent's included, show what a command
printed as it printed it, as the person's own terminals do, and keep none of it.

An agent's messages and thoughts arrive in pieces, and a secret can be split between two of them
(Claude Code sent one as three on 6 December 2026, so no piece held it whole). The end of a piece
that could begin a secret waits for the next piece, and shows when the text ends or the agent
moves on (a tool, a card, a question, the turn's end), so a reply can trail by those few
characters while it streams.

## Limits, told plainly

- Any command an agent runs can print a value. Ghost hides it in what it stores and shows, but the
  model has already read it.
- Claude Code's script holds values on disk while its session runs: owner-only, removed after.
- The protocol logs keep each frame as the agent sent it, so a secret the agent streamed in
  pieces stays there in pieces, and so does a debug bundle made from them.
- Ghost keeps no copy of a secret once it is replaced or removed, so after Ghost starts again it
  cannot hide one an agent repeats from its own history.
- Agents other than Claude Code get a changed variable in their own shell at their next message,
  not mid-turn. Through the agent terminal they get it at once.
- An agent other than Claude Code that is open in Terminal view keeps the values it started with
  until the terminal closes; the next message after that starts it again with the new ones.
- Variables are desktop-only: the phone shows neither them nor the project page.

## Verification

- `cargo test -p ghost-core project_env`: sealing round trip, a value moved to another project or
  name fails to open, refused names, sizes, the script (exports, unsets, the person's own first),
  the stub that reads it anew at each command (run in bash on Linux and macOS), the note, masking
  (a secret split between streamed pieces at every cut, one replaced or removed).
- `cargo test -p ghost-core normalize`: a reply streamed in pieces is masked whole, and what waits
  shows when the text ends, the agent moves on or the turn ends.
- `cargo test -p ghost-core project_variables`: after a change, an agent other than Claude Code
  starts again before its next message, resuming its session with the new value, and that message
  goes to the new start, never to the old process.
- `cargo test -p ghost-core agent_terminals`: commands get the variables at each call.
- `corepack pnpm --filter @ghost/desktop test -- projectEnv`: names, the Secret switch, `.env`
  reading.
- `corepack pnpm --filter @ghost/desktop test -- secretShapes`: each known key shape, built at run
  time (GitGuardian), and ordinary text that is not one.
- `node apps/desktop/scripts/check-project.mjs` (Chromium and WebKit, both appearances, axe): the
  Variables tab (add, replace, delete, a .env pasted, no secure storage, one filled button at a
  time), the header's and the heading's ways in, and the message box's + and pasted key.
- `?preview=project` and `?preview=composer-variables` in the desktop's dev server.
