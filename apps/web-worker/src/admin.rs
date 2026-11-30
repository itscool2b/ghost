//! Signing in to the site's admin page (owner, 30 November 2026: "an admin panel ... that's going
//! to be for me"), where the owner edits the Terms of Service and the Privacy Policy and reads the
//! site's numbers.
//!
//! Who may do what, and how it is checked:
//! - **Only the owner's username and password sign in** (owner, 30 November 2026: "just set a
//!   username and password, make it complex"). The Worker's `ADMIN_LOGIN` secret keeps the
//!   username, a random salt and the SHA-256 of the salt and the password; the password itself is
//!   kept nowhere on the site. Both are compared in full, in a time that says nothing about which
//!   one was wrong or where.
//! - **The password is long and random** (32 characters from 76, about 200 bits, made for the
//!   owner). That is why one fast hash is enough: nobody can guess it at sixty tries a minute, and
//!   a Worker secret cannot be read back, only replaced. A slow hash would only matter for a short
//!   password a person chose, so keep it random.
//! - **Each address may make sixty admin requests a minute** (`ADMIN_LIMIT`, counted by
//!   Cloudflare; the site keeps no address). Nothing counts everyone together, so nobody can use a
//!   shared limit up to lock the owner out.
//! - **A session is a random token in a cookie** the page's scripts cannot read
//!   (`__Host-`, `HttpOnly`, `Secure`, `SameSite=Strict`), kept as its SHA-256 for twelve hours.
//!   Signing out deletes it.
//! - **A change, signing in included, must come from the admin page itself**: its `Origin` is the
//!   site's own (the site and its preview are separate sites, each with its own sign-in and
//!   database), and its body is JSON.
//!
//! Everything here is plain logic; the Worker (`web.rs`) keeps the records in the site's database.

use sha2::{Digest, Sha256};

/// The session cookie. `__Host-` makes the browser refuse it unless it is `Secure`, for `/`, and
/// bound to this host.
pub const COOKIE: &str = "__Host-ghost-admin";
/// How long a session lasts.
pub const SESSION_SECONDS: i64 = 12 * 60 * 60;
/// The longest username or password taken: far more than the owner's, and little to hash.
pub const MAX_FIELD: usize = 256;

/// Why something was refused, in words the admin page shows as they are.
pub type Refusal = &'static str;

/// The admin page's site for a host: the site and its preview, each its own. Anything else has
/// no admin page.
pub fn site(host: &str) -> Option<&'static str> {
    match host {
        "onghost.dev" => Some("onghost.dev"),
        "preview.onghost.dev" => Some("preview.onghost.dev"),
        _ => None,
    }
}

/// The exact origin a site's pages have.
pub fn origin(site: &str) -> String {
    format!("https://{site}")
}

/// A request that changes something came from the admin page: its `Origin` is the site's own.
pub fn same_origin(header: Option<&str>, site: &str) -> bool {
    header == Some(origin(site).as_str())
}

pub fn sha256(bytes: &[u8]) -> [u8; 32] {
    Sha256::digest(bytes).into()
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Bytes from hex, either case; nothing else (no sign, no `0x`).
pub fn unhex(text: &str) -> Option<Vec<u8>> {
    if !text.len().is_multiple_of(2) || !text.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    (0..text.len())
        .step_by(2)
        .map(|at| u8::from_str_radix(text.get(at..at + 2)?, 16).ok())
        .collect()
}

/// Equal, in a time that does not depend on where two equal-length values first differ.
pub fn same(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |diff, (x, y)| diff | (x ^ y)) == 0
}

// ------------------------------------------------------------------------------------- base64url

const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/// Base64url without padding, as session tokens are written.
pub fn encode(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = (u32::from(chunk[0]) << 16)
            | (u32::from(*chunk.get(1).unwrap_or(&0)) << 8)
            | u32::from(*chunk.get(2).unwrap_or(&0));
        let chars = chunk.len() + 1;
        for i in 0..chars {
            out.push(char::from(ALPHABET[((n >> (18 - 6 * i)) & 63) as usize]));
        }
    }
    out
}

/// Base64url, with or without padding; nothing else.
pub fn decode(text: &str) -> Option<Vec<u8>> {
    let text = text.trim_end_matches('=');
    if text.len() % 4 == 1 {
        return None;
    }
    let mut out = Vec::with_capacity(text.len() * 3 / 4);
    let mut acc = 0u32;
    let mut bits = 0;
    for b in text.bytes() {
        let value = ALPHABET.iter().position(|a| *a == b)? as u32;
        acc = (acc << 6) | value;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
            acc &= (1 << bits) - 1;
        }
    }
    // The bits left over must be zero, so each value has one spelling.
    (acc == 0).then_some(out)
}

// ------------------------------------------------------------------------- username and password

