//! Signing in to the site's admin page (owner, 30 November 2026: "an admin panel ... that's going
//! to be for me"), where the owner edits the Terms of Service and the Privacy Policy and reads the
//! site's numbers.
//!
//! Who may do what, and how it is checked:
//! - **Only a passkey signs in.** The owner's passkey (Windows Hello, a phone, a password manager)
//!   answers a challenge the site made, signed with a key that never leaves the owner's device.
//!   The site keeps the public half. There is no password to guess, reuse or phish: a passkey
//!   answers only the site it was made for.
//! - **The first passkey takes a setup code**, made for the owner and kept as its SHA-256 in the
//!   Worker's `ADMIN_SETUP` secret with the moment it stops working. It works only while no
//!   passkey exists, so it is spent once the owner has one; further passkeys are added from a
//!   signed-in session.
//! - **Each address may make sixty admin requests a minute** (`ADMIN_LIMIT`, counted by
//!   Cloudflare; the site keeps no address). Nothing counts everyone together, so nobody can use a
//!   shared limit up to lock the owner out, and guessing a 150-bit code or forging a signature is
//!   hopeless at any rate.
//! - **A challenge answers once**, within five minutes, for the ceremony it was made for.
//! - **The browser's own words are checked**: the ceremony, the challenge, the site's exact origin
//!   (the site and its preview are separate sites, each with its own passkeys and database), and
//!   the authenticator's flags that a person was present and verified.
//! - **A session is a random token in a cookie** the page's scripts cannot read
//!   (`__Host-`, `HttpOnly`, `Secure`, `SameSite=Strict`), kept as its SHA-256 for twelve hours.
//!   Signing out deletes it.
//! - **A change must come from the admin page itself**: its `Origin` is the site's own, and its
//!   body is JSON.
//!
//! Everything here is plain logic; the Worker (`lib.rs`) keeps the records in the site's database
//! and checks signatures with the platform's WebCrypto.

use sha2::{Digest, Sha256};

/// The session cookie. `__Host-` makes the browser refuse it unless it is `Secure`, for `/`, and
/// bound to this host.
pub const COOKIE: &str = "__Host-ghost-admin";
/// How long a session lasts.
pub const SESSION_SECONDS: i64 = 12 * 60 * 60;
/// How long a challenge may be answered.
pub const CHALLENGE_SECONDS: i64 = 5 * 60;
/// The owner, as passkeys name the account they are for.
pub const USER_ID: &[u8] = b"ghost-owner";

/// Why something was refused, in words the admin page shows as they are.
pub type Refusal = &'static str;

/// The relying party for a host: the site and its preview, each its own. Anything else has no
/// admin page.
pub fn relying_party(host: &str) -> Option<&'static str> {
    match host {
        "onghost.dev" => Some("onghost.dev"),
        "preview.onghost.dev" => Some("preview.onghost.dev"),
        _ => None,
    }
}

/// The exact origin a relying party's pages have.
pub fn origin(rp: &str) -> String {
    format!("https://{rp}")
}

/// A request that changes something came from the admin page: its `Origin` is the site's own.
pub fn same_origin(header: Option<&str>, rp: &str) -> bool {
    header == Some(origin(rp).as_str())
}

pub fn sha256(bytes: &[u8]) -> [u8; 32] {
    Sha256::digest(bytes).into()
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Equal, in a time that does not depend on where two equal-length values first differ.
pub fn same(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |diff, (x, y)| diff | (x ^ y)) == 0
}

// ------------------------------------------------------------------------------------- base64url

const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/// Base64url without padding, as WebAuthn writes bytes.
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

// ---------------------------------------------------------------------------------- setup code

/// Whether `code` is the setup code `secret` holds (`<SHA-256 of the code, hex>:<seconds since
/// 1970 it works until>`), still in time.
pub fn setup_allows(secret: Option<&str>, code: &str, now: i64) -> Result<(), Refusal> {
    let refused = "That setup code is not the one, or it is no longer good.";
    let Some((hash, until)) = secret.and_then(|secret| secret.trim().split_once(':')) else {
        return Err("Setting up a passkey is not open on this site.");
    };
    let until: i64 = until
        .parse()
        .map_err(|_| "Setting up a passkey is not open on this site.")?;
    if now > until {
        return Err(refused);
    }
    let given = hex(&sha256(code.trim().as_bytes()));
    if !same(given.as_bytes(), hash.to_ascii_lowercase().as_bytes()) {
        return Err(refused);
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

/// How a token or a challenge is kept: its SHA-256, so the database never holds one that works.
pub fn kept(token: &str) -> String {
    hex(&sha256(token.as_bytes()))
}

// ------------------------------------------------------------------------------------- WebAuthn

/// A ceremony: making a passkey, or signing in with one.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Ceremony {
    Create,
    Get,
}

impl Ceremony {
    fn client_type(self) -> &'static str {
        match self {
            Ceremony::Create => "webauthn.create",
            Ceremony::Get => "webauthn.get",
        }
    }
}

