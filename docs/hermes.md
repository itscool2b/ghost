# Hermes

Hermes Agent (Nous Research) is unlike the other agents Ghost runs. It is a standing personal agent with a home of its own (`~/.hermes`, and named profiles under `~/.hermes/profiles/<name>`), its own accounts and keys, memory, skills, plugins, scheduled jobs, and a gateway daemon that owns every session and reaches the person on Telegram, Discord and the rest. A Hermes chat in Ghost is that same Hermes pointed at a folder: Ghost starts `hermes acp`, which is a viewer of the person's gateway, so the chat uses their profile, their logins, their memory and skills, and lands in their Hermes history.

Hermes also ships a build nearly every day and a stable release every few days. This page says how Ghost stays working across that without anyone chasing it.

## Five rules

1. **Touch Hermes only through standards it cannot casually break.** ACP going in (the same server Zed, VS Code and JetBrains start), MCP coming out. Nothing else is on the path of a chat.
2. **Ask Hermes, never know Hermes.** What Ghost needs is read from what the running Hermes advertises, or from a command where Hermes reads its own files. Ghost detects features, never versions.
3. **Flip the direction.** What is built around Hermes lives on Ghost's side of the line: Hermes drives Ghost through Ghost's own tools (`docs/remote-sessions.md`), a contract Ghost owns.
4. **A robot meets every Hermes build before a person does.** The watch below.
5. **Every Hermes extra fails soft.** A command Hermes changed hides its one feature with one line. It never breaks a chat.

Three things were considered and turned down, and should stay turned down unless something here changes:

- **Hermes' own gateway protocol** (`hermes gateway attach`, `hermes-gateway-v1`), which its docs suggest for desktop hosts. It offers every feature, but it is private to Hermes and its own docs list breaks with no grace path.
- **A Ghost plugin written against Hermes' Python plugin API.** A second codebase against an API that moves. MCP and a skill reach as far with no code inside Hermes.
- **A pinned, bundled or separately homed Hermes.** It would fork the person's own Hermes, and a second home starts a second gateway (`docs/design/m1a.md`).

## The watch

`.github/workflows/hermes.yml` runs every day at 08:30 UTC, after Hermes' canary builds land, and by hand (`gh workflow run hermes.yml`, with `channel`). It runs on Linux against both channels, `stable` (the newest release) and `main` (the newest build). It costs no model spend and holds no secret.

For each channel it installs that Hermes with Hermes' own installer, points it at a scripted model, and checks four things (`.github/scripts/hermes-watch.sh`):

| Check | Script | What drift looks like |
|---|---|---|
| The commands Ghost runs outside a chat | `.github/scripts/hermes-commands.mjs` | `hermes plugins list --json` stops printing JSON, a session export loses a field |
| What Hermes advertises over ACP | `.github/scripts/acp-contract.mjs` against `.github/hermes/contract-<channel>.json` | a mode, a capability, a sign-in method or a slash command went or came |
| The free probe, through Ghost's own driver | `ghost-cli probe hermes` | a mode change no longer reaches Hermes, a stop leaves a process |
| The smoke scenarios, on the scripted model | `ghost-cli smoke hermes --scenario all --spend` | no permission card, an interrupt that does not cancel, a resume that loses the chat |

The scripted model (`.github/scripts/fake-model.mjs`) is an OpenAI-compatible endpoint that answers the smoke prompts from a table: it replies `ok`, calls the agent's own file-writing tool (read from the request, never assumed), counts slowly enough to interrupt, and so on. It also logs every request, which shows what Hermes really sends a custom endpoint. `--spend` is passed because the smoke command refuses to send prompts without it; nothing is spent.

The command check sorts each command into `used` (Ghost runs it today: a miss fails the run), `planned` (Ghost is about to rely on it: a miss is reported) and `info`.

### Three jobs, on purpose

- **tool** builds `ghost-cli`. It holds the build cache and runs nothing from Hermes.
- **watch** runs Hermes, inside a container. Hermes' installer and Hermes are upstream code, and code that runs on a runner itself can write that branch's build caches, which release builds restore. The container sees the repository (read-only), `ghost-cli` and one evidence folder, and nothing of the runner; the job has no secret and no right to write anything. What the container leaves is read as data, and links in it are removed before anything is kept.
- **report** writes the issue. It runs nothing from Hermes, and treats what the watch found as untrusted text: only ever inside a code block, cut to a limit, with a title that keeps version characters only.

