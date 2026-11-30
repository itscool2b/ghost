# The admin page

`onghost.dev/admin` is the owner's page (owner, 30 November 2026): the site's numbers, and the
Terms of Service and the Privacy Policy, edited and published without a pull request. Nothing on
the site links to it, and search engines are asked to leave it (`X-Robots-Tag: noindex`). The
preview site has its own at `preview.onghost.dev/admin`, with its own database and passkeys, for
trying changes.

## Signing in

Only a passkey signs in: Windows Hello, Touch ID, a phone, or a password manager that keeps
passkeys. There is no password.

- **The first time**, the page asks for the setup code the owner was given. The device then makes a
  passkey for the site, and the owner is signed in. The code works only while no passkey exists,
  and only until the day it was made to stop working: once the first passkey is there, the code
  opens nothing.
- **After that**, Sign in with a passkey, and confirm on the device.
- **Add a passkey** (signed in) sets up another device, so losing one does not lock the owner out.
- **Sign out** ends the session. A session also ends by itself after twelve hours.

### A new setup code (every passkey lost)

1. Make a new code and keep it somewhere private: `node -e "console.log(require('crypto').randomBytes(18).toString('base64url'))"`.
2. Its secret is the code's SHA-256 in hex, a colon, and the second it stops working (a few days
   ahead): `node -e "const c=process.argv[1];console.log(require('crypto').createHash('sha256').update(c).digest('hex')+':'+(Math.floor(Date.now()/1000)+7*86400))" "<the code>"`.
3. Put it on the Worker: `node node_modules/wrangler/bin/wrangler.js secret put ADMIN_SETUP --env production`
   from `apps/web-worker` (or the Cloudflare dashboard: Workers, `ghost-web`, Settings, Variables
   and Secrets).
4. Remove the lost passkeys, so the code opens setup again: in the D1 console of `ghost-site`,
   `DELETE FROM passkeys; DELETE FROM sessions;`.

## The documents

Each document has its tab. The text is the Markdown the site renders: `##` and `###` headings,
`-` lists, `**bold**`, `` `code` ``, `[text](https://…)` links, and two spaces at a line's end for a
line break. Preview shows it exactly as the page will. A top heading pasted with the text
(`# Terms of Service`) is left out, since the page draws its own title.

- **Publish** puts the text on the page at once. An edit that is not a material change (a typo, an
  address filled in) keeps the documents' version and the day they took effect.
- **A material change** (tick it before publishing) is a new version of the documents, effective on
  the day chosen: today or later, never before the current version's day. Every copy of Ghost then
  shows its notice once more, with both links, until its person presses OK (both documents
  promise "an in-app notice" for material changes). The copies read the version from
  `onghost.dev/api/legal` with their automatic update check, at most four hours after it changes,
  and setup reads it as it opens.
- The text's own **Effective date** line must give the day the version takes effect; publishing
  refuses a text whose line says another day, and a text with a blank still in it (such as
  `[mailing address]`).
- **Published before** keeps every revision. Load puts an earlier text back in the editor, to
  publish again.

The repository's `apps/web/app/legal/*.md` and `version.json` stay as the text the site was built
with: it shows until the first publish from this page, and wherever the site's database cannot be
read. The app's own `LEGAL_VERSION` (`apps/desktop/src/lib/legal.ts`) matches `version.json`; a test
holds them together. Neither needs to change for a publish from this page.

## The numbers

- **The app**: downloads through the site's buttons, copies of Ghost that ran each day, and new
  copies (counting themselves for the first time), from the site's own counts
  ([usage-counts.md](usage-counts.md)), by system and version. Only copies with automatic update
  checks on are counted.
- **The site**: page views, visitors, requests, data served, threats stopped and countries, from
  Cloudflare's own traffic totals for `onghost.dev`. The site sets no cookie and runs no analytics
  script; these are what Cloudflare counts as it serves any site. They need a read-only Cloudflare
  token, given once on the page: Cloudflare dashboard, My Profile, API Tokens, Create Token, Create
  Custom Token, permission Zone, Analytics, Read, zone resources onghost.dev. The site checks it
  against Cloudflare, keeps it in its database and never shows it again; Forget the token removes it.
- **GitHub**: stars, forks, watchers and open issues, and for each release, its files downloaded
  from GitHub (installers, and the packages installed copies update from) and its manifest read by
  installed copies while it was the newest (update checks). GitHub limits requests it cannot tie
  to an account; the site keeps its answer ten minutes.

A span of 7, 30 or 90 days scopes the totals and the charts, and a total's tile gives the same
span before when the counts reach back that far. Copies that ran and visitors are counted afresh
each day, so their tiles show yesterday, the last whole day, with today so far: a sum over the span
would count the same copy every day it ran. The breakdowns cover the last 30 days. The site's own
counts are by US Eastern day; Cloudflare's totals are by UTC day.

## Who may do what, and how it is checked

`apps/web-worker/src/admin.rs` holds the rules; `src/web.rs` the API; `site.sql` the records.

- Only a passkey signs in. The site keeps each passkey's public key; the private key never leaves
  the owner's device. A passkey answers only the site it was made for.
- The first passkey needs the setup code, kept on the Worker only as its SHA-256 with the moment it
  stops working (`ADMIN_SETUP`). It works while no passkey exists.
- Each challenge answers once, within five minutes, for the ceremony it was made for. The browser's
  words must name the ceremony, the challenge and the site's exact origin, and the authenticator
  must say a person was present and verified. A sign-in's signature is checked with the platform's
  WebCrypto; a passkey whose count goes back reads as copied and is refused.
- Each address may make sixty admin requests a minute (`ADMIN_LIMIT`, counted by Cloudflare; the
  site keeps no address). Nothing counts everyone together, so nobody can use a shared limit up
  to lock the owner out; guessing the code or forging a signature is hopeless at any rate.
- A session is a random token in a cookie scripts cannot read (`__Host-`, `HttpOnly`, `Secure`,
  `SameSite=Strict`), kept as its SHA-256 for twelve hours.
- A change must come from the admin page itself: its `Origin` is the site's and its body is JSON.
- The pages render published text through one renderer that escapes every character and makes
  links only to the web, mail or the site's own pages, under the site's policy that runs no script
  it did not ship. The site and its Worker hold the same renderer to the same bytes.
- The only requests the site makes are the admin page's numbers: GitHub's public API, and
  Cloudflare's analytics with the owner's token. Nothing else leaves.

`apps/web-worker/tests/admin.test.mjs` signs in with a real P-256 key and walks every refusal.
