# Pi

Pi (`@earendil-works/pi-coding-agent`) runs in Ghost through its own RPC mode (`pi --mode rpc`),
driven by `crates/ghost-drivers/src/pi/`. Pi has no permission system of its own over RPC: it runs
every tool it is given. Ghost adds what is missing with two small extensions it hands every Pi
session it starts, and reads everything else from what Pi itself advertises. It detects features,
not versions, wherever Pi gives it a way to, and works with Pi 1.0.2 and newer.

| Extension | What it does |
|---|---|
| `pi/shared-mcp.ts` | Registers the MCP servers the person shares with every agent ([plugin-library.md](plugin-library.md)). |
| `pi/ghost-control.ts` | Asks before tool calls, keeps Plan mode, and takes Ghost's changes to both while Pi runs. |

## Access levels

The chat's access level works for Pi as for every agent:

| Level | What Pi asks about | What Ghost then does |
|---|---|---|
| Full auto | Nothing. | Nothing to answer. |
| Auto-edit | Every call that can change something. | Answers file edits (`edit`, `write`) itself; shows a card for commands and other tools. |
| Ask | Every call that can change something. | Shows a card for each. |

"Can change something" is every tool except Pi's `read`, `grep`, `find` and `ls`, and except an MCP
tool its server marks read-only (`readOnlyHint`, as Pi's own docs suggest for permission
extensions). The question is a confirm dialog of Pi's extension UI. Ghost turns it into its usual
approval card, tied to the tool's block in the chat, and sends the answer back. A command of
several lines says how many more lines it has, and a call whose arguments were too long to send
whole (over 16 KiB in one string) says it holds more than the card shows. Allow runs the call once. Deny, Stop, closing the chat, or no answer at all blocks it.

A change of level while Pi runs goes to the extension at once, as one of Pi's extension commands,
and counts only when the extension reports that it took the new level. If it does not say so in
time, the chat stops rather than run on a level nobody chose.

If Pi did not load the extension (an old or broken Pi), Ask, Auto-edit and Plan cannot start:
the chat says so before any prompt is sent. Full auto still works.

## Plan mode

The composer's Plan control is offered for Pi when the extension can keep it (it needs Pi's
`registerTool` and `setActiveTools`, there since 1.0.2). While the chat plans:

- Pi's `edit` and `write` tools are off, and any call to them is blocked.
- Commands and other tools are asked about, as under Ask. On Full auto Ghost lets a planning turn
  run commands, as it does for every agent; edits stay off.
- Pi gets one more tool, `ghost_submit_plan`, and is told to finish with it.

The plan arrives as Ghost's plan card. Approve carries it out (edits included, when the person
edited it): Plan mode ends and Pi's edit tools come back, in the same turn. Sending it back with a
note keeps Pi planning with that note. Declining without a note stops the turn.

## Sign-in

- A chat whose model has no key or sign-in (Pi's "No API key found for ..." or "No model
  selected.") shows Ghost's
  sign-in card instead of an error. It offers `pi auth login <provider>` for the provider the
  model needed (Pi 1.5.1 and newer), and Pi itself, where `/login` works on every version.
- When Pi starts with no usable model at all, the card comes before the first prompt.
- A sign-in that expired and that the provider refuses to renew ("OAuth refresh failed for
  openai: ... invalid_grant", or an HTTP 400, 401 or 403) shows the same card, for the provider
  Pi named. A renewal that failed on the way (offline, a timeout) stays an ordinary error, since
  trying again may work.
- On Windows the card writes its commands for PowerShell (`$env:NAME='value'; & 'program' ...`).
- Settings offers Sign in (`pi auth login <provider>`) and Check sign-in
  (`pi auth check --provider <provider> --json --no-refresh`) for the provider Pi starts with:
  `defaultProvider` in Pi's `settings.json` (in `PI_CODING_AGENT_DIR`, else `~/.pi/agent`). Ghost
  reads only that setting, never Pi's credentials, and the check prints none. With no default
  provider there is no Settings button; the chat's card still works.

## Updates

A Pi from its own installer (`~/.pi/agent/bin/pi`) updates with `pi update`, run as Pi's launcher
runs it (with its install root set). A Pi from npm keeps updating through npm.

## What else Ghost uses

- **`/compact`**: Ghost lists it and runs Pi's `compact` command, with any words after it as the
  focus of the summary. A Pi extension's own `/compact` takes its place when there is one.
- **Follow-up messages**: a message sent while Pi is busy with work of its own (an extension
  started it) waits in Pi's follow-up queue and is read when that work ends. If Pi's run ends
  just before it, Ghost takes it back and sends it again.
- **Session names**: a name Pi gives its session becomes the chat's title, unless the person named
  the chat.
- **The `editor` dialog** of another extension is a question with the editor's text shown. Typing
  replaces the text; an empty answer keeps it.
- **Status and widget lines** of extensions show in the chat's status row, as one plain line.
  Ghost's own status there comes first.

## Who may do what

| Who | May | May not |
|---|---|---|
| The person | Answer approval and plan cards, change the access level and the Plan control, stop the turn. | |
| Ghost | Send the extension its changes, which carry a secret made for that one Pi process. | Answer a question for the person beyond what the chosen level allows. |
| The model | Call the tools it is given. A call that needs approval waits for the person. | Change the level or the mode, approve its own calls, or reach Ghost's controls: it can only call tools. |
| Other Pi extensions | Ask their own questions, which Ghost shows as questions. | Ask in Ghost's name: a dialog with Ghost's title but not this process's secret is refused, and so is the call it asked about. |

The secret travels in an environment variable the extension removes as soon as it reads it, so
commands Pi runs never see it. Pi's other extensions run inside Pi with Pi's own rights; they are
the person's choice, as they are without Ghost.

The extension fails closed. A call it cannot ask about is blocked, a question that gets no answer
is a no, and when the extension itself fails, Pi blocks the call (Pi's documented fail-safe for
`tool_call` handlers).

## How it is checked

- `cargo test -p ghost-drivers pi::`: the driver against scripted Pi frames (`pi/tests.rs`).
- `node .github/scripts/pi-control.mjs --entry <pi's dist/bundle/cli.js> --extension
  crates/ghost-drivers/src/pi/ghost-control.ts`: the extension in a real Pi against the scripted
  model, playing Ghost's part. It needs a real Pi, so it is not part of CI; the daily harness watch
  runs it on the newest Pi ([harness-watch.md](harness-watch.md)). It passed on Pi 1.0.2, 1.7.0
  and 1.8.0 on 4 December 2026.
