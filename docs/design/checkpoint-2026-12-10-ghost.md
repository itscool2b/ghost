# Ghost, everything: review record, 10 December 2026

The record of the second Ghost pass: what the first one, of 9 December, had seen and left alone or built lighter, built to the same standard. The first pass's record is [checkpoint-2026-12-09-ghost.md](checkpoint-2026-12-09-ghost.md); what Ghost is, [visual-language.md](visual-language.md), "Ghost" and "The Ghost standard".

The owner, after the first pass was published: "Brother do everything please ... Always do fucking everything so after we publish this shit isn't an issue". That overrode the plan's own "Not in this pass" (the light for Remote access in the sidebar's foot, the iPhone app's screens and the phone's remote page) and every line of the first record's "Seen and left alone". Nothing here has been seen by the owner, so none of it is an approved baseline.

Evidence is of the same kinds as before, kept apart:

- **Browser fixtures, in pictures**: the desktop's interface on its fixtures (`?preview=`), photographed in Chromium by `apps/desktop/scripts/shots.mjs`; the phone's remote page on its own development fixture (`/remote?fixture&view=`), photographed at a phone's size.
- **Browser checks**: the repository's `check-*.mjs` scripts in Chromium and WebKit on Windows, and again by CI on macOS and Linux.
- **The iPhone app on GitHub's Macs**: nothing here builds Swift. `ios-app.yml` built and tested it on a simulator (Xcode 27) and photographed its screens there.
- **The built website**: its static tests and the remote page's, its browser tests and the release test.

## What changed

- **Tool calls.** An opened call reads as its kind: a read as the file's numbered, coloured lines; a search as its scope, its count, its files and the matched text marked; a fetched page as its address, its question and its words; an MCP reply set out over lines; a Codex patch as a diff; the to-do list as a list; a command with what it is for under it. Locations are file rows, and a file a diff already names is shown once. Every view keeps Copy output. A file's head is one part (`FileHead`) wherever a file appears, the Changes panel included: the file type's mark, the folder quiet and the name in ink, then Open and Copy path.
- **Dialogs.** A dialog taller than the window keeps its title at the top and its actions at the foot, and only its body scrolls, with a hairline at an edge while more is behind it. On 9 December such a dialog scrolled whole and its button could sit below the fold.
- **The Git dialog.** A ready worktree's row leads with Review merge; Prepare pull request, the move, Configure setup and, apart and in red, Review retirement are in the row's menu. It drew five buttons of one weight. The row menu is one shared part (`RowMenu`), also on the Agents page.
- **The sidebar.** While Remote access is on, a light beside the bell: green while the computer can be reached, amber while it connects, the glyph in ink while a device is connected, its tip naming the device or counting several. It reads the status Settings already reads and its change event, so the app asks the relay nothing new. Folded to its rail, the sidebar keeps the chats that need you, work, failed or lost their folder, as agent marks with their state, and the open chat last; every rail control names itself in a tip. The palette opens Remote access and the theme, and Settings' search finds the colorways by name.
- **Agents** is every agent listed beside the one open: each row its mark, name and one line of how it stands; the open agent's pane its head with one action and a menu, then its accounts, then its details. Arrow keys move along the list. Setup's screen is the same page.
- **Shared parts.** The editing sheet (`.g-sheet`) under Instructions, Project memory and a project's Context files, with the shared tabs and Meter; the travelling line for a wait (`.g-progress`) and the meter with a native progress for downloads and usage limits; a red line (`.ui-error`) or a danger notice for every failure, said once; one pane (`.ui-pane`) for the browser, the Device pane and the Game pane; shared rows with an end column in the panes; the shared empty state with drawings where a list waits for its first item; the shared choice card for the agent installation chooser, and the shared segmented control, on native radios, for General and Appearance. Settings' update row opens under its row with the shared span.
- **The switch.** Its off track is a token of its own, cut from each theme's ink, a step deeper in light than a pressed fill, so an off switch shows on a card in every theme.
- **Unused classes.** 35 classes in `graphite.css` that nothing set are gone with their keyframes. Every class left there is used by name or built by the pixel loader (`g-px-1` to `g-px-3`, `g-px-volt`, `g-px-green`, `g-px-red`).
- **The iPhone app.** What acts is ink: the app's tint is the theme's primary, and a colorway's colour is the needs-you dot and a chosen agent's ring. One filled button to a view: a request's Allow once, Start or Queue in New work, Save in the brief; Stop is filled only while the message box is empty; toolbar actions are glass. The welcome's line and the pairing sheet's question and answer are set in Source Serif 4, the desktop's cut, bundled with its licence. Every empty screen is one of the desktop's own drawings, traced out of `Drawings.tsx` by a generator and held to it by the generated-sources check, with a heading, a line and at most one action. The transcript port reads memory repeats and the context's notes as the desktop does, so its goldens are current again; the demo computer's chats are timed from now.
- **The phone's remote page.** A screen's one statement in the serif; nothing paired and a pairing that is over draw the link from Remote access, off. Empty lists and an empty chat are the shared empty state with the desktop's drawings; a computer that is away and a chat that did not open are the shared notices; a failure in a chat is one red line. "Needs you" reads in ink beside the mark's dot. Allow once is the one filled answer. Send and Stop are the shared buttons: Stop is filled while the box is empty, otherwise Send.
- **The website.** Its pictures of Changes and of the browser are taken again, for the file's mark and the shared notice. Its other pictures of the app differ from a fresh take only by the fixtures' dates and stay; the README's came out byte for byte the same. Nothing the site says or draws by hand is made untrue by this pass.
- **Checks.** The opening check notes a row's arrival mark from a script that runs before the page's, so a slow Mac cannot lose it; the fixture suite runs in five parts and the Settings check in three, Remote access a part of its own; the setup actions check waits for WebKit to move the focus; the iPhone workflow photographs every main screen, takes the themes as an input, prefers an ordinary iPhone on the general runtime and runs a UI test that fails once again.

