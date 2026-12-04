# Owner requests, 1 December 2026

Fix setup and sign-in, rebuild switching, project memory in chat, Customize, Grok Build with
Cursor, Pi, the Device pane and the small surfaces, and put the relay behind accounts with a paid
plan. The owner asked for all of it in one message and approved this plan the same day. The plan
is below as approved; what has merged is in the log that follows.

## Log

| Milestone | Status |
|---|---|
| M1. Setup installs that work | **#253.** The installer's paths, npm installs of Claude Code, Codex and Grok Build detected on Windows, the sheet says what was installed, rows with nothing to press got Guide and See why, and a test that really installs each agent on GitHub's Windows and macOS machines. **Not built:** Ghost downloading Node for a computer that has none (pins and layout are in "Found while building"). |
| M2. Grok Build and Cursor | **#255, #260, #261.** The plan's premise was wrong (see below): there is no unified 2.x. What is real is built: a Grok chat asks Grok which MCP servers it loads, since it now takes Cursor's and Claude Code's; Customize names `/plugins` for it; the install pin is 1.0.97; a daily watch with no account compares what its ACP server advertises. **Not built:** a sign-in status for Grok (its ACP `initialize` offers `cached_token` only when signed in, but it exits when its input closes, so the check needs a held-open pipe), and driver fixtures recorded from a real session. |
| M3. Sign-in that explains itself | **#254.** The sheet finishes by itself when the agent's status says signed in, a chat carries on after a sign-in, New chat says an agent is signed out. **Not built:** status for agents other than Claude Code and Codex. |
| M4. Switching agents, and project memory in chat | **#256, #257.** Memory is one line under a message, opened as text and a list, and no longer leaks into handoffs, previews and titles. Switching is one step with Undo, and asks only when the agent is working. **Not built:** an agent pill of its own, switching from Terminal view, and moving memory out of the stored message text (it is still parsed back out). |
| M5. Pi | **#260, #263.** Install pin moved to 1.7.0 on evidence (same commands, same events for a text turn and a tool turn, Ghost's extension registers), and the daily watch runs two whole turns of the newest Pi against the scripted model for nothing. **4 December, on `codex/everything-pi`:** approvals (Ask and Auto-edit) and Plan mode through Ghost's control extension, `pi auth login`/`pi auth check` for Pi's default provider and the sign-in card for a missing key, `pi update` for Pi's own installer, `/compact`, follow-ups, the editor dialog and extension status lines ([docs/pi.md](../../pi.md)). Session names already reached the chat title. |
| M6. Customize around each harness's own CLI | **#255.** Each agent's page opens its own program in a terminal with the command to type; the per-agent forms are gone from the page; a chat keeps Ghost's tools when the person's own agent settings cannot be read, and leaves them out when a project's cannot. **Not built:** opening an agent in a project's folder, tips read from the commands an agent advertises at start, deleting the unused forms and their Rust. |
| M7. A smooth Device pane | **#258.** The emulator draws on the graphics card with a fallback, the pane paints the newest frame once per frame of the window, the video is 1280 at 6 Mbit/s. **Not built or measured:** frames a second before and after, backpressure with a fresh key frame, input changes, anything for the iPhone simulator beyond the painting. |
| M8. The small neglected surfaces | **#261, #262.** The project dialog's default model and Create reason, the removal dialog and the removed list, the window failure screen, four unlisted shortcuts, the last native select. **Not built:** the rest of the audit (the command palette's rows, the chat row menu, the export and debug bundle dialogs, Clear data, Profiles, the sidebar's empty state) and the stricter style lint. |
| M9. Accounts, the 3-connection limit, and Ghost Plus | **#259**, the relay half only, off until keys are set: entitlements, the account's slots, paused links. **Not built:** the site's account API (email code, tables, entitlement signing, payment webhooks), the desktop's account client and Settings > Account, the pricing page, the Terms and Privacy text, the rollout. Waits on the owner: a payment account, and approval of the legal text. |

### Found while building

