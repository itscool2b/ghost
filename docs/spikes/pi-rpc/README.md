# Pi native RPC implementation reference

The adapter targets installed Pi **1.0.2**, verified with `pi --version` on Windows on
2026-10-26. No prompts or authentication/configuration files were read during this work.
Protocol references are pinned to the matching official tag:

- [RPC types](https://github.com/earendil-works/pi/blob/v1.0.2/packages/coding-agent/src/modes/rpc/rpc-types.ts)
- [RPC runtime](https://github.com/earendil-works/pi/blob/v1.0.2/packages/coding-agent/src/modes/rpc/rpc-mode.ts)
- [RPC commands](https://github.com/earendil-works/pi/blob/v1.0.2/packages/coding-agent/docs/rpc-commands.md)
- [JSON stream](https://github.com/earendil-works/pi/blob/v1.0.2/packages/coding-agent/docs/json.md)
- [Extension UI](https://github.com/earendil-works/pi/blob/v1.0.2/packages/coding-agent/docs/rpc-extension-ui.md)
- [CLI session flags](https://github.com/earendil-works/pi/blob/v1.0.2/packages/coding-agent/docs/cli.md)

The fetched `rpc-types.ts` SHA-256 is
`be06a1d53916e03e9274cce9e4833692b235494e4047f1f7139d7f0147daae1a`.
The runtime SHA-256 is
`d534e0fa1484844a097963d5f4fb4df9397c5a1b5e29e42aed7575ab6f67989b`.
Pi publishes TypeScript protocol types, rather than a JSON Schema. The fixtures are synthetic
instances derived from those types, not recordings or claims of real-agent acceptance.
`basic` covers prompt acceptance through settlement. `thinking-tool` covers reasoning deltas,
tool-call arguments, partial/final tool results and the next assistant message. `interrupted-dialog`
covers an unanswered confirm dialog, queue clearing, abort and preservation of partial text.
Fixtures omit unused model pricing, provider metadata and message identifiers; none invent a real
agent run or contain signatures, credentials or account fields.

The driver completes started/queued prompts at `agent_settled`, not the prompt response or
`agent_end`. Pi 1.0.2 emits `agent_settled` without fields; cancellation comes from an owned
interrupt or the completed assistant message's stop reason. Manual compaction has its own
start/end lifecycle and does not require a subsequent settlement event. Automatic compaction
keeps the agent run busy until settlement. A `handled` disposition completes that prompt while independent extension work
continues under `RunState`. Stop clears native queues before aborting. A setting is acknowledged
only after refreshed state and thinking levels confirm the native result. An ambiguous sent-setting
timeout closes the session rather than releasing a prompt with unknown settings.
An initial state reply cannot overwrite lifecycle events observed since its request. Extension
dialog timeout zero means no timeout, matching the native runtime.

Pi RPC has no native Ask/Auto edit permission policy. Since 4 December 2026 Ghost's control
extension (`crates/ghost-drivers/src/pi/ghost-control.ts`, [docs/pi.md](../../pi.md)) asks before
tool calls and keeps Plan mode, so every access level is offered; without it, only Full auto. All
other extensions' select/confirm/input/editor dialogs require a user answer (an editor is a
question with its text shown). Status and widget lines show in the chat's status row; terminal
titles and composer replacements have no product surface.
Dialogs that exceed the UI's message, option-label, placeholder or event-size limits are cancelled
with a notice before display. The adapter never asks for approval with shortened native text.
The driver does not advertise rewind; it advertises permissions and plans only when Ghost's control
extension loaded. Since 2026-11-05 it
advertises steering and native fork (images were already sent). A steer is Pi's `steer` command for
the running turn: Pi reads it after the current tool calls, before its next model call, and runs
again for it rather than settle. It counts as delivered only when Pi queues it while that turn
runs. Steering Pi still holds when it settles, or takes after settling, is cleared with
`clear_queue` before any later prompt, so it can never open the next turn, and the chat says it was
not delivered; a stop says so too.
Fresh starts allocate transcript IDs independently of chat IDs. Native fork startup preserves its
source. Resume paths resolve to the real native ID before Ready; unexpected later session changes
close the driver rather than replacing the chat's transcript silently.

Context occupancy comes only from `contextUsage`. Null occupancy after compaction remains unknown.
Turn token totals sum completed assistant messages; session cost comes from `get_session_stats`.
No transcript scanning or full message-history requests are used for telemetry.

Pi's pinned `AgentSession.setModel` and `setThinkingLevel` persist global defaults only when
`options.persist` is explicitly true. RPC calls them without that option, so the model and thinking
pickers change the session and its transcript only. `setAutoCompactionEnabled` always writes the
settings manager; the adapter deliberately offers no writable auto-compaction option. The Pi free
probe reads metadata and verifies capabilities without invoking any setters. It skips prompted
resume recall, which belongs to a separately authorized acceptance run.

The first two ordinary local Cargo attempts were blocked before compilation by Windows Application
Control (OS error 4551 on dependency build scripts). Linux CI for checkpoint `f316b59` passed all
19 Pi tests, including the protocol replay, workspace Clippy and binding regeneration. Its full
test step exposed catalog assertions that still expected five agents and a known CLI readiness
race from the base branch. CI run `40280216757` passed all applicable Linux/Windows gates for
`fa41b80`. A subsequent audit corrected the synthetic settlement fixture to the actual empty
event shape and added manual-compaction lifecycle coverage; those corrections need another CI
run. The final lifecycle checkpoint `5146ee5` subsequently passed all applicable Linux/Windows gates
in CI run `40282637352`. The expanded three-fixture replay and combined ACP branch checks remain
pending, as does authorized real-agent acceptance. M1d is not complete.
