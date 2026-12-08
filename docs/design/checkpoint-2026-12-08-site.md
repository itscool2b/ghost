# Website: review record, 8 December 2026

The record of how the website's redesign of 8 December 2026 was checked. What the site is: [visual-language.md](visual-language.md), "Website composition". What it copies from Grok Bot's page, Venice and Wabi, and what it keeps apart: [reference-audit.md](reference-audit.md). The redesign before it has its own record, [checkpoint-2026-12-06-site.md](checkpoint-2026-12-06-site.md).

The owner: "It just needs to be the best", then, of grok.com/product/bot, venice.inc and wabi.ai, "COPY THEM ALL. make the designs using juice. be hyper specific. then u make insane animations". Three builds were made that day. The first came from seven designs made in Juice, with the fifth as its base. The owner sent it back with ten notes, then "i dont like this gray and white shit. just look at the reference sites i gave", and "ony use juice when i tell u to ... make those edits yourself". The second build, made by hand, is the one most of this record is of. The owner also asked that nothing be deployed until they had seen it and asked for their changes. It went live that day on the owner's word, and they wrote back that its fields of colour were "too corny" and asked for more of the drawings. The third build answers that; its part of the record is "The third build", near the end, and wherever the parts before it say plate, flood or grain, that part says what replaced it.

Evidence here is of three kinds, and they are not the same thing:

- **The built site, in pictures**: the production build (`react-router build`) served as plain files by a small static server, so without the Worker and its headers, and photographed part by part with Playwright. Chromium with motion on at 1440, 1024, 768, 390 and 320; at 1440 again with reduced motion, and again without scripts; WebKit for the parts named below.
- **The development site**: the branch served by `react-router dev` and opened in Ghost's own browser beside the chat, 1132 pixels wide at 1.5x with motion on, where the owner could watch. It shows layout, type, pictures and motion, not the Worker's headers.
- **Tests**: the site's static tests and its browser tests. The browser tests ran on Windows in Chromium and WebKit; CI runs them again from the pull request, on macOS. Its first run failed in WebKit there, and what that showed is below ("What CI found").

Nothing was pushed until the owner had seen the second build ("dont deploy anyting when ur done. i need changes when ur done"); they then said to publish it. The preview at `preview.onghost.dev`, which serves the pages through the Worker with its headers, is built from the pull request, and what it and CI showed is written there, not here.

## What changed

The first build's frame stays: Grok's warm black and its scales, the bar, Wabi's serif and pills, Venice's words that sharpen in. The second build changed what stands in it.