/// Checks the browser's `clientDataJSON`: this ceremony, this challenge, this site's exact
/// origin, and not from inside another site's frame.
pub fn check_client_data(
    raw: &[u8],
    ceremony: Ceremony,
    challenge: &str,
    rp: &str,
) -> Result<(), Refusal> {
    let refused = "The browser's answer is not for this sign-in.";
    let data: serde_json::Value = serde_json::from_slice(raw).map_err(|_| refused)?;
    let text = |key: &str| data.get(key).and_then(serde_json::Value::as_str);
    if text("type") != Some(ceremony.client_type())
        || !text("challenge").is_some_and(|given| same(given.as_bytes(), challenge.as_bytes()))
        || text("origin") != Some(origin(rp).as_str())
        || data.get("crossOrigin").and_then(serde_json::Value::as_bool) == Some(true)
        || data.get("topOrigin").is_some()
    {
        return Err(refused);
    }
    Ok(())
}

/// What the authenticator says about a ceremony.
#[derive(Debug, PartialEq, Eq)]
pub struct Authenticated {
    pub sign_count: u32,
    /// The passkey's ID, when it was just made.
    pub credential: Option<Vec<u8>>,
}

const PRESENT: u8 = 0x01;
const VERIFIED: u8 = 0x04;
const ATTESTED: u8 = 0x40;

/// Checks the authenticator data: for this site, with a person present and verified (a PIN, a
/// fingerprint, a face). For a passkey just made, its ID as the authenticator wrote it.
pub fn check_authenticator_data(
    raw: &[u8],
    rp: &str,
    ceremony: Ceremony,
) -> Result<Authenticated, Refusal> {
    let refused = "The passkey's answer is not for this site.";
    if raw.len() < 37 || !same(&raw[..32], &sha256(rp.as_bytes())) {
        return Err(refused);
    }
    let flags = raw[32];
    if flags & PRESENT == 0 || flags & VERIFIED == 0 {
        return Err(
            "The passkey did not confirm it was you. Try again and confirm on your device.",
        );
    }
    let sign_count = u32::from_be_bytes([raw[33], raw[34], raw[35], raw[36]]);
    let credential = match ceremony {
        Ceremony::Get => None,
        Ceremony::Create => {
            if flags & ATTESTED == 0 || raw.len() < 55 {
                return Err(refused);
            }
            let length = usize::from(u16::from_be_bytes([raw[53], raw[54]]));
            if length == 0 || length > 1023 || raw.len() < 55 + length {
                return Err(refused);
            }
            Some(raw[55..55 + length].to_vec())
        }
    };
    Ok(Authenticated {
        sign_count,
        credential,
    })
}

/// The only key a passkey may have here: P-256 for ES256, as SubjectPublicKeyInfo DER with the
/// point uncompressed. Whether the point is on the curve is WebCrypto's to say as it imports it.
const P256_SPKI_PREFIX: [u8; 27] = [
    0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a,
    0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00, 0x04,
];

pub fn check_public_key(spki: &[u8], algorithm: i64) -> Result<(), Refusal> {
    if algorithm != -7 || spki.len() != 91 || spki[..27] != P256_SPKI_PREFIX {
        return Err(
            "This passkey uses a kind of key the site does not take. Try another device or password manager.",
        );
    }
    Ok(())
}

/// An ECDSA signature as WebAuthn gives it (DER: a sequence of two integers) as the 64 bytes of
/// `r` then `s` that WebCrypto takes. None for anything else.
pub fn signature_raw(der: &[u8]) -> Option<[u8; 64]> {
    let (&tag, rest) = der.split_first()?;
    let (&length, rest) = rest.split_first()?;
    if tag != 0x30 || usize::from(length) != rest.len() {
        return None;
    }
    let (r, rest) = integer(rest)?;
    let (s, rest) = integer(rest)?;
    if !rest.is_empty() {
        return None;
    }
    let mut out = [0u8; 64];
    out[32 - r.len()..32].copy_from_slice(r);
    out[64 - s.len()..].copy_from_slice(s);
    Some(out)
}

