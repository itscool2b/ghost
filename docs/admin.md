# The admin page

`onghost.dev/admin` is the owner's page (owner, 30 November 2026): the site's numbers, and the
Terms of Service and the Privacy Policy, edited and published without a pull request. Nothing on
the site links to it, and search engines are asked to leave it (`X-Robots-Tag: noindex`). The
preview site has its own at `preview.onghost.dev/admin`, with its own database and sign-in, for
trying changes.

## Signing in

The owner's username and password sign in (owner, 30 November 2026: "just set a username and
password, make it complex"; until then a passkey did). Both were made at random for the owner and
kept only in the owner's own file and password manager: the site keeps the username and a salted
hash of the password, never the password. The form is one a password manager knows, so it can fill
both and offer to keep them. **Sign out** ends the session; a session also ends by itself after
twelve hours.

### A new password

1. Make one: `node apps/web-worker/scripts/admin-login.mjs <file>`. It writes a new username and a
   32-character random password to the file (one that does not exist yet), for the owner, and
   prints the Worker's secret: the username, a salt and the SHA-256 of the salt and the password.
2. Put the printed line on the Worker as `ADMIN_LOGIN`:
   `node node_modules/wrangler/bin/wrangler.js secret put ADMIN_LOGIN --env production` from
   `apps/web-worker` (or the Cloudflare dashboard: Workers, `ghost-web`, Settings, Variables and
   Secrets). It works at once; the old password stops working.
3. To end every session at once as well: in the D1 console of `ghost-site`, `DELETE FROM sessions;`.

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

- Only the owner's username and password sign in. The Worker's `ADMIN_LOGIN` secret keeps the
  username, a random salt and the SHA-256 of the salt and the password; a Worker secret cannot be
  read back, only replaced. Both are compared as hashes in full, so the time a refusal takes says
  nothing about which was wrong, and a refusal does not say which either.
- The password is 32 characters drawn from 76 (about 200 bits), so one fast hash is as good as a
  slow one: guessing is hopeless. A slow hash would matter only for a short password a person
  chose, so a new one should come from the script above.
- Each address may make sixty admin requests a minute (`ADMIN_LIMIT`, counted by Cloudflare; the
  site keeps no address). Nothing counts everyone together, so nobody can use a shared limit up
  to lock the owner out.
- A session is a random token in a cookie scripts cannot read (`__Host-`, `HttpOnly`, `Secure`,
  `SameSite=Strict`), kept as its SHA-256 for twelve hours.
- A change, signing in included, must come from the admin page itself: its `Origin` is the site's
  and its body is JSON.
- The pages render published text through one renderer that escapes every character and makes
  links only to the web, mail or the site's own pages, under the site's policy that runs no script
  it did not ship. The site and its Worker hold the same renderer to the same bytes.
- The only requests the site makes are the admin page's numbers: GitHub's public API, and
  Cloudflare's analytics with the owner's token. Nothing else leaves.

`apps/web-worker/tests/admin.test.mjs` signs in with a username and password made by the same
script and walks every refusal.