- **M2, 1 December: the premise was wrong.** The plan said Grok Build 2.0 "unified" had merged
  Cursor's CLI. It has not: npm's newest Grok Build is 1.0.97 (1.0.98 on the alpha channel), and
  `cursor-agent` is still its own program. What changed is that Grok Build's installer now also
  puts an `agent` command beside `grok` (the same program, Cursor's command name), it has a
  `worker` command for Cursor's cloud agents, and it reads Cursor's and Claude Code's MCP servers,
  skills and hooks. Its ACP session has no modes and needs no `authenticate` call when a token
  is cached. All of this was read from the installed program (docs/harness-watch.md).
- **M7.** The owner's emulator log said `OpenGL ES Translator (Google SwiftShader)` on a computer
  with a GeForce RTX: with no window and no `-gpu` argument the emulator picks its software
  renderer. Started read-only with `-gpu host` it said `NVIDIA GeForce RTX 5080`.
- **M5.** Pi takes any OpenAI-compatible endpoint as a provider, so a whole Pi turn can be run
  against `.github/scripts/fake-model.mjs` for nothing. That is how 1.7.0 was compared with 1.0.2.
- **Three security reviews of this work were right**, and changed it: a project's unread MCP
  settings must keep failing closed; a vendor program is never run with a repository as its
  working folder (the folder is passed as an argument); an agent's own answer adds names to a
  check and never removes one.
- **M1, 1 December.** Reproduced on Windows 11 with Node 24.15: `node "\\?\C:\Program
  Files\nodejs\node_modules\npm\bin\npm-cli.js" --version` ends with "EISDIR: illegal operation on
  a directory, lstat 'C:'", and the same file under its plain spelling prints npm's version. So
  every one-click installation on Windows ended before npm ran.
- **M1.** Grok Build's npm package declares `bin/grok`, a Node script with no extension, which
  the entry resolver refused: an npm-installed Grok Build read "broken" on Windows. Claude Code's
  package declares `bin/claude.exe` and Codex's `bin/codex.js`; neither was looked up at all, so
  both read "Not installed" after a successful npm installation.

## The plan as approved

## Context

The owner listed ten things. Exploration found a concrete cause for most of them, read from the code and not yet reproduced on a machine:

- **Setup installs fail on Windows.** `crates/ghost-agents/src/installer.rs` (70, 75, 155, 157) hands Node `\\?\C:\...` paths from `fs::canonicalize`. The codebase already documents that Node cannot start from such a path (`npm_entry.rs:149-168`). And when npm does succeed, Claude Code and Codex are still "Not installed" because detection demands `claude.exe`/`codex.exe` and npm only makes `.cmd` shims (`probe.rs:78-111`). Ghost also never brings Node itself.
- **Sign-in hangs.** The sign-in sheet (`TerminalSheet.tsx`) finishes only when the vendor's process exits. Claude's CLI keeps waiting at "Paste code here" after the browser already signed in. Nothing polls sign-in status, though `agent_auth_status` exists.
- **Grok Build 2.0 "unified" (30 Nov 2026) merged Cursor's CLI into Grok's.** Ghost's Grok entry requires major version 1 and its Cursor entry requires a `2026.x` version, so on an updated machine both probably show as broken (`catalog.rs:309-328`, `probe.rs:645-660`).
- **Project memory is stored inside the user's message text** and split back out by the UI. It leaks raw into handoffs, the Edit/Retry dialog, history previews, chat titles and exports.
- **Customize depends on parsing each vendor's files.** If that parsing fails at launch, a chat loses all of Ghost's own tools (`shared_mcp.rs:133-143`).
- **The Device pane** streams 1600 px, 8 Mbps, 60 fps video to a pane 320 to 440 px wide, with two IPC hops and a React re-render per frame and no way to drop frames when the page is behind.
- **The relay knows nothing about accounts.** Accounts were deleted on 17 Nov 2026 and the Terms, Privacy Policy and website all say there is no account and no payment.

Outcome wanted: all of it fixed and finished to the Main look standard, nothing existing broken, shipped as a series of pull requests that each stand alone.

## Decisions I made (say so at approval if you disagree)

1. **What counts as a relay connection:** one paired device (browser or iPhone), one bot link, or one automation address. The limit is how many exist at once on the account across all its computers. Removing one frees its slot at once. Hermes/OpenClaw on the same computer through the local door never touch the relay, so they are free and need no account.
2. **Plans:** Free = 3 connections. **Ghost Plus = 25 connections, $5 a month or $48 a year.** Up to 5 computers per account.
3. **Auth:** our own, in the site Worker on the existing D1 database. Email plus a 6-digit code typed into the app. No Clerk: it adds a third-party script, a browser round trip and a data processor, and the email-code code already exists in git history (`22220107^:apps/api`). Sign in with GitHub can be added later (the schema leaves room).
4. **Payments:** Polar as merchant of record (it handles sales tax and VAT), hosted checkout opened in the browser, so no card data and no third-party script on our pages. Stripe is the alternative if you prefer lower fees and handling tax yourself.
5. **Enforcement is on the relay, not in the app**, because the app is open source. Honest limit of what can be enforced is stated in M9.
6. **Customize:** per-harness plugin and MCP editing moves to the harness's own CLI in an embedded terminal, as you described. I keep three things that no vendor CLI offers: servers shared with every agent, Instructions, Project memory. Ghost's own tools (browser, phone, memory, game) keep being injected and stop depending on vendor file parsing.
7. **Cursor becomes Grok Build** in Ghost: one harness, `cursor-agent` recognised as the same program. Old standalone Cursor installs keep working as they do today.
8. **Ghost brings its own Node when the computer has none** (pinned version, checksum verified, kept in Ghost's data folder, used only for installing and running npm-installed agents).

## Order and shape

Nine milestones, one or more pull requests each, on `codex/` branches from `origin/main`. Bugs that hit everyone go first; the relay goes last because it needs a 30-day notice and your payment account. Each app PR carries its changelog line, version bump, tour stop where something visible is added, and is looked at in both appearances before merge. Heavy builds and tests run on GitHub's runners; I report the bill each run. Publish waits for your approval.

---

## M1. Setup installs that work

**Changes**
- `crates/ghost-agents/src/installer.rs`: strip the verbatim prefix from node, npm entry and folder paths (reuse `plain()` from `npm_entry.rs`). Test that the planned argv never contains `\\?\`.
- `probe.rs`, `candidates.rs`, `npm_entry.rs`: resolve npm shims for Claude Code and Codex the way Grok, OpenCode and Pi already are (add their packages to `npm_entry::package`), so an npm install is detected.
- **Node:** new `crates/ghost-agents/src/node_runtime.rs`. When `find_exe("node")` fails, or npm's layout is not one Ghost can read (Volta, Scoop, fnm), the review sheet offers "Ghost will download Node 22 for its own use" (pinned version, SHA-256 checked, unpacked under `<data>/runtime/node`). Enforce the Node floor that is today only a notice (`installer.rs:110`).
- Refresh the pins in `installer.rs::package()` to current releases after checking each against the real CLI (Pi and Grok are covered in M2 and M5).
- **After the install:** the sheet runs detection itself and says what it found ("Claude Code 2.1.x is ready" or "Installed, but Ghost cannot find it: <reason>"), with **Done** and **Try again** (`TerminalSheet.tsx:331` leaves a dead disabled button today). Stop swallowing refresh errors (`appStore.ts:319`).
- **Rows that are dead ends** (`AgentRow.tsx:522-535`): a broken agent gets a visible **Repair** (reinstall or choose executable), a guide-only agent gets a visible **How to install**. Hide Install on Linux where it is unsupported.
- Stop re-probing every agent before starting (`ghost-core/src/session/installer.rs:52`): probe only the one being installed.

**Tests**
- New CI job on `windows-latest` and `macos-latest` that runs the real install for each one-click agent through `ghost-cli` and then asserts detection finds it. This is the test that would have caught the bug; today everything is fixture-only.
- Extend `installFixture.ts` so finished, failed and not-detected states are reachable; cover them in `check-setup-actions.mjs`.

## M2. Grok Build and Cursor, unified

**Changes**
- `catalog.rs`: Grok accepts 2.x (drop `major: Some(1)`); parse the new version line (`grok 2.0.5 (... public 1.0.96) [unified]`) in `probe.rs`.
- One harness: when `cursor-agent`/`agent` resolves to the unified host, show it as Grok Build, not as a second broken agent. `cursor_entry.rs` on Windows must stop launching a stale runtime from `versions/`. Existing Cursor chats open under Grok Build with a one-line note; legacy standalone Cursor keeps its entry.
- ACP (`acp/mod.rs`, `acp/dialect.rs`): send `authenticate` with the agent's advertised method (`cached_token`, `xai.api_key`) before `session/new`; give Grok the Plan and Access controls when it advertises modes (`options.rs:88-96`); keep Cursor's `cursor/ask_question`, `cursor/create_plan`, `cursor/update_todos` handling if the unified host still sends them.
- Sign-in: `grok login` (and `--device-auth`), plus a status check so signed-out shows before a turn fails (feeds M3).
- Terminal launch (`terminal.rs:506-531`): stop passing `--permission-mode`, which the current CLI does not list; choose flags from `grok --help` at detection (detect features, not versions).
- Text fallback: pass images with `--image`.
- `GROK_HOME` honoured everywhere or nowhere (`config_vendor.rs:188`, `shared_mcp.rs:86`).
- Third-party models in the model menu with their makers' marks; brand, theme and alias cleanup in `packages/ui/src/brand.ts`.
- Reviewed install pinned to a 2.x release.

**Tests**
- Record real ACP fixtures from Grok Build 2.x into `crates/ghost-drivers/tests/fixtures/acp/grok/<version>/` (none exist today).
- Generalise the Hermes watch: `.github/workflows/harness-watch.yml` runs `acp-contract.mjs` daily against the newest Grok Build and Pi, so the next vendor change is caught by a robot first (`docs/hermes.md` rule 4).

## M3. Sign-in that explains itself

**Changes**
- `TerminalSheet.tsx` for purpose sign-in: while the vendor command runs, poll `agent_auth_status` every 2 s. The moment the account is signed in, stop the command, show "Signed in as ...", and offer Done. This fixes the Claude hang directly.
- Rework the sheet as steps in plain words ("Your browser opened. Approve there. Ghost notices by itself."), terminal folded under "Show details", a code field only when the CLI asks for one. Drop the word "vendor".
- Status checks for more agents in `maintenance.rs::auth_command` (Grok Build, Pi via `pi auth`, OpenCode, Hermes where a command exists); Pi and the text fallbacks learn to report `AuthRequired`.
- Signed-out is visible before you hit it: check on window focus and before sending (cached, cheap). The composer's agent pill, the New chat agent list (`NewChat.tsx:906-994`) and the agent grid show "Sign in" as a button, not a manual "Check sign-in" in a popover.
- In a chat (`ChatAuthCard.tsx`, `AuthCard.tsx`): one designed card with one filled **Sign in**. When sign-in completes the held message sends itself; no separate Retry.

**Tests:** `check-chat-auth.mjs` and `check-accounts.mjs` grow the new states; vitest for the polling state machine; `accountsFixture.ts` models the CLI that waits forever.

## M4. Switching agents, and project memory in chat

**Switching**
- The agent gets its own pill in the composer beside the model pill (today it is the bottom section of the model menu, `Pickers.tsx:421-477`). Each agent shows ready, sign in, or install, with the action in place.
- One step when the chat is idle: choose the agent and it switches, with an inline line "Switched to Codex. It gets a summary of this chat. Preview, Undo". While a turn runs: "Switch after this turn" or "Stop and switch". The full review (`ConversationDialog.tsx`) stays reachable from Preview only.
- Fix the dead shortcuts (`AGENT_KEYS` uses `grok-build`/`oh-my-pi`, ids are `grok`/`omp`, `Pickers.tsx:54-64`). Switching also works in Terminal view.

**Project memory**
- Stop putting memory into the message text. `actor.rs:5061-5072` sends it as its own part and the `user_message` event carries it in a separate field; the stored message is what the person typed. The old parser stays for old chats.
- In the transcript: a small chip under the message, shown only when memory was first attached or changed ("Project memory, 7 notes" / "Memory updated"). It opens a popover with the brief rendered as text and the notes as named rows, and a link to the Project memory page. No raw dump.
- Close the leaks: strip memory in `read_turn` (`chatstore/conversation.rs:379-401`) so handoffs, the Edit/Retry preview, history previews, titles (`actor.rs:2818-2822`) and exports never show it. Fix `splitMemoryContext` picking the copy embedded in a handoff (`memoryContext.ts:41-44`).

**Tests:** `memoryContext.test.ts`, `transcript.test.ts`, `handoff.test.ts`, Rust tests in `memory.rs` and `conversation.rs`, `check-chat.mjs`, `check-session-fallback.mjs`.

## M5. Pi, maxed out

Pi already has a native RPC driver (`crates/ghost-drivers/src/pi/`), pinned to 1.0.2 while Pi is at 1.7.0.

- Move to current Pi; record real fixtures (today's three are synthetic) and add Pi to the daily watch with the fake model, as Hermes has.
- **Approvals:** ship a Ghost extension beside `pi/shared-mcp.ts` that asks before tool calls through Pi's RPC confirm dialogs, so Ask and Auto-edit work (Pi is Full auto only today, `pi/session.rs:52-74`).
- **Plan mode:** a Ghost extension that limits Pi to read-only tools and returns a plan, wired to Ghost's Plan/Build control.
- Sign-in: `pi auth login <provider>` with status; a missing key becomes the sign-in card, not a raw error.
- Updates for Pi's own installer (`pi update`), not only npm.
- Use what Ghost ignores today: manual compact, follow-up, session names, the `editor` dialog (cancelled today, `pi/ui.rs:33-35`), status and widget lines shown in the chat's status row.
- MCP: confirm servers actually connected (not only that the extension loaded, `session.rs:668-689`), set exposure explicitly so Ghost's tools are called directly, and handle a user's `pi-mcp-adapter` replacing built-in MCP.
- Ecosystem: Pi's packages, skills, prompt templates and themes are reached through the new Customize terminal (M6) with Pi's own commands as the tip.

## M6. Customize, rebuilt around each harness's own CLI

- **New Customize page:** a row of installed harnesses (marks, ready state). Pick one and its CLI opens in a terminal on the page, with a clear tip above it: "Type `/mcp` to add, edit or remove MCP servers. Type `/plugin` for plugins." A button types the command for you. Scope switch: everywhere, or this project (starts the CLI in the project folder).
- The tip comes from the slash commands each harness actually advertises (Ghost already receives them as `DriverEvent::Commands`), with a short checked table as fallback and "Type `/` to see this agent's commands" when unknown. No hard-coded vendor file layout.
- Terminal: new inline (non-modal) host built on `components/xterm.ts` and `lib/terminal.ts`; its own pool in `ghost-core/src/terminal.rs` without the 10-minute kill and without holding the Library lock (`src-tauri/config_vendor.rs:175`); same environment and account as that harness's chats. On close: "New chats use your changes. Restart open chats to pick them up."
- **Removed from the UI:** the per-agent plugin and marketplace forms (`VendorDialog`), file-read listings, cross-agent copy. Their Rust stays until nothing calls it, then goes in a follow-up.
- **Kept:** Servers for every agent (shared MCP), Instructions, Project memory.
- **Hardening that fixes "MCPs break":** `shared_mcp::prepare_launch` fails soft. If a vendor's files cannot be read, Ghost's own tools are still injected and only the collision check is skipped, with a notice.
- Update the stale "Settings > Plugins & MCP > Universal plugins" strings in the services and skills; `docs/desktop-customization.md`, `docs/plugin-library.md`, `visual-language.md`; tour stop `customize` stays on the same button.

**Tests:** `check-customization.mjs`, `check-plugin-library.mjs`, `check-native-mcp.mjs` (real CLIs), `shared_mcp.rs` launch tests for the fail-soft path, `PluginLibraryScreen.test.tsx` replaced.

## M7. A smooth Device pane

- **Right-size the stream** (`scrcpy.rs:52-58`): ask for the pane's size times the display scale (cap about 1024 px), 4 Mbps, re-requested on resize.
- **Backpressure:** the page acknowledges frames; when it is behind, Rust asks scrcpy for a keyframe and skips to it instead of queueing (`mobile.rs:343-360`, `manager.rs:1028-1087`).
- **Page:** no React state per frame (`screen.ts:157`, `DevicePanel.tsx:415`); draw on animation frames; watch `decodeQueueSize`; canvas at pane size.
- **Input:** coalesce pointer moves per frame and send without waiting for each round trip (`DevicePanel.tsx:363-400`); agent taps no longer hold the control lock during their sleep (`manager.rs:752-755`).
- **Emulator:** explicit GPU mode with a software fallback, verified from the emulator log; more RAM when the computer has it (`emulator.rs:68-82`, `avd.rs:112-159`).
- **iPhone:** fewer `axe` processes per gesture, no 1.5 s retries on moves, higher frame rate with adaptive quality (`ios.rs`), measured on GitHub's Macs with `ios.yml`.
- The Game pane shares `screen.ts`, so it gets the page fixes too; verify it did not regress.
- **Measure it:** a frames-per-second and input-delay probe in `check-device.mjs` and a native script, with before and after numbers in `docs/mobile.md`.

## M8. The small neglected surfaces

All 25 found in the audit, worst first. Representative ones:
- Workspace removal dialog (`WorkspaceRemovalDialog.tsx`): danger action with Cancel in one foot, designed empty state, plain words.
- Project dialog and its friends (`ProjectDialog.tsx`, `FolderResolver.tsx`, `RepositoryPublisher.tsx`, `CloneProject.tsx`): a model picker instead of "Default model ID", one button height, card of rows, loaders, human copy.
- Connecting an agent (`AgentRow.tsx`, `AgentInstallations.tsx`, `TerminalSheet.tsx`, `AuthCard.tsx`): done with M1 and M3.
- Command palette to Main's 30 px rows with shortcuts; chat row "..." becomes a menu, plus right-click menus; export, debug bundle, MCP import/export, New automation (the app's last native `<select>`), Clear data, Project tools, Worktree setup, Shortcuts page (missing four shortcuts), Profiles, the render-failure screen (Reload, Copy error), sidebar empty state.
- Theme hazards: hard-coded tick and chevron colours, invisible chip hover.
- **Make it stay fixed:** `check-styles.mjs` learns `rgb()`, `box-shadow`, off-scale control heights and inline styles; the unchecked dialogs join `check-layout.mjs`; standalone fixtures run in both appearances.

## M9. Accounts, the 3-connection limit, and Ghost Plus

**Who may do what:** anyone may create an account with an email they control. An account may hold connections up to its plan's limit. Only the site can say what an account's limit is (signed). Only the relay decides whether a connection is served. The desktop never decides.

**Site Worker (`apps/web-worker`, D1 `SITE`)**
- Tables appended to `site.sql`: `accounts`, `account_codes`, `account_sessions`, `account_limits`, `account_computers`, `subscriptions`, `billing_events`.
- `/api/account/v1/`: `start`, `verify`, `me`, `sessions`, `signout`, `entitlement`, `checkout`, `portal`, `delete`, `webhook/polar`. Bearer token only, any browser `Origin` refused, so no cookies and no sign-in pages.
- Abuse controls: codes and rate-limit keys stored as HMACs, 5 tries per code, 3 codes an hour per address, per-network caps, `start` always answers the same so emails cannot be probed. `delete` and `portal` need a fresh code.
- Email through Cloudflare's `send_email` binding (restore `mail.rs` from `22220107^`); a mail API over `fetch` as fallback.
- Webhooks: signature over the raw body, 5-minute window, idempotent by event id, older events ignored, mapped by account id never by email. Refund or chargeback ends the plan at once.
- **Entitlement:** an Ed25519-signed token `{env, account, computer tag, plan, limit, version, expires in 1 h}`. Separate keys for preview and production.

**Relay (`apps/relay/src/index.ts`)**
- New Durable Object `Account` (one per account) holding claimed slots; `claim` is atomic, so two computers cannot both take the last slot.
- The desktop sends its entitlement (`Ghost-Plan` header, refreshed with a new `e` frame) and its full list of connection ids (new `s` frame). The relay answers with what is allowed and what is paused.
- Checks: a device's socket is served only if its slot is allowed (the desktop names the slot when it accepts the socket; at most 2 live sockets per device so two tabs work); a paused bot link still answers `initialize` but its tool calls return "Paused: over the plan's limit"; a paused automation address returns 409. A new pairing link is only shown once a slot is granted.
- Grace: a token is honoured 72 hours past expiry so a site outage never cuts a paying user; the desktop keeps its last token on disk.
- Old app versions and no account after the cutover date: the Worker answers 426 before any room wakes.

**Desktop**
- New account client (token in the OS keychain, modelled on `agent_tokens.rs`), Tauri commands, and `ghost-remote` changes (`wire.rs`, `registry.rs::connections()`, `host.rs`, `host/session.rs`, a `local`-only flag for door links so they are not counted).
- **Settings > Account** (new page, tour stop): email, plan, "2 of 3 connections", Upgrade, Manage subscription, sessions, Sign out, Delete account.
- **Settings > Remote access:** signed out shows a designed sign-in state (email, then code) in place of Pair and Link; at the limit the buttons say why and offer Upgrade; paused rows show Paused with Resume and Remove.
- Price, renewal and how to cancel are shown before checkout opens in the browser.

**Edge cases covered**
- Remove a connection, make another: the slot frees at once.
- Already have more than 3 when signing in, or the subscription lapses (7 days of grace on a failed payment): extras are paused, never deleted; you choose which to keep, default the most recently used; they resume on upgrade.
- Reinstalled Ghost (new computer key): the old computer's slots can be freed from Account ("Free them"), and free themselves after 30 days.
- Several profiles on one computer: all counted, listed by profile.
- Signing out turns remote access off and keeps the connections for next time.
- Deleting an account with a subscription cancels it first.
- Site or database down: last token plus grace keeps things working.
- Ghost for iPhone: shows "paused" when it is, with no sign-in, price or purchase link (App Store rules).
- **What cannot be enforced, stated plainly:** someone who patches the app can share one device key between phones (2 live at a time), and someone can run their own relay since it is open source. Each computer belongs to one account, so extra free accounts gain nothing on one computer.

**Website and texts**
- `/pricing` page in the site's dark frame; FAQ, hero, download page, README and onboarding change from "no account" to "Ghost needs no account; remote access needs a free one".
- Terms and Privacy rewritten for accounts, payments, refunds, auto-renewal and what the relay now stores, published as a material change through `/admin`.
- Tests that assert the old wording change with it (`apps/web/tests/static.test.mjs:204-208`, `check-setup.mjs:184`, `check-profiles.mjs:31`); `docs/remote-sessions.md`, `docs/admin.md`.

**Rollout, so nobody already using the relay breaks**
1. Relay with the new code dark (no keys set, behaves as today; its 26 tests pass unchanged). Deployed by hand to preview, then production.
2. Site endpoints behind a variable; schema and secrets applied first.
3. `ghost-remote`, then the desktop, the `/remote` page and the iPhone app. From this app version, new pairings need an account.
4. Payments on the preview Workers with Polar's sandbox, end to end.
5. New Terms posted; in-app notice.
6. Enforcement on at a date at least 30 days after posting (`ENFORCE_FROM`), which the current Terms require.

## Needs you

- **A Polar (or Stripe) account** for BASH.AI LLC and its API token and webhook secret. Only the owner can open it. Everything up to live charging can be built and tested in the sandbox without it.
- **The Terms and Privacy text** before it is published: I draft, you approve, since it is a legal change.
- **Publish approval** for each batch of app releases.
- Optional: say if you want different numbers than 3 free, 25 on Plus, $5 a month, $48 a year.

## Verification

- **Per PR:** the unit, Rust, Worker and fixture checks named in each milestone, on GitHub's runners (`ci.yml`, `check.yml`), all green before merge; the GitHub bill reported each run.
- **Real paths, not only fixtures:** the new Windows and macOS install job (M1); real Grok Build and Pi through `ghost-cli probe`/`smoke` and the daily watch (M2, M5); `check-native-mcp.mjs` with real CLIs (M6); `ios.yml` on GitHub's Macs and the frame-rate probe (M7).
- **Looked at:** every changed surface opened in `?preview=` fixtures in light, dark and one agent theme, then in a dev build (no game running first; WSL shut down after).
- **Relay end to end on preview** (`ghost-relay-preview`, `ghost-web-preview`): sign up, pair 3, a 4th is refused, remove one and pair another, upgrade in the sandbox and pair more, cancel and watch extras pause, refund, expired token within and past grace, two computers racing for the last slot, an old app version before and after the cutover date, a bot link and an automation while paused.
- **Refusals tested as well as successes** for every account and relay endpoint.
- Nothing merges on a pending or failed check; each merged branch is deleted; `check-changelog.mjs --dates` before and after each merge.
