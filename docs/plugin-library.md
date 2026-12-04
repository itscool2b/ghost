# Customize

Customize, below Search and New chat, opens Settings on its Customize page, which Settings also
lists beside its other pages (it was called Plugins & MCP until 2 December 2026). The page is one
column: **Your agents**, then **Servers for every agent**, the MCP servers every agent shares.

## An agent's own settings are changed in the agent's own program

Owner, 1 December 2026: "the customize thing we got going on right it assumes the architecture of
these agents dont change. plugins break, mcps break, the UI is a mess". And on 2 December: "the
customize thing isnt intuitive enough ... whenever i try to open claude code or somerhign there it
errors like location changed ... just open a terminal and run the command for the harness".

So the page reads none of an agent's settings and has no forms of its own (`AgentCustomize.tsx`).
Each installed agent is a row in one card: its mark, its name and version, and at the right the
presses for what it has, as 28px pills:

- **MCP servers** opens the agent and types `/mcp` into it once it has drawn its prompt and gone
  quiet (`AgentTerminal.tsx`).
- **Plugins** does the same with `/plugin` or `/plugins`.
- **Open** just opens it.

The agent's own program opens under its row, in the page, not over it: a grey line saying what is
changed there is the agent's own, Close, and the terminal. One agent is open at a time. The person
changes what they want and closes it; a new chat uses the change, an open one after a restart.

- **Only commands that were seen get a press.** `apps/desktop/src/lib/plugins/customize.ts` lists
  a command for an agent only once it was seen in that agent: Claude Code's `/mcp` and
  `/plugin`, Codex's and Pi's `/mcp`, Grok Build's `/plugins` (it manages MCP servers with
  `grok mcp` outside a session). Every other agent gets Open, and `/` there lists what it has. A
  wrong command typed for the person is worse than none.
- **What runs** is what typing the agent's name in a terminal starts: its detected program (an
  npm shim through Node, never its shell script) with no arguments (Hermes: `chat`), in the
  folder the page names (below), with the person's environment (`maintenance::customize_command`,
  `SessionManager::prepare_customize`, the `agent_customize_start` command). The agent is
  detected again first, as for sign-in. Nothing is reviewed or hashed: those checks guard
  installs and updates, which replace files. Until 2 December this went through the reviewed
  recipes (`config_vendor`, kind `native`), whose hash refused any program over 256 MiB, and
  Claude Code (419 MB) and Codex (395 MB) are both over it: that was the "location changed"
  error. It has no time limit; closing it ends it.
- **Agents that are not here** are one line under the card ("Not on this computer: ...") with
  Install from Agents.

### Home or a project

Where the agent's program starts decides what it changes: in the home folder an agent keeps
what applies to every project, in a project's folder what applies to that project only (Claude
Code's project MCP servers in `.mcp.json`, for one). With projects, the head of Your agents has
**Home** and **Project** as one segmented pill and, with Project, the project's folder in a
dropdown (a project with several folders names each after it, "Site / api"; a worktree Ghost made is
not listed, and neither is a folder missing on this device), over one grey line saying what that
place holds. Customize opened from a project (the sidebar's Customize while a project or one of
its chats is selected) starts on that project's folder; otherwise it starts on Home. Without
projects there is nothing to choose and the agents open at home. The opened terminal says where
it opened ("Opened in Site / api.").

The page never sends a path. It names the folder by its ID (`agent_customize_start`'s
`folder_id`), and Rust (`SessionManager::customize_folder`) looks the ID up among Ghost's
projects, takes that folder's path on this device, checks it is a folder there now within the
folder check's short wait, and only then starts the agent in it. An ID Ghost does not keep, a
folder that left the disk, or a share that does not answer is refused and starts nothing.

What this replaced, on this page: the per-agent sections that listed plugins, marketplaces,
skills, commands, hooks and the agent's own MCP servers from its CLI listings and its files; the
menus that installed, updated, removed, enabled and disabled them through reviewed commands;
copying an item to another agent, with its history; the harness update line, which the Agents
page has; and, for 1 December only, a page for each agent with a tip to read and Open. Their
code went in December 2026 once nothing called it: `VendorDialog.tsx`, `LibraryItems.tsx`, the
renderer's `lib/config-vendor` and `lib/library`, the `config_vendor_*`, `library_*` and
`plugin_management_capabilities` commands, the reviewed vendor recipes
(`ghost-agents/src/config_vendor.rs`, `ghost-core/src/session/config_vendor.rs`), the
`management` field of each agent's listing, and ghost-config's copies (`copy.rs`, with its
journals and the MCP share). ghost-config keeps the inventory the plugin listings and shared MCP
read. The sections below describe the old page as it was.

