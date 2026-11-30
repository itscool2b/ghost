-- The site's own database, SITE (src/web.rs): the published Terms of Service and Privacy Policy,
-- and the owner's sign-in to the admin page. Nothing about visitors is kept here.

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

-- The owner's passkeys: each one's ID and public key, as base64url. No private key is ever here.
CREATE TABLE IF NOT EXISTS passkeys (
  id TEXT PRIMARY KEY,
  public_key TEXT NOT NULL,
  sign_count INTEGER NOT NULL,
  label TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  used_at INTEGER
);

-- Challenges handed out for a passkey: each answers once, within five minutes. Kept as the
-- SHA-256 of the challenge.
CREATE TABLE IF NOT EXISTS challenges (
  id TEXT PRIMARY KEY,
  purpose TEXT NOT NULL CHECK (purpose IN ('register-setup', 'register-session', 'sign-in')),
  expires_at INTEGER NOT NULL
);

-- Signed-in sessions, as the SHA-256 of each cookie's token: a row cannot sign anyone in.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);

-- Failed setup codes and sign-ins, and sign-ins started, per hour, for their limits.
CREATE TABLE IF NOT EXISTS attempts (
  hour INTEGER NOT NULL,
  kind TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (hour, kind)
) WITHOUT ROWID;

-- The admin page's settings: the read-only Cloudflare token that reads the site's traffic.
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;