- **Colour.** The page was grey and white. Its colour is now the agents' own, one each as their themes in the app have them, laid as plates the app and the drawings stand on. A plate floods to the next colour when a chat changes hands.
- **Type.** A heading is one ink and a lead one grey; the two tones are gone, and so are the hairline and tick that opened each part.
- **The opening.** "Every coding agent, one ecosystem." in the serif over the live handoff window, on a plate that takes the colour of the agent the chat is handed to.
- **Agents.** The rail of pills over a stage became a spectrum: ten bands side by side, the open one holding the app's chat in that agent's theme.
- **Features.** Eight cards became one viewer: a list of eight parts beside a plate, the open part's window standing on it, six real pictures and two drawings. Under it, eight tiles whose glyphs are drawn by hand and boil under the pointer.
- **The window edge to edge** is gone.
- **The handoff, games and remote access.** The two stories stand on plates; the Game pane and remote access are drawn by hand, in a line that boils, on plates of their own.
- **Yours, end to end.** The three drawings stand on plates.
- **The close.** One plate that floods through every agent's colour under the wing drawn by hand; the same wing stands on a page that is not there.
- **The footer.** Its large name is one outline.
- **The link-preview card** (`og.jpg`) is rebuilt to match the opening.
- **Tooling.** `check-version.mjs` no longer counts a `pnpm-lock.yaml` change that only concerns the website as a change to the app (the serif is the website's package).

The legal pages' text was not touched.

## Seen

| Where | What was looked at |
| --- | --- |
| Built site, 1440, motion | Every part, top to bottom; the opening's plate mid-flood; each of the viewer's eight parts; a tile under the pointer; the closing plate in four colours; the footer |
| Built site, 1024 and 768 | Every part. At 1024 each of the viewer's eight parts; at 768 the viewer as an accordion, the cards of "Yours, end to end" and the download cards lying down as rows |
| Built site, 1180 and 700 | "Yours, end to end" and the download cards, where their layouts change |
| Built site, 390 and 320 | Every part: the bar folded into its menu, the opening in one column, the bands one under another, the viewer as an accordion, the drawings without their words, the stories and cards stacked, nothing scrolling sideways |
| Built site, 1440, reduced motion | Every part at rest: every drawing whole, every plate in its own colour, nothing waiting unseen |
| Built site, 1440, no scripts | Every part: the first band and the first part open, the others opening as plain disclosures, both stories played out, the wing in one tracing |
| Built site, WebKit | The footer; the viewer at 1440 and 1024; "Yours, end to end" at 1024 and 768; the download cards at 768 |
| Inner pages, 1440 and 390 | Download and the 404 in full; the top of the changelog, Privacy, Terms, Ghost Plus, the page after Checkout, notices, admin signed out (a static build has no API, so it says the site answered 404, as it should) and the remote page |
| Link-preview card | `og.jpg` at 1200 by 630 |
| Development site, Ghost's browser | The opening with the handoff replaying on its plate, the viewer moving on by itself, its hairline stopping while it is held and running on once let go, the cards of "Yours, end to end" arriving out of their blur and at rest |
| Built site, before and after the stylesheet's rules were put in order | Every part at 1440 compared pixel by pixel with its picture from before, and at 1024 and 768 the parts that had not changed since their earlier pictures: the same outside what moves (the viewer's open part, the drawings' boiling line, the approval card, the relay's packets) |

## Tests

- **Static** (`node --test`): 23 pass. They hold the home page's markup without scripts, each agent's stage to the desktop's own dark palette for that agent, the pictures' sizes, the security policy's hashes, the link previews and the pages search engines get.
- **Browser** (`tests/browser.mjs`), Chromium and WebKit, both passing: always dark under a light system; the bar; Skip to content; the agents' bands (one open, the keyboard, the chat following); the viewer (each part opens, its frame stands on the plate beside the list, and under its words on a phone); the FAQ; under reduced motion every drawing whole and nothing waiting unseen; with motion the words sharpening in, the handoff, the bands and the viewer moving on by themselves, the viewer holding its turn under the pointer, with focus in it and out of the window, a block far below the window arriving when a link in it takes focus, every block arrived once the page has been walked, the wing drawn, no loop running in a zone out of the window or in a hidden tab; nothing scrolling sideways at 2560, 1440, 1024, 768, 390 or 320; without scripts the whole page; the phone menu; the inner pages; the 404 page; and axe on the home page (at rest, with motion, at 320, and on the viewer's two drawn parts), the phone menu and the inner pages.
- **Lint and types**: `check-styles.mjs`, `check-version.mjs` and the other repository checks with their tests (57 pass), Biome (no warning in any file this change touches; the 122 left in the repository are in files it does not), the site's typecheck, and the third-party notices (706 records).

The Worker's own tests need `worker-build` and were left to CI.

## What the looking found, and what changed for it

