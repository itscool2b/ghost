# Accounts and Ghost Plus

Ghost needs no account. Remote access does (owner, 2 December 2026: "if people wanna use relay
AT ALL they need to make an account"): a computer reaches the relay only while it is signed in
to a free Ghost account. An account exists for that one thing: the relay counts connections per
account, and somebody has to say what an account's limit is.

**Nobody pays yet** (owner, 1 December 2026: "offer free tunnels but say by later jan early feb
it wont be available will need to pay for more than 2 connections"). Until the paywall date a
free account holds as many connections as Ghost Plus (25). From the date, set as `PAYWALL_FROM`
on the site once the owner gives it, a free account holds 2, and more is Ghost Plus at $5 a month
or $48 a year. Meanwhile one sentence says so, in the app's Settings > Remote access and in the
site's questions: from late January or early February 2027, more than 2 connections at once
will need a paid plan. Payments need the live Stripe account, which is not set up: until it is,
the site says `billing.available: false` and the app offers nothing to buy.

**In production** (since 2 December 2026): the site has `ACCOUNTS` on with its own pepper,
signing key (key id `p1`) and mail key, and no Stripe secrets; the relay has the site's public
key in `PLAN_KEYS` and `ENFORCE_FROM` set to 3 December 2026, 05:00 UTC, after Ghost 0.20.0 was
out. From then a computer that is not signed in is refused (426), and Ghost 0.18 and older,
which cannot sign in, lose remote access until they update.

This page is the site's half: accounts and the subscription, in the site's Worker
(`apps/web-worker`). The relay's half (how connections are counted and paused) is "Plans" in
[remote-sessions.md](remote-sessions.md). The app's half is under "The app's half" below.

## The pieces

| Piece | Where | What it does |
|---|---|---|
| Accounts | `src/account.rs`, `src/web_account.rs`, `site.sql` | An email address, signed in to with a 6 digit code. Sessions for the app. Entitlements. |
| Billing | `src/billing.rs`, `src/web_account.rs` | Stripe: Checkout to buy, the Customer Portal to manage, a webhook to learn what happened. |
| The limit | an entitlement | `v1.<claims>.<signature>`, signed by the site, checked by the relay, good for an hour. |

Stripe's side follows the plan its own implementation planner made for this business (accepted
1 December 2026): Stripe-hosted Checkout in subscription mode, one flat-rate plan with a monthly
and a yearly price, a free tier that needs no card, the Customer Portal for self-service, and
Stripe's own retries and emails for failed payments. Invoices are Stripe Billing's: one for every
charge, emailed by Stripe and listed in the portal.

## Who may do what, and how it is checked

- **Anyone may open an account with an address they can read.** A code is mailed and typed into
  the app. It lasts ten minutes and five wrong tries; an address is sent three an hour; each
  network address may make sixty account requests a minute. Asking for a code says nothing about
  whether the address has an account, because signing up and signing in are the same step.
  Both counts are kept in the statement that acts on them: a try is spent in the same statement
  that hands back the codes to compare with, and a code is kept only by the statement that
  counts the hour's codes, so requests that arrive together get no extra tries or codes.
- **The app holds a session**, a random token sent as `Authorization: Bearer`, kept on the site
  only as its SHA-256, for ninety days. No cookie, no page: a request with an `Origin` is refused.
- **Codes are kept as HMACs** under a secret only the Worker has, keyed by an HMAC of the
  address. A copy of the code table holds no address and no code.
- **Only the site says what an account's limit is**, in an entitlement signed with its Ed25519
  key for one account and one computer. The relay holds the public key only. An entitlement
  carries a version that rises whenever the plan it says is not the one said last, whether
  Stripe said something new or time alone changed it, so an older entitlement loses. The rise is a
  compare-and-swap against the state the plan was worked out from, so a plan from a state that
  a webhook has just replaced is never signed under the newer version.
- **Only Stripe changes a plan.** The webhook is believed only when signed with the endpoint's
  secret, no older than five minutes. Even then the event is a nudge: the site reads the
  customer's subscriptions from Stripe and keeps that, so events that are late, repeated, out of
  order or forged cannot leave a wrong plan behind.
- **An account is found by its Stripe Customer id**, kept in the site's table when the customer
  is made. Metadata is never trusted to say whose payment it is.
- **A dispute, an early fraud warning or a full refund ends the plan at once**: the site cancels
  the subscription at Stripe, then reads it back. A part refund changes nothing.
- **A failed payment keeps the limit for a week** from when it first failed, while Stripe
  retries the card. A state the site does not know is the free limit: nothing unknown gives more.
- **Five computers an account.** Each is named by a hash the app makes of its relay id, so the
  id a phone pairs with never reaches the site.
- **Deleting an account needs a fresh code.** It deletes the Stripe Customer (which ends any
  subscription), then every row.
- **A page address from Stripe is passed to the app only if it is Stripe's** (`https://` and a
  host under `stripe.com`), since the app opens it in the browser.

