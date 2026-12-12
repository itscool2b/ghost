# Software Factory, projects, variables, accounts and usage: review record, 11 December 2026

The record of one pass, asked for in one message (owner, 11 December 2026): the sidebar's project heading was unclear ("you have the autonomy to do whatever you want. So just do whatever is absolute best"); the coordinator should be simple ("You should give it a task"), routed by kind of work with an automatic router, renamed Software Factory if the name holds up, and kept an experiment; variables and secrets should be "very accessible on the UI... intuitive"; switching accounts after a usage limit should be "the most smooth and working process of all time", with an error in switching harnesses to find; the usage display showed Fable's week instead of the main limits; and everything should be fixed and styled to the Ghost standard. What Ghost is: [visual-language.md](visual-language.md), "Ghost" and "The Ghost standard". How the factory works: [../software-factory.md](../software-factory.md); accounts and usage: [../agent-accounts.md](../agent-accounts.md); variables: [../project-environment.md](../project-environment.md).

The owner approved the plan before it was built. Nothing here has been seen by them yet, so its captures are not a golden baseline.

Evidence is of these kinds, kept apart:

- **Rust tests on scripted drivers**: the router, the coordinator, the account flow after a limit (`crates/ghost-core/tests/session_accounts.rs`), the usage parsing and merging, the Codex limit, the preferences file's guards, the prompt's origin, the migration.
- **Browser fixtures and checks**: the production components on synthetic data (`?preview=`), in Chromium and WebKit, both appearances, with axe: `check-project.mjs`, `check-factory.mjs`, `check-accounts.mjs`, `check-settings.mjs` (part 3: Remote access and Software Factory), `check-tour.mjs`, `check-setup.mjs`, `check-header-labels.mjs`; pictures by `shots.mjs`.
- **The phone**: the iPhone app's tests and goldens on GitHub's Macs; the remote page on its development fixture (`/remote?fixture&view=chat-factory`).
- **The website**: its static and browser tests.

## What changed

- **A project's heading.** The board and chart buttons are gone. The fold square comes first (a neutral dot that turns into the chevron), the name opens the project's page, and on hover or focus a plus and the shared row menu: Open project, Variables and secrets, Software Factory, Project settings, Remove project…. A right-click opens the menu. Left and Right on the name fold and unfold.
- **A project's page.** One page over the window in the frame the Dashboard and Software Factory share (`OverlayPanel`): the name with its colour as a spot, one line, New chat, then Overview, Chats, Variables and Settings. The dialog that changed a project is gone; its fields are the Settings tab, with Save the one filled button. The New project dialog asks the same cards (name and colour, then what new chats start with) from the same component, `ProjectFields.tsx`, so the two cannot drift.
- **Variables and secrets.** Rows with a menu (Replace value, Delete), Add variable the one filled button, a .env pasted under a fold. Reached from the heading's menu, the chat header's project name and More menu, the palette, and the message box's +. A key pasted into the message box in a known shape is offered a place among the project's secrets.
- **Software Factory.** A sidebar row of its own while the experiment is on, opening over the window: the project, how it stands, Pause and Open coordinator, then the task box ("What should it build?", the mode, Start or Send), then Board, Agents, Context, Decisions and Routines. The project's brief is editable. Escape in a task's dialog closes only the dialog; closing with something typed asks first.
- **Who does what.** Settings > Software Factory: a rule per kind of work (Coordinator; Logic and architecture; Implementation; Design; Infrastructure; Writing; Review and tests; Research), each Auto or an agent with its model and thinking level; the router's mode (Lowest cost, Balanced, Best quality), Avoid accounts near their limit, and the agents it may pick. Every worker says what it runs on and why.
- **The usage-limit card.** One click, nothing to type: another model when only the model's own week ran out, else the account with the most room, other accounts, another agent, a new account. While the agent starts again it is one live line; a failed start brings it back with the reason. Ghost sends a short carry-on in place of the stopped prompt, shown as one quiet line. Optional in Settings > Agents: continue on another account by itself.
- **Usage.** Each window named for what it limits, the one that limits the chat's model read first everywhere (the chip, its tooltip, the account rows, the popover, the details panel, the Agents page), and it takes the warning colour once Claude warns about it, before it is used up. Fable's full week no longer makes an account look full to a chat on Opus.
- **Switching agent after a limit.** Queued messages go along (Take them to Codex, or Remove them), and they go at once: the new agent starts and the first of them takes the handoff. Before, a carried message sat in the stopped chat until something else was sent. "After this turn" goes ahead when a usage limit ended the turn, and the old agent's limit, account, hold and windows no longer follow the chat.
- **The phone.** Ghost's own prompts fold to one quiet line on the iPhone app and the remote page, and the queue says which account an agent is starting on.
- **On the way.** Tauri 2.13 (GTK 0.19 and glib 0.22, which closes the glib alert) and dompurify 3.5.1 (both of its alerts). The uninstaller reads its Keep box only when its page was shown, since Tauri's new /DELETEAPPDATA ticks it. Ghost's own Windows manifest is gone (tauri-build 2.8 embeds it). On iOS 27 the iPhone's selectable rows never closed, because selectable words took the taps near them; their words now copy from a press and hold. The six ghost-config tests that read the machine's real instructions file are fixed. The limit card offers Retry after a failed start, and a preferences file too large to open is refused before it is saved. The message box takes focus back in the commit that closes the variable dialog.
- **The website.** The drawn usage-limit card on the home page is the new card with the carry-on line, and its sentence says one click. Its pictures of the app show the new project page, its Variables tab and the shared frame. The factory stays off the site while it is an experiment.