/// The owner's sign-in as the Worker's `ADMIN_LOGIN` secret holds it: `<username> <salt>
/// <hash>`, the salt and the SHA-256 of the salt's bytes then the password's in hex.
pub struct Login {
    username: String,
    salt: Vec<u8>,
    hash: [u8; 32],
}

/// What a username may be: letters, digits, dots, dashes and underscores, at most 64.
fn username_ok(username: &str) -> bool {
    !username.is_empty()
        && username.len() <= 64
        && username
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'_'))
}

/// The SHA-256 of `salt` then `password`, as `ADMIN_LOGIN` keeps it.
pub fn password_hash(salt: &[u8], password: &str) -> [u8; 32] {
    let mut hasher = Sha256::new();
    hasher.update(salt);
    hasher.update(password.as_bytes());
    hasher.finalize().into()
}

impl Login {
    /// The secret, when it is one: a username as above, a salt of 16 bytes or more and a hash.
    pub fn parse(secret: &str) -> Option<Login> {
        let mut parts = secret.split_ascii_whitespace();
        let (username, salt, hash) = (parts.next()?, parts.next()?, parts.next()?);
        if parts.next().is_some() || !username_ok(username) {
            return None;
        }
        let salt = unhex(salt).filter(|salt| salt.len() >= 16)?;
        let hash = <[u8; 32]>::try_from(unhex(hash)?).ok()?;
        Some(Login {
            username: username.to_owned(),
            salt,
            hash,
        })
    }

    /// Whether these are the owner's username and password. Both are checked every time, and
    /// compared as hashes, so how long it takes says nothing about which was wrong or where.
    pub fn allows(&self, username: &str, password: &str) -> bool {
        let name = same(
            &sha256(username.as_bytes()),
            &sha256(self.username.as_bytes()),
        );
        let word = same(&password_hash(&self.salt, password), &self.hash);
        name & word
    }
}

/// Whether `username` (spaces around it ignored) and `password` (exactly as given) sign in, by the
/// `ADMIN_LOGIN` secret `secret`.
pub fn sign_in_allows(secret: Option<&str>, username: &str, password: &str) -> Result<(), Refusal> {
    let Some(login) = secret.and_then(Login::parse) else {
        return Err("Signing in is not set up on this site.");
    };
    if username.len() > MAX_FIELD
        || password.len() > MAX_FIELD
        || !login.allows(username.trim(), password)
    {
        return Err("That username and password do not match.");
    }
    Ok(())
}

// -------------------------------------------------------------------------------------- session

/// The session token in a `Cookie` header.
pub fn session_token(header: Option<&str>) -> Option<&str> {
    header?
        .split(';')
        .filter_map(|part| part.trim().split_once('='))
        .find(|(name, _)| *name == COOKIE)
        .map(|(_, value)| value)
        .filter(|value| value.len() == 43 && decode(value).is_some())
}

pub fn session_cookie(token: &str) -> String {
    format!(
        "{COOKIE}={token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age={SESSION_SECONDS}"
    )
}

pub fn clear_cookie() -> String {
    format!("{COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0")
}