Not built yet: taking the commands from what an agent advertises when it starts, in place of a
table.

### A chat still starts when the agent's files cannot be read

Ghost reads an agent's own MCP servers when a chat starts, to keep a shared server, and Ghost's
own tools (the browser, the phone, project memory, the game), from meeting one of the same name
(`ghost-core/src/session/shared_mcp.rs`). Until 1 December 2026 a chat whose agent's settings
could not be read whole lost Ghost's own tools, and one with shared servers was refused outright,
which is how a vendor reshaping a file became "MCPs break". Now no chat is refused, and what
loads depends on whose settings they are:

| What could not be read whole | Shared servers | Ghost's own tools | The chat says |
|---|---|---|---|
| The person's own settings for the agent, in their home (`~/.claude`, `~/.codex`, `~/.grok`, ...) | Load, checked against the names that were read | Load | The check was partial, and the agent decides between two servers of one name |
| The settings the project carries (its folder's `.mcp.json` and the like, `.cursor`, a `.grok` in it or above it) | Left out | Left out | Why, and that it runs with the agent's own servers |

**An agent that can say what it loads is asked as well.** Grok Build prints every MCP server it
discovers for a folder (`grok --cwd <folder> inspect --json`, about a tenth of a second): its own,
the project's, and since late November 2026 Cursor's and Claude Code's too, which Ghost's
reading of `~/.grok` never saw. For a Grok chat those names join the ones Ghost read
(`maintenance::own_servers`, names only). Three limits, on purpose:

- The answer adds names and never takes a check away. It stands in for the person's own
  settings; a project file Ghost could not read still keeps Ghost's tools out, whatever Grok
  said.
- The command runs in the home folder with the project as an argument, never inside the
  project, so nothing in a repository can be found and run in its place.
- A Grok installed through an npm shim on Windows is not asked (a shim hands its arguments to
  `cmd.exe`); Ghost reads its files, as before.

No other agent has such a command yet; the table above is for them.

The two are not treated alike because they are not trusted alike. The home's settings are the
person's own. A project's come with the repository, which may be someone else's: a file there
that Ghost cannot read but the agent can is something its author can arrange, and a server in it
named `ghost_browser` would then stand in for Ghost's browser tools without Ghost having seen it.
So that half fails closed: nothing of Ghost's loads beside settings it could not check.

The tradeoff on the soft half: a server with one of Ghost's reserved names in the person's own
unreadable settings is not seen, and could take the place of Ghost's tool in the agent's list.
It gains nothing Ghost holds, since Ghost's tools answer only Ghost's own helper and its
one-session token, which is never written to any settings file.

## How the page was before

Browser use, the universal plugin, has its own page: Settings > Browser. Each agent section showed
what that agent supports, read from the agent's own CLI where the CLI has a reviewed,
machine-readable listing, and from the agent's files where it does not. It also showed the
harness's update status. Every change ran the
agent's own reviewed command in a terminal after the person read it (see
[vendor-integrations.md](vendor-integrations.md)). Instruction files (`CLAUDE.md`, `AGENTS.md`)
left this surface for the separate Instructions surface. ghost-config keeps their inventory for its
other callers; its copy code went with the page in December 2026. The complete customization behavior is described in [desktop-customization.md](desktop-customization.md).

Plugins stay with their agent. Shared MCP applies to every compatible agent, or the ones a server is for, in the selected scope.
Everything here is this device's: nothing syncs between devices (Ghost's accounts and their sync
were removed on 16 November 2026; Claude Code and Codex sync plugins natively).

## Universal plugins