The Terms and the Privacy Policy were not touched.

## The first record's "Seen and left alone", line by line

| 9 December | 10 December |
| --- | --- |
| The sidebar keeps its layout | Its layout was right and stays. The rail keeps the chats that ask, every rail control has its tip, and the light for Remote access is at the foot |
| The Git dialog's row offers five buttons of one weight | Review merge, then the row's menu |
| A dialog taller than the window scrolls whole | Title and actions held, the body scrolls |
| An off switch is faint in light | Its own token, a step deeper |
| The Dashboard draws the focus line around its whole scrolling body | Kept, on purpose. The body is a keyboard stop because it scrolls, and a stop must show it has the focus (WCAG 2.4.7); the line is what tells a keyboard where the arrow keys will scroll. The Shortcuts pane draws the same line inside its edge |
| About 45 classes in `graphite.css` are set by nothing | 35 removed; every class left is used |
| No light for Remote access; the iPhone app and the phone's remote page keep their layout | All three built (above) |

The first record's "Not in this record" said the iPhone app's check of generated sources failed on ten stale transcript goldens. The port gained `memoryRepeat`, and the check passes.

## Seen

- **The desktop**: every fixture surface in both appearances, 352 pictures, set against 0.24.0's pair by pair with `diff-shots.mjs`. Every pair that differed was cropped to where it differed and looked at, the last sweep's 111 on 36 sheets. What differs is what this record says changed, and what moves on its own (below).
- **The surfaces changed last, in Obsidian and in Claude Code's theme**, both appearances: the install sheet, worktree setup, setup's recovery, the Git dialog with and without a merge, a new project, Quit, the coordinator, General, Appearance, the steps of Link a bot and the chat's dialogs. The held foot is seamless on each ground.
- **Every kind of tool call opened**, in Ghost: a search's matches, a file list, a web search, a fetched page, an MCP reply, an edit and a command.
- **The phone's remote page**: its eight views on the fixture at a phone's size, in Ghost in both appearances and in Obsidian and Claude Code's theme.
- **The iPhone app**, from the pull request's own run on GitHub's Macs: its 13 main screens in Ghost, Obsidian and Claude Code's theme, in both appearances, at the usual and a large text size (156 pictures), the welcome among them with a link on the clipboard.
- **The website's pictures of the app**, each against a fresh take (above).

