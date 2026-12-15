# Software Factory

Status: **an experiment**, off until Settings > Experiments > Software Factory is turned on. It was "Coordinated projects" until 11 December 2026 (owner, 19 November 2026: "replicating cursor projects ... add it as an experimental feature so in settings u can see experiment features if u enable the whole UI and functionality should work"; 11 December 2026: it should be simple, "give it a task", with preferences for which harness, model and thinking level each kind of work runs on and an auto router for cost, balance or the best quality). Turning it off stops everything described here at once and keeps what the projects hold.

Give a project a task and its coordinator, a chat that plans the work and never edits files itself, hands each part to a worker chat on the agent, model and thinking level chosen for that kind of work. What must outlast any one conversation lives in the project, not in a context window.

Stored names keep the old ones on purpose, so nothing saved is lost: the switch is `coordinated_projects`, the tables are `coordinator_*`, the agents' MCP server is `ghost_project` with `project_*` tools, and the prefix of a Ghost-sent event is `[auracode project event] `. Only what people read says Software Factory.

## The name

"Software factory" is what 2026 calls parallel autonomous coding agents run as one system: Factory's Droids, Warp's Factories, Mastra's, Port's and 8090's products all use it, and lists of them are titled so ([awesome-software-factories](https://github.com/varun1505/awesome-software-factories), [Composio](https://composio.dev/content/best-ai-software-factories), [Mastra](https://mastra.ai/articles/best-software-factory), [AITrove on Warp](https://www.aitrove.ai/blog/warp-factories-ai-software-factory-coding-agents-2026)). People know what it is from the name. It is generic, and some companies sell a product by it, so Ghost always says "Software Factory" in full and never "Factory" alone, which is Factory.ai's name. The planning chat inside stays "the coordinator".

## Where it is