The watch is Linux only for that reason: GitHub's macOS and Windows machines offer no such container, so Hermes' behaviour that is particular to those systems (its gateway's start on Windows, for one) is not watched.

### When the watch goes red

One issue labelled `hermes-watch` says what drifted, per channel. The same drift on the next day's build adds nothing to it; a different drift adds one comment. Then:

1. Read the issue's lines. `DRIFT contract gone: mode: dont_ask` names the fact; `DRIFT command plugins-list` names the command; `DRIFT probe 4 autonomy` names the probe step.
2. Download the run's `hermes-evidence-<channel>` artifact. It holds each command's full output (`commands/`), the protocol logs (`probe-data/`, `smoke-data/`), the scripted model's request log (`model.jsonl`), the processes Hermes left running (`processes.txt`) and the new contract (`contract.json`).
3. Fix Ghost if Ghost must change, following the five rules: prefer reading the new thing from Hermes over writing the new name into Ghost.
4. When the change in Hermes is one Ghost accepts, copy the artifact's `contract.json` over `.github/hermes/contract-<channel>.json`.
5. Copy what changed from the artifact's `fixtures/` folder into `crates/ghost-drivers/tests/fixtures/acp/hermes/<version>/`, so the driver's tests hold the new behaviour. Every run leaves each of its protocol logs there already curated, with its golden (`ghost-cli fixture` and `ghost-cli replay --update`, `docs/development.md`). The recordings of 0.22.5 stay beside those of 0.23: people run both.
6. Close the issue.

A drift on `main` only is a warning of what the next stable release brings. The two channels keep separate contracts for that reason.

## What the first run found (Hermes 0.23.5, 29 November 2026)

Ghost had last been checked against Hermes 0.22.5. The watch's first run, on 0.23.5 and on the build 617 commits after it, found:

- **The modes moved.** Hermes still sends the old mode list (`default`, `accept_edits`, `dont_ask`), and now also a Mode option, `edit_approval_policy`, whose values are `ask`, `workspace_session` and `session` under the same three names ("Default", "Accept Edits", "Don't Ask"). Ghost prefers an option over the old list and looked for the old ids in it, found none, and fell back to asking before every action: Full auto and Auto-edit stopped working. The names never changed, only the ids. Fixed the same day by rule 2: a mode whose id is not offered is now found by what the agent calls it (`mode_choice` in `crates/ghost-drivers/src/acp/options.rs`), so the next rename of an id needs no change.
- **Effort arrived.** Hermes now offers `reasoning_effort` (none to ultra), which Ghost shows with no change, because it reads effort from what the agent offers.
- **Every command Ghost runs still fits**: the plugin list (with one new field, `removed`), both session exports, the plugin and skill-source commands, `hermes auth`.
- **`hermes mcp add` asks a question** ("Enable all N tools? [Y/n/select]") and cancels without an answer, so anything that runs it must answer.
- **The gateway** runs as `python3 -m hermes_cli.main --profile default gateway run --quiet --idle-exit`, which Ghost's rule for sparing it still matches.
- **Profiles work as documented**: `hermes profile create <name> --clone --no-alias` asks nothing, and `hermes -p <name> acp` starts.

## What Ghost knows about Hermes, and where

Rule 2 is a direction, not yet the whole truth. These are the places that still hold a Hermes fact, each covered by the watch:

| Fact | Where | Watched by |
|---|---|---|
| The launch, `hermes acp`, and the gateway's process name | `crates/ghost-agents/src/catalog.rs` | probe (start, close), `processes.txt` |
| The mode ids behind Ask, Auto-edit and Full auto, followed by name when Hermes renames an id | `crates/ghost-drivers/src/acp/dialect.rs`, `options.rs` | contract, probe step 4, smoke `full-auto` |
| The plugin list's fields | `crates/ghost-agents/src/plugins.rs` | `plugins-list` |
| The session export's fields and flags | `crates/ghost-core/src/session/terminal_import.rs` | `sessions-export-*` |
| Plugin and skill-source commands | `crates/ghost-agents/src/config_vendor.rs` | `plugins-help`, `skills-tap` |
| The `mcp_servers` block of Hermes' `config.yaml`, in the block form | `crates/ghost-config/src/extensions.rs`, `crates/ghost-core/src/session/shared_mcp.rs` | `config-yaml-form`, against what `hermes mcp add` really wrote |
| The sign-in command, `hermes auth`, and the update command, `hermes update` | `crates/ghost-agents/src/maintenance.rs` | `auth`, `update-check` |
| Where Hermes' installer puts Hermes, and its release feed | `crates/ghost-agents/src/installation.rs`, `releases.rs` | `version`, the probe's `detect` |
| Hermes' home, and the profile it is set to (`active_profile`) | `crates/ghost-agents/src/hermes.rs` | `profile-active-path` |

One place deliberately stays a file read. Before a chat starts, Ghost needs the names of the MCP servers in Hermes' own configuration, to keep its own tools from colliding with them. `hermes config get mcp_servers --json` would give them with no knowledge of YAML, and the watch checks that it still does. But it means starting Hermes before every start, and printing values Ghost has no business reading. So Ghost reads the names from the file, in the one form Hermes writes, and the watch checks that form each day against what `hermes mcp add` wrote.

## Which Hermes

A Hermes chat in Ghost runs on whichever profile Hermes is set to. That choice is Hermes' own: `hermes profile use <name>` makes a profile the one every later Hermes command runs on, and `hermes acp`, which Ghost starts, follows it like the rest. A separate profile for coding, with its own memory and skills, is `hermes profile create coder --clone` and `hermes profile use coder`; the personal assistant on Telegram keeps the profile its gateway was started on.

Ghost has no setting of its own for this, on purpose. A profile picker in Ghost would be a second place to make a choice Hermes already keeps, and would bring Hermes' profile rules into Ghost (each profile has its own sessions, so a chat moved to another profile cannot continue its Hermes session). Rule 2 says to follow Hermes instead.

What Ghost reads beside the chat follows the same choice (`crates/ghost-agents/src/hermes.rs`): the names of Hermes' MCP servers before a chat starts, the Plugin library's Hermes inventory, and the home a reviewed plugin command is pinned to. Until 29 November 2026 those three read `~/.hermes` whatever Hermes was set to, so on another profile they read one Hermes while the chat ran on another. On Windows they read the wrong folder altogether: Hermes' installer keeps its home in `%LOCALAPPDATA%hermes`, not `.hermes` in the account's folder, so the Plugin library showed a folder Hermes never used and a plugin command acted on it.

The home is `HERMES_HOME` when set; otherwise Hermes' root home (`~/.hermes`, or `%LOCALAPPDATA%hermes` on Windows when it is there), and under it `profiles/<name>` for the profile named by the one line of `active_profile`. The watch sets a profile and checks that Hermes' own answer to "where are your settings" is the folder Ghost would read.

## Hermes drives Ghost

Rule 3 in practice. Settings, Remote access, Link a bot, with Hermes chosen, gives one command for a Hermes on this computer:

```
hermes mcp add ghost --command "<Ghost's program>" --args --ghost-bot-helper --link-file "<the link's file>"
```

It registers Ghost's own helper as an MCP server in Hermes. From then on Hermes has Ghost's tools (`inbox`, `chats`, `task`, `send`, `wait` and the rest, `docs/remote-sessions.md`), from wherever its owner talks to it: tell it on Telegram to fix a bug and it starts a Ghost task on its own branch, with a second agent's review; its scheduled jobs can queue work for tonight; and the agent that does the coding can be Claude Code or Codex as well as Hermes itself.

- **Local.** The helper reaches the running Ghost through its door on loopback. Nothing passes through the relay.
- **The address is not in Hermes' settings.** The helper reads it from a file Ghost keeps for that link (`apps/desktop/src-tauri/src/bot_link_file.rs`). Removing the link removes the file; renewing the link rewrites it, and Hermes notices nothing.
- **The same rules.** The link's level and its two switches decide what Hermes may do, checked on every call, exactly as for a link used over the relay.
- **Being told.** The call-back dialog makes the route's secret and puts it in the `hermes webhook subscribe` command, so Hermes can tell its owner when a chat is done without a secret being copied out of Hermes' files.

Nothing in this depends on a Hermes version beyond two commands, `hermes mcp add` and `hermes webhook subscribe`, and the watch runs the first in the exact shape Ghost gives and checks the second still takes a secret. Ghost does not run the command itself: a person pastes it, sees what Hermes lists, and answers Hermes' own question. Not yet run: a real Hermes calling a real Ghost through the door (the watch has no Ghost window to call).

## Updates

Ghost shows which Hermes is installed and which release is out (GitHub's latest release of `NousResearch/hermes-agent`, which is what Hermes' stable channel installs; the daily builds are prereleases and never count). For a Hermes that its own installer put there, Update runs `hermes update` in the terminal sheet after review, like every other agent's own updater. A copy Ghost cannot place is told to update the way it was installed.