/// One positive DER integer of at most 32 bytes once its sign byte is dropped, and what follows.
fn integer(der: &[u8]) -> Option<(&[u8], &[u8])> {
    let (&tag, rest) = der.split_first()?;
    let (&length, rest) = rest.split_first()?;
    let length = usize::from(length);
    if tag != 0x02 || length == 0 || length > 33 || rest.len() < length {
        return None;
    }
    let (value, rest) = rest.split_at(length);
    // Negative, or a sign byte where none is needed, is not DER.
    if value[0] & 0x80 != 0 || (value.len() > 1 && value[0] == 0 && value[1] & 0x80 == 0) {
        return None;
    }
    let value = if value[0] == 0 && value.len() > 1 {
        &value[1..]
    } else {
        value
    };
    (value.len() <= 32).then_some((value, rest))
}

/// What a sign-in's signature covers: the authenticator data, then the SHA-256 of the client data.
pub fn signed(authenticator_data: &[u8], client_data: &[u8]) -> Vec<u8> {
    let mut out = authenticator_data.to_vec();
    out.extend_from_slice(&sha256(client_data));
    out
}

/// Whether a sign count shows a copied passkey: both counts kept, and the new one not past the old.
pub fn count_goes_back(stored: u32, given: u32) -> bool {
    (stored != 0 || given != 0) && given <= stored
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

    #[test]
    fn the_setup_code_is_checked_against_its_hash_and_its_time() {
        let code = "correct horse battery staple";
        let secret = format!("{}:2000", hex(&sha256(code.as_bytes())));
        assert!(setup_allows(Some(&secret), code, 1999).is_ok());
        assert!(
            setup_allows(Some(&secret), &format!("  {code}\n"), 2000).is_ok(),
            "pasted with spaces"
        );
        assert!(setup_allows(Some(&secret), code, 2001).is_err(), "too late");
        assert!(setup_allows(Some(&secret), "wrong", 1999).is_err());
        assert!(
            setup_allows(Some(&secret.to_uppercase()), code, 1999).is_ok(),
            "hex in capitals"
        );
        assert!(
            setup_allows(None, code, 1999).is_err(),
            "no secret, no setup"
        );
        assert!(setup_allows(Some("not a secret"), code, 1999).is_err());
        assert!(setup_allows(Some("abc:soon"), code, 1999).is_err());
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
        assert_eq!(relying_party("onghost.dev"), Some("onghost.dev"));
        assert_eq!(
            relying_party("preview.onghost.dev"),
            Some("preview.onghost.dev")
        );
        for host in [
            "o7.codes",
            "auracode.si",
            "evil.onghost.dev",
            "onghost.dev.evil",
            "localhost",
        ] {
            assert_eq!(relying_party(host), None, "{host}");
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

    fn client(kind: &str, challenge: &str, origin: &str, extra: &str) -> Vec<u8> {
        format!(r#"{{"type":"{kind}","challenge":"{challenge}","origin":"{origin}"{extra}}}"#)
            .into_bytes()
    }

    #[test]
    fn the_browsers_words_must_be_this_ceremony_challenge_and_origin() {
        let ok = client(
            "webauthn.get",
            "abc",
            "https://onghost.dev",
            r#","crossOrigin":false"#,
        );
        assert!(check_client_data(&ok, Ceremony::Get, "abc", "onghost.dev").is_ok());
        for (raw, why) in [
            (
                client("webauthn.create", "abc", "https://onghost.dev", ""),
                "another ceremony",
            ),
            (
                client("webauthn.get", "abd", "https://onghost.dev", ""),
                "another challenge",
            ),
            (
                client("webauthn.get", "abc", "https://evil.example", ""),
                "another origin",
            ),
            (
                client("webauthn.get", "abc", "https://preview.onghost.dev", ""),
                "the preview",
            ),
            (
                client(
                    "webauthn.get",
                    "abc",
                    "https://onghost.dev",
                    r#","crossOrigin":true"#,
                ),
                "inside a frame",
            ),
            (
                client(
                    "webauthn.get",
                    "abc",
                    "https://onghost.dev",
                    r#","topOrigin":"https://evil.example""#,
                ),
                "a top origin",
            ),
            (b"not json".to_vec(), "not JSON"),
        ] {
            assert!(
                check_client_data(&raw, Ceremony::Get, "abc", "onghost.dev").is_err(),
                "{why}"
            );
        }
    }

    fn authenticator(rp: &str, flags: u8, count: u32, credential: Option<&[u8]>) -> Vec<u8> {
        let mut out = sha256(rp.as_bytes()).to_vec();
        out.push(flags);
        out.extend_from_slice(&count.to_be_bytes());
        if let Some(id) = credential {
            out.extend_from_slice(&[0u8; 16]);
            out.extend_from_slice(&(id.len() as u16).to_be_bytes());
            out.extend_from_slice(id);
            out.extend_from_slice(&[0xa5, 0x01, 0x02]);
        }
        out
    }

    #[test]
    fn the_authenticator_must_be_this_sites_with_a_person_verified() {
        let signed_in = authenticator("onghost.dev", PRESENT | VERIFIED, 7, None);
        assert_eq!(
            check_authenticator_data(&signed_in, "onghost.dev", Ceremony::Get),
            Ok(Authenticated {
                sign_count: 7,
                credential: None
            })
        );
        let made = authenticator(
            "onghost.dev",
            PRESENT | VERIFIED | ATTESTED,
            0,
            Some(b"key-id"),
        );
        assert_eq!(
            check_authenticator_data(&made, "onghost.dev", Ceremony::Create)
                .unwrap()
                .credential,
            Some(b"key-id".to_vec())
        );
        for (raw, rp, ceremony, why) in [
            (
                signed_in.clone(),
                "preview.onghost.dev",
                Ceremony::Get,
                "another site",
            ),
            (
                authenticator("onghost.dev", VERIFIED, 1, None),
                "onghost.dev",
                Ceremony::Get,
                "nobody present",
            ),
            (
                authenticator("onghost.dev", PRESENT, 1, None),
                "onghost.dev",
                Ceremony::Get,
                "not verified",
            ),
            (
                signed_in[..36].to_vec(),
                "onghost.dev",
                Ceremony::Get,
                "too short",
            ),
            (
                signed_in.clone(),
                "onghost.dev",
                Ceremony::Create,
                "made without its key",
            ),
            (
                authenticator("onghost.dev", PRESENT | VERIFIED | ATTESTED, 0, Some(b"")),
                "onghost.dev",
                Ceremony::Create,
                "an empty ID",
            ),
        ] {
            assert!(
                check_authenticator_data(&raw, rp, ceremony).is_err(),
                "{why}"
            );
        }
        let mut cut = made.clone();
        cut.truncate(57);
        assert!(
            check_authenticator_data(&cut, "onghost.dev", Ceremony::Create).is_err(),
            "an ID cut short"
        );
    }

    #[test]
    fn only_p256_keys_for_es256_are_taken() {
        let mut key = P256_SPKI_PREFIX.to_vec();
        key.extend_from_slice(&[1u8; 64]);
        assert!(check_public_key(&key, -7).is_ok());
        assert!(check_public_key(&key, -257).is_err(), "RS256");
        assert!(check_public_key(&key[..90], -7).is_err());
        let mut compressed = key.clone();
        compressed[26] = 0x02;
        assert!(check_public_key(&compressed, -7).is_err());
    }

    #[test]
    fn der_signatures_become_r_then_s() {
        let mut der = vec![0x30, 0x46, 0x02, 0x21, 0x00];
        der.extend_from_slice(&[0x80; 32]);
        der.extend_from_slice(&[0x02, 0x21, 0x00]);
        der.extend_from_slice(&[0x90; 32]);
        let raw = signature_raw(&der).unwrap();
        assert_eq!(&raw[..32], &[0x80; 32]);
        assert_eq!(&raw[32..], &[0x90; 32]);
        // Short integers are padded on the left.
        let short = [0x30, 0x06, 0x02, 0x01, 0x05, 0x02, 0x01, 0x06];
        let raw = signature_raw(&short).unwrap();
        assert_eq!((raw[31], raw[63]), (5, 6));
        assert_eq!(raw[..31], [0; 31]);
        for bad in [
            vec![0x30, 0x06, 0x02, 0x01, 0x85, 0x02, 0x01, 0x06], // negative
            vec![0x30, 0x07, 0x02, 0x02, 0x00, 0x05, 0x02, 0x01, 0x06], // an unneeded sign byte
            vec![0x30, 0x05, 0x02, 0x01, 0x05, 0x02, 0x01, 0x06], // a wrong length
            vec![0x31, 0x06, 0x02, 0x01, 0x05, 0x02, 0x01, 0x06], // not a sequence
            vec![
                0x30, 0x09, 0x02, 0x01, 0x05, 0x02, 0x01, 0x06, 0x00, 0x00, 0x00,
            ], // more after it
        ] {
            assert_eq!(signature_raw(&bad), None, "{bad:x?}");
        }
    }

    #[test]
    fn a_count_that_goes_back_is_a_copied_passkey() {
        assert!(!count_goes_back(0, 0), "authenticators that keep no count");
        assert!(!count_goes_back(5, 6));
        assert!(count_goes_back(5, 5));
        assert!(count_goes_back(5, 0));
        assert_eq!(signed(b"ab", b"c").len(), 34);
        assert!(same(b"abc", b"abc") && !same(b"abc", b"abd") && !same(b"abc", b"ab"));
    }
}