The pictures set side by side for the owner are in `.claude/shots/ghost/` of the working copy, from `24-` on, which Git ignores; none is committed.

## Tests

All of these ran on Windows on what the branch commits, unless a line says otherwise. The app's last change was made before the first of them began; what was committed after them is the drawings generator's formatting, two of the website's pictures and this record.

- **Lint**: `pnpm lint` (Biome with `check-styles.mjs` and the other repository checks). Biome leaves 123 warnings and no error, against 121 on main; counted by file and rule the two lists are the same but for `chat.css`, four more, and the browser's stylesheet, two fewer. The four are an opened tool call's rules that outweigh the chat's general ones on purpose: a file row's link, a file's line numbers and the to-do list in a well. The browser's two went with the rules the shared pane replaced.
- **Unit**: the repository's script tests (59 pass), `packages/ui` (270 pass), the Design Lab (352 pass), the desktop (1,215 pass, 19 skipped) and its script tests (47 pass; the AppImage installer's twelve make a symlink, which Windows refuses, and are left to CI). Every workspace typechecks.
- **Rust**: nothing on the branch is Rust and `bindings.ts` did not change; CI runs the Rust tests.
- **Browser checks**, each in Chromium and in WebKit, all passing: Settings (pages, notices, Git review, project tools, profiles, worktree setup, setup recovery, steering, questions, session fallback, Terminal, Remote access, and the fifteen themes in both appearances audited with axe); the chat (40 accessibility scans an engine); the layout check over light and dark at 1440 by 900 and 960 by 640 with 120 focus stops a view, all 1,216 views clean; the fixture suite's five parts (dictation, images, the Dashboard, the message box following the chat, agent updates, the terminal chat, the canvas, the browser, the Device and Game panes, the web game, the opening, the tour, the plan, read aloud, the larger dictation model); and by themselves agent installations, setup, setup's actions, the coordinator, the terminal panel, deleting data, removing a workspace, a new chat's worktree, What's new, the sidebar's foot with the light for Remote access, accounts, Instructions, the plugin library, a chat's sign-in, the app's update, folder resolution, publishing a repository and the customization suite with Project memory.
- **Website**: its static, remote-page and admin tests (24 pass); its browser tests in Chromium and WebKit (always dark, desktop and phone sizes, with motion and without, without JavaScript, keyboard and accessibility); and the release test's download links, checksums and notes without JavaScript in both engines.
- **The iPhone app**: its generated sources held against their origins (`pnpm --filter @ghost/ios check`): the palettes, the pixel goldens, the logos, the highlighter, the icon and the drawings are current. Its Swift build, tests and pictures run on CI; nothing here can build them.
- **Third-party notices**: `third-party-notices.mjs --check` verifies the catalogue's 706 runtime records.
- **CI**, started by hand on the pull request once its app was finished: `ci.yml` (Linux, macOS and Windows, the Rust tests and the AppImage installer's among them) and `ios-app.yml` (the iPhone app's build, tests and pictures, in Ghost, Obsidian and Claude Code's theme).

## What the looking found, and what changed for it

- **An unavailable choice faded past reading.** The layout check found the executable chooser's broken entry, now a shared choice card, at 2.34:1 for its line and 3.98:1 for its path in light: the shared card dimmed a disabled choice to 56%, and that line is where it says why the executable cannot be used. A disabled choice keeps its words at full strength now; its name steps down to the line's ink, and it no longer answers the pointer. Before the shared card, the chooser drew an unavailable entry in the line's ink, which is what it does again.
- **A stale hash.** Changing the iPhone package's manifest changed the third-party catalogue's hash of it, and the website's development server refuses to start on a stale catalogue (and keeps refusing until it is restarted). `third-party-notices.mjs --write` changed that one line.
- **A check that read too soon.** WebKit gives a dialog's new step the focus a frame after the step changes; the setup actions check read the focus first and failed once here. It waits for Done to hold the focus.
- **A return the tab bar did not allow.** In the screenshot test, a chat hides the tab bar and Search, on iOS 26, turns the bar into a field; neither can be left by the tab bar. Search is photographed in the first launch, after pairing, and the chat last in the second.
- **The installing picture had lost its dialog.** Since Agents lists every agent beside the one open, the fixture's presses on Install found no button: the button is in the open agent's pane. The fixture opens the agent first.
- **The installer's terminal ran under the held foot.** The terminal sheet kept its terminal's fixed height, so once the foot was held its last lines sat behind Copy selection and Cancel; on 9 December those two were scrolled out of view instead. The sheet is a column now, and the terminal gives up the height the foot takes.
- **A shared reset took a page's margin.** The shared segmented control's reset for native radios (`fieldset.g-segmented`, margin 0) outweighed the coordinator's tabs' own margin, so its board rose 20px against them. The shared resets weigh nothing now (`:where()`), so a page's own margin holds; every other fieldset already set its own.
- **A held foot's words were a shade heavier.** Chromium draws text in subpixel colour on an opaque layer of its own, and a held foot is one, while the rest of a dialog's words are smoothed in grey. The foot's ground is now 1% short of opaque (see the judgment calls).
- **The Git dialog's hairline ran edge to edge.** A held foot reaches the dialog's edges, and the Git dialog's hairline is drawn across its foot; it keeps to the width of what is above it again.
- **The welcome's Paste looked disabled** in the iPhone pictures, because the simulator's clipboard was empty, and looking closer showed that, enabled, it is a second filled button beside Scan pairing code. It is UIKit's paste control now (see the judgment calls), and the screenshot test puts text on the clipboard first, so the picture shows it as it is after a link is copied.
- **CI's first run on the pull request found three more.** The welcome's paste configuration was called by its Objective-C name, which Xcode 27 refuses: it is `UIPasteConfiguration(forAccepting:)`. The rail's check pressed Tab to reach the second chat, and WebKit on macOS, as Safari does by default, tabs between text fields only; it presses Option+Tab there, as the chat check already did for the diff's comment buttons. And the Settings check's first part took 14 of its 15 minutes in WebKit on a runner about twice as slow as #281's, which ran the same checks in 7.5; the branch did not make it slower (it takes 141 seconds here, as main does), but the next slow runner could pass the limit, so Remote access, a fifth of the whole, is a third part with steps of its own. One layout job failed after its check had passed, when the upload of its pictures could not resolve GitHub's address.
- **What moves on its own**, so a later reader does not chase it: `shots.mjs`'s four workers share browser contexts, so stored state (a chat's terminals to restore) passes from one surface to the next, and a surface taken alone (`--only`) can differ from the full run; the terminal's text and the wing's arrival land a sub-pixel apart between takes; the pixel loader, shimmering words and the clone's line animate; the fixtures' clocks (the Dashboard's heatmap, reset times, dates) move daily. Every dialog differs from main's by about 130 pixels at its rounded corners, smoothed differently now that its body scrolls inside it; nobody can see it.

## Judgment calls

Decisions made while building that the owner has not made, for them to keep or change:

- **The welcome's Paste is quiet**: the system's paste control, ink on the raised layer, beside the filled Scan pairing code. SwiftUI's Paste button takes only a tint and fills itself with it, so in the primary it was a second filled button; UIKit's control takes both colours. It is still the system's own, so it pastes without iOS asking first.
- **A held foot's ground is a hair short of opaque** (99%), so Chromium smooths its words as it does the rest of the dialog's. Making it a layer of its own (`will-change`) does the same, but also changes how anything fixed-position inside it is placed; the missing 1% changes nothing else.
- **Link a bot stays four steps**, one decision a step, as on 9 December.
- **The phone's remote page draws the link only where nothing is paired or a pairing is over**: a pairing link's question keeps the wing, because there the page is asking about Ghost itself.
- **The rail's light reads what Settings reads.** A light that asked the relay on its own would know a little sooner when the relay is down, at the cost of a request in the background from every computer with Remote access on. It does not.

## Not in this record

- **The owner's review.** Nothing here is approved.
- **A real phone, a real assistant and the relay.** The iPhone app ran on a simulator against the computer in a box; the remote page on its fixture; the sidebar's light on fixtures of the status. The relay and the wire did not change.
- **The native window.** Nothing here changes it; it was not opened.
- **An installer.** None was built or run.
