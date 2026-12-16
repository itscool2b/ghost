# Ghost website review, 15 December 2026

The [site direction](visual-language.md#website-composition) starts with a pending handoff.
A wing pulls a perforated sheet through the work. The paper catches in a sorter, splits into
three jobs and folds back into a report. The worker still owes a diagram. That detail matters.
Software Factory is an experiment you turn on, and you decide when the job is ready.

## What to look for

- The opening pairs a real Ghost window with “Many agents. One window.” On a phone the
  handoff, Preview and Undo are in the first screen. Choosing an agent changes the example
  beside the list. The photograph keeps its original agent, message and palette.
- A section of the sorter stays in view on a large display. On narrow or short screens, and
  with motion reduced, each step gets its own illustration. The page always scrolls normally.
- Four close-ups show annotation, the terminal, a diff and project activity. The next spread
  shows project variables with the secret masked, worktrees, memory and Appearance.
  All six colorways belong to the app. The website stays on warm black.
- The four positions in the Skyhop jump work as radio buttons even with scripts off.
  The browser permission request on the phone stays unanswered. The iPhone app, browser
  access and the development simulator are distinct.
- Three drawings explain who has the keys, who grants permission and how the phone
  connects. The questions open in place. A perforation leads to the three systems and
  the installers, then the foot of the page.
- Download groups the files by system, keeps the checksums close to each file and
  separates installer signing from signed updates. The Changelog has native month links
  and a bookmark. The gated Plus pages distinguish the free period from planned limits
  and make no claim that a checkout succeeded.
- The unpaired remote page and the admin screens keep their own jobs. Only the public
  frame changes around the legal documents. Missing pages and failures have distinct
  recovery instructions.

## Initial review, 15 December

The [capture script](../../apps/web/scripts/product-images.mjs) uses the real desktop
components and remote browser client with public fixture data. It saves seventeen WebPs,
including four narrow details, and a 1200 by 630 link preview. The [image register](../../apps/web/app/product-images.json)
has the measured pixel sizes. Reproduce the captures with the [web instructions](../../apps/web/README.md).
No private session, native app window or real customer account appears in them.

Chromium inspection covered home, Download, Plus, its return page, Changelog, Remote, Admin,
Terms, Privacy, third-party notices, the 404 route and an unknown address at 1440 and 390 CSS
pixels. The key home scenes were also opened at 320, 768, 1024 and 1920. The handoff begins
434 pixels down at 1440 and 457 pixels down at 390. The previous 390 layout began at 794.
Remote states used local fixtures. Admin counts and errors used intercepted local test responses.

The second inspection covered all routes at 1132 and 1280. At 1024, 1132, 1280, 1366 and
1440, check the opening on arrival, partway down and after scrolling back to the top.
The picture keeps all four edges and the full sidebar. At every whole width from 1024 to
1440 the frame had at least 32 pixels on either side and 80 pixels before the next heading.
In the gallery the terminal, project chart, annotated diff and dashboard each fit their frame.

The Chromium and WebKit suites check keyboard use, enlarged text, contrast, still and moving
scenes, dark appearance under a light system, the script-free paths and the real missing-page
response. Extra touch checks cover the menu, agent selection, game frames, replay, a live
motion preference change, FAQ, a checksum and month navigation. Chromium also ran in forced
colours. Check the generated site after minification. The SVG strokes must stay visible
through all three held takes and settle without an idle loop.

## Initial performance measurements

Measured on the production build against the previous live home page. The comparison
gzips the HTML and each unique initial stylesheet and script separately.

| Resource | Previous bytes | Branch bytes | Allowed increase |
| --- | ---: | ---: | ---: |
| JavaScript | 163,237 | 163,058 | 12 KiB |
| CSS | 24,732 | 23,399 | 6 KiB |
| HTML | 41,527 | 42,600 | 12 KiB |

The optional 3D bundle is 155,138 bytes gzipped, about 151.5 KiB, loaded after first paint.
The opening WebP is 88,560 bytes on desktop and 25,530 bytes on a phone, within 120 and 60 KiB.
All seventeen WebPs together are 847,966 bytes, below 1.2 MiB even counting both crops.

With Chromium at 390 by 844, touch, 2x pixel ratio, 4x CPU slowdown, 4 Mbps and 110 ms
latency, the opening image was the largest contentful paint at 1.132 s. Layout shift was
zero. Scrolling each of the opening, Factory, game and device scenes for 2.5 seconds
averaged 60 frames per second with a 95th percentile interval at or below 16.8 ms. The
targets were 2.5 s, at most 0.01 layout shift and 20 ms. The slowest sampled frame took
16.8 ms. Setup still produced main-thread tasks up to 387 ms in this emulation. On touch phones
the renderer waits for scrolling to settle before building the next model. The drawings
are already in the page. At 1.6 Mbps and an emulated 2 GB of memory the site stayed in ink,
with a 2.212 s largest paint, 0.00145 layout shift as the type settled and a 95th percentile
interval at or below 16.8 ms. One frame in the opening took 50 ms.

## Follow-up, 16 December

The owner reviewed the uncropped preview and asked for a quieter finish before shipping.
We compared both [references](reference-audit.md) beside the preview at 1440 and 390 CSS
pixels. The new opening has one action. A single fold carries the wing. The photographs
and devices rest while the line travels, the sorter turns less and the reel shows one jump.
The closing statement and the installer rows have their own space.

We inspected every route listed above at 1024, 1132, 1280, 1440 and 390 pixels and the
opening at 320. The top, the scrolled window and the return to the top agreed at each width,
including 1366. At 1132 the frame has 71px gutters and a 96px gap to the next heading.
On phones the detail keeps 20px gutters. The tablet bar shortens Download before it
could touch GitHub. The receipt wing scales with its column. We checked the script-free
Remote screen under a light system as well as the normal pairing screen. The computer
can still supply its own palette after pairing.

| Initial transfer | Previous live page, bytes | Final build, bytes | Allowed increase |
| --- | ---: | ---: | ---: |
| JavaScript | 163,237 | 161,447 | 12 KiB |
| CSS | 24,732 | 22,944 | 6 KiB |
| HTML | 41,527 | 40,069 | 12 KiB |

The optional renderer is 154,994 bytes gzipped. The seventeen photographs are unchanged.
With the same Chromium emulation and four 2.5-second scroll samples, largest contentful
paint was 1.204 s at 4 Mbps and 2.380 s at 1.6 Mbps. Layout shift was zero and 0.0017
respectively. Both runs averaged 60 fps in each scene, with a 95th percentile interval
of at most 16.8 ms. The longest setup task took 330 ms with CPU throttling. The 2 GB
profile stayed with the drawings. A regression check compares the position of the
opening window before and after the lead changes font.

## Review boundary

These are browser and fixture checks. They do not establish native phone performance, live
pairing, sign-in, billing or installer execution. Remote sessions and the admin tools require
scripts and retain recovery guidance without them. No legal text changed. The owner approved
shipping after this refinement. This record does not establish an approved visual baseline.
