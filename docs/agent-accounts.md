# Agent accounts

A Claude subscription has usage limits. When a chat reaches one, its work should not stop with it.
So Ghost lets a profile add more Claude Code accounts beside Claude Code's own sign-in. A chat
stopped at a limit then continues on another account, in the same conversation with all its
history.

## How Claude Code runs on an added account

Each added account is a token from `claude setup-token`. That command runs the same browser
sign-in as `/login`, prints a token valid for one year and saves nothing itself. Claude Code reads
the token from `CLAUDE_CODE_OAUTH_TOKEN` (the
[authentication docs](https://code.claude.com/docs/en/authentication), checked 2026-11-01).

Claude Code also supports separate `CLAUDE_CONFIG_DIR` folders, one per account. Ghost does not
use them: each folder has its own settings and session history, so a chat started under one account
could not resume under another. With a token, every account runs in the same configuration folder.
History, settings, MCP servers, plugins and skills are shared, and a switch is a restart that
resumes the same session id (`--resume`).

A start on an added account:

- **Sets** `CLAUDE_CODE_OAUTH_TOKEN` to that account's token.
- **Leaves out** the credentials Claude Code would prefer over the token:
  - `ANTHROPIC_AUTH_TOKEN` and `ANTHROPIC_API_KEY`.
  - `CLAUDE_CODE_USE_BEDROCK`, `CLAUDE_CODE_USE_VERTEX` and `CLAUDE_CODE_USE_FOUNDRY`.

  Without that, a key in the shell would quietly keep billing it instead.
- **Does not override** two things that still take precedence:
  - An `apiKeyHelper`.
  - A settings file's own `env` block.
- **Affects MCP servers** that Claude Code starts on that account: they do not see the variables
  that were left out either.

A start on Claude Code's own sign-in passes the environment unchanged, as before.

The token can only make model requests (the docs say so). On an added account:

- Remote Control and claude.ai connectors do not work.
- MCP servers configured locally work.

## Where things are kept

**`agent-accounts.json`** in the profile folder holds, per agent:

- The accounts: id, name and when each was added.
- The account new starts use.

It never holds a token.

**Tokens** are in the system's secure storage:

- Credential Manager on Windows; the login keychain on macOS; on Linux the desktop keyring, any
  Secret Service such as GNOME Keyring or KWallet, in its default collection.
- Without one (a Linux system running no Secret Service, for example) accounts cannot be added.

Details:

- Each token is one entry in the `auracode.agents.v1` service. Its name is a digest of the
  account's UUIDv7 id, so it names no account, email or folder.
- The sync key review (`auracode.sync.v1`) never sees these entries.
- **Removing an account** removes its token first. If that fails, the account stays listed so the
  removal can be retried.
- **Deleting all Ghost data, or uninstalling,** reads the account ids from every profile being
  deleted, then removes their tokens. A token that cannot be removed is named in the report.

Nothing logs a token. The session redactor gets each token as a secret literal, and its `sk-ant-…`
shape rule covers the rest. Commands never return a token, and errors never contain one.

## Choosing and switching

Claude Code's own sign-in (`/login`) is called **Main account** beside the added ones.

**In the composer,** a Claude Code chat shows the account it runs on, between access and the
model picker. Its popover opens on that account's usage (below), then lists Main account and every
added account, each with the window that limits this chat, then Add account and Manage (the Agents
page).

- **Choosing another account moves this chat to it.** The chat signs in with it from then on,
  whichever account its agent's other chats use, and its agent starts again on it, resuming the same
  session. A chat without a process only keeps the choice, so its next start uses it.
- **A running turn keeps its account.** A choice made during one waits: the chip says "After this
  turn" and the popover "Moves to Work when this turn ends." It applies as soon as the turn ends,
  however it ends (completed, stopped, or the agent's process ended). A second choice while one is
  on its way is refused.
- **The chip shows the chosen account at once,** marked "Starting…" until the agent is ready.
- **The chat is asked first.** Only once it accepts does the account also become the one the
  agent's new chats start on; a refused choice changes nothing. Other chats keep theirs.
- **A chat's own choice stays on this device.** It is kept per device and chat
  (`device/<device>/chat-account/<chat>`, `chatstore::ChatAccountRecord`), with the limit that stopped
  the chat and the prompt it held, so all three survive a restart of Ghost. Chats sync between
  devices; accounts and tokens never leave this one.

**On the Agents page,** Claude Code's details list Main account and the added accounts together.
The one new chats start on says "Used by new chats"; the others have Use. Added accounts have
Remove (it asks once more). Each row shows the account's usage.

**Add account** (from the composer, the limit card or the Agents page) is one Sign in:

1. The dialog suggests a name ("Account 2") and says that the browser approves whichever Claude
   account it is signed in to on claude.ai.
2. Sign in runs `claude setup-token` in the owned terminal sheet straight away.
3. Once the browser approves it, the token it prints is read off the rendered terminal (its screen
   and scrollback, so wrapping is already resolved) and goes to Rust and secure storage. The token
   is checked for the `sk-ant-oat` shape; an API key is refused by name.
4. Added from a chat, the chat moves to the new account at once.

When the token is not picked up, the dialog opens "Paste a token instead" with the token field; line
breaks a terminal copy adds are removed.

## Usage per account

Agents report the limit windows of the account they run on: Claude Code's `get_usage` gives its
session (5 hours), its week for all models and a week for one model (Fable's); Codex reports its
primary and secondary windows. The session records each report in a usage book per agent and
account, with when it came, so every account's usage shows, not only the one a chat runs on now.

- **Each window keeps what it limits** (`LimitWindow`: `kind` session, week, model or other, the
  `model` a model week is for, and whether Claude marks it `active`) and how near its agent grades
  it to its end (`severity`: normal, warning, critical). Claude grades every window, in its usage
  reply (seen in December 2026: a warning in the 80s, critical from about 93%) and per window in its
  stream (`allowed_warning` from 90% of the five hours, `rejected` when used up); Codex says only
  that a window is reached, which reads as critical. Older records without them still read, as
  normal. Claude's legacy reply is mapped only by keys Ghost knows; a spend cap it names by code is
  left out.
- **Reports merge by kind.** Claude's stream reports its two shared windows and `get_usage` every
  one: a window a report names replaces the known one of the same kind and model, and one it leaves
  out stays while its reset is ahead (`merge_limit_windows`). Fable's week no longer comes and goes.
  Within one period a window only fills, so a report grading it lower than a known report of the
  same period (reset times within a minute) keeps the higher grade: the stream warns later than the
  usage reply, and the colour would flicker between the two.
- **The binding window** (`binding_window`, TypeScript `bindingWindow`): the session and the
  all-models week always bind; a model's own week binds only a chat on that model. The chip's ring,
  its tooltip and its warning colour, the account rows and the order the limit card offers accounts
  in all follow it, so Fable's full week does not make an account look full to a chat on Opus. The
  warning colour shows once that window's agent grades it warning or critical, or it is full
  (`windowWarns`), so a chat near its limit sees it before the limit stops it. The
  chat's model is read from its Model option, including what Claude's `default` stands for.
- The profile keeps the book in `agent-usage.json`: percentages and reset times only, never a
  token, name or email. A removed account's usage is removed with it.
- **Meters** (`AccountUsageMeters`): each window named for what it limits ("5-hour session",
  "This week, all models", "This week, Fable only"), its share and reset, the binding one first, and
  when it was reported. Only the binding window warns, and from its agent's own warning on. An
  account row is one line: the binding window's share, or "Fable used up this week; other models
  available". The account popover, the Agents page and the chat's details panel use them; the chip
  reads them again whenever new limits arrive, and the details panel names the account and clears
  on a switch. Agents without added accounts, such as Codex, show their own sign-in's usage.
- An account no chat has run on yet shows no usage until one does. A usage check that starts
  Claude Code on an idle account is not built.

**When an agent reports its usage limit,** its driver passes it on as `DriverEvent::UsageLimit` with
its reset time. Claude Code 2.1.316 marks both its own limit message and the turn's result with
`"api_error": "usage_limit_reached"`; Codex sends `codexErrorInfo: usageLimitExceeded`, and the
reset is the fullest window Ghost knows for the account. A limit is read as the model's own
(`kind: model`) when the stored week of the chat's model is full and the shared windows are not.
Then:

- **The prompt is held.** The prompt the limit stopped goes back into the queue, held
  (`usage_limit`), and is listed there like any other, with the queue saying why it waits.
- **The process keeps running.** Waiting for the reset and pressing Send in the queue still works,
  and carries on where it stopped.
- **No assistant message.** The agent's limit text does not appear as one; the card carries it.
- **The chat shows the limit card**, which survives a restart of Ghost until the reset passes.

**The limit card** says the agent's words and when it resets, then the way on, in one click with
nothing to type:

- **Continue on {model}** (filled) when only the chat's model's own allowance ran out: the chat
  moves to another model of the same agent and carries on.
- **Continue on {account}** for each other account, the one with the most room first and filled;
  the main account is one of them when the chat ran on an added one. "Every other account is at its
  limit too" when they all are.
- **Continue with {agent}** when another agent is ready: the conversation is handed to it, with
  the held prompt as the first thing it is sent.
- **Add account…**, which moves the chat to the new account once it is added.

While the agent starts again the card is one live line ("Starting Claude Code on Work…", or
"Continues on Work when this turn ends."); a start that fails brings the card back with the reason,
and Retry on that account is then its filled answer.

**Continue on an account** (`chat_switch_account`, the chat actor's `ContinueOnAccount`):

1. The chat takes the account as its own and starts its agent again on it, resuming the same
   session. Every way a start comes back (a pending start, a wait for room, a start after a hold)
   uses the chat's own account, never the one its agent's new chats use.
2. The held prompt is swapped for a short continuation from Ghost ("Carry on with the request above
   from where you stopped"), which the transcript shows as a quiet line, "Carry on after the usage
   limit": Claude's limit result echoes the prompt's id, so the resumed session already holds the
   request. If the agent comes back with a new session instead, the original prompt goes in the
   continuation's place, so nothing is sent twice and nothing is lost.
3. Messages typed meanwhile queue after it, listed.
4. The limit is cleared once the agent is ready; a start that fails keeps it, and the card.

A switch never cuts a turn short. A chosen account whose token cannot be read fails the start, and
the error names the account. It never falls back to another account.

**Continue on another account by itself** (Settings > Agents, Usage limits; off by default, since a
second account may be a work account): when a limit is reached, Ghost moves the chat to the account
with the most room, as the card's filled answer would, and says so in a quiet line. It runs in
Rust, so a chat in the background and a Software Factory worker go on too. It stops at the card when
every account's binding window is at 95% or more, or when only the chat's model ran out.

**When Claude Code refuses an added account's token** (it expired a year after it was made, was
revoked, or was mistyped), the usual sign-in card would be wrong: its vendor sign-in signs in
Claude Code's own account. Instead:

- The message names the refused account.
- The card offers Continue on the other accounts, and Add account.
- The failed prompt waits, held.

The chat keeps the id of the account its last start used, so this works after the process stops.

**Switching agent after a limit** (the agent picker, or the card's Continue with): queued and held
messages go along. The dialog offers "Take them to Codex" (filled) or "Remove them". Carried messages
go at once: the new agent starts, the first of them takes the handoff and the rest follow in order,
with nothing more to type. The limit, the account, the hold and the old agent's status and windows
are cleared on the new agent. "After this turn" goes ahead when the
turn ends at a limit.

## Not covered

- **Codex accounts.** Codex keeps each sign-in's threads in that sign-in's home (`CODEX_HOME`).
  This install's thread store is a database of about 1 GB. A second Codex account could not
  continue a chat, so the Agents page says so, and Codex's limit card offers another agent or the
  reset.
- **Other agents.** They have no documented per-process token, so they have no added accounts.

## Verification

- **Rust:**
  - The account store: add, choose, remove, a missing token, damaged and newer files.
  - Token entry names.
  - The cleanup's account ids.
  - The Claude driver on the frames from a real 5-hour limit; the usage reply's kinds, model
    scopes and legacy keys; reports merged by kind; the Codex driver on `usageLimitExceeded`.
  - `binding_window` and `roomiest_account` (`ghost-protocol`, `session::agent_accounts`).
  - Session tests on scripted drivers (`crates/ghost-core/tests/session_accounts.rs`):
    - A limited chat holds its prompt, listed, keeps its process, then continues on another
      account: the restart has the token, has no `ANTHROPIC_API_KEY`, resumes the same session
      and sends the continuation once, not the prompt.
    - A new session after the switch gets the prompt itself.
    - A continue chosen mid-turn waits for the turn to end.
    - The limit card comes back after a restart of Ghost and continues from there.
    - Continuing by itself picks the account with room, and waits for the person when none has
      any.
    - A limit of the model's own week names the model.
    - A refused token names the account and offers no vendor sign-in.
    - A chosen account without its token never starts on another.
    - A stopped chat takes its account without starting, and its next start uses it.
    - Send after a limit continues where it stopped.
    - A Codex usage limit is reported with its reset and ends the turn as one.
- **`check-accounts.mjs`** runs the production components in Chromium and WebKit, light and dark,
  with axe:
  - The composer's account picker: switching an idle chat, a choice during a turn waiting for it,
    the popover's meters and each account's line.
  - Add account from the composer: one Sign in, the wrapped token picked up, the chat moved to it.
  - The paste fallback: a refused API key and a token broken over two lines.
  - The Agents page list: usage meters, Use for new chats, and Remove.
  - The limit card: an account at its limit (Continue on Work filled, Continue with Codex and Add
    account beside it), only the chat's model used up (Continue on Opus 5.5), the one live line
    while the agent starts again, and without secure storage (another agent or the reset).
- **Unit:** the token reader on wrapped, padded, redrawn and partial output; the shared accounts
  state; the usage book's per-account records across restarts; `bindingWindow` and the meters'
  words; the queue's wait words; the limit card's every state (`UsageLimitCard.test.tsx`: the
  agent's words once, the reset, another model, another agent when no account can take over, the
  live line, a failed start with its choices under the reason, the order of accounts).
- **Not covered:** no real token or Claude subscription was used, and a real usage limit cannot be
  made on demand: the switch is proven by the scripted session tests and the fixture checks. A real
  account switch is the owner's to try.
