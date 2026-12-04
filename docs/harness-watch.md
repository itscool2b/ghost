# The harness watch

The agents Ghost drives ship new builds every few days. A renamed option or a dropped capability
used to be found by a person whose chat stopped working. The harness watch finds it first: every
day it installs the newest release of each watched agent on GitHub's machines and compares what
the agent does with a contract committed here. When they differ, the run goes red and one issue
(label `harness-watch`) says what is gone and what is new.

Hermes has a deeper watch of its own ([hermes.md](hermes.md)). This one holds **no account and
no key for any agent** and reaches no real model, so it costs nothing and cannot leak anything.

| Agent | Installed from | What is watched | Contract |
|---|---|---|---|
| Grok Build | `@xai-official/grok@latest` (npm) | What its ACP server advertises (`initialize` only: its model cannot be replaced, so no turn runs) | `.github/harness/contract-grok.json` |
| Pi | `@earendil-works/pi-coding-agent@latest` (npm, without install scripts, as Ghost installs it) | The RPC commands Ghost sends, a text turn and a turn that writes a file, against the scripted model; that Ghost's session extension registers; and Ghost's approvals and Plan mode in that Pi | `.github/harness/contract-pi.json`, and the facts in `pi-control.mjs` |

## Pi: two whole turns for nothing

Pi takes any OpenAI-compatible endpoint as a provider of its own, so `pi-contract.mjs` starts the
scripted model the Hermes watch uses (`fake-model.mjs`) on the same machine, writes a
`models.json` naming it into an agent folder made for the run (`PI_CODING_AGENT_DIR`), and starts
Pi in RPC mode with no session file. It then sends what Ghost's Pi driver sends
(`crates/ghost-drivers/src/pi`): `get_state`, `get_available_models`,
`get_available_thinking_levels`, `get_commands`, `get_session_stats`, `clear_queue`,
`set_model`, `set_thinking_level`, `prompt` twice and `abort`. The facts are which commands
answered, the keys of each reply, each event's keys, the order of the events that make a turn,
that the tool turn really wrote its file, that Ghost's extension registered, and that Pi still
has the `/mcp` command Customize names for it.

Run it by hand against any Pi (nothing of your own Pi is read or written):

```sh
node .github/scripts/pi-contract.mjs --entry <path to pi's dist/bundle/cli.js>   --extension crates/ghost-drivers/src/pi/shared-mcp.ts --against .github/harness/contract-pi.json
```

The same run then starts the newest Pi again with Ghost's control extension
(`crates/ghost-drivers/src/pi/ghost-control.ts`, [pi.md](pi.md)) and plays Ghost's part with
`pi-control.mjs`: it refuses, allows and dismisses a write under Ask, writes on Full auto without
a question, checks that a command without the session's secret changes nothing, and walks Plan
mode (no write tool, the plan reaches Ghost, approval brings the write tool back). Each of its
facts prints as `ok` or `gone`; a `gone` fact makes the run drift and joins the contract's lines
in the issue. By hand:

```sh
node .github/scripts/pi-control.mjs --entry <path to pi's dist/bundle/cli.js>   --extension crates/ghost-drivers/src/pi/ghost-control.ts
```

Recorded on 1 December 2026 with Pi 1.7.0. Pi 1.0.2, the version Ghost was built against, differs
from it by two added fields only (`agent_settled.aborted`, `tool_execution_end.durationMs`): the
same commands answer with the same keys, and both turns stream the same events in the same order.

## Grok Build: what it checks, and what it cannot

`acp-probe.mjs` starts the agent's ACP server and sends `initialize`. The reply names the
protocol version, the agent's capabilities and its sign-in methods; `acp-contract.mjs` turns
those into sorted facts (the same script the Hermes watch uses) and compares them.

Without an account an agent will not open a session, so the modes, options and slash commands of
a session are **not** watched. To look at those by hand on a computer where the agent is signed
in (nothing is sent to a model):

```sh
node .github/scripts/acp-probe.mjs --session --out grok.jsonl -- grok --no-auto-update agent --no-leader stdio
node .github/scripts/acp-contract.mjs grok.jsonl
```

Do not commit that output as it is: a session lists the person's own skills and MCP servers as
commands and notices.

## When it goes red

1. Read the issue: `gone` lines are facts Ghost recorded that the new release no longer
   advertises, `new` lines are ones it added.
2. A `gone` capability or sign-in method Ghost uses is a bug to fix before people update. A
   `new` one is a feature to consider.
3. Update the contract in the same pull request as the fix, so the watch is green again:
   run the workflow by hand (Actions, Harness watch, Run workflow), take `contract.json` from
   its `harness-evidence-<agent>` artifact, and commit it as `.github/harness/contract-<agent>.json`.

The same drift on the next day's build adds nothing to the issue; a changed drift adds a comment.

## Security

The agent and its installer are upstream code. They run in a container that sees the repository
read-only and one evidence folder, with no runner environment, no secret and no Docker socket
(the same split as the Hermes watch, for the same reason: code that runs on a runner itself can
write that branch's build caches, which release builds restore). The job that writes the issue
runs nothing from the agent, and treats what the watch left as text: it only ever appears inside
a code block, cut to a limit, with control characters removed and every run of three or more
tildes cut to two, so nothing in it can close the block.

## Grok Build, as recorded on 1 December 2026 (1.0.97)

There is no separate "Cursor CLI inside Grok": Grok Build is one program, `grok`, and since late
November 2026 its installer also puts an `agent` command beside it (the name Cursor's CLI uses),
which is the same program. Cursor's own `cursor-agent` is still a separate install and still
works; Ghost keeps both entries. What changed for Ghost is what Grok Build reads:

- **MCP servers from Cursor and Claude Code.** `grok mcp list` names `~/.cursor/mcp.json` as a
  source, and a session also loads the servers of `~/.claude.json`. Ghost's check for a shared
  server of the same name reads those for a Grok chat too (`session/shared_mcp.rs`).
- **Skills and hooks from Cursor and Claude Code** appear as Grok's commands and hooks.
- **Sign-in.** `initialize` offers `cached_token` only when `~/.grok/auth.json` holds a sign-in,
  beside `grok.com` (the browser sign-in) which is always there. A session opens with no
  `authenticate` call when the token is cached. Without one, `session/new` answers -32000
  "Authentication required" (1.0.100, 4 December 2026, from a scratch home), which Ghost shows as
  its sign-in card with `grok login`. Grok Build has no command that reports a sign-in.
- **A session's reply** has `models`, `configOptions` (`model`, and `reasoning_effort` in the
  category `thought_level` with `low`, `medium`, `high`, `xhigh`) and no `modes`: Grok Build
  advertises no plan or permission modes over ACP.
- **Its own slash commands** over ACP: `compact`, `context`, `session-info`, `always-approve`,
  `plugins`, `reload-plugins`, `hooks-list`, `hooks-add`, `hooks-remove`, `hooks-trust`,
  `hooks-untrust`, `deep-research`, `workflow`, `goal`, `feedback`, `resume-claude`,
  `resume-codex`, `resume-cursor`. There is no `mcp` command in a session; MCP servers are
  managed with `grok mcp` in a terminal.
- The terminal program accepts `--permission-mode` (`default`, `acceptEdits`, `auto`, `dontAsk`,
  `bypassPermissions`, `plan`), which is what Ghost passes for a terminal chat.