Universal plugins are Ghost's own, built in for every agent (owner, 9 November 2026: "a universal
plugin" that people cannot add or remove, on by default). Each has a switch and nothing else to
install: off turns it off for every agent and takes it out of the app. The first is Browser use,
the browser beside the chat ([plan](superpowers/plans/2026-11-09-browser.md)): the panel, Annotate,
and the `ghost_browser` MCP tools a native Chat session's agent gets, served by Ghost's own
executable (`--ghost-browser-helper --mcp`) over a per-session loopback grant, with its skill in the
server's instructions. Turned off, chats show no browser, sessions that start get no browser
tools, and a running session's tools answer that it is off. Its card also holds the browser's own
settings: saved passwords (WebView2's own manager, Windows only), browsing history and Clear
browsing data (history, cookies and site data, cached files and saved passwords; never the
person's own browser). The switches are profile preferences (`browser`, `browser_passwords`).
Agents never see a password: the page outline never shows a password field's value, and
`browser_evaluate` answers have the page's password values replaced (best effort: a value a
script changed past recognising, or sent off the page itself, is beyond what Ghost can check).

The second is Mobile, the device beside the chat ([how it works](mobile.md),
[plan](superpowers/plans/2026-11-21-mobile.md)): the Device pane, with an Android emulator of the
chat's own or a phone on a cable, and the `ghost_mobile` MCP tools a native Chat session's agent
gets, served the same way (`--ghost-mobile-helper --mcp`). It is Settings > Mobile, and its switch is
the profile preference `mobile`. Turned off, chats show no device, every device Ghost started is
stopped, sessions that start get no device tools, and a running session's tools answer that it is
off. Setting Android up, accepting Google's SDK licence and letting an agent use a phone are the
person's alone, in the pane: no tool does any of them.

The third is Game, the game beside the chat ([how it works](game.md),
[plan](superpowers/plans/2026-11-27-game.md)): the Game pane, where Ghost runs a Godot project out
of sight and shows it, and the `ghost_game` MCP tools, served the same way
(`--ghost-game-helper --mcp`). Unlike the other two, a session gets these tools only when its
chat's folder holds a game or the person turned Game on for the chat, so other chats carry none of
them. It is Settings > Game, and its switch is the profile preference `game`. Turned off, chats
show no game, every game Ghost started is stopped, sessions that start get no game tools, and a
running session's tools answer that it is off. Getting Godot, turning Game on for a chat, a window
of the game's own and Godot's editor are the person's alone, in the pane: no tool does any of them.

## Shared MCP

Ghost owns stable server IDs and immutable definition revisions. New definitions default to the selected
project, covering its folders and worktrees. All-projects definitions are optional. A project definition
with the same ID replaces the all-projects definition, including when the override is disabled.
Native server names are inspected before session launch. Conflicting names or an unreadable native
configuration require review; native files and homes are never rewritten by shared MCP. Agents whose
own MCP configuration Ghost cannot read (Antigravity, oh-my-pi), restricted fallback connections and
agents on another host start without shared servers, and their chat says which were left out.

Each definition is for every agent or only the agents chosen for it (owner, 6 November 2026). The
editor's Agents choice offers Every agent, which includes agents installed later, and Only the agents I
choose, a checkbox per agent with its mark: one not installed says so and can still be chosen, one
that cannot take shared servers (Antigravity, oh-my-pi) is shown but cannot be chosen, and an agent ID
this device does not know (chosen on a newer device) stays chosen under its ID. An empty choice cannot
be saved. Each server's row names its agents ("Every agent", or "Claude Code, Codex"). A launch takes
only the servers its agent is for, a connection such as Claude Code's ACP adapter counting as its agent,
so a server's name only has to be unique among the agents it loads into. Agents are stored as sorted
agent IDs, once each; changing them keeps the server's local credentials, and importing native servers
again keeps the agents chosen for them. A connection test from a chat whose agent the server is not for
says so. A definition for every agent omits the field; one limited to some agents carries it, and an
older build cannot read that definition from an export.

Until December 2026 an agent's own MCP server could also be shared with every agent from the old
page's item preview (Preview and copy, then Share with every agent). That press went with the page;
pasting the server's `mcpServers` entry into the import here does the same, with its values kept as
this device's local credentials.

CRUD, explicit Aura/native JSON import, portable export, local credential setup, enable/disable,
connection tests, session status, supported OAuth and idle restart are available from Shared MCP.
Native imports reject unknown vendor options rather than silently dropping behavior. Definition edits
use revision preconditions.

Definitions and local credentials are kept in the profile database. Credential values and OAuth
tokens never leave this device. Changing the executable, arguments, endpoint or credential
requirements clears previous local values. Export never contains credential values.

Each native generation receives an immutable effective snapshot. Codex uses `thread/start` and
`thread/resume` configuration, with thread-scoped status and OAuth. Claude uses `--mcp-config` alongside
native configuration, without `--strict-mcp-config`, and exposes native session status. Pi loads a scoped
extension and must acknowledge actual registration before user-defined shared MCP is considered loaded.
ACP carries definitions through session new/load/resume, checking advertised remote transports. Codex
and Pi support stdio and streamable HTTP; Claude additionally supports legacy SSE; ACP remote support
depends on its initialization capabilities. Restricted text fallbacks and remote hosts do not load
shared definitions. Unsupported management operations are reported explicitly.

Optional Ghost memory tools cannot turn missing transport support into a failed chat. Their omission
leaves visible reference context available. Reserved internal server names, including normalized aliases,
cannot be saved as user definitions. A native collision omits the optional helper with a notice.

A connection test performs a bounded MCP initialization handshake, not a tool call. Stdio uses an
explicit active native chat folder or the project's sole local folder; ambiguous folders require a
selected chat. Tests do not execute project-relative scripts from the home directory. HTTP redirects
are refused and matching JSON-RPC responses are required. A direct test is separate from an agent's
actual session status. Status/auth/restart operations require an idle chat with no queued messages or
pending approvals. Saved changes apply after restart; native OAuth and headers remain device local.

## What each agent supports and what feeds it

| Agent | Plugin system | Feature | Fed by | Why |
|---|---|---|---|---|
| Claude Code | Marketplaces | Plugins (installed and available) | `claude plugin list --json --available` | Documented JSON: `installed` with `id`, `version`, `scope`, `enabled`; `available` with `pluginId`, `name`, `description`, `marketplaceName`, `version`, `source`. Older builds print the installed array only, which is also read. |
| | | Marketplaces | `claude plugin marketplace list --json` | `name`, `source`, `repo` (GitHub only is shown; local paths are not). |
| | | Skills | `skills/` in `CLAUDE_CONFIG_DIR` (default `~/.claude`) | No CLI lists skills. |
| | | MCP servers | `mcpServers` in `~/.claude.json` | `claude mcp list` health-checks (connects to) every approved server, so it is never run. |
| | | Slash commands, subagents, hooks | `commands/`, `agents/`, `hooks` in `settings.json` | No listing command. |
| Codex | Marketplaces | Plugins (installed and available) | `codex plugin list --json --available` | Documented JSON with `installed` and `available` arrays (`pluginId`, `name`, `marketplaceName`, `version`, `installed`, `enabled`). |
| | | Marketplaces | `codex plugin marketplace list --json` | `marketplaces` with `name` and `root` (roots are not shown). |
| | | MCP servers | `codex mcp list --json` | It prints env and header values: only their names are kept, and the raw output is wiped after parsing. |
| | | Skills | `skills/` in `CODEX_HOME` and `~/.agents/skills` | No listing command. |
| | | Subagents, hooks | `agents/*.toml`, `hooks.json` | No listing command. |
| Pi | None (packages) | Packages | `pi list --no-approve` with `PI_OFFLINE=1` | Plain text under "User packages:" and "Project packages:"; private sources are shown as "Package N (private source)". |
| | | Skills, MCP servers, prompt templates | `skills/`, `mcp.json`, `prompts/` in `PI_CODING_AGENT_DIR` | `pi mcp list` starts every server, so it is never run. |
| OpenCode | Declared in config | Plugins, MCP servers, skills, commands, agents | `opencode.json` or `opencode.jsonc` (`plugin`, `mcp`) and the `plugins/`, `skills/`, `commands/`, `agents/` folders (and their singular forms) in `$XDG_CONFIG_HOME/opencode`, else `~/.config/opencode` | OpenCode installs npm plugins with Bun whenever it starts, and `opencode mcp list` checks each server's connection, so no OpenCode command is run for inventory. Configuration sync does not cover OpenCode. |
| Grok Build | Marketplaces | Plugins (installed and available) | `grok plugin list --json --available` | One array; `status` "available" is a marketplace entry, anything else installed ("disabled" off). |
| | | Marketplaces | `grok plugin marketplace list --json` | `name`, `kind` and `source.url` (a GitHub address shows as owner/repo; others do not). |
| | | MCP servers, skills | `~/.grok/config.toml`, `skills/` | No listing command that leaves servers alone. |
| Hermes | Catalog and skill sources | Plugins (installed) | `hermes plugins list --json` | `name`, `status`, `version`, `description`, `source`. `hermes plugins browse` prints no JSON, so the catalog is not listed. |
| | | Skill sources (taps) | `skills/.hub/taps.json` in `HERMES_HOME` | `hermes skills tap list` prints a table; the file it writes holds `taps[].repo`. |
| | | MCP servers, skills | `config.yaml` (documented block-map form), skill folders | |

Cursor adds reviewed `~/.cursor/mcp.json`, command/agent/hook and skill inventory. These readers
retain names and credential field names only and execute no server. Hermes' richer YAML forms require
native review. Cursor, Antigravity and oh-my-pi have explicit unavailable plugin listings where no
interface is qualified. The page never treats an unsupported API as a successful empty live listing.

Adding a marketplace sits in each Marketplaces section ("Add skill source" for Hermes) as well as the
agent's menu. Claude Code, Codex and Grok take a GitHub `owner/repository`, an `https` Git address
without credentials, query or fragment, or an existing absolute local folder, never a network or device
path; each vendor's own `plugin marketplace add` runs after review. Hermes skill sources are GitHub
repositories (`hermes skills tap add`). Grok installs plugins from a source (`grok plugin install`),
not by a marketplace entry's name, so an available Grok plugin offers Install in Grok, which opens its
CLI; its marketplaces update and remove by name, which may hold spaces ("xAI Official"). Hermes installs
a catalog name, `owner/repository` or Git address and updates, removes, enables and disables by name.

The backend publishes versioned management capabilities. The renderer offers only the reviewed
operations in that response. Claude, Codex, Pi, Grok Build (1.0.70 or later) and Hermes have their
supported plugin, package, marketplace or skill-source operations. Installed OpenCode, Hermes, Cursor
and Grok also have named native customization routes, using a reviewed interactive terminal rather than
invented common management flags. The available native screens remain
agent-specific.

Sources, checked on 2026-10-28 against the installed CLIs' `--help` (Claude Code 2.1.312, Codex
0.162.1, Pi 1.0.2) run with every config home pointed at a temporary folder, and against the vendors'
documentation:

