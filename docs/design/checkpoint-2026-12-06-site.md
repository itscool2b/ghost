# Website: review record

The record of how the website's redesign of 5 and 6 December 2026 was checked. What the site is: [visual-language.md](visual-language.md), "Website composition". Why it changed and what it no longer copies: [reference-audit.md](reference-audit.md). The desktop's Main pass has its own record, [checkpoint-2026-11-25-main.md](checkpoint-2026-11-25-main.md).

The owner, of the site on X Money's frame: "The website looks kind of dog shit. It just needs to be looked like the best looking website of all time ... Just take your vision and lock in." Offered X Money's frame improved or a redesign of Claude's own, they chose the redesign.

Evidence here is of three kinds, and they are not the same thing:

- **The built site**: the production build (`react-router build`, then `scripts/headers.mjs`) served as plain files and opened in Ghost's own browser beside the chat, 1132 pixels wide at 1.5x, with motion on. Other widths are the page in a same-origin frame of that width inside it; without scripts, the same frame sandboxed so that no script runs. It shows layout, type, pictures and motion, not the Worker's headers.
- **The preview**: the branch as Cloudflare built and deployed it to `preview.onghost.dev`, the Worker and its security headers included.
- **Tests**: the site's static tests and browser tests, in Chromium and WebKit, and the Worker's tests. They ran on GitHub; their results are in the pull request.

## What changed

The frame is the site's own. A sticky bar replaces the fixed sidebar, and its Download names the visitor's system. The home page opens on the word flip over a real picture of the window, then the agents, the live handoff, six parts of the app in real pictures (Changes, the browser, the agent terminal, the project page, the project's variables and the Dashboard), the rest of the workspace, games and remote access, Download with the wing drawn in one line, the questions and the footer. The pictures come from the desktop's own preview states through `scripts/product-images.mjs`. Space, type and corners each have one scale, which `check-styles.mjs` holds. The changelog is grouped by month with each pull request linked; a page that is not there is a styled `/404` the Worker serves with its status; every page names itself for link previews; `robots.txt` and a sitemap list the public pages. The notices page became a page of the site's own. The legal pages' text was not touched.

## Seen in the built site

| Page | What was looked at |
| --- | --- |
| Home, top to bottom at 1132 with motion | The bar and its Download, the opening's word flip over the window, the agents' pills rising in, the handoff replaying, the six rows taking turns, the rest of the workspace, games and remote access, Download with the wing drawing itself, the questions, the footer's name drawing |
| Home at 2560 (scaled to fit), 768, 390 and 320 | The column and gutters, the bar folding into its menu under 768, each part's words standing over its picture under 1024, the agents' pills wrapping, the footer's name |
| Home without scripts | Every picture, the handoff's printed frame, the first answer open, the wing and the name drawn |
| Download, changelog, Privacy, Terms, Ghost Plus, the page after Checkout, `/404`, notices, admin, remote | Each page's title and panels in the shared layout; the download page's installers in the order the site names the systems; admin signed out (served as plain files it has no API, so it says the site answered 404, as it should); remote unpaired, in the app's own look |

Then a pass by script over the same build: the home, download, changelog, Privacy, Terms, Ghost Plus, after-Checkout, `/404` and notices pages, each at 2560, 1440, 1024, 768, 390 and 320 wide, with scripts and without, 108 loads in all. None scrolled sideways, none had a picture that failed to load, every one had its title, and without scripts no page marked itself as scripted.

On the preview: the notices page in the site's frame, top to bottom at 1132, with no sideways scroll, no failed request, and the site's security policy and `frame-ancestors 'none'` on its headers.

## What the looking found, and what changed for it

- **The bar's Download.** "Download for Windows" had a gap beside the word space: the platform's words were a flex item of their own, so the pill's gap opened there too. The label is one item now.
- **The opening's line.** On narrow screens it broke at the hyphen of "sign-in". It says "each signed in with your own account" now.
- **The drawn window's Settings.** Its icon read as a sun. It is a gear, as the app's own is.
- **"Past a usage limit".** Its glyph did not say what the entry means. It is two arrows passing each other: one account out, the next one in.
- **The handoff's drawn answer.** It left one word alone on its last line. Its text wraps with `text-wrap: pretty`.
- **Download's systems.** The cards stood as macOS, Windows, Linux under a heading naming Windows, macOS and Linux. The cards and the download page follow the heading now.
- **The footer's name.** On a tall, narrow screen it never drew: it stayed inside the strip the observer leaves at the screen's foot. At the end of the page whatever is on screen arrives as well (`enhance.tsx`).
- **The linter.** Its warnings of rules overriding more specific ones were cleared: those rules got classes of their own or moved before the rules they follow.
- **The terminal's picture.** It was a close-up beside the other pictures. It is captured wider (1600 by 900), so its strip is drawn near the size of the window above it.
- **The notices page.** It was the one page without the bar and the footer: a plain document the build wrote beside the site. It is a prerendered page in the site's frame now, like Privacy and Terms, showing the verified text word for word. At 12px its licenses' 80-column lines fit whole; at 13px, 29 of them wrapped a word onto a line of its own.
- **The wide pages' panels.** On the download and Ghost Plus pages, a panel's paragraphs ran 130 to 140 characters a line at desktop widths. They keep a document's measure now, 680px.

## Checked by tests

The site's static tests (the pages prerendered dark and whole without JavaScript, every picture in the build at the size the page gives it, the changelog matching `CHANGELOG.md`, the CSP's hashes, the account and remote-access wording, the notices, the 404, link previews and the sitemap), its browser tests in Chromium and WebKit (no sideways scroll at 2560, 1440, 1024, 768, 390 and 320; accessibility scans of the home page and its phone menu and of the changelog, download, Ghost Plus, after-Checkout, Privacy, Terms, notices and 404 pages; under reduced motion and with motion on, under a dark and a light system, and without scripts), and the Worker's tests. They ran on GitHub; their results are in the pull request.

## Not seen

- A real phone. The narrow widths are frames in a desktop browser and the browser tests' phone sizes.
- Safari as a person uses it. WebKit runs in the browser tests only.
- Native: nothing native changed on the site.
