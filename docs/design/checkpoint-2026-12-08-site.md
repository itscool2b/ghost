# Website: review record, 8 December 2026

The record of how the website's redesign of 8 December 2026 was checked. What the site is: [visual-language.md](visual-language.md), "Website composition". What it copies from Grok Bot's page, Venice and Wabi, and what it keeps apart: [reference-audit.md](reference-audit.md). The redesign before it has its own record, [checkpoint-2026-12-06-site.md](checkpoint-2026-12-06-site.md).

The owner: "It just needs to be the best", then, of grok.com/product/bot, venice.inc and wabi.ai, "COPY THEM ALL. make the designs using juice. be hyper specific. then u make insane animations". Seven designs were made in Juice; Claude picked the fifth as the base and built from it. The owner asked the same day to be in the loop for design work, and to deploy nothing until they have reviewed this one and asked for their changes.

Evidence here is of three kinds, and they are not the same thing:

- **The development site**: the branch served by `react-router dev` and opened in Ghost's own browser beside the chat while the owner watched, 1132 pixels wide at 1.5x, with motion on. Other widths are the page in a same-origin frame of that width inside it (1440 scaled to fit, 1024, 768, 390 and 320); without scripts, the same frame sandboxed so that no script runs. It shows layout, type, pictures and motion, not the Worker's headers.
- **The built site**: the production build (`react-router build`, then `scripts/headers.mjs`) served as plain files with the site's own security policy, by the browser tests.
- **Tests**: the site's static tests and its browser tests. The browser tests ran on Windows in Chromium and WebKit; CI has not run them yet.

The preview at `preview.onghost.dev` has not been built: nothing has been pushed, as the owner asked.

## What changed

The home page is rebuilt in Grok's frame, Wabi's serif and pills and Venice's motion: the statement in Source Serif over the live handoff window; the agents as a rail of tactile pills over a stage in each agent's own theme; eight cards of what surrounds the chat, five framed real pictures and three drawings that play; the real window edge to edge with grain and dust; the handoff as two stories; games and remote access; three cards on what stays yours; a band of facts; the questions; and Download under the wing drawn by hand. The palette is Grok's warm black, each part opens on Grok's hairline and tick, and the type, space, corners and time have new scales. The bar and the footer keep their parts in the new frame. Source Serif 4 is the one new package. The legal pages' text was not touched.

## Seen in the development site

| Page | What was looked at |
| --- | --- |
| Home, top to bottom at 1132 with motion | The bar and its gliding fill; the statement sharpening in over the handoff replaying; the agents' row moving on and the stage crossfading between themes; the cards arriving, their frames rising and the three drawings playing twice; the window opening out to the screen's edges with grain and dust; the stories playing out; the pair; the three cards on what stays yours; the band sliding with the scroll; the questions; the wing drawing itself and boiling; the footer's name drawing |
| Home at 1440 (scaled to fit) and 1024 | Every part: the column, the cards' crops at both widths, the caption over the window's shade, the three drawings standing at their cards' feet |
| Home at 768, 390 and 320 | The bar folding into its menu, the opening in one column, the stage at 460px, the cards one to a row, the window at 4:5, the stories and the pair stacked, nothing scrolling sideways |
| Home without scripts, at 1440 | The agents as a wrapping list over the first stage, every card with its picture or its drawing whole, both stories played out, the wing in one tracing, the first answer open |
| Download, changelog, Privacy, Terms, Ghost Plus, the page after Checkout, `/404`, notices, admin | Each page in the shared layout under the new palette and scales; admin signed out (the development site has no API, so it says the site answered 404, as it should) |

## Tests

- **Static** (`node --test`): 23 pass. They hold the home page's markup (six real pictures with their words, the statement's words, the agents as a list without scripts, eight cards, eight entries, two stories, the window and its caption, three cards on what stays yours, the band hidden from assistive technology, no heading with anything over it) and each agent's stage to the desktop's own dark palette for that agent.
- **Browser** (`tests/browser.mjs`), Chromium and WebKit, both passing: always dark under a light system; the bar sticky and opaque; Skip to content; the agents' tabs (the arrow keys wrapping at both ends, Home and End, one Tab stop, focus following, the stage and the panel following, the chosen pill in the row's middle); the FAQ; under reduced motion every drawing whole and nothing waiting unseen; with motion the words sharpening in, the handoff and the agents' row moving on by themselves, the wing drawn, and nothing scrolling sideways at 2560, 1440, 1024, 768, 390 or 320; without scripts the whole page; the phone menu; the inner pages; the 404 page; and axe on each of them.
- **Lint and types**: `check-styles.mjs` and its tests, Biome (no new warnings; those left are in `remote.css` and its test, which this change does not touch), and the site's typecheck.

## What the looking found, and what changed for it

- **Changes' crop.** It cut through the chat beside the diff mid-word. It looks in from the top now, so the file tabs show and the comment fits, and its left edge comes in out of the card's dark.
- **The variables' crop.** It cut off "+ Add" and the count of variables. It is set wider.
- **The window's caption.** At 1440 it sat over the terminal's text. The shade at the window's foot is deeper, so the caption has the foot to itself.
- **What stays yours.** The three drawings stood at different heights. Each stands at its card's foot now.
- **Any ACP agent's stage.** Its grey and selected step were not Main's. They are, and the static tests now hold every stage to the desktop.
- **The terminal's picture.** No longer shown since the terminal card is drawn; it is gone with its entry in `product-images.mjs`.
- **The agents' row before the page comes to life.** WebKit's audit found it scrolled sideways with nothing in it to focus. Until the tabs replace it, it clips instead.
- **The linter.** The new sheets' rules that overrode more specific ones were reordered, or wrapped in `:where()`.
- **Phones.** The opening stands in one column under 1024px, the stage's window keeps inside its stage, the note's new line wraps, a worktree's chat ends in an ellipsis, and the relay drawing stands vertical.

## Not yet

The owner's review and the changes they ask for; then CI, the preview with the Worker's headers, and the deploy. The link-preview card (`og.jpg`) is unchanged.

Seen and left alone: when the window changes size during the page cross-fade (`@view-transition`, older than this change), Chromium drops the transition and logs an unhandled rejection ("Transition was aborted because of invalid state. Viewport size changed"). It showed only while frames were resized during a load; nothing changes on screen.