/// How a token is kept: its SHA-256, so the database never holds one that works.
pub fn kept(token: &str) -> String {
    hex(&sha256(token.as_bytes()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64url_round_trips_and_refuses_other_spellings() {
        for bytes in [
            &b""[..],
            b"f",
            b"fo",
            b"foo",
            b"foob",
            b"fooba",
            b"foobar",
            &[0xff, 0xfe, 0x00],
        ] {
            let text = encode(bytes);
            assert!(!text.contains(['+', '/', '=']));
            assert_eq!(decode(&text).as_deref(), Some(bytes), "{text}");
        }
        assert_eq!(encode(b"foobar"), "Zm9vYmFy");
        assert_eq!(
            decode("Zm9vYg=="),
            Some(b"foob".to_vec()),
            "padding is accepted"
        );
        for bad in ["Zm9v+mFy", "Zm9v/mFy", "a", "Zh", "Zm9vYh"] {
            assert_eq!(decode(bad), None, "{bad}");
        }
    }

    fn secret(username: &str, salt: &[u8], password: &str) -> String {
        format!(
            "{username} {} {}",
            hex(salt),
            hex(&password_hash(salt, password))
        )
    }

    /// A long password of every kind, made from numbers as the test runs, so the source holds no
    /// text a secret scanner reads as a password.
    fn made_password() -> String {
        (0u32..32)
            .filter_map(|at| char::from_u32(u32::from(b'#') + at * 37 % 90))
            .collect()
    }

    #[test]
    fn only_the_owners_username_and_password_sign_in() {
        let salt = [9u8; 16];
        let password = made_password();
        let password = password.as_str();
        assert_eq!(password.len(), 32);
        assert_ne!(password, password.to_lowercase(), "capitals in it");
        let kept = secret("owner-test", &salt, password);
        let ok = Some(kept.as_str());
        assert!(sign_in_allows(ok, "owner-test", password).is_ok());
        assert!(
            sign_in_allows(ok, "  owner-test\n", password).is_ok(),
            "a username pasted with spaces around it"
        );
        let refused = Err("That username and password do not match.");
        assert_eq!(sign_in_allows(ok, "owner-test", "wrong"), refused);
        assert_eq!(
            sign_in_allows(ok, "owner-test", &format!("{password} ")),
            refused,
            "a password is taken exactly as typed"
        );
        assert_eq!(
            sign_in_allows(ok, "owner-test", &password.to_lowercase()),
            refused
        );
        assert_eq!(sign_in_allows(ok, "OWNER-TEST", password), refused);
        assert_eq!(sign_in_allows(ok, "someone", password), refused);
        assert_eq!(sign_in_allows(ok, "", ""), refused);
        assert_eq!(
            sign_in_allows(ok, "owner-test", &"x".repeat(MAX_FIELD + 1)),
            refused
        );
        // Another salt makes another hash of the same password.
        assert_ne!(
            password_hash(&[1u8; 16], password),
            password_hash(&[2u8; 16], password)
        );
    }

    #[test]
    fn a_missing_or_malformed_secret_signs_nobody_in() {
        let not_set_up = Err("Signing in is not set up on this site.");
        let salt = [5u8; 16];
        let good = secret("owner", &salt, "a long random password");
        assert!(Login::parse(&good).is_some());
        assert_eq!(sign_in_allows(None, "owner", "anything"), not_set_up);
        for bad in [
            String::new(),
            "owner".to_owned(),
            format!("owner {}", hex(&salt)),
            format!("{good} extra"),
            // A salt shorter than 16 bytes, a hash that is not 32, hex that is not hex.
            format!("owner {} {}", hex(&[5u8; 8]), hex(&[0u8; 32])),
            format!("owner {} {}", hex(&salt), hex(&[0u8; 31])),
            format!("owner {}zz {}", hex(&salt), hex(&[0u8; 32])),
            // A username with a space, a quote or nothing in it cannot be kept.
            format!("own\"er {} {}", hex(&salt), hex(&[0u8; 32])),
        ] {
            assert!(Login::parse(&bad).is_none(), "{bad}");
            assert_eq!(
                sign_in_allows(Some(&bad), "owner", "a long random password"),
                not_set_up,
                "{bad}"
            );
        }
        assert!(
            Login::parse(&good.to_uppercase().replacen("OWNER", "owner", 1)).is_some(),
            "hex in capitals"
        );
    }

    #[test]
    fn hex_reads_back_what_it_wrote() {
        let bytes = [0u8, 1, 0x7f, 0x80, 0xfe, 0xff];
        assert_eq!(unhex(&hex(&bytes)).as_deref(), Some(&bytes[..]));
        assert_eq!(unhex("ABcd").as_deref(), Some(&[0xab, 0xcd][..]));
        for bad in ["a", "abc", "zz", "+1", "0x"] {
            assert_eq!(unhex(bad), None, "{bad}");
        }
    }

    #[test]
    fn the_session_cookie_is_found_and_shaped_as_the_browser_must_keep_it() {
        let token = encode(&[7u8; 32]);
        assert_eq!(token.len(), 43);
        let header = format!("other=1; {COOKIE}={token}; more=2");
        assert_eq!(session_token(Some(&header)), Some(token.as_str()));
        assert_eq!(session_token(Some("other=1")), None);
        assert_eq!(session_token(Some(&format!("{COOKIE}=short"))), None);
        assert_eq!(session_token(None), None);
        let cookie = session_cookie(&token);
        for part in [
            "Path=/",
            "Secure",
            "HttpOnly",
            "SameSite=Strict",
            "Max-Age=43200",
        ] {
            assert!(cookie.contains(part), "{part}");
        }
        assert!(
            !cookie.contains("Domain"),
            "a __Host- cookie names no domain"
        );
        assert!(clear_cookie().contains("Max-Age=0"));
        assert_eq!(kept("x").len(), 64);
        assert_ne!(kept("x"), kept("y"));
    }

    #[test]
    fn only_the_site_and_its_preview_have_an_admin_page() {
        assert_eq!(site("onghost.dev"), Some("onghost.dev"));
        assert_eq!(site("preview.onghost.dev"), Some("preview.onghost.dev"));
        for host in [
            "o7.codes",
            "auracode.si",
            "evil.onghost.dev",
            "onghost.dev.evil",
            "localhost",
        ] {
            assert_eq!(site(host), None, "{host}");
        }
        assert!(same_origin(Some("https://onghost.dev"), "onghost.dev"));
        for origin in [
            None,
            Some("https://evil.example"),
            Some("http://onghost.dev"),
            Some("https://preview.onghost.dev"),
            Some("null"),
        ] {
            assert!(!same_origin(origin, "onghost.dev"), "{origin:?}");
        }
    }
}