- **The viewer's picture.** It ran off the plate's right and foot, so its right edge met the page with nothing between them: words stopped mid-word at an edge no one could see, and the plate's corner showed through as a hairline. The window now stands on the plate with the colour over it and at both sides, running off the foot alone. A crop the app runs on past goes back into the window's dark at the right; a crop that comes in from the left keeps the window's own right edge as the frame narrows.
- **Its fade.** The mask's stops were shares of the whole enlarged picture, not of what the frame shows. They are set from the crop.
- **"Yours, end to end" at 1024.** Three across, the sign-ins ran past their plate and the relay had no room for its lines. The drawings read their plate's width now: the sign-ins keep the lock and lose its words, and the relay stands in a column.
- **The cards from 768 to 1023.** They stood one over another at 560px, leaving the column's right third empty. They lie down as rows across the column, and so do the download cards.
- **The drift with the scroll.** On a narrow plate it carried the chat off the plate's middle. Each plate sets how far (`--drift`), less on a narrower plate and none on a phone.
- **The drawings on a phone.** Their labels were 5px tall and their lines under a pixel. On a narrow plate the line is drawn heavier and the words are left out.
- **The footer's name.** The variable font's overlapping contours drew a box across the "t". It is filled with the page's colour over its stroke, so one outline shows.
- **The motion audit.** axe ran while the viewer was mid-arrival and failed now and then. The test stops the viewer's own advance and audits the page at rest; the two drawn parts are audited by themselves.
- **The viewer's hold.** It never held. The rule that stopped the hairline under the pointer was outweighed by the rule that starts it, whose shorthand sets it running again; a lint warning about the two rules' order pointed at it. The stop now outweighs the start. The pointer and focus are kept apart, here and on the agents' strip, so the pointer leaving does not let go of a hold the keyboard has. The browser test holds each.
- **Loops out of sight.** The same fault, wider: the rule that holds a zone's loops while it is out of the window, or the tab hidden, was outweighed by the rules that start them, so the boiling line, the message on its way, the wing's blink and the viewer's time all ran on unseen (only the drawn app's caret was held). Counted on the built page at 1440: every one of them running in a zone marked off. The hold is `!important` now, with its reason beside it, and the count is none. The test was run once with the boil left out of the hold, and failed as it should.
- **The stylesheet's order.** Seven rules stood before less specific ones they were meant to follow. They are in order (the plus of the viewer's parts and of the questions is one rule now), and the pictures before and after are the same.
- **Dead rules.** The first build's grain layer and two button sizes nothing used are removed, and an empty wrapper the hairline left behind in the questions.

## What CI found

The first CI run (macOS, 8 December) failed the browser tests in WebKit: after the test had scrolled the page, a block had still not arrived. Chromium passed there, and both engines pass on Windows.

- **The test's walk.** It scrolled a whole window at a step, 150ms apart. A block arrives only inside the window less its last 8%, so a small block in that strip (a 46px step of the handoff thread, as the page is laid out now) is above the window by the next step and is never shown to the observer. It had arrived all the same because the page scrolls smoothly: the steps ran into one glide that passed everything, as long as the machine drew enough frames of it. Measured on Windows: with the steps 5ms apart, WebKit left 18 blocks waiting; and with the test and its browser held to one processor core that a spinning process shared, a stand-in for a slow machine, the walk as it was left 9, 25 and 28 of the 76 blocks waiting in three tries. The walk now jumps half a window at a time and lets each step be drawn before the next. Held the same way it brought in all 76 each time, and again with two spinning processes. A block that never arrives is named in the failure, which was seen to do so with the walk cut to one jump.
- **Focus on a block that had not arrived.** Looking for what else could leave a block waiting found a fault of the page's own, on a narrow window: Tab brings the next control only just into view, into that same strip, so its block had not arrived and the control in focus could not be seen. Going through the page with Tab alone, that was 2 of 55 stops in Chromium and 9 of 28 in WebKit at 390 by 844 (agents' bands and the viewer's first part), 1 and 5 at 360 by 640, and none at 1024 and wider. A block that takes focus now arrives at once, without its turn among its siblings (`enhance.tsx`); the same walk then finds every stop shown, in Chromium, WebKit and Firefox, at 390 and 1440 wide. The browser test holds it: a link in the last plate takes focus without any scroll, and the plate and the row it stands in arrive. With the page's focus arrival taken out, that check fails.
- **Print** was looked at and left alone. Under print media the blocks that arrive are not shown, and the site has no print sheet: white ink on a dark page, which a printer leaves white. That second part is as true of the build before this one, so a printed copy is not something the site offers, and making one is its own piece of work.

## The third build: no plates, drawings in every part

The owner, of the second build once it was live: "Lots of those colors that act as the backgrounds they r too corny. Please looo at the reference sites I gave mann. Also use more of that art all around that art style of the drawing type thing." The three sites were gone through again for what stands behind their products, and none of them puts a block of colour behind anything ([reference-audit.md](reference-audit.md)). This build was made by hand, with no design tool.

What changed:

- **Colour.** No plate, no flood, no grain. The app stands on the page or in a dark card, and an agent's colour is a small solid shape: its mark, a spot beside its name, the line a handed chat is read down, a spot in a drawing.
- **The opening.** The window stands on the page inside its hairline, and the wing drawn by hand rests on its top edge. Its eyes follow the pointer, as the app's own wing's do, and it hops when the chat changes hands.
- **Agents.** Each band is a card in its agent's own dark theme with a spot of the agent's colour.
- **Features.** The viewer's frame is a dark card. The tiles' glyphs are larger and stand in the page's white line, with no chip of colour under them.
- **The handoff.** Each chat is a window panel, and each part has a small drawing under its words: a plan handed from Codex to Claude Code, and a line of turns that runs on past a usage limit.
- **Games and remote access.** The two drawings stand on the page in its white line.
- **Yours, end to end.** The three drawings are window panels in their cards.
- **Questions.** A small drawing over the heading, with no words in it.
- **The close.** A plain statement, and beside it the wing with the nine agents flying after it, each a spot of its own colour. The three systems' glyphs are drawn by hand.
- **Inner pages.** A drawing beside the title on the download page and on Ghost Plus, in place of the logo on a disc.
- **The link-preview card** shows the window on the page with the wing resting on it.

The legal pages' text was not touched.

Seen, on the development site photographed part by part with Playwright in Chromium: every part at 1440 with motion; every part at 1132, 1024, 768 and 390, and the opening, the handoff, the questions and the close at 320; every part at 1440 under reduced motion and again without scripts; the tops of the download page and Ghost Plus, the changelog and a page that is not there at 1440; the wing on the window with the pointer far to its left and far to its right, and mid-hop, in Chromium and in WebKit; and the link-preview card. No part scrolled sideways, no block was left waiting where scripts run, and no page logged an error. The home page was also gone through with Tab alone on the built site at 1440 and at 390 by 844 in both engines: no stop was left unseen.

Tests: static, 23 pass. Each of the fourteen assertions written for this build was seen to fail on a built page changed to break it, and a harmless change to pass. Browser (`tests/browser.mjs`), Chromium and WebKit, both passing on Windows: no plate anywhere; the wing at rest under reduced motion, and with motion hopping at a handoff and looking toward the pointer; a spot on every band, each its own colour, and the same nine flying at the close; every drawing whole under reduced motion and without scripts. `check-styles.mjs`, Biome and the site's typecheck pass.

What the looking found, and what changed for it:

- **The wing on the window** floated about 10px over the edge, then sat through it. Its place is set from the wing's own outline now: its feet are 0.062 of its width above its frame's foot, so it is set 0.052 of its width over the edge and rests on it.
- **"Yours, end to end" on a phone.** Each drawing kept the 196px box that lines the three up side by side, which left the relay with empty room over and under it. One card to a row, each drawing takes its own height.
- **The small drawings' words on a phone.** At 320 wide they were under 9px. Under 640px they are set larger, in the drawing's own units.
- **Counting what shows.** A closed band's contents still have boxes in Chromium, so a count of the spots by their boxes found 19 where 10 show. The test counts what is visible.
- **A corner nothing uses.** The 48px corner was the plates' that opened and closed the page; its token went with them, and so did the grain's file.
- **The opening's words, on a slow machine.** The test asked whether the words were still flipping in once the page had loaded. Held to one processor core beside a spinning process, WebKit took 4 to 7 seconds to load the page, this build and the one before it alike, and the words had landed by then; looking from the first frame instead was still a race the test could lose on that core. The page now notes each word's animation as it starts, and the test reads the note. With the words' rule taken out of the built sheet, the test fails there.
- **A page that gives up its arrivals, on the same machine.** The page allows its scripts four seconds to come alive; after that it shows everything whole, and the viewer, whose turns are timed under the same rule, stays on its first part. On that one core the scripts came alive at 4.7 and 4.8 seconds in this build and at 3.3 and 5.2 in the one before, so the pass about motion was watching a page that had given its motion up. That is the page doing what it is meant to on a machine that slow, and it is not this build's doing: at full speed the scripts come alive in 0.43 seconds in WebKit (0.41 before) and 0.14 in Chromium (the same). The pass about motion loads the page again until it has kept its motion, three times at most, and fails if it never does. With both changes the whole test passes on that one core: WebKit in 292 seconds (45 at full speed), Chromium in 74 (40).

