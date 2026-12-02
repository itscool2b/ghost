-- The site's own database, SITE (src/web.rs): the published Terms of Service and Privacy Policy,
-- the owner's sign-in to the admin page, and Ghost accounts (src/web_account.rs). Nothing about
-- visitors to the site is kept here; an account is kept only for someone who opened one.

-- Each published revision of a document, newest last. A document's text is its newest revision,
-- or the text the site was built with while it has none (src/legal.rs).
CREATE TABLE IF NOT EXISTS legal (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doc TEXT NOT NULL CHECK (doc IN ('terms', 'privacy')),
  body TEXT NOT NULL,
  -- The documents' version this text belongs to: its effective date, then -2, -3 for a later one
  -- effective the same day.
  version TEXT NOT NULL,
  -- The day it takes effect, YYYY-MM-DD.
  effective TEXT NOT NULL,
  -- 1 when publishing it asked everyone to accept the documents again.
  material INTEGER NOT NULL CHECK (material IN (0, 1)),
  published_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS legal_by_doc ON legal (doc, id);

-- Signed-in sessions (the owner's username and password are the Worker's ADMIN_LOGIN secret, not
-- a row here), as the SHA-256 of each cookie's token: a row cannot sign anyone in.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);

-- The admin page's settings: the read-only Cloudflare token that reads the site's traffic.
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;

-- Ghost accounts (src/account.rs): an address, and what Stripe last said of its subscription
-- (src/billing.rs). No password, no name, no card: Stripe holds what paying needs, under the
-- customer id kept here.
CREATE TABLE IF NOT EXISTS accounts (
  -- Random, and what an entitlement names the account by: it says nothing about its owner.
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  stripe_customer TEXT UNIQUE,
  -- The plan and limit the last entitlement said (`free:25`, `plus:25`; plain `free` before
  -- 2 December 2026), so the version below rises when the next one differs.
  plan TEXT NOT NULL DEFAULT 'free',
  -- Stripe's word for the subscription that decides the plan, or 'none'.
  status TEXT NOT NULL DEFAULT 'none',
  billing_interval TEXT,
  period_end INTEGER,
  cancel_at INTEGER,
  -- When a payment first failed, while Stripe retries: the limit holds a week from here.
  past_due_since INTEGER,
  -- Raised whenever the plan an entitlement says changes; an entitlement carries it.
  ver INTEGER NOT NULL DEFAULT 1,
  synced_at INTEGER
) WITHOUT ROWID;

-- Sign-in codes, as HMACs under the Worker's ACCOUNT_PEPPER: neither the address nor the code
-- can be read from a row. Kept an hour, to count the three an address may be sent.
CREATE TABLE IF NOT EXISTS account_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email_key TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS account_codes_by_email ON account_codes (email_key);

-- The app's sessions, as the SHA-256 of each token: a row cannot sign anyone in.
CREATE TABLE IF NOT EXISTS account_sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS account_sessions_by_account ON account_sessions (account_id);

-- The computers an account is signed in on (five at most), each by a hash the app makes of its
-- relay id, so the id a phone pairs with never reaches the site.
CREATE TABLE IF NOT EXISTS account_computers (
  account_id TEXT NOT NULL,
  rid TEXT NOT NULL,
  name TEXT NOT NULL,
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  PRIMARY KEY (account_id, rid)
) WITHOUT ROWID;

-- Stripe events already handled, for sixty days, so one sent twice is acted on once.
CREATE TABLE IF NOT EXISTS billing_events (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  received_at INTEGER NOT NULL
) WITHOUT ROWID;