## Judgment calls

These were mine to make; the owner may overrule any of them.

1. Clicking a project's name opens its page, and the square before it folds (as Grok and ChatGPT open a project). Folding stays on the keyboard with Left and Right.
2. Software Factory opens over the window like the Dashboard, from a sidebar row of its own, not in the chat's pane.
3. "Software Factory", never "Factory" alone: the 2026 name of the category, known at once; "Factory" alone is another company's brand. The planning agent inside stays "the coordinator". Stored names (`coordinated_projects`, the `coordinator_*` tables, the `ghost_project` server, the `project_*` tools) did not change.
4. Routing lives in Settings > Software Factory, Balanced by default. The built-in judgments come from December 2026 leaderboards; the owner's own picks are rules, one click each, not presets.
5. Continuing on another account by itself is opt-in, since a second account may be a work account.
6. A coordinator chat's Build with no longer sets its workers' models: the router does.
7. Before routing, Ghost asks whether its project tools would reach each agent the way a start asks it, reading the agent's own servers for the project's folder. That can run the agent's CLI for up to 5 seconds, so the agents are asked side by side and each answer is kept for 10 minutes per connection and folder. Auto never picks an agent they would not reach. A rule can still name one, and the coordinator is told that a worker there has no project tools and reports in its last message.
8. The factory stays off the website while it is an experiment.
9. A prompt Ghost sent sits at the right, where the person's messages do, on the desktop, the iPhone and the remote page alike. On the two phone surfaces its line reads "Software Factory: Worker report", since a phone has no tooltip to say whose it is; the desktop shows the title with its mark and says the rest in the tooltip.
10. Only the window that limits the chat's model turns amber, and it does so at Claude's own warning (in the 80s on its usage reply, from 90% of the five hours on its stream), not only at 100%. A full "This week, Fable only" meter stays ink beside the others, and the account's line says "Fable used up this week; other models available". The two reports grade a window differently, so within one period the higher grade stands until the window resets, rather than the colour flickering.

## Not verified

- No real usage limit can be produced on demand and no real second Claude account was used: the switch is proven by the scripted session tests and the fixture checks.
- A real Codex usage limit was not seen; Codex's documented error code is what the driver reads.

The Terms and the Privacy Policy were not touched.
