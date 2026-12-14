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
staying dark under a light system, the bar (sticky, opaque, 56px, its links), desktop and phone
overflow down to 320px, keyboard focus and the skip link, every product picture loaded with its
alt text, the agent selector, four chapters and twelve index entries, the FAQ (one
answer open at a time), the header's Download waiting for the hero's on phones, the phone menu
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
[review record](../../docs/design/checkpoint-2026-12-14-site.md). The wing, game and devices in
`app/home/models.ts` share one lazy WebGL renderer in `app/home/studio.ts`. The hand-drawn
alternatives remain available without scripts, WebGL or motion. Keep text, controls and product
pictures in the document. The site takes its colour, type, layout and corner scales from
`app/styles/base.css`. `.github/scripts/check-styles.mjs` holds the site's sheets to those scales
and fails on blur, soft shadows and raw colours outside `base.css`.

The pictures in `public/product` are the real desktop app, in Ghost and dark, at twice the size
they are shown. `scripts/product-images.mjs` takes them from the desktop's own preview states
(it starts the desktop's Vite server itself, or takes `--server`), writes their sizes to
`app/product-images.json` for `home/Shot.tsx`, and makes the link-preview card
`public/og.jpg` from the opening model and window picture (`--only og` makes the card alone). Take them again
whenever a pictured surface changes; never edit or fake one. The handoff and agent chat examples are built from the drawn
window’s parts. When the product changes, update its illustrations too. The favicons are generated at build time by
`scripts/site-images.ts` from the logo's own paths.

To refresh the browser example, run `node scripts/product-images.mjs --only browser` from
`apps/web`. The script opens Annotate in the desktop preview, loads a local Skyhop page from
`scripts/skyhop.mjs` and uses the preview’s simulated element picker to select Play now.
It types the note into Ghost and checks the mark and note fit inside the capture. The page
exists only for this picture. The script sends nothing to an agent.

Without JavaScript the page is whole: every picture and every part's words are in the markup, the
handoff is its printed frame and the selector, index and FAQ work natively. The notices page is the site's own too,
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