## What the app calls

All under `/api/account/v1/`, JSON in and out, answered only at `onghost.dev` and
`preview.onghost.dev`, and only where the Worker's `ACCOUNTS` variable is `on`.

| Call | Needs | Does |
|---|---|---|
| `POST start` `{email}` | nothing | Mails a code. |
| `POST verify` `{email, code}` | the code | Opens the account if new, and a session: `{token, account, plan, limit, billing, computers}`. |
| `GET me` | session | The same summary. |
| `POST entitlement` `{computer, name}` | session | Notes the computer and signs `{entitlement, plan, limit, expires}`. |
| `POST forget` `{computer}` | session | Takes a computer off the account. |
| `POST checkout` `{interval: "month" or "year"}` | session | `{url}` of Stripe's Checkout. Refused if the account already pays. |
| `POST portal` | session | `{url}` of Stripe's Customer Portal. |
| `POST signout` | session | Ends that session. |
| `POST delete` `{code}` | session and a fresh code | Deletes the account. |
| `POST webhook/stripe` | Stripe's signature | Reads the customer's subscriptions from Stripe and keeps them. |

`computer` is the relay's `roomTag` of the computer's relay id: the first 22 base64url characters
of SHA-256 of `ghost plan v1 room ` and the id (`apps/relay/src/plan.ts`).

Two pages go with it, built into the site and served only where `ACCOUNTS` is `on` (404
anywhere else, so a site that sells nothing says nothing about a plan): `/plus` says what the two
plans hold and that Ghost Plus is bought from the app, and is where Checkout comes back to when
it is left without paying; `/plus/done` is where it comes back to after a payment. Neither knows
who is looking, since the site has no sign-in, and no page that is always served links to them.

What is kept of a subscription mends itself: when an entitlement is asked for and no webhook has
refreshed the account for six hours, the site reads Stripe again first. Stripe not answering
then changes nothing, and what was kept is signed.

## The app's half

The account has one place in the app: the top of Settings > Remote access, since remote access
is all it is for. It is shown only where the site has accounts (`me` answers 401 or 200, not
404), so where they are off the page is exactly as it was. Nothing is asked of the site until
that page is opened, or someone is signed in: a copy nobody signed in to makes no account
request on its own.

| Piece | Where | What it does |
|---|---|---|
| The client | `apps/desktop/src-tauri/src/ghost_account.rs` | The calls above, the session, the entitlement, Stripe's pages. |
| The relay's side | `crates/ghost-remote/src/plan.rs`, `host.rs` | Shows a counting relay the entitlement and the list of connections ("Plans" in [remote-sessions.md](remote-sessions.md)). |
| The page | `components/settings/RemoteAccount.tsx`, `RemotePanel.tsx` | Sign-in, the plan, the account's computers, and which connections the relay paused. |

Who may do what there, and how it is checked:

- **The app decides nothing.** It is open source, so a limit kept in it is a limit anyone can
  patch out. The plan and the limit are the site's, in the entitlement; which connections are
  served is the relay's. The page shows what the two said, and leaves a button that makes a new
  connection off where the relay would only pause it (nobody signed in, or the plan full).
- **The session is kept only in the system's secure storage**, under an entry named by a digest
  of the site and this computer's tag, so a session for the preview is never sent to the site
  and one computer's is not another's. It is sent only to that site, over HTTPS, without
  following redirects, and is never logged. Secure storage that cannot keep it means no sign-in:
  the session is ended at the site again and nothing is saved.
- **The last entitlement is kept beside it**, so remote access survives the site being away
  (the relay counts an entitlement for three days past its hour). The app asks for a new one
  every half hour, and at once when the plan it shows is not the one last signed.
- **A session the site no longer knows** (signed out elsewhere, the account deleted, ninety
  days) is forgotten here the next time the site is asked, with the entitlement.
- **Only Stripe's pages are opened.** Checkout and the portal come back from the site as
  addresses, and one is handed to the browser only if it is `https://` on a host under
  `stripe.com`, with no port, no user part and nothing but printable characters.
- **What the site says is shown as text.** Its sentences for a refusal are shown as it wrote
  them when they are short and printable, and as a plain sentence otherwise.
- **Deleting the account takes a fresh code**, mailed when the dialog asks for it.

