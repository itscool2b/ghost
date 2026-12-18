# Changelog

What changed in the Ghost ADE app, newest first, under the day it merged in US Eastern time. The
app was called o7 until 26 November 2026 and auracode until 19 November, and the lines from then
name it as it was. Only changes to the app are listed: a change to the website, the docs, the
tests or the project's tooling alone gets no line (owner, 21 November 2026). Each line is written
in simple English about what changed for the person using Ghost: short everyday words, short
sentences, no internal names, and the headline first (owner, 16 November 2026). A pull request
that changes the app adds its own line in the same pull request; see "Changelog" in
[docs/developing-in-ghost.md](docs/developing-in-ghost.md). `node .github/scripts/check-changelog.mjs`
checks the format, and with `--dates` checks each day against the time GitHub says it merged.

## 2026-12-17

- Ghost checks for updates at its new GitHub address. Older copies can still download updates without a reinstall. ([#294](https://github.com/itscool2b/ghostADE/pull/294))

- New projects appear at the top of the sidebar. Click a project’s name to open it or the arrow beside it for project actions. Hover over a chat or focus it with the keyboard to see its agent. Long pauses no longer bring up a “Still working” notice. ([#293](https://github.com/itscool2b/ghostADE/pull/293))

## 2026-12-16

- Each browser annotation now has its own card. Add to chat keeps your note, screenshot and HTML together and leaves the message box free. Use the pencil to edit a note. The page stays still as you switch into Annotate. ([#291](https://github.com/itscool2b/ghostADE/pull/291))
- Expand a plan to read it or jump between sections. Browser selections now sit beside your message. Open one to see its screenshot and details. New installs start in Gruvbox Dark. ([#290](https://github.com/itscool2b/ghostADE/pull/290))

## 2026-12-15

- Review, edit or send back a Codex plan before it runs. Ghost remembers Plan when you reopen a chat. If an agent refuses your chosen model, Ghost stops the build and tells you why. ([#288](https://github.com/itscool2b/ghostADE/pull/288))

- Follow your workers in one coordinator chat per project. See each task, agent, model and report there. Send a correction while work is running, or queue it for later. The sidebar groups workers under the coordinator. Gruvbox is here in light and dark, and Settings > Appearance lets you preview every theme. ([#287](https://github.com/itscool2b/ghostADE/pull/287))

## 2026-12-12

- Give the Software Factory a task and it splits the work among your agents. The coordinator experiment is now Software Factory, with its own sidebar row: it plans and runs each part on the agent, model and thinking level to suit it, by your rules or Lowest cost, Balanced or Best quality. A project's name opens its page; its variables and secrets are a click away in every chat. After a usage limit, one click continues on another account or agent; usage shows your model's limit. Fixed: big checkpoints timing out and stray programs in the Dashboard on Windows, and a jumpy transcript on slow Macs. ([#284](https://github.com/itscool2b/ghostADE/pull/284))

## 2026-12-11

- Every part of Ghost now has the new look, on your phone too. An opened tool call shows what it is: a file's lines, a search's matches, a page's words. Tall dialogs keep their title and buttons in view. While Remote access is on, a light at the bottom of the sidebar says who is connected, and the folded sidebar keeps the chats that need you. Agents lists every agent beside the one you open. The iPhone app and the remote page in your phone's browser match the app, with one main button on a screen, drawings on empty screens and the serif for their few big lines. ([#283](https://github.com/itscool2b/ghostADE/pull/283))

## 2026-12-10

- Ghost has its own theme, in six colorways. The theme called Main is now Ghost and a touch warmer. Pick Ghost, Void, Bone, Obsidian, Moss or Orchid in Settings > Appearance, each in light and dark, beside the agents' themes. Settings is easier to read, with every page as short rows in cards, and Remote access is rebuilt: one card shows if it is on, Devices, Bots and Automations each have a tab, and Link a bot is four short steps. Opened tool calls, empty screens and the start screen got the same care. ([#281](https://github.com/itscool2b/ghostADE/pull/281))

## 2026-12-07

- New chats in their own worktree start from the latest code. Ghost first gets the newest main branch from origin, so a project folder you never pull, or one left on an old branch, no longer gives new chats old code. Commits you have not pushed are kept, and when Ghost cannot reach origin it says so under the worktree chip. Turn off Latest from origin in the worktree menu to start from your local branch as it is. ([#277](https://github.com/itscool2b/ghostADE/pull/277))
- Customize is one button per agent. Manage plugins and MCP servers opens the agent in a terminal, where you change them with its own commands; Ghost no longer types a command for you. MCP servers shared with every agent and the Home or Project choice are gone, along with any shared servers you added. A game chat in an Unreal or Roblox project now connects to the engine's own tools by itself while the editor runs. ([#276](https://github.com/itscool2b/ghostADE/pull/276))

## 2026-12-06

- Projects get their own page, and agents get a terminal. A project's page shows its chats, the agents you use most and what they got done, and keeps variables and secrets that its chats get without you restarting anything. Agents run commands in a terminal under the chat, which you can watch, type in or stop. Updating one agent no longer clears the other update notices, several agents can update at once, and each says when it is done. A system notification names the agent and the chat. ([#275](https://github.com/itscool2b/ghostADE/pull/275))

## 2026-12-04

- Pi works like the other agents now, and each chat's agent has its own button. Pi asks before it edits files or runs commands unless the chat is on Full auto, and it has Plan mode, a sign-in card and updates. The agent button sits beside the model, says when it needs signing in or installing, and switches agents, in Terminal view too. If your computer has no Node.js new enough, Ghost downloads its own and checks it. Customize can open an agent in a project's folder, and several windows and Settings > Agents are shorter and cleaner. ([#274](https://github.com/itscool2b/ghostADE/pull/274))

## 2026-12-03

- Customize never answers a question for you. When Claude Code first asks whether you trust a folder, Ghost waits for your answer before it takes you to MCP servers or plugins. ([#273](https://github.com/itscool2b/ghostADE/pull/273))
- The command palette reads like a menu. Each result is one line, its name with what it is beside it. A right-click on a chat in the sidebar opens its options. ([#272](https://github.com/itscool2b/ghostADE/pull/272))
- Project tools is easier to read. The terminal and each editor are one row with Open, and after one editor opens you can open another at once. Settings for Browser, Mobile and Game say who gets their tools in one line. ([#271](https://github.com/itscool2b/ghostADE/pull/271))

## 2026-12-02

- Remote access now needs a free Ghost account. Sign in with your email address and a code in Settings > Remote access; until you do, the page shows the sign-in first. Nobody pays yet: from late January or early February 2027, more than 2 connections at once will need a paid plan. ([#270](https://github.com/itscool2b/ghostADE/pull/270))
- Customize opens your agents in one press. Each agent has MCP servers, Plugins and Open: the first two open the agent in a terminal on the page and take you straight to its servers or plugins. Opening Claude Code or Codex there no longer fails with "location changed". The page is called Customize in Settings too. ([#269](https://github.com/itscool2b/ghostADE/pull/269))
- Security updates for parts Ghost is built on. The code that unpacks downloaded archives, the part that installs updates and the helpers Ghost installs for Claude Code and Codex chats now use versions with published fixes. Nothing looks or works differently. ([#268](https://github.com/itscool2b/ghostADE/pull/268))

## 2026-12-01

- Remote access is free for now, and Settings says when that ends. From late January or early February 2027, more than 2 connections at once will need a paid plan; two stay free, and so does the rest of Ghost. Settings > Remote access now says so. The sign-in and plan section that will go with it is built and stays hidden until then, so nothing else changes today. ([#267](https://github.com/itscool2b/ghostADE/pull/267))
- Ghost installs the current Pi. Install now gets Pi 1.7.0, where it got 1.0.2, after a check that Ghost's chats work the same on it: the same commands, a whole text turn and a turn that writes a file. The catalog still accepts Pi 1.0.2 and later, so a Pi you already have keeps working. ([#263](https://github.com/itscool2b/ghostADE/pull/263))
- If Ghost's window ever fails to draw, it now offers a way out. The screen says your chats are safe, and has Reload window and Copy error, where it used to tell you to fix a problem you could not see. The Shortcuts page also lists four shortcuts it had left out: showing the browser, the device and the game, and accepting a plan. And choosing the project for a new automation uses the same menu as the rest of Ghost. ([#262](https://github.com/itscool2b/ghostADE/pull/262))
- Creating a project and removing one are clearer. In a project's window you now pick its default model from the agent's own list, by name. You only type a model's ID for an agent that has not listed its models yet, and Ghost says why. If Create is not ready, one line says what it is waiting for. Removing a project or folder now asks a plain question, says what happens to its chats and files, and has Cancel beside the answer. The list of removed projects is tidier too. Ghost also installs a newer Grok Build, 1.0.97. ([#261](https://github.com/itscool2b/ghostADE/pull/261))
- The Android emulator is much smoother. Ghost was starting it in a way that made it draw the whole phone screen on the processor, even on a computer with a strong graphics card. It now uses your graphics card, and goes back to the old way by itself if that does not start. The Device pane and the Game pane also keep up better: they always show the newest picture instead of working through a backlog, and the video is a size the pane can show without waste. ([#258](https://github.com/itscool2b/ghostADE/pull/258))
- Switching a chat to another agent is one step. Choose the agent in the model menu and the chat switches at once. A line in the chat says which agent it is now on and that it got a summary of the chat so far, with Preview to read that summary and Undo to go back. You no longer have to stop the chat yourself and then confirm in a dialog. If the agent is still working, Ghost asks whether to switch after this turn or stop and switch now. In the agent list, the letter keys now jump to Grok Build and oh-my-pi as well, and an agent that is not ready says so. ([#257](https://github.com/itscool2b/ghostADE/pull/257))
- Project memory in a chat is one tidy line. Under your message it now says "Project memory · 7 notes", only the first time and again when the memory changes. Open it and you read the brief as normal text and the notes as a list with what each is for. It used to open on a raw block of text meant for the agent. After switching agents, a message could show that whole block: that is fixed, and a handoff to another agent no longer repeats the memory under every turn. ([#256](https://github.com/itscool2b/ghostADE/pull/256))
- Customize is simpler, and it no longer breaks when an agent changes. Pick an agent in Customize and Ghost opens that agent's own program, with a tip that says which command to type there, such as /mcp or /plugin, to change its MCP servers and plugins. Ghost used to read each agent's settings files to do this itself, which broke whenever an agent changed them. A chat also keeps Ghost's own tools, like the browser, when an agent's settings cannot be read. And Ghost now sees the MCP servers Grok Build takes from Cursor and Claude Code. ([#255](https://github.com/itscool2b/ghostADE/pull/255))
- Signing in to an agent no longer leaves you waiting. Ghost now notices by itself when you are signed in, so the sign-in window says so and closes with Done, even when the agent's own command is still waiting for a code you do not need. In a chat, Sign in is one button and the chat carries on by itself afterwards. In New chat, an agent that is signed out says so with Sign in beside it, before your first message fails. ([#254](https://github.com/itscool2b/ghostADE/pull/254))
- Installing an agent from Ghost works on Windows. Install in setup and on the Agents page stopped at once with an error on every Windows computer, before anything was downloaded. That is fixed. Ghost also finds Claude Code, Codex and Grok Build after installing them this way, where they used to stay "Not installed". When the installer ends, Ghost now tells you whether the agent is ready, and lets you try again if it is not. An agent Ghost cannot install has a Guide button, and one that cannot run has See why. ([#253](https://github.com/itscool2b/ghostADE/pull/253))

## 2026-11-30

- New versions of the Terms of Service and Privacy Policy reach you without an app update. When one is published on the website, Ghost shows its notice with both links, just as it does when an update brings one. ([#248](https://github.com/itscool2b/ghostADE/pull/248))
- Updating takes one step, and Ghost tells you what is new. Update and Download now get the newest version straight away, even if you skipped several, instead of one version at a time. After an update Ghost opens again by itself: on Windows it could come back hidden, so you had to click it in the taskbar. Then a card shows what changed since the version you had, across every version you skipped. ([#247](https://github.com/itscool2b/ghostADE/pull/247))
- Ghost now finds Hermes' real settings folder on Windows, and follows the Hermes profile you chose. On Windows the Plugin library was reading a folder Hermes does not use, so it showed the wrong plugins and skills, and a plugin you installed from Ghost landed where Hermes never looked. On any computer, if you switch Hermes to another profile, Ghost now reads that profile too, the same one your Hermes chats run on. ([#246](https://github.com/itscool2b/ghostADE/pull/246))

## 2026-11-29

- Hermes can use Ghost after one command. In Settings, Remote access, link a bot and choose Hermes: Ghost gives you one line to run, and from then on your Hermes can start coding tasks in Ghost, read your chats and tell you what needs you, from wherever you talk to it. Its calls stay on your computer, and the link's secret address is kept by Ghost instead of in Hermes' settings. A second line installs Ghost's skill in Hermes, and setting up the call back no longer needs a secret copied out of Hermes' files. ([#245](https://github.com/itscool2b/ghostADE/pull/245))
- Hermes shows its version and updates from Ghost, and its plugin actions work. Ghost now says which Hermes you have and when a newer release is out, and Update runs Hermes' own updater after you review it. Installing, updating, turning on or removing a Hermes plugin or skill source from the Plugin library used to be refused every time, and the same for Grok Build. Now they open for review as they should. ([#244](https://github.com/itscool2b/ghostADE/pull/244))
- Full auto and Auto-edit work again with new versions of Hermes. Hermes 0.23 gave its modes new names inside, so Ghost could not switch it and asked you before every action. Ghost now finds a mode by what the agent calls it, so the next time an agent renames one, nothing breaks. ([#243](https://github.com/itscool2b/ghostADE/pull/243))
- The Terms of Service and Privacy Policy are dated November 29, 2026, the day they went up, instead of the day before, and a section number in the Privacy Policy now points to the right section. ([#240](https://github.com/itscool2b/ghostADE/pull/240))
- The Terms of Service and Privacy Policy have a new version, so Ghost shows its notice with both links once more. They now cover Game: what your agent can do in a game you are building, getting Godot and exporting for the web, and what stays on your computer. The new version starts to apply to you when you press OK, or on December 29, 2026. ([#239](https://github.com/itscool2b/ghostADE/pull/239))

## 2026-11-28

- Put your game on the web. Export for the web, beside Play, packs a Godot game into a zip that is ready for itch.io, and shows you where the zip is and the steps to upload it. Web games get the same button. Ghost uploads nothing by itself: that part stays yours. ([#237](https://github.com/itscool2b/ghostADE/pull/237))
- See your game's art without leaving the chat. The Game pane has a new Assets view with every picture, sound and 3D model in your project, newest first. Sprite sheets play their frames, sounds show their shape and play, and 3D models turn under your mouse. When your agent makes new art, the chat tells you and one click opens it. ([#236](https://github.com/itscool2b/ghostADE/pull/236))
- Show your agent what is wrong in your game instead of describing it. Point freezes the game: click the thing that looks wrong, write a note, and your agent gets that exact object with its scene and its script. Send the last 15 seconds gives it pictures of what you just played, and it can play your run again exactly to find the bug. Tune gives you sliders for a script's numbers while the game runs, and a controller plugged into your computer plays the game too. For Godot games. ([#235](https://github.com/itscool2b/ghostADE/pull/235))
- Chats on the remote page now open every time. Sometimes you tapped a working chat there and nothing happened, however often you reloaded. A phone that fell asleep with the chat open kept its place, and after a few of those the chat was full. Now the oldest sleeping session gives up its place to you. Very long chats and very long messages open too, and when a chat cannot open the page tells you why. ([#234](https://github.com/itscool2b/ghostADE/pull/234))
- Start a game from nothing, and bring Unity, Unreal and Roblox along. In an empty folder, the Game pane now offers four small starter games (2D or 3D, in Godot or as a web page). Pick one and you have a player that moves and jumps, ready for your first message. If your project is a Unity, Unreal or Roblox game, Ghost shows the steps to connect your agent to that editor's own tools and tells you if the editor is running. ([#233](https://github.com/itscool2b/ghostADE/pull/233))
- Your agent can play web games too. For a game that is a web page (Three.js, Phaser, a plain canvas), the agent opens it in Ghost's browser beside the chat and takes hold of its clock. The game stands still while the agent thinks, plays for an exact stretch of time when the agent presses keys or clicks, and comes back as a strip of pictures. You play the same page yourself, in the same place. ([#232](https://github.com/itscool2b/ghostADE/pull/232))
- Ghost can now run the game you are building. Open a chat in a Godot project and a game button appears in its header: press Play and the game runs beside the chat, where you play it with your keyboard and mouse. Your agent can run it, see it and play it too. Time stands still while the agent thinks, and each move it makes comes back as a strip of pictures, so it can check its own work. If Godot is not on your computer, the pane offers to get it (about 82 MB). Errors show with their file and line. Web games, Unity, Unreal and Roblox projects are recognised, and Settings > Game has the switch. ([#231](https://github.com/itscool2b/ghostADE/pull/231))
- Declining a plan works the way you expect. When you ask for changes, your note now reaches the agent together with the refusal, in your own words, so it answers your question or changes the plan right away instead of asking what you wanted. Decline now stops the agent, so you can say what you want instead. The answered plan shows the note you sent. ([#230](https://github.com/itscool2b/ghostADE/pull/230))

## 2026-11-27

- Notifications are easier to spot: the bell lights up with a count and swings when something new arrives, such as an agent update. The sidebar has an Automations row. Dictation uses the small built-in voice model by default, so it starts fast and keeps up as you talk; the larger model is now a download you choose in Settings > Voice, and Ghost no longer fetches it by itself. ([#229](https://github.com/itscool2b/ghostADE/pull/229))
- Ghost opens on its wing instead of a picture of an aircraft, New chat is cleaner, and the Dashboard opens over your chats. The wing draws itself, opens its eyes and watches your pointer, then flies up into New chat, which now has one line of words over the message box and one quiet line under it for the folder, the worktree and the agent's details. The Dashboard is a panel over the window that closes with Escape, a click beside it, or when you open a chat. ([#226](https://github.com/itscool2b/ghostADE/pull/226))

## 2026-11-26

- The Terms of Service and Privacy Policy have a new version, so Ghost shows its notice with both links once more. They now name Ghost ADE and its earlier names, cover Ghost for iPhone, and say when the new version starts to apply to you: when you press OK, or on December 26, 2026. ([#225](https://github.com/itscool2b/ghostADE/pull/225))
- The picture of your agents shows a tick on each connected agent's line. On the Agents page and in setup, the green ticks were all drawn in the picture's top corner, one on top of another. ([#223](https://github.com/itscool2b/ghostADE/pull/223))
- o7 is now Ghost ADE, at onghost.dev. The app, its window, its installer and its website carry the new name, and it updates into the new app by itself with every chat, project and setting where it was. Your phone and any assistant you linked need pairing once more, at onghost.dev, because those links belong to the address they were made at. If you turned on opening at sign-in, that carries over. ([#221](https://github.com/itscool2b/ghostADE/pull/221))
- The message box and dialogs are tidier. The message box's menus now open above it, so they never cover what you are typing, and queued messages and background tasks sit on a small tray behind its top edge. The New project dialog is rebuilt, dialogs open ready to type, and the dashboard's line edits calendar is black and white like the rest of the look. A chat you stop now also stays stopped: if its agent was working when you opened the chat, o7 started it again a second later, and reverting files kept asking you to stop it first. ([#219](https://github.com/itscool2b/ghostADE/pull/219))
- o7 has a new look called Main. It is a calm black, white and grey look with thinner icons, smaller headings and tighter rows, and it is now the theme o7 opens in. Each chat in the sidebar shows its agent's mark and how long ago it last moved, and the message box is cleaner. If you chose another theme, it is kept. You can pick Main in Settings > Appearance. ([#218](https://github.com/itscool2b/ghostADE/pull/218))

## 2026-11-25

- Remote access in Settings reads more simply: the pairing dialog says to scan the code with your phone's camera, or open the link in the browser of the device you want to pair. ([#217](https://github.com/itscool2b/ghostADE/pull/217))
- The Privacy Policy changed, so o7 shows its notice with both links once more. ([#216](https://github.com/itscool2b/ghostADE/pull/216))
- A large, detailed image you add to a chat no longer fails for being too big: o7 now makes it smaller, step by step, until it fits. ([#215](https://github.com/itscool2b/ghostADE/pull/215))
- Remote access had work under the hood. Nothing changes in how you pair or use your devices. ([#214](https://github.com/itscool2b/ghostADE/pull/214))
- Pairing more than one device is quicker: after a device pairs, Pair another device in the same Settings dialog shows a new code at once. On your phone, a code scanned while the remote page is already open now pairs too, and pairing the same computer again replaces the old entry instead of listing your phone twice. ([#213](https://github.com/itscool2b/ghostADE/pull/213))
- o7 now has Terms of Service and a Privacy Policy, from BASH.AI LLC. Setup says that continuing accepts them, and if you set up o7 before today it shows them to you once with an OK. Settings > About links both. ([#212](https://github.com/itscool2b/ghostADE/pull/212))

## 2026-11-24

- Agents now open the phone themselves. When you ask an agent to build, fix or test a phone app, it starts the phone beside the chat on its own and the Device pane slides open; if Android is not set up yet, the pane shows the download for you to accept. The phone no longer jumps up and down while the agent works, and setup has a new page about it. ([#210](https://github.com/itscool2b/ghostADE/pull/210))
- Long chats no longer lock the message box. In a long chat you could not send or steer: the message box said "Could not verify the saved handoff" and that o7's database was busy. To list a chat's turns, o7 read through the whole chat once for every turn, which took more than 5 seconds in a long chat. It now reads only each turn's own part, about 30 times faster. ([#205](https://github.com/itscool2b/ghostADE/pull/205))
- The chat is cleaner. The agent's thinking no longer fills the transcript with rows between its steps: while it thinks, its newest words show under the line at the bottom of the turn, and each run of steps is one line you can open to see them all. The message box has one + button for files, images and the canvas. ([#203](https://github.com/itscool2b/ghostADE/pull/203))

## 2026-11-23

- New: an iPhone beside the chat on a Mac. The Device pane can start an iPhone simulator of the chat's own (Xcode is needed), and agents use it with the same tools as the Android emulator: they install and start the app they build, read the screen, tap, type and take screenshots. ([#202](https://github.com/itscool2b/ghostADE/pull/202))
- Grok Bot, Muse and Hermes now show their own app icons in Settings > Remote access and in setup. ([#200](https://github.com/itscool2b/ghostADE/pull/200))
- The second agent that reviews a task now also asks before changing anything unless the link may approve. Before, it could take your project's full access. ([#199](https://github.com/itscool2b/ghostADE/pull/199))
- When you link your assistant, o7 now gives it a skill that teaches it how to hand o7 whole tasks, along with a few things to try. The tour has a new stop that shows where to link your assistant. ([#198](https://github.com/itscool2b/ghostADE/pull/198))
- An assistant that runs on your computer, like Hermes or OpenClaw, can now reach o7 directly, without going through the internet. When you link it, Settings shows the command to give it. ([#197](https://github.com/itscool2b/ghostADE/pull/197))
- A chat your assistant or an automation starts now asks before changing anything unless the link may approve, even when your projects start chats with full access. ([#196](https://github.com/itscool2b/ghostADE/pull/196))
- New: automations. Give GitHub, your CI or a monitor an automation's address, and what it sends starts a task in your project with your instruction. The agent treats what was sent as information, never as orders. Find them in Settings > Remote access. ([#195](https://github.com/itscool2b/ghostADE/pull/195))
- When a task your assistant started opens a pull request, o7 watches it and tells your assistant when its checks fail or pass, when someone reviews or comments, and when it is merged. It passes on what was written only by people of your repository. ([#194](https://github.com/itscool2b/ghostADE/pull/194))
- Your assistant can leave work for tonight. o7 starts it between 1 and 6 in the morning, one task at a time and at most three a night, so it runs while your plan has room you are not using. ([#193](https://github.com/itscool2b/ghostADE/pull/193))
- With full control, your assistant can now see a picture of a chat's web page or emulator, to check that the work looks right. It never sees your own phone. ([#192](https://github.com/itscool2b/ghostADE/pull/192))
- o7 can open when you sign in to your computer, in the background, and keep the computer awake while your phone or a bot can reach it. Both are off until you turn them on in Settings > Remote access. When the computer is away, your bot is told so plainly, with when it was last connected. ([#191](https://github.com/itscool2b/ghostADE/pull/191))
- Your assistant can hand o7 a whole task in one go. It gives the goal, and o7 starts an agent on its own branch, tells it to plan, build, test and commit, then has a second agent review the work. Your assistant hears once, when it is all done. What it reads about a chat now also says the branch, what is not committed yet, and how much of the agent's usage is left. ([#190](https://github.com/itscool2b/ghostADE/pull/190))
- A linked assistant that may not answer agents can no longer switch a chat to allow edits on its own. ([#188](https://github.com/itscool2b/ghostADE/pull/188))
- You choose exactly what a linked assistant may do. A new bot link can be read only, chats, or full control, and two things are now off unless you turn them on: answering what an agent asks, and switching a chat to full access. Without the first, a bot can only decline, and you answer in o7 or on your phone. Each link has Renew for a new address, and a link unused for 90 days stops working until renewed. ([#187](https://github.com/itscool2b/ghostADE/pull/187))
- o7's version numbers now mean something. This is o7 0.2.0: from here a big new feature moves it to 0.3.0, and a small change or a fix to 0.2.1, instead of one long build number. ([#185](https://github.com/itscool2b/ghostADE/pull/185))
- Version numbers are shorter. o7 now calls itself by two numbers, like 0.1, with the build beside it where it matters ("0.1 (build 1787)" in the update panel and in Settings > About) instead of one long number. ([#184](https://github.com/itscool2b/ghostADE/pull/184))
- o7 can now tell your assistant when a chat is done. A linked bot used to keep asking how a task was going, which cost it time and tokens. In Settings > Remote access, each bot link has a new Call back button: give it your assistant's webhook address and key (with steps for Grok Bot, Hermes and OpenClaw), and o7 sends one short message when a chat that bot started finishes, fails or asks for an answer. The key stays in your computer's secure storage and is never shown again. You can send a test from the same place. ([#183](https://github.com/itscool2b/ghostADE/pull/183))
- An assistant linked to o7 now gets results it can trust. When it hands your agents a task, what comes back lists the commands that ran and how each ended, and names the one still failing with the first lines of its error, so it can tell you whether the tests passed instead of guessing. One new tool, inbox, tells it in a single call which chats are asking for an answer, which are still working and what the finished ones came to. Waits are shorter so they no longer run into an assistant's own time limit. ([#182](https://github.com/itscool2b/ghostADE/pull/182))
- Linking an assistant works better. The steps for Grok Bot were for the wrong app and are now right (Connect apps, then Add a custom connector). When you make a link, o7 tells you the moment your assistant first reaches this computer, and each link shows how many calls it has made and how many failed. A bot that started a task could be told the chat was "stopped" before the agent had begun; it now waits for the real result. ([#181](https://github.com/itscool2b/ghostADE/pull/181))
- A chat is ready as soon as you open it. After a restart, a chat's agent used to start only when you sent a message, so you could not put it in Plan first. Now you can pick Plan before the agent runs, and the agent starts by itself once the chat has been open for a second. A long plan is also shown as a plan again, with Accept, Edit, Request changes and Decline: a plan over a few pages used to appear as a cut-off block of code with only Allow once and Deny. ([#180](https://github.com/itscool2b/ghostADE/pull/180))
- When you switch a chat to another agent, the new agent now gets the real state of the work, not just the conversation. The handoff lists the commands that ran and how each ended, the folder they ran in, and the last command that was still failing with its first error, so the new agent does not have to find the broken test again. You can see exactly what it was sent: before you confirm, while it waits above the message box, and later on the message that carried it, where it opens from one line instead of filling your message. ([#177](https://github.com/itscool2b/ghostADE/pull/177))
- o7 now says once a day that a copy is running, so we can count how many people use it. When it looks for updates, it also tells o7.codes its version, its system and whether this is its first time. It sends no name, no ID and nothing about your work, and the site keeps only each day's totals. Turning off the update check in Settings turns this off too. ([#175](https://github.com/itscool2b/ghostADE/pull/175))

## 2026-11-22

- A chat no longer dies while its agent waits on background work. When Claude Code left a command running in the background (a build, tests, a server) and you went to another chat, o7 stopped that agent after ten minutes, so the chat never carried on. Now o7 leaves it running until that work is done. ([#174](https://github.com/itscool2b/ghostADE/pull/174))
- Dictation's better ear now arrives by itself. About a minute after o7 starts, it downloads the larger speech model once (486 MB), so there is nothing to press. You can stop or remove it in Settings > Voice, and o7 will not fetch it again unless you ask. It waits if your disk is nearly full. ([#173](https://github.com/itscool2b/ghostADE/pull/173))
- Dictation can get a much better ear. Settings > Voice now offers a larger speech model as a one-time 486 MB download. With it, dictation makes about 40% fewer mistakes in our tests, gets programming words right ("WebSocket", "TypeScript", "async await", "a 401"), and understands 24 more European languages. It runs on your computer like the built-in one, and you can remove it again. o7 checks the file before using it, and you can cancel the download and continue it later. ([#172](https://github.com/itscool2b/ghostADE/pull/172))
- Dictation keeps up on slower computers. It now times its own work and spaces it out, so the live words arrive in bigger steps instead of the microphone falling behind, and finishing a short dictation no longer reads it twice. ([#170](https://github.com/itscool2b/ghostADE/pull/170))
- o7 can read an answer aloud. Press the speaker under any answer and a natural voice reads it; press it again to stop. The voice runs on your computer: nothing is sent anywhere, it needs no account, and it starts almost at once. Code blocks are skipped, since code is hard to follow by ear. Settings > Voice has 38 English voices to choose from, with a button to hear each. Installers are about 60 MB larger because the voice comes with the app. Dropdowns also take the keyboard after a click on a Mac. ([#168](https://github.com/itscool2b/ghostADE/pull/168))
- A plan now reads like a document, not like a tool asking for permission. When an agent finishes planning, its plan shows with its own title, its sections and its steps, and your answers stay in view under it. Accept it, decline it, or ask for changes with a note. Edit opens the plan's own text: change it, then accept your version (Claude Code is told your version is the approved plan) or send it back for the agent to keep planning. Ctrl+Enter accepts. ([#167](https://github.com/itscool2b/ghostADE/pull/167))
- o7 has a tour. Its wing lifts off from the logo at the foot of the sidebar, flies to each part of the window in turn and points at it, and a small card says what that part is for. You are asked first, it takes about a minute, and Escape ends it. Nothing is dimmed or locked while it runs. When a later update adds something, you are offered a short tour of only the new part. Settings > General > Tour takes it again. Setup is livelier too: the wing flies in on your first launch and marks how far along you are. ([#166](https://github.com/itscool2b/ghostADE/pull/166))
- Project memory is now a short brief plus notes. Every chat in a project still gets the brief, so keep in it only what every chat needs. Everything else goes in notes: each has a name and one line saying when to read it, and an agent reads a note only when it fits the task. Agents add or change one note at a time, so adding a fact no longer pushes another out, and chats stop paying for memory they do not use. Settings > Project memory lists the notes under the brief. Memory you already have is split at its headings when o7 updates, with nothing lost. ([#165](https://github.com/itscool2b/ghostADE/pull/165))
- An agent that updates project memory is no longer sent the whole memory back with your next message. It wrote that text itself a moment before, so sending it again only used up your allowance. Other chats in the project still get the update, marked as an agent's. Agents are also told, as soon as they connect, what project memory is for and what does not belong in it. ([#164](https://github.com/itscool2b/ghostADE/pull/164))
- o7 opens with your projects and chats already there. A long-used o7 used to show an empty sidebar for about ten seconds, with a red "database is busy" line, before your chats appeared. Now the window opens with them in place, and o7 goes straight to your chats instead of showing its logo first. Clearing up after chats that were still working when you quit happens once the window is open, not before it. If your chats really cannot be read, the message has a Retry button. Diagnostics shows how long opening took. ([#163](https://github.com/itscool2b/ghostADE/pull/163))

## 2026-11-21

- A phone beside your chat, for building phone apps. Press the phone button in a chat and o7 starts an Android phone that you and your agent both use: the agent can install your app, tap, type, read the screen and check the logs. Each chat gets its own phone. The first time, o7 shows what it will download from Google and the licence, then sets Android up for you. Your own Android phone on a cable works too, once you allow the agent to use it. Turn it off in Settings > Mobile. ([#162](https://github.com/itscool2b/ghostADE/pull/162))
- Your own assistant can run your coding agents, and setup looks better. Link Grok Bot, Muse, Hermes or OpenClaw in Settings > Remote access or during setup: pick yours and o7 shows what to paste and where. A linked assistant now needs fewer steps, so it uses far less of its own allowance: one request sends your message and brings back the answer. Setup has a picture that fills in as you go. Plan mode no longer asks you to allow every command when the chat is on Full access; it still asks before any file edit. ([#159](https://github.com/itscool2b/ghostADE/pull/159))
- New chat's agent menu shows every agent in full again. It had shrunk to the width of the agent button, cutting off names and the search box and scrolling sideways. ([#158](https://github.com/itscool2b/ghostADE/pull/158))

## 2026-11-20

- The Dashboard shows how many lines your agents changed over the past year. Each day is a square that gets brighter the more lines were changed, with the year's total, your busiest month and day, and your longest and current streaks. It counts every agent, in chats and in terminal chats, but only work done in o7. Pick All or one agent to see only theirs, and point at a square to see that day's count. ([#157](https://github.com/itscool2b/ghostADE/pull/157))
- Plan and build is now part of each chat, and you can watch the agent think. Open the model menu in a chat and choose, under Plan and build, the model it plans with and the agent and model it builds with; Settings no longer has Models by role. While the agent thinks you see its newest thoughts, and afterwards "Thought for 4 s" opens to all of them. Running steps shimmer, each group of steps shows icons for what it did, and plans show their numbered lists again. ([#155](https://github.com/itscool2b/ghostADE/pull/155))

## 2026-11-19

- o7 installs as o7. This update replaces the auracode program with o7: the Start menu, desktop and taskbar open o7, and auracode leaves your list of apps. Your chats, projects, settings and sign-ins stay exactly where they were, and the code lives at github.com/itscool2b/ghostADE. ([#154](https://github.com/itscool2b/ghostADE/pull/154))
- auracode is now called o7. The app's window and everything it says use the new name; your chats, settings and installed app carry on as they are, and the program on disk keeps its old name for now. On your phone, the message box now sits right on the keyboard, with no empty space under it and the header still in view. ([#153](https://github.com/itscool2b/ghostADE/pull/153))
- The Update button looks right. Its word ran to the edge of the button with no space around it; it now sits inside with room on both sides. ([#152](https://github.com/itscool2b/ghostADE/pull/152))
- auracode has a new address, o7.codes, and using your computer from your phone works properly now. The phone page looks like your app, in your theme, light or dark. It comes back by itself after your phone sleeps, a chat opens on the first tap, a message shows the moment you send it, and long answers no longer stutter. It also tells you when your computer is asleep. After this update, pair your phone and link your bot once more: both now use o7.codes, and the ones made at the old address stop working, so nothing is left tied to it. ([#151](https://github.com/itscool2b/ghostADE/pull/151))
- Models by role. Settings > General now lets you name an agent and model for each kind of work: plan with one, build with another. Turn Plan on and the chat moves to your Planning model; when a plan is ready, Accept and build with hands it to your Building model, in the same chat or to another agent with the plan carried over. A coordinated project's coordinator and workers take their own. ([#150](https://github.com/itscool2b/ghostADE/pull/150))
- Coordinated projects, an experiment. Turn it on in Settings > Experiments and each project gets a board button: start a coordinator with a brief, and it plans the work, hands it to worker chats that each start fresh in their own Git worktree, and reports back to you. The project keeps a task board, a decision log every agent is shown, shared Context files that keep each earlier version, and routines that run on a timer. Workers cannot start workers or record decisions, at most 4 work at once, and Pause stops everything. ([#149](https://github.com/itscool2b/ghostADE/pull/149))
- auracode updates itself. When a newer version is out, an Update button shows at the foot of the sidebar: one press downloads it, checks it and restarts. auracode looks for a new version a few times a day, and you can turn that off in Settings. Every update is checked against a signature before it installs. ([#148](https://github.com/itscool2b/ghostADE/pull/148))

## 2026-11-18

- auracode has a new logo: a flying wing with two eyes. It is on the app, its icons and the taskbar. ([#145](https://github.com/itscool2b/ghostADE/pull/145))

## 2026-11-17

- auracode opens on new aircraft pictures. The fifteen text drawings are replaced by ten new pictures, from the Wright Flyer and the P-51 to the 747, the SR-71 and the Space Shuttle. Each one is drawn in your theme's own colours, light or dark, and you still see a different one each start. ([#143](https://github.com/itscool2b/ghostADE/pull/143))
- New chats no longer break your other chats, and a second project works. Slow work in one folder no longer holds up the rest. When agents are in the way, auracode names the chats and offers to stop them, and at the limit of 16 agents it stops the one idle longest instead of refusing. Terminals open in every project, two projects can set up at once, and a folder you pick stays in the project it belongs to. ([#142](https://github.com/itscool2b/ghostADE/pull/142))
- auracode looks flat, soft and clean, after the Grok Bot app, in every theme. Glass, blur and glow are gone, dark mode uses faint edges instead of shadows, and thin text is a little heavier. New chat starts with the message box, so you type first, every dropdown opens auracode's own menu, and Settings and setup show your agents joining auracode. ([#140](https://github.com/itscool2b/ghostADE/pull/140))
- Terminals open your own shell, and the keyboard stays where you type. Terminal tabs start your shell with your settings, full colour and your terminal's font, and shortcuts no longer lose your place. The Dashboard drops chats left from earlier days, and any card can be cleared or stopped. On Linux, the browser no longer stops on pages with sound or video, a page that stops can be reloaded, and menus over a page show its picture. ([#139](https://github.com/itscool2b/ghostADE/pull/139))
- auracode no longer has accounts or sync. Claude Code and Codex now sync plugins on their own, so auracode does not need to. There is no sign-in: your chats, projects and settings stay on your computer. Remote access from your phone still works. ([#137](https://github.com/itscool2b/ghostADE/pull/137))
- Linux is smooth on NVIDIA graphics, and the browser works on Wayland. Scrolling and streaming now hold 60 frames a second where they dropped to about 20. The browser beside the chat opens on Wayland instead of asking for X11, and agents' terminals work when auracode runs as an AppImage. ([#136](https://github.com/itscool2b/ghostADE/pull/136))

## 2026-11-16

- Choose a chat's model and agent from your phone. On auracode.si/remote, a chat's header now has "Model and agent". The Instructions, Project memory and Remote access pages in Settings share one cleaner look. Updating an agent now waits until its chats stop working, then shows the result. ([#135](https://github.com/itscool2b/ghostADE/pull/135))

## 2026-11-11

- Behind the scenes: the Mac app builds again. A missing piece needed by dictation had stopped the Mac installer from being made. ([#134](https://github.com/itscool2b/ghostADE/pull/134))
- Agent updates say what happened, and MCP servers come first. Update now tells you the version it reached, or that nothing changed. Plugins & MCP opens on your MCP servers, with Add server at the top. The browser has its own Settings page, and a bot link can be for chats only or for full control. ([#133](https://github.com/itscool2b/ghostADE/pull/133))

## 2026-11-10

- Cards look flat, and the Grok Build theme has new colours. Cards in Settings, the Dashboard and chats lose their borders and shadows. The dark Grok Build theme is now dark grey with off-white text. ([#132](https://github.com/itscool2b/ghostADE/pull/132))
- Remote access stays inside one workspace. A phone or bot link made in one workspace can no longer reach another workspace on the same computer. Opening another workspace ends the first one's remote sessions, and the page says so instead of asking you to pair again. ([#131](https://github.com/itscool2b/ghostADE/pull/131))
- The desktop app gets a tidier look. Your sent messages stand out more, Search sits at the top of the sidebar, and Attach has its own round button beside Send. A chat that is waiting for you shows a badge in its header. ([#130](https://github.com/itscool2b/ghostADE/pull/130))
- Settings pages are shorter and clearer. Project memory is now just your notes and one switch. Account & sync shows the four steps to set up syncing, and turning sync on keeps your theme and defaults. ([#129](https://github.com/itscool2b/ghostADE/pull/129))
- See and steer your computer's chats from your phone. Scan the code in Settings > Remote access, then open auracode.si/remote to read chats, send messages, stop a turn, answer permission requests and start chats. A bot link lets an assistant such as Grok Bot do the same. Everything sent between your phone and your computer is encrypted, and it all stays off until you turn it on. ([#128](https://github.com/itscool2b/ghostADE/pull/128))
- Project memory sent with a message is now tucked behind one line. The chat used to show the whole memory as part of your message. Now it shows only your words, with "Project memory" underneath to open what the agent received. ([#127](https://github.com/itscool2b/ghostADE/pull/127))

## 2026-11-09

- Several terminal chats can run at once. Before, a second terminal chat was refused while the first was running. Now up to eight can be open across the app. ([#123](https://github.com/itscool2b/ghostADE/pull/123))
- A long turn shows just its answer when you reopen the chat. Before, a very long turn showed every step. Now its steps fold under "Worked for" like any other finished turn. ([#122](https://github.com/itscool2b/ghostADE/pull/122))
- Behind the scenes: release builds work again. A change that came with the built-in browser had stopped installers from being built. ([#121](https://github.com/itscool2b/ghostADE/pull/121))
- A browser now sits beside the chat. Open it with the globe in the chat's header. It has tabs, an address bar, saved passwords and downloads. Agents can open, read and click pages in it but never see your passwords, and Annotate lets you mark part of a page and send a note about it to the agent. ([#120](https://github.com/itscool2b/ghostADE/pull/120))
- The message box is plainer, and Canvas narration no longer overflows. The coloured ring around the message box is gone. In Canvas, what you say scrolls inside four lines under the drawing, and Finish puts the drawing and your words straight into the message. ([#119](https://github.com/itscool2b/ghostADE/pull/119))

## 2026-11-08

- OpenCode and Pi now start on Windows. OpenCode installed with npm and Pi installed with its own installer both showed as broken before. They now work in Chat and in Terminal. ([#118](https://github.com/itscool2b/ghostADE/pull/118))
- Canvas lets you draw a sketch and add it to your message. Open it beside Attach, then draw with pens, shapes, arrows and text. Press Talk to explain the drawing as you make it. Add to message attaches the drawing and what you said. ([#116](https://github.com/itscool2b/ghostADE/pull/116))
- Terminal now works for more agents. Grok Build, OpenCode, Hermes, Pi, oh-my-pi, Cursor and Antigravity can open in their own interface inside auracode, as Claude Code and Codex already could. What happens in the terminal comes back into the chat. ([#115](https://github.com/itscool2b/ghostADE/pull/115))

## 2026-11-07

- auracode opens on a military aircraft drawn in text characters. There are fifteen, and you see a different one each start. Notices now wait behind a bell beside Settings instead of floating over the page. New chat opens only when you ask for it. ([#114](https://github.com/itscool2b/ghostADE/pull/114))
- Notices moved to the top right, under the header. They fold into one until you point at them, and each has a short title and one line. When an agent update fails, Run in terminal runs it again so you can see its output. ([#113](https://github.com/itscool2b/ghostADE/pull/113))
- New chat opens on a fighter jet drawn in text characters. There are sixteen, and you see a different one each time auracode starts. It replaces the logo and title. ([#112](https://github.com/itscool2b/ghostADE/pull/112))

## 2026-11-06

- A chat's access no longer says "Access unavailable" before its first message. A chat opened after a restart shows its access and lets you change it. A new Claude chat that never got a message now starts again after a restart instead of failing. ([#111](https://github.com/itscool2b/ghostADE/pull/111))
- New chat no longer opens on a long list of folder paths. Folders kept from deleted chats now sit behind one "Retained worktrees" line. It opens by itself only when one of them needs recovery. ([#110](https://github.com/itscool2b/ghostADE/pull/110))
- A terminal chat counts as Working only while its agent is busy. On the Dashboard, one that is waiting at its prompt sits under Finished as "Open in the terminal". ([#109](https://github.com/itscool2b/ghostADE/pull/109))
- In a terminal chat, every key now goes to the agent. For example, Shift+Tab changes Claude Code's mode instead of moving around the app. Ctrl+Tab leaves the terminal and Ctrl+Shift+C copies. The Dashboard also fills its space again and keeps its cards in order. ([#108](https://github.com/itscool2b/ghostADE/pull/108))
- Terminal chats arrive for Claude Code and Codex. A chat can open in the agent's own interface inside auracode, from the chat's header, from New chat, or as the default in Settings. It keeps the chat's account, MCP servers and project memory, and the conversation comes back into the chat when it ends. ([#107](https://github.com/itscool2b/ghostADE/pull/107))
- Notices now appear at the bottom right, above the message box. Each shows the agent's logo and an Update button. Grok Build and Cursor can now be updated from the app when they were installed with their own installers. ([#106](https://github.com/itscool2b/ghostADE/pull/106))
- Chats and projects show up again after an update or a restart. Before, the sidebar could stay empty with "database not available". It now fills in as soon as the app's data is ready. ([#105](https://github.com/itscool2b/ghostADE/pull/105))
- Choose which agents can use each shared MCP server. A server can be for every agent, including ones you install later, or only for the agents you pick. Set this when you add or edit it in Plugins & MCP. ([#104](https://github.com/itscool2b/ghostADE/pull/104))
- The sea lion and turtle animation is gone. They no longer swim along the message box while an agent works. ([#103](https://github.com/itscool2b/ghostADE/pull/103))
- A notice tells you when an agent has a newer version. It has an Update button and comes back at each start until you update. Typing while an agent works no longer makes the chat flicker. ([#102](https://github.com/itscool2b/ghostADE/pull/102))
- Processes is now the Dashboard. It shows every chat as a card in three columns, Needs you, Working and Finished. A card opens its chat and shows what a working agent is doing. ([#101](https://github.com/itscool2b/ghostADE/pull/101))
- Load earlier now brings back a bigger piece of the chat at once. It keeps loading until 20 more turns appear, and long chats stay light. ([#100](https://github.com/itscool2b/ghostADE/pull/100))
- The agent list in New chat now opens downward. A long list no longer runs under the title bar and hides its search box. ([#99](https://github.com/itscool2b/ghostADE/pull/99))

## 2026-11-05

- Releases now include Linux. Once a signed release is out, auracode on Linux updates itself as it does on the other systems. ([#96](https://github.com/itscool2b/ghostADE/pull/96))
- auracode now runs on Linux. It comes as deb, rpm and AppImage packages. The tray icon, notifications, Keep awake, sounds, dictation and terminals all work, and files open in VS Code, Cursor or Zed. ([#93](https://github.com/itscool2b/ghostADE/pull/93))
- Share one agent's MCP server with every agent. In Plugins & MCP, choose Preview and copy, then Share with every agent. Its keys stay on this device. Agents that cannot use shared servers now start without them and say so, instead of refusing to start. ([#92](https://github.com/itscool2b/ghostADE/pull/92))
- Terminals come back after a restart. A chat's terminal panel offers the terminals it had open, and starts them again when you choose Resume. Nothing starts by itself, and earlier output is not kept. ([#91](https://github.com/itscool2b/ghostADE/pull/91))
- Worktree chats get a Run button. Save a Run command for the folder, then start it from the chat's header and open its address until you press Stop. Each worktree gets local ports of its own, so several can run side by side. ([#90](https://github.com/itscool2b/ghostADE/pull/90))
- File names in a chat open in your editor at the right line. This works for paths in an agent's answers, in a step's files, in the changed-files card and in Changes. Choose the editor in Settings > Chats. ([#89](https://github.com/itscool2b/ghostADE/pull/89))
- A new setting plays a sound when a chat needs you. You hear a short, quiet tone when a chat finishes, fails or needs you, even while auracode is in front. It is in Settings > General and is off by default. ([#88](https://github.com/itscool2b/ghostADE/pull/88))
- Search inside a chat with Ctrl+F (Cmd+F on Mac). A bar counts and highlights every match in your messages and the agent's answers. Step through them with Enter and Shift+Enter. ([#87](https://github.com/itscool2b/ghostADE/pull/87))
- Commit and push your changes from inside auracode. In the Git workspace dialog, pick the changed files, write a message and review the commit before it is made. Then push the branch. ([#86](https://github.com/itscool2b/ghostADE/pull/86))
- Changes folds long files and can undo a single change. Each change shows with three lines around it and the rest folded. Revert above a change puts back just those lines. ([#85](https://github.com/itscool2b/ghostADE/pull/85))
- Comment on lines in Changes and send the comments to the agent. All your comments go as one message that quotes each line. You can also ask the agent to review the changes and report problems before it edits anything. ([#84](https://github.com/itscool2b/ghostADE/pull/84))
- More agents show a command's output as it runs. Where a chat said "terminal output is not available", you now see the output as it comes and how the command ended. ([#83](https://github.com/itscool2b/ghostADE/pull/83))
- MCP server forms now show in Claude and Codex chats. Forms and browser steps that MCP servers ask for used to be cancelled. The Session tab also lists what the session loaded, such as MCP servers, skills, plugins and subagents. ([#82](https://github.com/itscool2b/ghostADE/pull/82))
- Fork keeps the agent's memory, and Rewind restores your files. Fork into a new chat from the latest answer continues Claude's or Pi's own session, with everything it knew. Rewind on a sent message puts files back to how they were before it, then lets you edit the message. You can also steer Pi while it works. ([#81](https://github.com/itscool2b/ghostADE/pull/81))
- Answers now show coloured code, maths and diagrams. Code uses the theme's colours, maths is set out properly, and Mermaid diagrams are drawn, with their source a click away. ([#80](https://github.com/itscool2b/ghostADE/pull/80))
- Agent steps show more detail. An opened tool call shows what it was given, a web search lists the pages it found as links, and an edit counts its changed lines. Claude's to-do list shows as a checklist, and the chat's menu has Compact conversation. ([#79](https://github.com/itscool2b/ghostADE/pull/79))
- Settings is now one screen with a search box. The search finds any setting. Chats can keep the steps of finished turns open, and Voice can test your microphone. ([#78](https://github.com/itscool2b/ghostADE/pull/78))

## 2026-11-04

- Dictation is built in and has no time limit. It runs on your device. Words appear at the cursor as you speak, Finish adds them to your message and Cancel removes them. ([#77](https://github.com/itscool2b/ghostADE/pull/77))
- A finished turn folds its work under one line. The line reads like "Worked for 1 min 42 s · 12 steps" and sits above the final answer. A card under the answer names the files that changed. ([#76](https://github.com/itscool2b/ghostADE/pull/76))
- More of a chat fits on screen. Text is a little smaller and answers use the full width. Choose the Comfortable text size in Settings to get the earlier size back. ([#75](https://github.com/itscool2b/ghostADE/pull/75))
- Claude Code's theme is now the default look. This applies only if you never chose a theme. A theme you picked, Aura included, is kept. ([#74](https://github.com/itscool2b/ghostADE/pull/74))
- The controls around the message box are quieter. Only Send is filled in. Your account shows as its initial with a ring for its usage, and the picker lists models, thinking levels, then every agent. ([#73](https://github.com/itscool2b/ghostADE/pull/73))

## 2026-11-03

- Settings offers a theme for every supported agent. There is one each for Claude Code, Codex, Grok Build, Pi, Antigravity, Cursor, OpenCode, oh-my-pi and Hermes, beside Aura. Each comes in light and dark and applies at once. ([#72](https://github.com/itscool2b/ghostADE/pull/72))
- Grok Build and Hermes now show their plugins and marketplaces. Claude Code marketplaces show where they come from again. You can add a marketplace from a GitHub repository, a Git address or a local folder. ([#71](https://github.com/itscool2b/ghostADE/pull/71))
- See everything your agents are running. A new Processes page lists each chat's subagents, background commands and programs, with a Stop button. Stop in a chat now says it also ends running tasks. ([#70](https://github.com/itscool2b/ghostADE/pull/70))
- Dictation now records on Windows. Before, small audio glitches ended every recording after a tenth of a second. Turning speech into text is also much faster, under a second for 11 seconds of speech instead of 18. ([#68](https://github.com/itscool2b/ghostADE/pull/68))
- The working line shows the model maker's logo. While an agent works, you see the logo of the company whose model is doing the work. ([#66](https://github.com/itscool2b/ghostADE/pull/66))

## 2026-11-02

- Subagents and background commands appear above the message box. Click one to open a panel that follows its progress. ([#65](https://github.com/itscool2b/ghostADE/pull/65))
- Switch a Claude Code chat's account from the message box. You can also see how much each account has used, and read a plan before the agent runs it. The app's glow effects are gone. ([#63](https://github.com/itscool2b/ghostADE/pull/63))
- Behind the scenes: installing a locally built copy of the app on Windows is safer. If the new copy fails to start, the previous app comes back. More of the app is also tested automatically. ([#62](https://github.com/itscool2b/ghostADE/pull/62))
- Image attachments show small previews. You see them before sending and in the chat's history, and can open one to see it larger. ([#61](https://github.com/itscool2b/ghostADE/pull/61))
- Dictation in the message box works offline. It needs a one-time download first, which is checked before use. ([#60](https://github.com/itscool2b/ghostADE/pull/60))
- Newly installed agents are found without restarting auracode. This also covers Cursor's own install on Windows. ([#59](https://github.com/itscool2b/ghostADE/pull/59))
- Links in Settings open the right Customize page. Plugins & MCP, Instructions and Project memory open in Customize, and your chat and draft stay as they were. ([#58](https://github.com/itscool2b/ghostADE/pull/58))
- Questions and permission requests appear one at a time. They show in the order they arrived, with a count of how many are left. ([#57](https://github.com/itscool2b/ghostADE/pull/57))
- A working turn shows one line with the time so far. Tool details also open more smoothly. ([#56](https://github.com/itscool2b/ghostADE/pull/56))
- The model picker switches models reliably. It also keeps the thinking level in view. ([#55](https://github.com/itscool2b/ghostADE/pull/55))
- Agents can now edit project memory directly. A switch in Customize > Project memory turns this off, so that their edits wait for your review instead. ([#54](https://github.com/itscool2b/ghostADE/pull/54))

## 2026-11-01

- A Claude chat that hits its usage limit can switch accounts. It carries on with another account you added, and keeps its history. ([#53](https://github.com/itscool2b/ghostADE/pull/53))
- Behind the scenes: auracode can be developed safely from inside auracode. Test builds keep their own data and run separately, so they never touch your installed app. ([#48](https://github.com/itscool2b/ghostADE/pull/48))
- New worktree chats get the folder's private instruction files. Instruction files that Git ignores used to be missing there, so agents ran without them. This is on by default and can be turned off. ([#47](https://github.com/itscool2b/ghostADE/pull/47))
- The desktop app gets a new look called Halo. Windows look like glass over your system's own window background. ([#46](https://github.com/itscool2b/ghostADE/pull/46))
- Shared MCP servers and project memory arrive, with new chat controls. Access and Plan controls sit beside a searchable picker for agent, model and effort. Customize holds Plugins & MCP, instructions and project memory. ([#45](https://github.com/itscool2b/ghostADE/pull/45))

## 2026-10-31

- Automatic checkpoints are now off unless you turn them on. Ordinary messages send without the delay of saving a snapshot of your files first. Checkpoints saved earlier stay available. ([#44](https://github.com/itscool2b/ghostADE/pull/44))
- Messages reach the agent faster when checkpoints are on. Saving a checkpoint of your files before each message takes far less time. ([#43](https://github.com/itscool2b/ghostADE/pull/43))

## 2026-10-30

- The desktop app gets a new look, called Aura. It follows your system's light or dark setting, and you can choose Light or Dark yourself. ([#42](https://github.com/itscool2b/ghostADE/pull/42))

## 2026-10-29

- An interrupted clone can be recovered safely. If copying a repository is cut short, auracode remembers it and offers to open the folder or try again in another folder. ([#41](https://github.com/itscool2b/ghostADE/pull/41))
- Interrupted changes to Instructions recover safely. Edits you made to those files outside auracode are not lost. ([#40](https://github.com/itscool2b/ghostADE/pull/40))
- The Plugin library fills in one agent at a time. You see results sooner, and the row menus stay where they are. ([#39](https://github.com/itscool2b/ghostADE/pull/39))
- You can write messages while a new worktree is being set up. They wait in a queue and send when the setup is done. ([#38](https://github.com/itscool2b/ghostADE/pull/38))
- Revert is safer. Before it changes your project, auracode saves checked copies of the original files so they can be recovered. ([#37](https://github.com/itscool2b/ghostADE/pull/37))
- Cleaning up saved sign-ins removes only auracode's own entries. Running two copies of the app at the same time is also safer. ([#36](https://github.com/itscool2b/ghostADE/pull/36))
- Sent messages are tracked more reliably. A message being sent is no longer mixed up with another, and held messages keep their order. ([#35](https://github.com/itscool2b/ghostADE/pull/35))
- Sending, queues and recovery are more reliable. You can write during setup, held messages keep their order, interrupted work recovers safely, and the Plugin library fills in step by step. ([#34](https://github.com/itscool2b/ghostADE/pull/34))

## 2026-10-28

- Fixes for Windows. The terminal panel now works, the title bar matches the app, and choosing a project in New chat no longer changes the agent you picked. Names and setup messages are clearer too. ([#33](https://github.com/itscool2b/ghostADE/pull/33))
- A queued message now says why it is waiting. It also no longer waits forever when an agent fails to report that it has finished. ([#32](https://github.com/itscool2b/ghostADE/pull/32))
- The Claude, Grok, Antigravity and Hermes logos are added. Every supported agent now shows its real logo in the app. ([#31](https://github.com/itscool2b/ghostADE/pull/31))
- Codex, Cursor, OpenCode, Pi and oh-my-pi show their real logos. You see them beside each agent in the app. ([#30](https://github.com/itscool2b/ghostADE/pull/30))
- An agent's opened details on the Agents page line up neatly. This is a small layout fix, with a new automatic check for it. ([#29](https://github.com/itscool2b/ghostADE/pull/29))
- Follow-ups to the water design. The Agents and Plugin library pages sit in the same panel as chat, and the swimming animals use far less of your computer's power. The old dotted background is removed. ([#28](https://github.com/itscool2b/ghostADE/pull/28))
- Each agent now appears once in the list. Before, some had a second entry for another way of connecting. That choice is now a Connection setting on the Agents page, and it is automatic by default. ([#27](https://github.com/itscool2b/ghostADE/pull/27))
- Uninstalling auracode removes all of its own data. Settings can do the same. Your coding agents are left alone. ([#26](https://github.com/itscool2b/ghostADE/pull/26))
- The app gets the water design. The chat sits in a rounded panel, the opening screens show lit water with a seal and a turtle, and small spaces have gentle motion. ([#25](https://github.com/itscool2b/ghostADE/pull/25))
- A new Instructions page manages what your agents are told. Use one shared file for every agent, or a file per agent. You review every change before it is saved. ([#24](https://github.com/itscool2b/ghostADE/pull/24))
- The Plugin library has a section for each agent. It lists what each agent itself reports, shows whether an update is available, and syncs agent by agent. ([#23](https://github.com/itscool2b/ghostADE/pull/23))
- Fixes from testing on Windows. Changes made just before quitting are no longer lost. The foot of the sidebar is now only the logo and a Settings button. ([#21](https://github.com/itscool2b/ghostADE/pull/21))
- Clone a repository from inside auracode. It is offered when you first set up and in New project. Making an account is an optional step, and more agents can be installed and signed in to from the app. ([#20](https://github.com/itscool2b/ghostADE/pull/20))

## 2026-10-27

- Fixes found by testing the app on Windows. Among them, the first message in a worktree chat is no longer held back, and changed lines show in the right order. ([#18](https://github.com/itscool2b/ghostADE/pull/18))
- A terminal panel sits at the bottom of each chat. There is also help with merge conflicts, where you can ask the agent to resolve them or open the folder in your editor. More editors are supported, such as Zed and the JetBrains ones. ([#17](https://github.com/itscool2b/ghostADE/pull/17))
- Small gaps are closed across chats and Settings. You can edit and reorder queued messages, open the first nine chats with Ctrl or Cmd plus a number, and set a default agent and model. Settings adds switches for notifications, Keep awake and running in the tray. ([#16](https://github.com/itscool2b/ghostADE/pull/16))
- New chats get their own worktree automatically. A worktree is a separate copy of the project, so chats do not get in each other's way. You can still switch a chat to Local or change its branch before you create it. ([#15](https://github.com/itscool2b/ghostADE/pull/15))
- Behind the scenes: groundwork for chats in their own worktree. The app can now create a chat in a separate copy of the project and recreate a deleted copy. The buttons for it come in a later change. ([#14](https://github.com/itscool2b/ghostADE/pull/14))
- Every screen of the app is redesigned. The sidebar, header, chat and account row all have a cleaner look. ([#13](https://github.com/itscool2b/ghostADE/pull/13))
- OpenCode can be installed with one click on the Agents page. ([#12](https://github.com/itscool2b/ghostADE/pull/12))
- Behind the scenes: the desktop app's buttons, fields and dialogs now share one style. This prepares for the redesign of each screen. ([#11](https://github.com/itscool2b/ghostADE/pull/11))
- The seal and turtle logo is now used everywhere. It replaces the old pixel letter in the app and in every icon. ([#7](https://github.com/itscool2b/ghostADE/pull/7))
- The app gets a dark look called Graphite. It is black with one lime accent colour. This change also adds the view that shows a chat's conversation. ([#6](https://github.com/itscool2b/ghostADE/pull/6))

## 2026-10-25

- The first real agent chats work. auracode can now run Hermes, Claude Code and Codex in one chat window. ([#2](https://github.com/itscool2b/ghostADE/pull/2))
- Behind the scenes: the project is started. It has the basic app window, safe storage on your device and automatic checks. ([#1](https://github.com/itscool2b/ghostADE/pull/1))