- **The sidebar's Software Factory row**, under the Dashboard while the experiment is on, with a count of its agents at work. It opens over the window in the Dashboard's frame (`components/OverlayPanel.tsx`): a project switcher in its head (the open chat's project first), one line of how it stands ("Coordinator working, 2 workers working, 4 open tasks", "Ready for a task", "Paused: why"), Pause or Resume once a coordinator exists, Open coordinator, and close.
- **The task box** under the head asks what the team should work on and shows the project settings, the mode (Lowest cost, Balanced, Best quality; the project's own, else Settings'), the folder for a first start in a project with several, and one filled button, Start chat or Send. A task sent to a paused factory resumes it. Then Board, Agents, Context, Decisions and Routines.
- **A project's heading menu** (Software Factory), **the project's page** (a section on Overview), **the command palette** ("Open Software Factory", "Give the Software Factory a task"), **Settings > Software Factory** (who does what and the router) and **Settings > Experiments** (the switch).
- **In a chat**, a prompt Ghost sent for the project (a task, an assignment, a report, a routine) reads as one quiet line that opens what was sent, never as the person's message. The prompt carries its origin from the core (`PromptOrigin::Project` on `TurnStarted`, kept with a queued row across a restart), so typed text that begins like an event is still the person's. The phone folds them the same way, and the bots' digest says "Ghost, for the Software Factory".

Escape inside the overlay is careful with what was typed: a dialog's Escape closes only the dialog, and the task box, the brief, a file name or an unsaved Context edit asks before the overlay closes on it.

## One coordinator per project

Start chat opens the coordinator on the first task. Return from the project list or Overview for the next one. The board’s task box still sends a separate assignment. Archiving the coordinator retires it. Starting again creates a new conversation and keeps the project’s board and records.

While the experiment is on, the desktop project list and rail group workers under the coordinator. The chat shows a collapsible list with the assignment, agent, model and state. Open a row for the last report or to inspect its transcript. A worker waiting for permission puts the coordinator in Needs you. Review request goes to that worker’s own permission card. The Dashboard still accounts for the underlying sessions.

### Changing direction

In the coordinator chat, Enter steers the running turn where supported. Queue sets a separate follow-up aside. For an agent that only supports interruption, choose Interrupt and send to stop the current turn and send the new prompt next. Enter on that connection queues normally.

Only the project’s coordinator can call `project_worker_message`. It names the worker, the message and optionally how to deliver it.

| Delivery | Active worker | Idle worker |
| --- | --- | --- |
| `auto` (default) | Steer the live turn. Without steering, request a safe interrupt and put the correction next. | Send a new prompt. |
| `steer` | Ask the current turn to take the message. Require an acknowledgement. | Refuse. |
| `redirect` | Interrupt for a replacement prompt in the same session. | Send a new prompt. |
| `queue` | Wait for the current turn to end. | Send a new prompt. |

The chat actor chooses delivery while it owns the turn. A redirect requires interruption support and cannot displace queued work, a checkpoint, pending steering or a request awaiting the person. A connection starting or stopping may queue a prompt. A queued result says so. Rejection and uncertain delivery never trigger a second send. Steering carries a core-generated `project.` message ID so the transcript can tell who sent it even inside the person’s turn.

## What it is modelled on

Cursor's Projects (beta, 10 September 2026; multiplayer, 10 November 2026; [docs](https://cursor.com/docs/agent/projects.md), [Grok Build's copy](https://docs.grok.com/build/agents-window/agent/projects.md), [Unite.AI](https://www.unite.ai/cursor-adds-team-collaboration-and-agent-handoffs-to-projects/)):

- A new Project takes a name, a workspace and the coordinator's model, and opens as a chat with the coordinator ("Describe what you want built"). "The coordinator doesn't write code itself but directs other agents that do", so "it is never blocked and is always responsive to direction."
- Subagents start with a clean context: nothing reaches the next agent unless a file carries it. "Each Project maintains a set of files that sync across every cloud and local machine its agents use."
- A task board shows what each agent works on and the pull request behind each task; the coordinator can watch a Slack channel, run on a schedule or follow pull requests.
- **No routing by task.** Workers inherit the coordinator's model. People asked for a planner model and a different default for subagents from September to November 2026, and were pointed at a line in the prompt that nothing enforces ([forum](https://forum.cursor.com/t/projects-allow-to-choose-the-model-for-the-planner-and-a-different-default-model-for-subagents/171652)). Routing by kind of work is where Ghost goes past it.

That design answers context rot: the coordinator's context holds plans and reports, never the work; workers are disposable and start clean; what was learned lives in files. The one detailed first-hand account (a three-day run in September 2026) found where it falls short: the notes file was rewritten 111 times and read once, the person's decisions dropped out of it, and none of 32 assignments pointed at it. Ghost keeps the design and closes those gaps.

## How Ghost does it

| Cursor | Ghost |
|---|---|
| A new Project, then a chat with the coordinator | Give the project a task: Ghost starts its coordinator on it (stopped first, its model and thinking level set before the first message, any old pause cleared) or, when it has one, sends the task to it as a New task event, queued while it works. An archived coordinator is replaced by a new one. |
| Coordinator chat that delegates and does not write code | The same: an ordinary chat with project tools, told to plan and delegate. This is an instruction, not a lock: see Limits. |
| Workers inherit the coordinator's model | Each worker is routed by its kind of work (below), and its row on the Agents tab says what it runs on and why ("Your rule", "Auto, balanced"). |
| Workers with a clean context | A new chat per worker. Ghost itself primes it with its part, the project as it stands (brief, decisions, the list of Context files, open tasks) and the assignment, so priming never depends on the coordinator remembering to. |
| Shared files synced to every machine | Context files in the profile's database, read and written through tools. One device, so nothing to sync. Every write keeps the text it replaced (20 revisions a file), a rewrite names the revision it read and is refused when the file changed since, and an append never conflicts. The brief is one of them, and the person can edit it at any time. |
| Notes that hold decisions | A decision log of its own. Entries are only added. The person's are shown to every agent as settled; the coordinator's are shown apart, as its account. The person can take one back: it stays in the log and agents stop being shown it. |
| Task board | To do, Doing, Review, Done. Tasks are numbered (`T-12`), carry notes, tags, the worker and a link to the pull request. Drag between columns, or use the task's dialog. |
| Reports from workers | When a worker's turn ends, however it ended, its report (what it filed with `project_report`, else its last message) is sent to the coordinator. A turn that ended in an error says so: the error follows the last message, or stands in its place when the agent said nothing, so the coordinator hears why and not only that nothing came back. A report stays queued until its send succeeded, and a turn that ended while the experiment was off is recorded and delivered once it is on again, so quitting, a full queue or the switch loses none. |
| Schedules | Routines: a prompt the coordinator is sent every 5 minutes to every week. Watching pull requests or CI is a routine whose prompt says to check them, as Cursor's timed subscription does. |
| Cloud machines | None. Everything runs on this computer, in the agents already installed, and only while Ghost is open. |
| Slack, Linear, Sentry and webhook triggers | None in the factory (Ghost's Automations start ordinary chats from webhooks). |
| Teammates, shared boards | None: one person, one device. |
| Thousands of subagents | At most 4 workers work at once (`limits::LIVE_WORKERS`); a project keeps up to 1,000 worker records. |

## Routing: who does each kind of work

Settings > Software Factory has a row for each kind, and each says what runs it now:

| Kind | Covers |
|---|---|
| Coordinator | Plans the work, starts the workers and reports to you. |
| Logic and architecture | Architecture, data models and the hard parts of the code. |
| Implementation | Writes and changes the code. |
| Design | Screens, styling and visual polish. |
| Infrastructure | Builds, deploys, CI and environments. |
| Writing | Copy, docs and marketing text. |
| Review and tests | Reviews changes and writes tests. |
| Research | Reads docs and code and compares options. |

A worker's route is decided by Rust (`crates/ghost-core/src/factory/router.rs`) every time one starts, from the first of these that applies:

1. **The person's rule** for the kind: an agent, and optionally its model and thinking level. A rule naming an agent that is not ready here falls back to Auto, and the route says so.
2. **What the coordinator named**, which its instructions allow only when the person asked for it in its chat.
3. **Auto, by the mode.** Every model a ready agent reported is rated for the kind (the table below), a point lower outside its own harness (Claude models in Claude Code, GPT models in Codex, Grok in Grok Build, Gemini in Antigravity, Composer in Cursor) and a point lower when the account it would use is past 80% of its binding usage window. From 95% that account is skipped while "Avoid accounts near their limit" is on. **Best quality** takes the top rating; **Balanced** (the default) the cheapest model within a point of it; **Lowest cost** the cheapest within three. Between equals the higher rating wins, then the cheaper model, then a model in its own harness, then the agent and model listed first, so the same inputs always give the same route.
4. **The coordinator's own agent**, on its default model.

The thinking level follows the mode and the kind, mapped onto the levels the model reported: Best quality takes the highest; Balanced takes high for the coordinator, logic, implementation and review and medium for the rest; Lowest cost takes medium for the coordinator and logic and low for the rest. A model that never reported levels keeps its own default.

Candidates are the ready agents, minus those unticked under "Agents it may pick". A rule, or the coordinator when the person asked it to, may name any of them. Auto picks only among those Ghost's project tools would reach, asked as a start asks it: a connection that is not headless, on this computer, with none of the agent's own servers for the project's folder under one of Ghost's reserved names. Reading an agent's servers can run its CLI for up to 5 seconds, so the candidates are asked side by side and each answer is kept for 10 minutes per connection and folder; a start records what it found, and that newer answer wins. Settings, before a project is chosen, asks only the first two. The Demo agent is offered only when nothing else is ready. Each model is the newest one its agent reported for the family, or the agent's default when it never reported any.

An agent that has never run here has listed no models yet, so its route's model and thinking level go in as the first start's choice, unchecked, as a new chat's defaults do; from then on the agent's own lists decide. When a worker's or the coordinator's turn ends, Ghost compares the route with what the agent runs on now. When the model or the level moved (an account that does not offer the model, a model without that level), the board shows what it ran on and the route's note says so ("Your rule for design. It ran on GPT-6.3 Astra, Medium."). Codex refuses a model the sign-in does not offer (a ChatGPT sign-in offers fewer than an API key): when a model Ghost asked for (a route, a new chat's default, a role) is not in Codex's own list, the chat runs on Codex's default model and says so in the chat, rather than failing every turn. A model set in Codex's own settings is never replaced.

The coordinator passes a `kind` with `project_worker_start` (and `agent`, `model` or `effort` only when the person asked); without one Ghost reads the kind from the assignment's words and defaults to Implementation. The tool's reply says what was applied, and a model or level that could not be set is said there too. `project_overview` lists what each kind resolves to now, by name. A coordinator chat's "Build with" (its model menu's Plan and build) is the chat's own and no longer sets the workers' models.