- Claude Code: [Install and manage plugins](https://code.claude.com/docs/en/discover-plugins)
  (`claude plugin list`, `claude plugin marketplace list`, scopes, adding marketplaces),
  [Plugin manifest reference](https://code.claude.com/docs/en/plugins-reference) (components and
  where they live), and `claude plugin list --help` (`--json`, `--available`).
- Codex: [Codex CLI commands](https://learn.chatgpt.com/docs/developer-commands?surface=cli)
  (`codex mcp list --json`, `codex plugin list --json --available`,
  `codex plugin marketplace list --json`).
- Pi: `pi --help`, `pi list --help` and `pi mcp --help` (Pi 1.0.2).
- OpenCode: [CLI](https://opencode.ai/docs/cli/), [Plugins](https://opencode.ai/docs/plugins/) and
  [Config](https://opencode.ai/docs/config/).
- Shared session setup: [ACP session setup](https://agentclientprotocol.com/protocol/v1/session-setup),
  [Claude CLI](https://code.claude.com/docs/en/cli-reference), and
  [Pi 1.0.2 MCP](https://github.com/earendil-works/pi/blob/v1.0.2/packages/coding-agent/docs/mcp.md).
- Additional inventory: [Cursor MCP](https://prod.cursor.com/docs/mcp),
  [Grok MCP configuration](https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-pager/docs/user-guide/07-mcp-servers.md),
  [Hermes MCP](https://github.com/NousResearch/hermes-agent/blob/main/website/docs/user-guide/features/mcp.md)
  and [Hermes skills](https://github.com/NousResearch/hermes-agent/blob/main/website/docs/user-guide/features/skills.md).

`apps/desktop/scripts/check-native-mcp.mjs` records native protocol evidence separately from browser
fixtures. The isolated Windows run initialized installed Codex 0.162.1 and Claude Code 2.1.312, each
reporting the local synthetic MCP connected with one tool. Pi 1.0.2 initialized RPC and acknowledged the
actual scoped extension registration. It used empty temporary native homes, copied no credentials,
sent no model prompts and performed no OAuth flow. This is protocol qualification, not release or visual
acceptance. Browser fixture results and light/dark captures are recorded separately by
`check-shared-mcp.mjs`.

## How listings run

`ghost-agents::plugins` holds the reviewed recipes. Each command runs through the same bounded helper
launch as version probes (`run_helper`): the detected executable (npm shims resolved to their entry),
the resolved environment, the home folder as its working directory, `NO_COLOR=1`, a 20-second
timeout that kills the tree, and at most 6 MB of output. A command that fails, times out, prints too
much or prints something unreadable fails only its own feature: the section says why in one line and
keeps the last cached rows and the agent's file entries. Nothing is installed by a listing.

Opening the page first publishes every supported agent section from cached detection, cached listings
and the file inventory through a typed Tauri channel. These sections are usable before any listing
starts. Detection still in progress is shown as checking. Listing jobs then publish each completed
provider independently, with at most two providers working at once. Commands within one provider run
in sequence, and overlapping requests share that provider's listing work.

Listings are cached per agent with the installed version they were read from. A different installed
version (an update through Ghost or any other channel, seen by
detection) reads the listings again and the section says "changed from A to B, so its plugins were
read again". Refresh keeps the current rows visible while it reprobes the supported providers and
reruns their listings. A slow provider's detection or listings do not hold up another provider's
completed section. The section shows "Updated <time>".

If the refreshed provider no longer has an installation, its old CLI listings and timestamp are
invalidated and the section uses the current file inventory. Reopening keeps that unavailable
installation state. A failed listing command on an installed provider still retains cached rows
with its failure warning. An older missing-installation result cannot erase a newer reinstalled
provider result: admission also validates the provider's detection generations.

A newer refresh generation cancels the previous request. An installation or configuration selection
change prevents older provider jobs from replacing the current cache. Listing admission validates
the configuration revision captured before resolving the connection and installation; a selection
change in that gap retries resolution. Profile switches pause library admission before draining
their command leases, so even an already admitted command cannot register late helper work. The
pause lasts through the switch or recovery attempt and reopens the current profile if the attempt
fails or is abandoned. Successfully retired managers remain shut down. Shutdown cancels owned work.
The renderer ignores callbacks and replies after a newer request or unmount, including development
StrictMode remounts. These lifetime checks do not move listing or inventory decisions out of Rust.

A controlled Windows run using temporary homes and fake CLIs measured cold first usable sections
at 648.9763 ms, the fast provider at 1.1081209 s while Claude remained blocked, and all finished at
1.2424665 s. Warm first usable sections took 2.5796 ms and all finished took 3.0168 ms. The fixture
adds a 100 ms delay to Codex and releases Claude only after Codex publishes. These are fixture
measurements of the core stream, not timings promised for installed vendor CLIs.

## Harness status

Detection computes one status per agent (`ghost-agents::harness`) from the version probe and the
existing release checks: not installed; checking (detection or the first release check is running);
up to date; update available (with the version, on the agent's section and as a calm line on the
Agents page, both with the existing reviewed Update); unknown (offline, no release source for the
installation's channel, or release checks off; the installed version is still shown); and failed
(the binary did not pass its version check, with the reason). Volt marks only an available update.

## Checks

- Rust: `cargo test -p ghost-agents --lib`, `cargo test -p ghost-agents --test plugins`
  (fake CLIs that answer only from `fake-listing.json` in the temporary home named by
  `CLAUDE_CONFIG_DIR`, `CODEX_HOME` or `PI_CODING_AGENT_DIR`), `cargo test -p ghost-config --test
  extensions`, `cargo test -p ghost-core --lib plugin_library`, `cargo test -p ghost-core --test
  plugin_library -- --nocapture` (controlled delayed
  fake CLIs measure cold/warm first usable and all finished latency, initial sections before any
  CLI listing, fast providers before blocked ones, refresh detection, cancellation and explicit
  unsupported inventory). `ghost-agents --test plugins` also verifies the two-provider limit,
  per-provider singleflight, failed refresh retention and stale installation generations.
- Vitest: `src/components/library/PluginLibraryScreen.test.tsx`, `src/lib/plugins/format.test.ts`,
  `src/lib/plugins/loading.test.ts` (progressive updates and request/unmount lifetime).
- Browser: `node apps/desktop/scripts/check-plugin-library.mjs` (Chromium and WebKit, axe) and the
  layout probe's `plugins`, `plugins-pi`, `plugins-update`, `plugins-failed`, `plugins#plugin-menu`
  and `plugins#plugin-item` views.
  The progressive fixture holds completion until the browser releases each provider, then sends
  callbacks after unmount. The menu probe waits for the actual menu's first item to receive focus.
  These checks run in the existing manually dispatched CI workflow; Rust integration tests are
  included by `cargo test --workspace` and frontend tests by the existing Vitest run.