Checked by `cargo test -p ghost-desktop ghost_account` (what is read from the site, which pages
may be opened, what is checked before it is sent), `cargo test -p ghost-remote` (the relay's
side against a relay made in the test: one that does not count hears nothing, one that does is
shown the list and every socket's connection, one that requires an account is said so), and
`pnpm --filter @ghost/desktop check:settings` (the page in both appearances against fixtures:
signed out, signing in with a wrong and a right code, the plan with room, full and over, the
upgrade dialog, a payment arriving, a failed payment, five computers, deleting, signing out).

Not built: a link for an assistant on the same computer that the relay never hears of. Every bot
link of the open workspace is told to the relay today, so each is a connection, however it is
used.

## Stripe

- **Catalog**: one Product, Ghost Plus, with two Prices found by lookup key
  (`ghost_plus_monthly`, `ghost_plus_yearly`), so the sandbox and the live account need no ids
  in the code. The sandbox has them (made 1 December 2026); the live account needs the same.
- **Managed Payments** (Stripe as the merchant of record, which collects and remits tax) is on
  by default on the owner's Stripe account, so Checkout uses it. It needs a tax code on the
  Product; the sandbox's is SaaS, business use (`txcd_10103001`). The code does not say either
  way: it follows the Stripe account's setting.
- **API version** `2026-11-18.endive` on every request, and the webhook endpoint must be made
  with the same, so events have the shape `billing.rs` reads.
- **Events the endpoint takes**: `checkout.session.completed`,
  `checkout.session.async_payment_succeeded`, `customer.subscription.created`, `.updated`,
  `.deleted`, `.paused`, `.resumed`, `invoice.paid`, `invoice.payment_failed`, `charge.refunded`,
  `charge.dispute.created`, `radar.early_fraud_warning.created`.
- **The key** is a restricted key with write on Customers, Checkout Sessions, Customer Portal
  and Subscriptions and read on Prices and Charges. Never the secret key.

## Setting it up on a Worker

Nothing here is in the repository. Each is set with `wrangler secret put <NAME> --env <preview
or production>` from `apps/web-worker`.

1. The tables: `wrangler d1 execute <the SITE database> --remote --file site.sql --env <env>`
   (every statement is `IF NOT EXISTS`).
2. `node apps/web-worker/scripts/account-keys.mjs <a new file>` writes `ACCOUNT_PEPPER` and
   `PLAN_SIGNING_KEY` to the file and prints the public key. Put the two on the Worker, delete
   the file, and give the public key to the relay as `PLAN_KEYS` (with `PLAN_ENV` the same word
   as the site's).
3. `MAIL_KEY`: a sending-only key of the mail service (Resend) for the domain in `MAIL_FROM`.
4. `STRIPE_KEY`: the restricted key above.
5. `STRIPE_WEBHOOK_SECRET`: make a webhook endpoint in Stripe for
   `https://<site>/api/account/v1/webhook/stripe` with the events above and API version
   `2026-11-18.endive`; its signing secret is this.
6. `ACCOUNTS = "on"` for that environment in `wrangler.toml`. The preview has it; production
   does not until the owner says so.

A Worker with `ACCOUNTS` on and a secret missing answers 503 with what is not set up, and does
nothing else. The Stripe secrets are the exception: without them accounts work, `billing.available`
is false, and Checkout answers 503 "Ghost Plus is not on sale on this site yet."

`PAYWALL_FROM` (a variable, a date such as `2027-02-01`) is when a free account's limit drops
from the Plus number to 2. Unset, nobody's limit drops. The account row keeps the plan and limit
last signed (`free:25`), so the version rises at the paywall and an entitlement from before it
loses.

## Checking it

- `cargo test -p ghost-web-worker`: the plain logic (addresses, codes, the plan a state gives,
  signatures, what is read from Stripe's answers, how requests are spelled).
- `pnpm --filter @ghost/web-worker worker:test`: the compiled Worker in the Workers runtime
  (`tests/account.test.mjs`) against a Stripe and a mail service made in the test: signing in
  and every refusal, entitlements checked the way the relay checks them, Checkout and the portal
  as Stripe takes them, and the webhook with unsigned, forged, old, altered, repeated and lying
  events, Stripe being down, a failed payment, a dispute and refunds.
- Against the real sandbox (1 December 2026, through Stripe's MCP server): the Product, both
  Prices and the portal configuration were made, and a real Checkout Session was created with the
  parameters the Worker sends. The event and subscription shapes in the tests are cut from what
  the sandbox returned.

- The deployed preview against the real sandbox, end to end (1 December 2026). With an account
  and a session put straight into the preview's database, since mail was not set up: `checkout`
  gave a real Checkout page, which was paid with Stripe's test card in a browser; Stripe's own
  webhooks made the account Plus with 25 within seconds; the entitlement checked out against the
  public key the relay holds, for the computer it was asked for; a second `checkout` was refused;
  `portal` gave Stripe's portal; cancelling at the period's end kept Plus and showed when it
  ends; and a full refund made the site cancel the subscription at Stripe, after which the
  account was free again under a higher version. The test account was deleted afterwards.

Not checked yet: signing in with a mailed code on a deployed Worker (the mail key is not set
up), the relay counting a real computer's connections, and anything in the app.
