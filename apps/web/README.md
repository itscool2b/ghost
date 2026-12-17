# onghost.dev

React Router 7 interface, always dark, prerendered to static HTML. The Rust Worker in
`apps/web-worker` serves `build/client`. `entry.server.tsx` is build-time React rendering only;
the server output is removed by `ssr:false`. The app is local-only and needs no account, so the
site has no sign-in, account or sync pages: a Ghost account, which only remote access needs, is
made in the app, and its API is the Worker's ([accounts.md](../../docs/accounts.md)). Where
accounts are on, the Worker also serves the Ghost Plus pages (`/plus`, `/plus/done`). The one
page that talks to a service is `/remote`, which pairs a browser with a computer through the relay
in `apps/relay` ([remote-sessions.md](../../docs/remote-sessions.md)).

## Local checks

```powershell
corepack pnpm --filter @ghost/web typecheck
corepack pnpm --filter @ghost/web test
corepack pnpm --filter @ghost/web test:browser
corepack pnpm --filter @ghost/web dev
```

Browser checks use owned headless Chromium and WebKit and block external requests
(`pnpm --filter @ghost/web test:browser chromium` runs one engine; Playwright's WebKit does not
start on Arch Linux, which lacks the Ubuntu libraries it is built against). Their server answers
as the Worker does, the styled page with status 404 for a missing page. They cover the page
staying dark under a light system, the bar (sticky, opaque, 64px, its links), desktop and phone
overflow down to 320px, keyboard focus and the skip link, every product picture loaded with its
alt text, the navigation groups, the agent selector, four chapters and twelve index entries, the FAQ (one
answer open at a time), the single primary action, the phone menu
(links, solid sheet, Escape), the changelog's pull request links, the 404 page, every reveal
settled and the drawings drawn under motion, and the page whole without JavaScript. Axe checks
every page. Chromium verifies native Tab order; Windows WebKit lacks the OS full-keyboard-access
setting, so that harness explicitly focuses the skip link and verifies keyboard activation. Real
Safari/macOS acceptance remains pending.

React Router 7.18.4 supports TypeScript through version 6 in its peer contract, so this package pins
TypeScript 6.0.3 locally. The desktop/workspace compiler remains unchanged. The website uses the
shared Geist font package and semantic tokens from `@ghost/ui`.

## Design and pictures

See [Website composition](../../docs/design/visual-language.md#website-composition) and the
[review record](../../docs/design/checkpoint-2026-12-16-site.md). The opening uses the shared hand-drawn wing and the strokes in `app/home/flight.ts`.
The jump replay and interior models share a lazy WebGL renderer in `app/home/studio.ts`.
The SVG drawings remain available without scripts, WebGL or motion. Keep text, controls and product
pictures in the document. The site takes its colour, type, layout and corner scales from
`app/styles/base.css`. `.github/scripts/check-styles.mjs` holds the site's sheets to those scales
and fails on blur, soft shadows and raw colours outside `base.css`.

Run `pnpm --filter @ghost/web dev` on port 1429 for the remote browser fixture. From the
repository root, run `node apps/web/scripts/product-images.mjs`. It starts the desktop preview
on port 1427 or accepts `--server http://127.0.0.1:1427`. Use the public fixture data only.
Keep Ghost dark and the controls at rest. The homepage pictures use at least 3× capture density.
Small crops use up to 6× to keep type clear when enlarged. Encode at the captured width.
Capture the Gruvbox chat and picker separately with `--only handoff --only picker`. The picker
sits above the chat on desktop. Capture the Factory Agents tab and the coordinator’s team
in Obsidian with `--only factory --only team`.
The narrow pictures show the pending handoff and the active task. Widen the Changes pane until its code fits before capturing it.
The plan card comes from `?preview=plan` with the decision pending. The Gruvbox image comes from the dark theme preview in Settings. The mobile crops of handoff, factory, team and report have a `-detail` suffix.
Use repeated `--only` arguments for a subset. The script writes WebP to `public/product`
and dimensions to `app/product-images.json` for `home/Shot.tsx`. Its `--only og` option
renders the link card with the wing and `handoff.webp`. Regenerate whenever the app
changes a pictured state. Keep the desktop, browser client and native iPhone app distinct.
The favicons come from the logo paths in `scripts/site-images.ts`.

To refresh the browser example, run `node scripts/product-images.mjs --only browser` from
`apps/web`. The script opens Annotate in the desktop preview, loads the fictional Cadence audio editor
from `scripts/cadence.mjs` and uses the preview’s simulated element picker to select Download.
It writes the note in Ghost and checks that the selection and note fit inside the capture.
The example is self-contained. The script sends nothing to an agent.

Game development has a separate, optional platformer. The site loads `app/home/rooftop-game.ts`
when the visitor chooses Play Rooftop. The game pauses when it leaves the viewport.

Without JavaScript the page is whole: every picture and every part's words are in the markup, the
handoff is a real still and the agent list, seven workspace views, game frames, archive links and FAQ work natively. The notices page is the site's own too,
in its frame like Privacy and Terms, the verified text prerendered from
`virtual:third-party-notices`. The changelog page is built from the repository's `CHANGELOG.md` by
`scripts/changelog.ts`, by month, each change linked to its pull request. Reduced motion holds
everything in place. A missing page is the styled `/404`, which the Worker serves with status 404;
`public/robots.txt` and `public/sitemap.xml` list the public pages.

## Deployment prerequisites

The assets-only `wrangler.toml` remains available. The separate [Rust website Worker](../web-worker/README.md)
embeds the same public build for ordinary code deployment without an Assets upload. It is deployed
at [onghost.dev](https://onghost.dev) and [preview.onghost.dev](https://preview.onghost.dev).
Installers are published by the `Publish` workflow, started once a piece of work is finished
([docs/releases.md](../../docs/releases.md)); the home and download pages read them from
`app/release-catalog.json`. Production styling deploys automatically from main after merge through Cloudflare Workers Builds;
verify the deployment against the merged commit. Deploy only one website implementation per route
and rebuild from the final integrated source. The generated `_headers` supplies a hash-based CSP
for the exact prerendered framework scripts. Rebuild headers
whenever HTML changes. No third-party script or frame origin is permitted; the only other origin
the pages may connect to is the relay's WebSocket on the site's own hosts.

The installers stay unsigned at the owner's request ([docs/releases.md](../../docs/releases.md));
the download page lists each with its SHA-256 checksum and release notes. Unsigned package compilation and native installation
checks remain separate acceptance gates, including the supported ARM64 builds. Final operator identity, legal
contacts and legal review are required before a public release.
The pre-release legal pages explicitly state their draft status.
