# Ghost website review, 14 December 2026

The [website composition](visual-language.md#website-composition) keeps Ghost’s warm black,
serif statements and hand-drawn line. The opening model takes its outline and eye
cutouts from the same Ghost paths as the flat logo. The matte white wing banks on hover
or tap, lands on the opening window and returns to ink at the close. The path between
devices, download page, Ghost Plus page and link preview all use the brand mark.
The smiling player appears only in the Skyhop examples, including the hand-drawn replay.

The visitor chooses one of nine agents or another ACP agent in a single window.
The window keeps its palette. An ink stroke underlines the choice. A gallery groups the four
product close-ups, each with a drawn note. The first shows the Play now
button on Skyhop, a pixel-art page made for the example. The desktop preview simulates
picking the button and opens Ghost’s Annotate editor. The game illustration returns to
Skyhop’s moon, gems and flag with a replay button and four samples of the jump. The laptop carries the real window capture.
The phone in front of it carries an illustrated list of chats.
The other twelve features live in three disclosures. The site keeps native scrolling,
the system-specific downloads and the original account and remote access flows.

## Verification

- Inspected the built opening at 320, 390, 768, 1024, 1440 and 1920 CSS pixels. Reviewed
  the other sections and supporting pages in browser previews. Corrected a WebKit wrap
  at 320 pixels with doubled text size.
- Ran the Chromium and WebKit browser checks, including keyboard access, axe, reduced motion
  and disabled JavaScript. Checked fallback drawings with WebGL blocked and after simulated
  context loss. Replayed the jump and switched to reduced motion while the page was open.
  The web and Worker suites passed with 24 and 25 tests respectively.
- A short scroll across the opening averaged 59 and 60 animation frames per second in local Chromium
  at 1440 and 390 pixels wide. Largest contentful paint took 288 and 140 ms respectively.
  Layout shift stayed below 0.01 in these samples. These figures come from a local static
  server on a desktop GPU. Network and physical phone performance remain unmeasured.

This review covers the website. Playwright WebKit ran on Windows. Native Safari, iPhone
and desktop app acceptance are outside this browser evidence.