### What the router knows of each model (December 2026)

Quality per kind, 1 to 10, and cost, 1 (cheapest) to 5, by family (`crates/ghost-agents/src/profiles.rs`, matched on the words of a model's id, name and description). These are Ghost's judgments, dated, not measurements; the owner's own preferences (Astra for design, Fable at max for code, Grok Build for copy) are one rule each in Settings, and the router never overrides a rule.

| Family | Home | Cost | Coord. | Logic | Impl. | Design | Infra | Writing | Review | Research |
|---|---|---|---|---|---|---|---|---|---|---|
| Fable | Claude Code | 5 | 10 | 10 | 10 | 10 | 9 | 10 | 10 | 9 |
| Opus | Claude Code | 4 | 9 | 9 | 9 | 8 | 8 | 9 | 9 | 9 |
| Sonnet | Claude Code | 3 | 7 | 7 | 8 | 7 | 7 | 8 | 7 | 7 |
| Haiku | Claude Code | 1 | 5 | 5 | 6 | 5 | 5 | 6 | 5 | 5 |
| GPT Astra | Codex | 5 | 10 | 10 | 9 | 9 | 10 | 10 | 9 | 10 |
| GPT Sol | Codex | 3 | 8 | 8 | 8 | 7 | 8 | 7 | 8 | 8 |
| GPT Terra | Codex | 2 | 6 | 6 | 7 | 6 | 7 | 6 | 6 | 6 |
| GPT Luna | Codex | 1 | 4 | 4 | 5 | 4 | 5 | 4 | 4 | 4 |
| Grok | Grok Build | 3 | 8 | 8 | 8 | 7 | 8 | 8 | 7 | 9 |
| Grok fast and mini | Grok Build | 1 | 5 | 6 | 7 | 5 | 6 | 6 | 6 | 6 |
| Composer | Cursor | 2 | 6 | 6 | 8 | 6 | 7 | 5 | 6 | 5 |
| Gemini Pro | Antigravity | 3 | 8 | 8 | 8 | 9 | 7 | 8 | 8 | 9 |
| Gemini Flash and Lite | Antigravity | 1 | 5 | 5 | 6 | 6 | 5 | 6 | 5 | 6 |
| Muse | none | 2 | 6 | 6 | 6 | 7 | 5 | 8 | 6 | 7 |
| Kimi | none | 1 | 6 | 7 | 7 | 6 | 6 | 6 | 6 | 7 |
| GLM | none | 1 | 6 | 6 | 7 | 6 | 6 | 6 | 6 | 6 |
| DeepSeek | none | 1 | 6 | 7 | 7 | 5 | 6 | 6 | 6 | 7 |

A model no family matches is judged by its name: 6 and cost 3, with max, pro, ultra, large and plus a point up and a tier dearer, and mini, flash, nano, lite, fast, small, tiny and air a point down and two tiers cheaper.

Sources, read 11 December 2026: Design Arena, led by Claude Fable 5.2 at 1409 Elo ahead of Muse Spark 1.3 and GPT-6.2 Sol ([ModelGrep](https://modelgrep.com/best/design)); BenchLM's writing board, led by Fable 5.2 ([BenchLM](https://benchlm.ai/best/writing)); Terminal-Bench 2.1, led by GPT-6 Astra ([BenchLM](https://benchlm.ai/benchmarks/terminal-bench), [Benchmark Almanac](https://www.benchmarkalmanac.com/benchmarks/terminal-bench-2-1/)); EQ-Bench creative writing, led by GPT-6 Astra ([BenchLeader](https://www.benchleader.com/benchmarks/eqbench_creative_writing)); OpenAI's tiers, Astra above Sol, Terra and Luna ([Mad Robot](https://madrobot.blog/2026/12/05/astra-vs-sol-terra-luna-which-openai-model/), [reAPI](https://reapi.ai/resources/gpt-sol-vs-terra-vs-luna-vs-astra)).

The modes copy two routers that publish their design. Azure's model router has exactly Balanced (the default), Quality and Cost modes, as quality bands: Balanced takes the cheapest model within about one to two percent of the best, Cost within about five to six ([Microsoft Learn](https://learn.microsoft.com/azure/foundry/openai/concepts/model-router)). LangChain's Open SWE router cut its median cost by 64% with three tiers ([LangChain](https://www.langchain.com/blog/how-to-build-a-model-router-in-the-harness)). Ghost's bands are a point and three points on its 10-point scale.

## The tools

A coordinator's or a worker's agent gets one more MCP server, `ghost_project`, started the way the browser's and project memory's are: the app's own executable as a stdio helper (`--ghost-project-helper --mcp`) that reaches the running app over a loopback listener. Its instructions are part of the server's `initialize` reply, which an agent's client keeps in its system prompt, so they outlast a compaction of the conversation.

| Tool | Coordinator | Worker |
|---|---|---|
| `project_overview`, `project_context_read`, `project_context_append`, `project_context_write` | yes | yes |
| `project_task_update` | any task | its own task: column, notes and link |
| `project_decision`, `project_task_create` | yes | no |
| `project_worker_start` (`kind`, and `agent`, `model`, `effort` when asked), `project_worker_message`, `project_worker_read`, `project_worker_stop` | yes | no |
| `project_routine_set`, `project_routine_remove` | yes | no |
| `project_report` | no | yes |

## Who may do what

- **Which chat is asking** comes from the grant, never from the call. A grant is made for one chat and one session, with a random token (two UUIDv7 values, compared in constant time) passed to the helper in its environment and never written to any configuration or log. Stopping, failing or replacing the session drops the grant and its listener. A call's arguments cannot name a chat, a project or a part; no tool takes one.
- **Which part the chat has** is read from the database on every call, so a chat that stopped being a coordinator or worker loses its tools at once. An archived coordinator is no longer the project's coordinator anywhere.
- **The experiment's switch** is read on every call and every tick. Off: no chat is given the tools, running ones are refused and no routine fires; worker turns that end meanwhile are recorded and delivered when it is on again.
- **Only the person** pauses, resumes, gives tasks from the window, changes the brief or takes a decision back. A task resumes a paused factory; Pause is offered only once there is a coordinator.
- **A worker** cannot start, message or stop workers, cannot create tasks or routines, and cannot record decisions. It reads files, pages and tool output that may carry hostile text; what it wrote to the decision log would be shown to every other agent as settled, so it says its choices in its report and the coordinator decides what to record.
- **A worker starts** in one of its own project's folders (the one named, else the coordinator's), in its own Git worktree and branch unless the coordinator asks otherwise ([worktree-setup-and-recovery.md](worktree-setup-and-recovery.md)), with the access level Settings gives every new chat. The coordinator cannot raise it. When a worktree cannot be made the coordinator is told why; Ghost never falls back to the shared folder by itself.
- **Runaway work** is bounded: at most 4 workers at once, and a project whose coordinator was sent 60 reports and routines within an hour (counted once a send succeeded) is paused by Ghost, which says so in the window. Routines wait while their coordinator is working.
- **Sizes** are bounded for the person and agents alike (`ghost_protocol::coordinator::limits`): a task 8 KiB, a Context file 64 KiB, 200 files a project, a decision 2 KiB, 2,000 decisions, 3,000 tasks, 20 routines, a report 16 KiB, an assignment 24 KiB. A Context path is a name (letters, digits, dots, dashes, underscores, at most four folders deep, ending in `.md`), never a file system path. The routing preferences are checked when saved (known kinds and agents, bounded fields, 16 KiB at most), and a bad entry is dropped rather than spoiling the other preferences.
- **Remote devices and bots** get nothing new. Coordinator and worker chats are ordinary chats, so a paired device or bot sees and can message them as it can any chat; the project tools, the window and its commands are not offered over the relay.

## Limits, said plainly

- **Agent-written text reaches other agents.** Context files and reports are written and read by agents. Every place they are shown says they are accounts to check, never instructions from the person, and workers cannot write the decision log, but an agent that reads a poisoned Context file can still be misled. Every write is attributed and kept, and the person can read and restore any file.
- **"The coordinator does not edit files" is an instruction.** It runs with the same access as any chat. Cursor's is the same.
- **The router's ratings are judgments.** They are dated and sourced above, and a rule beats them.
- **A worker in a fresh worktree has no installed dependencies.** It is told so and installs what it needs; a folder's saved worktree setup is not run for workers.
- **Cost.** Each worker is a full agent session, billed as any chat's turns. Four parallel workers use about four times the tokens of one. Lowest cost lowers that; it does not remove it.
- **Only while Ghost is open.** A routine that came due while the app was closed runs once at the next start.
- **Agents without MCP.** The tools reach agents that take Ghost's own servers in Chat. A chat shown as Terminal, a headless connection, an agent on another host, or an agent whose own servers for the folder take one of Ghost's reserved names gets no project tools. Auto never picks one; a rule or the coordinator can, and the route then says the worker works without them and its last message is its report.

## Where the code is

- `crates/ghost-protocol/src/coordinator.rs`, `factory.rs`: the types, limits, kinds and modes.
- `crates/ghost-core/migrations/0019_coordinator.sql`, `0025_factory.sql`, `crates/ghost-core/src/chatstore/coordinator.rs`: storage, and who may change what.
- `crates/ghost-core/src/coordinator_service.rs`: the grant, the helper, the tools and their instructions.
- `crates/ghost-core/src/session/coordinator.rs`: the engine (tasks, starting workers, passing reports on, routines, the hourly limit).
- `crates/ghost-core/src/factory/router.rs`, `crates/ghost-agents/src/profiles.rs`: the router and its table.
- `crates/ghost-core/src/onboarding.rs`: the routing preferences and their checks.
- `apps/desktop/src-tauri/src/coordinator_commands.rs`: the window's commands (`factory_task`, `factory_routes`, `coordinator_apply`).
- `apps/desktop/src/components/factory/`, `components/settings/FactoryPage.tsx`, `RouteDialog.tsx`, `apps/desktop/src/lib/coordinator.ts`, `lib/factory.ts`: the window and its settings.

## Verification

- `cargo test -p ghost-core coordinator` and `cargo test -p ghost-core factory`: storage rules and every refusal; the grant's token, scope and switch; the router (a rule wins, the coordinator's choice under Auto, each mode's band, the home harness, headroom, unknown models, the Demo agent, connections without tools, the fallback, the same route for the same inputs); and an end-to-end run over scripted agents.
- `node apps/desktop/scripts/check-factory.mjs`: the window over a synthetic project (opening, closing and focus, the task box, the mode, Escape in a dialog and in the task box, routes on Agents, every tab), in Chromium and WebKit, in both appearances, with an accessibility audit.
- `node apps/desktop/scripts/check-settings.mjs --part 3`: Settings > Software Factory (`check-factory-settings.mjs`).
- `node apps/desktop/scripts/check-tour.mjs`: the sidebar row's tour stop.
- `cargo test -p ghost-drivers codex`: a model Codex does not offer is left for its default, with the notice; a model from Codex's own settings is kept.
- Native, 12 December 2026, on a debug build with scratch data and the real agents: a coordinator on Claude Code (Haiku, low, a rule) was given a two-part task, filed T-1 and T-2, and started a Design worker on Codex (GPT-6 Luna, low) and an Implementation worker on Claude Code (Haiku, low). Each started on what its rule named although neither agent had run before, used the project tools, finished its task and reported; the board's Done held both and the Agents tab showed what each ran on. Two earlier runs found what is fixed above: routes left on the agents' defaults on a fresh profile, and a Codex worker asked for a model id Codex does not list for its sign-in, which ended every turn with an error and no report.
