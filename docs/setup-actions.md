# Explicit setup actions

## Native agents

The Agents and onboarding screens offer reviewed npm installation for missing Claude Code, Codex,
Pi, OpenCode 1 and Grok Build on Windows and macOS. The versions match the catalog's acceptance
pins: Claude 2.1.310, Codex 0.162.1, Pi 1.7.0, OpenCode 1.19.4 and Grok Build 1.0.97. These are
integration pins, not a claim that the full current milestone or every platform has passed
real-agent acceptance.

Reviewing an installation inspects only executable/package metadata. It does not install, sign in,
read npm configuration or read agent state. Rust resolves Node plus npm's actual `bin/npm-cli.js`,
checks the npm package name, and presents the exact program, argument vector and working directory.
The Start action refreshes detection and checks the reviewed paths, arguments and executable bytes.
It refuses an agent that is no longer missing. No shell shim, command interpolation, administrator
elevation or execution-policy override is used.

The explicit action runs npm in the existing owned, unlogged terminal. npm itself uses its ordinary
global prefix and configuration, and needs permission to write that prefix. A computer without a
usable Node.js gets Ghost's own first ("Ghost's own Node.js", below). Closing the sheet,
closing/reloading its page or reaching ten minutes stops only the owned installer tree. A failed or canceled installation can leave a partial npm package;
the app preserves npm's files and offers normal refresh/review instead of deleting them. Success
does not imply authentication or availability until detection has checked the installed agent.

Install sources checked 2026-10-26 and 2026-10-27:

- [Claude installation documentation](https://code.claude.com/docs/en/setup#install-with-npm)
  documents `npm install -g @anthropic-ai/claude-code` and its required optional native packages
  and postinstall step. Its install keeps lifecycle scripts enabled.
- [Codex 0.162.1 README](https://github.com/openai/codex/blob/rust-v0.162.1/README.md)
  documents `npm install -g @openai/codex` as a supported package-manager installation.
- [Pi 1.0.2 README](https://github.com/earendil-works/pi/blob/v1.0.2/packages/coding-agent/README.md)
  documents `npm install -g --ignore-scripts @earendil-works/pi-coding-agent`, requiring
  Node 22.19 or newer. Pi keeps that explicit script restriction.
- [OpenCode documentation](https://opencode.ai/docs) documents `npm install -g opencode-ai`,
  the package that carries OpenCode 1.x (1.19.4).
- [Grok Build enterprise setup](https://docs.x.ai/build/enterprise) documents
  `npm install -g @xai-official/grok` as xAI's npm distribution. The package is published and
  signed by xAI's own npm account (`xai-security`); 1.0.97 was its `latest` tag on
  1 December 2026, and the catalog still accepts 1.0.70 and later. It needs Node 20 or newer.

### What npm leaves, and how Ghost starts it

On Windows `npm install --global` puts only shell shims (`claude.cmd`, `codex.cmd`, `grok.cmd`)
on `PATH`. Ghost never runs a shim. It reads the package's `package.json` beside it, as data, and
starts the bin that names (`crates/ghost-agents/src/npm_entry.rs`):

| Agent | Package bin | What runs |
|---|---|---|
| Claude Code | `bin/claude.exe` | the executable itself, for the native driver and the ACP adapter |
| Codex | `bin/codex.js` | Node with that entry (native driver; the adapter still needs a `codex.exe`) |
| Grok Build | `bin/grok`, a Node script with no extension | Node with that entry; the file's first line must name Node |
| OpenCode | `bin/opencode.exe` | the executable itself |
| Pi | `dist/bundle/cli.js` | Node with that entry |

Until 1 December 2026 Claude Code and Codex were not looked up this way and Grok Build's
extension-less entry was refused, so each read "Not installed" or "Unavailable" after npm had
installed it.

Every path in the reviewed command takes its plain spelling. Rust's `canonicalize` answers
`\\?\C:\...` on Windows, and Node cannot start a main script spelled that way ("EISDIR: illegal
operation on a directory, lstat 'C:'"): the installation ended before npm ran.

### The real installation

`crates/ghost-agents/tests/real_install.rs` runs the reviewed command for every one-click agent
with an npm prefix, cache and home of its own, then asks detection for the agent and compares the
version. It downloads the packages, so it is ignored by default and CI runs it on Windows and
macOS (`ci.yml`, "Install each one-click agent for real and detect it"). Locally:
`cargo test -p ghost-agents --test real_install -- --ignored`, with `GHOST_REAL_INSTALL=pi,grok`
to run fewer. The fixture checks all passed while the Windows installation could not start; this
is the check that would have said so.

### Ghost's own Node.js

Codex, Pi, Grok Build, the ACP adapters and npm itself are Node programs. Before 4 December 2026 a
computer without Node.js (or with one too old for the agents) could not install or start them.
Now Ghost brings its own when it has to (`crates/ghost-agents/src/node_runtime.rs`):

- **When.** Only when the Node first on `PATH` is missing, older than 22.19, or has no npm beside
  it that Ghost can read. 22.19 is the highest floor among the packages Ghost installs (Pi 1.7.0
  declares `node >=22.19.0`; Claude Code `>=22.0.0`, the Claude ACP adapter `>=22`, Grok Build
  `>=20`, Codex `>=16`). A computer whose own Node is good enough never sees any of this.
- **What.** Node.js 24.23.0, an LTS release supported until April 2028, from nodejs.org: the
  `.zip` for Windows (x64, arm64) and the `.tar.gz` for macOS and Linux (x64, arm64). Linux takes
  the `.tar.gz` nodejs.org also publishes rather than the `.tar.xz`, so no xz decoder is needed.
- **Checked before anything runs.** The size and SHA-256 of each archive are written in Ghost's
  code, taken from nodejs.org's `SHASUMS256.txt` for that release. The download may only come from
  `nodejs.org` over HTTPS. It goes into a scratch folder, is checked against the pin as it arrives
  and again on disk, and is unpacked there by Ghost's own unpacker (no path or link may leave the
  folder). Only a complete, checked Node is renamed into place. A download that does not match is
  deleted and nothing is installed; nothing from the archive runs before that check.
- **Where.** `<data>/runtime/node/v24.23.0`, and npm's global prefix for agents installed with it
  in `<data>/runtime/npm`, so they outlive a newer pin. `<data>` is Ghost's data folder (the one
  holding `profiles`). Every environment Ghost resolves then puts these two first on `PATH` and
  sets `NPM_CONFIG_PREFIX`, so installs, adapters, npm-entry launches and the agents' own `node`
  all find the same Node. If the computer later gets a good Node of its own, that one is used
  again, and agents installed into `<data>/runtime/npm` stay findable at the end of `PATH`.
- **When it downloads.** Reviewing an installation (the review then names Ghost's Node as the
  program and says so in a notice), or starting an ACP adapter for the first time, where the
  chat's progress shows "Downloading Node.js 24.23.0 from nodejs.org for Ghost" and then each
  quarter. Detection never downloads. A failure reads, for example, "Ghost could not download
  Node.js 24.23.0: the download did not match the pinned checksum. Nothing was installed."

Who may do what: only Ghost writes under `<data>/runtime`, and only the pinned build. The pin
changes only with Ghost's own code, in a reviewed change that takes the new values from
nodejs.org. Ghost's command line (`crates/ghost-cli`) uses a Node the app fetched but never fetches
one itself.

Tests cover a refused hash mismatch and wrong length, the floor, the layout on each platform, and a
fake Node archive of each format unpacked and renamed into place, with no network. One ignored test
downloads the real pinned archive for the computer it runs on, unpacks it, runs `node --version`
and finds its npm: `cargo test -p ghost-agents --lib real_node -- --ignored`.

### After the installer ends

The sheet does not trust npm's exit code. It detects the agents again and says what it found:
the agent and its version, or that the installer finished and why Ghost still cannot start the
agent, or the exit code of an installer that stopped. Its filled answer is Done, or Try again
after a failure (a new review and a new terminal), with Close beside it. A row whose agent Ghost
cannot install shows its guide, and a row whose agent is broken shows See why, which opens the
reason and the choice of executable.

The other catalog agents keep their official guides, for these reasons:

- **Cursor**: the [CLI installation](https://cursor.com/docs/cli/installation) is a script
  (`curl https://cursor.com/install | bash`, `irm 'https://cursor.com/install?win32=true' | iex`)
  that fetches the latest build with no published checksum; there is no official npm package.
- **Hermes**: the [installation guide](https://hermes-agent.nousresearch.com/docs/getting-started/installation)
  offers a script or app installers with no version choice or checksum. Nous's PyPI package lags
  the GitHub releases and the docs do not mention it.
- **oh-my-pi**: its package declares the Bun runtime and its CLI starts with `#!/usr/bin/env
  bun`, so npm with Node cannot run it; its own installer fetches the script live.
- **OpenCode 2**: it ships as `@opencode/cli`, whose `opencode` command would collide with an
  OpenCode 1 install from `opencode-ai`, and its [documentation](https://opencode.ai/v2/docs)
  says Windows package managers are not supported (Windows uses a download).
- **Antigravity**: Google distributes a desktop app and an `agy` install script; neither offers a
  pinned version or checksum in the vendor's documentation.

### Discovering an installation added while Ghost is open

The installation observer refreshes the resolved environment before its 30-second metadata
check. Newly created known tool directories and changes to the Windows registry PATH or Unix
login-shell PATH can therefore become available without restarting Ghost. Executable probes run
only when installation metadata or saved choices change; running sessions keep their original
environment and executable. The agent list picks up background results on its regular refresh.

Cursor's official Windows installer places `cursor-agent.cmd` beside `versions/<build>/node.exe`
and `index.js` under `%LOCALAPPDATA%/cursor-agent`. That directory is a known tool location. Ghost
qualifies the `@anysphere/agent-cli-runtime` manifest and runs the bundled Node with its entry
directly. It does not execute the shell launcher. Version discovery is bounded, supports dated
and timestamped builds, ignores incomplete distributions, and confines runtime files to their
distribution. The vendor-named `cursor-agent` entry remains required; a generic `agent` executable
is not assumed to be Cursor. The [current installation guide](https://cursor.com/docs/cli/installation)
also documents the shorter `agent` alias. This adds discovery support, not automatic installation.

### Sign in

Sign in runs the agent's own documented login command for the detected executable, in the
owned terminal sheet. Pressing Sign in is the request, so the sheet starts the command without a
second Start (1 December 2026). Ghost never opens credential files, and the agent's flow (a
browser, a device code or a key prompt) happens in that visible terminal:

- Claude Code `claude auth login`, Codex `codex login`;
- Cursor `cursor-agent login` ([authentication](https://cursor.com/docs/cli/reference/authentication),
  which opens the browser);
- Grok Build `grok login` ([CLI reference](https://docs.x.ai/build/cli/reference));
- OpenCode `opencode auth login` (choose a provider, then sign in or paste its key);
- Hermes `hermes auth` (its interactive provider sign-in; `hermes login` was removed);
- Pi `pi auth login <provider>` (Pi 1.5.1 and newer), for the provider Pi starts with
  (`defaultProvider` in its settings). With no default provider Pi has no Sign in here, and a chat
  that finds no key shows a sign-in card naming the provider it needed ([pi.md](pi.md)).

oh-my-pi and Antigravity sign in inside their own interface (`/login`, or the first run), so Ghost
offers no Sign in for them and says nothing it cannot run. Status checks (Check sign-in) are
limited to the agents whose status commands report a coarse state without account data and change
nothing:

- Claude Code `claude auth status --json`, Codex `codex login status`;
- Pi `pi auth check --provider <provider> --json --no-refresh`, which prints `ready` or
  `not_ready` and refreshes nothing;
- OpenCode 1.x `opencode auth list` (4 December 2026, OpenCode 1.19.4). It prints how many saved
  credentials OpenCode has and how many provider keys it finds in the environment, with provider
  names but never a key. Ghost reads the two counts only. One or more reads as signed in. None does
  not read as signed out: OpenCode opens a session without any sign-in and offers its free models
  (checked from a scratch home over ACP), so the row says so instead of asking for a sign-in. Sign
  in (`opencode auth login`) adds a provider, and the sheet finishes when the count goes above
  zero. OpenCode 2.x is not checked: its commands were not verified.

The others have no such command, for these reasons:

- **Grok Build** (1.0.100) has `grok login` and `grok logout` and nothing that reports a sign-in;
  its sign-in lives in `~/.grok/auth.json`, which Ghost does not read. It needs none either: a
  session without a sign-in fails over ACP with "Authentication required" (-32000, recorded from a
  scratch home), which the chat already shows as its sign-in card, now with `grok login` as the
  terminal command.
- **Hermes** has `hermes auth status <provider>`, but it needs the provider from Hermes' own
  configuration, and it is not read-only: for some providers it repairs pooled sign-ins and retries
  pending account moves (`hermes_cli/auth_commands.py`, v0.23.6). Ghost does not run that in the
  background on someone's own Hermes ([hermes.md](hermes.md)). When Hermes answers a session with
  ACP's -32000, the chat shows the sign-in card with Hermes' own `hermes-setup` command, as for
  any ACP agent.

#### The sheet finishes by itself

A sign-in command can outlive the sign-in: Claude Code opens the browser and then waits at "Paste
code here if prompted", so a sheet that waited for the command to end looked stuck while the
person was already signed in (owner, 1 December 2026). Where the agent has a status command the
sheet now asks it every two seconds while the sign-in runs (`apps/desktop/src/lib/signInWatch.ts`):

- The first answer, taken as the command starts, is what the sign-in began from.
- When the answer turns to signed in, the sheet stops the command, says "You are signed in to
  <agent>." and puts the keyboard on Done.
- An answer that already said signed in at the start (expired credentials still count as present)
  proves nothing by repeating itself. Then the sign-in's own words on the screen ("Login
  successful", "Logged in as") are needed as well. Those words alone never finish the sheet: the
  status command is the authority.
- A command that ends by itself is checked the same way before the sheet calls it a success: a
  clean exit with the agent still signed out reads "The sign-in ended, but <agent> is still signed
  out." and offers Try again, a second sign-in in the same sheet.

An agent with no status command gets the sheet as before, judged by the command's exit code.

#### Where signed out shows

- **Setup and the Agents page**: the row says "Needs sign-in" and Sign in is its one action.
- **New chat**: choosing an agent asks its status command at once. A signed-out agent says so
  under the message box with Sign in on the same line, before a first message can fail.
- **A chat**: the card says the agent needs a sign-in, with Sign in as its one filled answer and
  Retry beside it. When the sheet closes on a sign-in that worked, the chat carries on by itself
  and sends what was held: nobody is asked to press Retry. The agent's own commands stay under
  "Sign in from a terminal instead", and show at once for an agent whose sign-in Ghost cannot open.

The sheet reports how its command ended to whoever opened it (`onClose(outcome)`), by a check where
there is one and by the exit code otherwise, so a caller never carries on from a guess.

Add account, for Claude Code's added accounts, runs `claude setup-token` in the same owned sheet,
after its separate Start. It prints a token the person pastes into the dialog, which goes to
secure storage. [Agent accounts](agent-accounts.md) has the rest.

Vendor authentication is a separate user action. Development tests
use synthetic packages, fake browser replies and a harmless local terminal child, never a real
sign-in command.
## Cloning a repository

Setup's first-project step and New project both offer Clone a repository. The person pastes an
address, chooses the folder it goes into and sees the exact command before anything runs:
`git clone --progress -- <address> <folder>`, with the Git executable found on this computer.

**Addresses.** Rust accepts `https://host[:port]/path`, `ssh://[user@]host[:port]/path` and
scp-like `user@host:path` (git@github.com:owner/repository.git); a pasted `github.com/owner/repo`
gets its `https://`. Everything else is refused with its reason in one sentence: `http://` and
`git://` are unencrypted, `file://` and local paths belong to Choose a folder, transports such as
`ext::` and `fd::` run commands, a user name or token in an https address would be stored in the
clone's configuration, `?` and `#` parts and GitHub pages inside a repository (`/tree/main`) are
not repositories, and hosts or paths that start with a hyphen could be read as options. The folder
name defaults to the repository's own (Git's choice) and must be one portable name.

**Checking is inert.** Every change to the form asks Rust again (typing waits 200ms) and Rust
answers with the first problem beside its field (address, folder, name or Git) or a review that
holds the exact program, arguments and destination for ten minutes. Answers for an older form are
dropped and their reviews released; each window keeps at most eight. No folder is created and
Git does not run until Clone.

**The person's own Git.** Git runs with the person's own configuration, credential helpers, SSH
keys and agent, exactly as in their terminal. Ghost never reads, stores or passes credentials.
It removes only the variables that would point Git at another repository (`GIT_DIR`,
`GIT_WORK_TREE` and the like) and sets `GIT_TERMINAL_PROMPT=0`, because no terminal is attached:
a helper with its own window (Git Credential Manager, the macOS keychain) still answers, and a
missing sign-in fails with a reason instead of waiting forever.

**The one folder Ghost owns.** Start creates the destination itself, atomically, so an
existing folder of that name, even an empty one, is refused and never reused. Git clones into
it. Progress streams from Git's `--progress` lines (stage, the whole clone's percentage and what
has arrived) through a long poll that answers at each change. Cancel, closing the form, the page
going away or quitting stops Git's whole process tree; only after the stop is confirmed does Rust
remove the unfinished folder, and only while the parent is still the chosen folder and the name
still holds the folder created at start. A failed clone is removed the same way, and keeps Git's
last eight lines (never logged) under a plain reason: sign-in, not found, untrusted SSH host,
unreachable server, full disk, path too long or unwritable folder. A finished clone is checked
to hold `.git` and becomes the project: at once in setup, through Create project in New project.
A clone still running after two hours is stopped. If Ghost itself ends mid-clone, the
unfinished folder stays. The clone form in onboarding and New project lists previous attempts
after restart, with the destination, Open folder when its identity is known, Retry in another
folder, and Dismiss notice. Dismiss removes only the recovery record. A missing, replaced,
linked or unavailable destination is never removed or reused by recovery. A completed clone
with its recorded directory identity and Git directory can enter normal project addition;
the destination is checked again when that action is selected. The notice stays until dismissed,
so a failed project-add step does not lose the existing clone.

Rust saves a versioned lifecycle record in `<data>/clones` before creating a destination, after
creation, after Git exits successfully, and on settlement. The record contains the validated
address, destination, directory identities and phase. Raw Git output, progress and environment
variables are never persisted there. Files are published atomically with synced contents and
read-back verification; Unix also syncs publication directories. Windows power-loss durability
has not been established. If journal publication fails, Git does not start or the completed
folder is retained with an explicit recovery error. Malformed records and unknown files stay
untouched until an explicit record-only dismissal.

The Git behavior follows the official [clone documentation](https://git-scm.com/docs/git-clone)
and [environment variables](https://git-scm.com/docs/git#_environment_variables). Rust tests
clone a local bare repository through a `file://` URL with an empty Git configuration (the form
itself refuses `file://`), fail on a missing repository, cancel against a server that never
answers, and remove a folder holding read-only pack files while keeping one put in its place.