What CI found on this build, and what changed for it:

- **The viewer that never took its turn.** The first run failed in WebKit on macOS where the browser test waits for the viewer to move on by itself. The viewer was not at fault: the test's gliding scroll to it had stopped with 76px of it in the window, so it had not arrived and its turn had not begun. A probe on a macOS runner (one job on a scratch branch, never merged) showed the glide ending early, and the same walk with the viewer brought in at once passing every time.
- **The cause: scroll anchoring.** WebKit has it now (Safari turned it on in 27; the runners carry Safari 27.2, and the test engine is WebKit 26.6). A block arrives by rising into place, by transform, and WebKit's anchoring follows that as if the layout had moved: it scrolls the page to hold the block still, and an adjustment made while a glide is running ends the glide. In WebKit on Windows, of 24 glides to the viewer on a page just opened, 9 stopped 934 to 1028px short and the other 15 came to rest 15 to 22px off; a reload half-way down the page came back 4 to 7px off. On the macOS runner, with the page as it was: a click on Features in the bar stopped 601, 650 and 940px short (3 clicks of 18, one of them with no pointer in the page), a glide to the viewer 707px short (1 of 12), and a reload half-way down came back 24 to 26px off (5 of 6). The build that is live (#279) has the same two rules, the glide and the arrival by transform, and does the same in this engine: on Windows, 10 glides of 10 to its viewer came to rest 16 to 22px off.
- **The page opts out of it** (`overflow-anchor: none` on the root). Anchoring holds a reader's place when the layout above them shifts, and nothing on the site shifts once a page stands: no part moved in nine seconds at any of five places down the home, download and Ghost Plus pages at 1280 and at 390 wide, nor down the changelog at 1280. On a phone the agents' bands and the viewer's parts are lists with one item open, where opening a later one closes an earlier one above it: the tapped head moves 355 to 396px up the window and stays in it, the same with the opt-out and without, in Chromium 153 and in Firefox 155. Glides and reloads land the same either way in both. So the opt-out changes WebKit and nothing else. With it, on the macOS runner, 42 of 42 came to rest where they were going (clicks in the bar with the mouse and with the keyboard, a link followed with no pointer, a reload half-way down, and glides to the viewer with a pointer in the page and without); on Windows, 21 of 21.
- **The test.** Its own scrolls bring each part in at once now, as its walk through the page already did: a check wants its part in the window now, not after a journey whose length depends on the machine. What a glide owes has a check of its own: on a page just opened, with a pointer in the page, the test glides to the viewer and fails unless the page comes to rest on it. On the build without the opt-out it fails (the page stopped at 2302, the viewer at 2310). On the macOS runner the test passed 8 times of 8 with its scrolls changed, and 6 of 6 with the opt-out and the new check; on one core beside a spinning process it passes in WebKit in 299 seconds.
- **Three desktop checks**, none of them the website's or this build's: the device pane's timing (`check-device.mjs`, "webkit h264 at 120/s: 531 ms from arrival to paint"), a first page load on a cold development server (`check:customization`, "page.goto: Timeout 15000ms exceeded") and the opening (`check-opening.mjs`, "page.waitForFunction: Timeout 12000ms exceeded"). Each has failed before on the slower Intel runners.
- **Safari itself could not be asked.** On both kinds of macOS runner `safaridriver` timed out creating a session (Safari 27.2 on macOS 26.7), with Safari opened first and four tries. What is known is what its engine does in the test build; whether a reader in Safari saw a click in the bar stop short before this change was not seen.

## Not in this record

CI, the preview with the Worker's headers and the deploy: they follow the push, and the pull request says how they went. A real phone and Safari itself were not used.

Seen and left alone: when the window changes size during the page cross-fade (`@view-transition`, older than this change), Chromium drops the transition and logs an unhandled rejection ("Transition was aborted because of invalid state. Viewport size changed"). It showed only while frames were resized during a load; nothing changes on screen. WebKit on Windows, the test engine, draws the variable fonts lighter than Chromium does; Safari itself was not opened.
