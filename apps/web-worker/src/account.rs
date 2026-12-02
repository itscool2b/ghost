//! Ghost accounts: who a remote connection belongs to, and how many one may hold (owner,
//! 1 December 2026: "in order to do ANY relay, u have to make an account ... everyone gets 3 free
//! relays. after that they gotta pay a monthly sub for more"; later the same day the free number
//! became 2 and the whole thing was put off: "offer free tunnels but say by later jan early feb
//! it wont be available will need to pay for more than 2 connections"). Until then accounts stay
//! off in production and nothing here answers there.
//!
//! Ghost itself needs no account. An account exists for one thing: the relay counts connections
//! per account (apps/relay/src/plan.ts), and this Worker is the only one who may say what an
//! account's limit is.
//!
//! Who may do what, and how it is checked:
//! - **Anyone may open an account with an email address they can read.** Signing in and signing
//!   up are one step: a 6 digit code is sent to the address and typed into the app. A code lasts
//!   ten minutes and five wrong tries, and an address is sent three an hour. Asking for a code
//!   says nothing about whether the address has an account, because every address gets one.
//! - **The app holds a session**: a random token, sent as `Authorization: Bearer`, kept here
//!   only as its SHA-256, for ninety days. There is no cookie and no page, and a request that
//!   carries an `Origin` (a browser's) is refused.
//! - **Codes and the keys codes are counted under are HMACs** with a secret only the Worker has
//!   (`ACCOUNT_PEPPER`), so the code table holds neither addresses nor codes.
//! - **An account's limit is said in an entitlement**: `v1.<claims>.<signature>`, signed with
//!   this Worker's Ed25519 key for one account and one computer, good for an hour. The relay has
//!   only the public key. The limit comes from the subscription's state as Stripe last gave it
//!   (`billing`), never from anything the app sends.
//! - **Up to five computers an account**, each named by a hash of its relay id that the app
//!   makes, so the id a phone pairs with is never sent here.
//! - **Deleting an account needs a fresh code**, ends its subscription and removes every row.
//!
//! Everything here is plain logic; the Worker (`web_account.rs`) keeps the records and talks to
//! Stripe and the mail service.

use sha2::{Digest, Sha256};

use crate::admin::{encode, hex, same};

/// Connections an account may hold with no subscription.
pub const FREE_LIMIT: u32 = 2;
/// Connections with Ghost Plus.
pub const PLUS_LIMIT: u32 = 25;
/// Computers one account may be signed in on.
pub const MAX_COMPUTERS: usize = 5;
/// How long a code can be typed in.
pub const CODE_SECONDS: i64 = 10 * 60;
/// Wrong tries a set of codes takes before it is void.
pub const CODE_TRIES: i64 = 5;
/// Codes one address is sent in an hour.
pub const CODES_AN_HOUR: i64 = 3;
/// How long a session lasts.
pub const SESSION_SECONDS: i64 = 90 * 24 * 60 * 60;
/// How long an entitlement is good for. The relay honours it three days longer, so the site
/// being down never cuts anyone off.
pub const ENTITLEMENT_SECONDS: i64 = 60 * 60;
/// How long a subscription whose payment failed keeps its limit while Stripe retries the card.
pub const PAST_DUE_GRACE_SECONDS: i64 = 7 * 24 * 60 * 60;
/// How old the kept subscription state may be before it is read from Stripe again when an
/// entitlement is asked for: a missed webhook mends itself within this long.
pub const RESYNC_SECONDS: i64 = 6 * 60 * 60;

/// Why something was refused, in words the app shows as they are.
pub type Refusal = &'static str;

// ------------------------------------------------------------------------------------- HMAC

/// HMAC-SHA256 (RFC 2104), for the code table's keys and for Stripe's webhook signatures.
pub fn hmac(key: &[u8], data: &[u8]) -> [u8; 32] {
    let mut block = [0u8; 64];
    if key.len() > block.len() {
        block[..32].copy_from_slice(&Sha256::digest(key));
    } else {
        block[..key.len()].copy_from_slice(key);
    }
    let mut inner = Sha256::new();
    inner.update(block.map(|byte| byte ^ 0x36));
    inner.update(data);
    let mut outer = Sha256::new();
    outer.update(block.map(|byte| byte ^ 0x5c));
    outer.update(inner.finalize());
    outer.finalize().into()
}

// ------------------------------------------------------------------------------------ emails

/// An email address as accounts are keyed: trimmed and in lower case. `None` for anything that
/// is not one address a code can be sent to. Deliberately strict: an address the check refuses
/// can never be signed in to, and nothing it accepts can carry a second recipient or a header.
pub fn email(given: &str) -> Option<String> {
    let address = given.trim().to_ascii_lowercase();
    if address.len() > 254 || !address.is_ascii() {
        return None;
    }
    let (local, domain) = address.split_once('@')?;
    let plain = |part: &str, extra: &str| {
        part.bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || extra.as_bytes().contains(&byte))
    };
    if local.is_empty()
        || local.len() > 64
        || !plain(local, ".!#$%&'*+/=?^_`{|}~-")
        || local.starts_with('.')
        || local.ends_with('.')
        || local.contains("..")
    {
        return None;
    }
    let labels: Vec<&str> = domain.split('.').collect();
    if labels.len() < 2
        || labels.iter().any(|label| {
            label.is_empty()
                || label.len() > 63
                || !plain(label, "-")
                || label.starts_with('-')
                || label.ends_with('-')
        })
    {
        return None;
    }
    Some(address)
}

/// The key an address's codes are kept and counted under: not the address.
pub fn email_key(pepper: &[u8], email: &str) -> String {
    hex(&hmac(
        pepper,
        format!("ghost account email\n{email}").as_bytes(),
    ))
}

// ------------------------------------------------------------------------------------- codes

/// A 6 digit code from random bytes, every code as likely as the next: a 4-byte number above the
/// last whole multiple of a million is passed over. `None` only if 32 bytes held eight such
/// numbers in a row, which random bytes do about once in 10^29 tries.
pub fn code(random: &[u8; 32]) -> Option<String> {
    const SPAN: u32 = 1_000_000;
    let ceiling = u32::MAX - (u32::MAX % SPAN);
    random
        .as_chunks::<4>()
        .0
        .iter()
        .map(|chunk| u32::from_be_bytes(*chunk))
        .find(|number| *number < ceiling)
        .map(|number| format!("{:06}", number % SPAN))
}

/// A typed code as it is compared: six digits, with the spaces and dashes people add taken out.
pub fn typed_code(given: &str) -> Option<String> {
    let digits: String = given
        .chars()
        .filter(|ch| !matches!(ch, ' ' | '-' | '\t'))
        .collect();
    (digits.len() == 6 && digits.bytes().all(|byte| byte.is_ascii_digit())).then_some(digits)
}

/// A code as it is kept: bound to the address it was sent to.
pub fn code_hash(pepper: &[u8], email: &str, code: &str) -> String {
    hex(&hmac(
        pepper,
        format!("ghost account code\n{email}\n{code}").as_bytes(),
    ))
}

/// Whether `typed` is one of the kept codes, in a time that says nothing about which or where.
pub fn code_matches(kept: &[String], pepper: &[u8], email: &str, typed: &str) -> bool {
    let hash = code_hash(pepper, email, typed);
    kept.iter().fold(false, |found, one| {
        found | same(one.as_bytes(), hash.as_bytes())
    })
}

// ---------------------------------------------------------------------------------- sessions

/// A new session token or account id from random bytes.
pub fn token(random: &[u8]) -> String {
    encode(random)
}

/// A session token as it is kept.
pub fn kept(token: &str) -> String {
    hex(&Sha256::digest(token.as_bytes()))
}

/// The session token of an `Authorization` header: `Bearer` and 43 base64url characters (32
/// bytes), nothing else.
pub fn bearer(header: Option<&str>) -> Option<&str> {
    let token = header?.strip_prefix("Bearer ")?;
    (token.len() == 43
        && token
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_')))
    .then_some(token)
}

/// A computer as an entitlement names it (`roomTag` in apps/relay/src/plan.ts): 22 base64url
/// characters, a hash the app makes of its relay id.
pub fn computer_tag(given: &str) -> Option<&str> {
    (given.len() == 22
        && given
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_')))
    .then_some(given)
}

/// A computer's name as the account page lists it: what the app sent, without control
/// characters, at most 64 characters, or "Computer".
pub fn computer_name(given: Option<&str>) -> String {
    let name: String = given
        .unwrap_or_default()
        .chars()
        .filter(|ch| !ch.is_control())
        .take(64)
        .collect();
    let name = name.trim();
    if name.is_empty() {
        "Computer".into()
    } else {
        name.into()
    }
}

// -------------------------------------------------------------------------------------- plans

/// What is kept of an account's subscription, as Stripe last gave it.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Billing {
    /// Stripe's word for the subscription (`active`, `past_due`, `canceled`, ...), or `none`.
    pub status: String,
    /// When the paid period ends, in seconds.
    pub period_end: Option<i64>,
    /// When it is set to end, if the person cancelled: it runs until then.
    pub cancel_at: Option<i64>,
    /// When a payment first failed, while Stripe is still retrying.
    pub past_due_since: Option<i64>,
}

/// How many connections a free account holds now. Until the paywall (`paywall_from`, seconds;
/// none until the owner gives the date) it is Ghost Plus's number: remote access needs an account
/// but is free (owner, 2 December 2026: "offer free tunnels but say by later jan early feb it wont
/// be available will need to pay for more than 2 connections"). From then it is [`FREE_LIMIT`].
pub fn free_limit(now: i64, paywall_from: Option<i64>) -> u32 {
    match paywall_from {
        Some(from) if now >= from => FREE_LIMIT,
        _ => PLUS_LIMIT,
    }
}

/// The plan and the limit a subscription state gives now. Paid for and current: Ghost Plus. A
/// failed payment keeps it for a week while the card is retried. Anything else, and anything
/// this does not know, is the free plan at [`free_limit`]: an unknown word from Stripe never
/// gives more.
pub fn plan(billing: &Billing, now: i64, paywall_from: Option<i64>) -> (&'static str, u32) {
    let plus = ("plus", PLUS_LIMIT);
    match billing.status.as_str() {
        "active" | "trialing" => plus,
        "past_due"
            if billing
                .past_due_since
                .is_none_or(|since| now - since < PAST_DUE_GRACE_SECONDS) =>
        {
            plus
        }
        _ => ("free", free_limit(now, paywall_from)),
    }
}

/// What the account row keeps of the plan last signed, so the version rises when the next one
/// differs: the plan and its limit, since the free plan's limit changes at the paywall.
pub fn plan_key(plan: &str, limit: u32) -> String {
    format!("{plan}:{limit}")
}

// -------------------------------------------------------------------------------- entitlements

/// The Worker's signing key as its `PLAN_SIGNING_KEY` secret keeps it: `<key id>:<the Ed25519
/// private key, PKCS#8, base64url>` (scripts/plan-key.mjs makes one).
pub fn signing_key(secret: &str) -> Option<(String, Vec<u8>)> {
    let (id, key) = secret.trim().split_once(':')?;
    let key = crate::admin::decode(key)?;
    (!id.is_empty()
        && id.len() <= 16
        && id.bytes().all(|byte| byte.is_ascii_alphanumeric())
        && (40..=128).contains(&key.len()))
    .then(|| (id.to_owned(), key))
}

/// What an entitlement says.
pub struct Claims<'a> {
    /// The deployment (`production`, `preview`): a preview entitlement is worth nothing on the
    /// real relay.
    pub env: &'a str,
    pub key_id: &'a str,
    pub account: &'a str,
    pub computer: &'a str,
    pub plan: &'a str,
    pub limit: u32,
    /// Raised whenever the account's subscription state changes, so an older entitlement loses.
    pub version: i64,
    pub now: i64,
}

/// What is signed: `v1.` and the claims, as the relay checks them (`verifyEntitlement`).
pub fn entitlement_input(claims: &Claims) -> String {
    let claims = serde_json::json!({
        "env": claims.env,
        "kid": claims.key_id,
        "aid": claims.account,
        "rid": claims.computer,
        "plan": claims.plan,
        "limit": claims.limit,
        "ver": claims.version,
        "iat": claims.now,
        "exp": claims.now + ENTITLEMENT_SECONDS,
    });
    format!("v1.{}", encode(claims.to_string().as_bytes()))
}

/// The entitlement: what was signed, and its signature.
pub fn entitlement(input: &str, signature: &[u8]) -> String {
    format!("{input}.{}", encode(signature))
}

#[cfg(test)]
mod tests {
    use super::*;

    const PEPPER: &[u8] = b"a pepper made for this test only";

    #[test]
    fn hmac_matches_the_published_test_vectors() {
        // RFC 4231, test cases 2 and 6 (a key longer than a block).
        assert_eq!(
            hex(&hmac(b"Jefe", b"what do ya want for nothing?")),
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
        );
        assert_eq!(
            hex(&hmac(
                &[0xaa; 131],
                b"Test Using Larger Than Block-Size Key - Hash Key First"
            )),
            "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54"
        );
    }

    #[test]
    fn an_email_is_one_plain_address_or_nothing() {
        assert_eq!(
            email("  Dev.Person+ghost@Example.CO.uk ").as_deref(),
            Some("dev.person+ghost@example.co.uk")
        );
        for refused in [
            "",
            "nobody",
            "@example.com",
            "a@",
            "a@localhost",
            "a b@example.com",
            "a@example..com",
            "a@-example.com",
            ".a@example.com",
            "a..b@example.com",
            "a@b@example.com",
            // A second recipient or a header smuggled in.
            "a@example.com,b@example.com",
            "a@example.com\nBcc: b@example.com",
            "a@example.com>",
            "\"a\"@example.com",
            "ä@example.com",
        ] {
            assert_eq!(email(refused), None, "{refused:?}");
        }
        assert_eq!(email(&format!("{}@example.com", "a".repeat(65))), None);
        assert_eq!(email(&format!("a@{}.com", "b".repeat(64))), None);
    }

    #[test]
    fn a_code_is_six_digits_and_every_code_is_as_likely() {
        let mut random = [0u8; 32];
        assert_eq!(code(&random).as_deref(), Some("000000"));
        random[..4].copy_from_slice(&1_234_567u32.to_be_bytes());
        assert_eq!(code(&random).as_deref(), Some("234567"));
        // A number past the last whole million is passed over for the next one.
        random[..4].copy_from_slice(&u32::MAX.to_be_bytes());
        random[4..8].copy_from_slice(&42u32.to_be_bytes());
        assert_eq!(code(&random).as_deref(), Some("000042"));
        assert_eq!(code(&[0xff; 32]), None);
    }

    #[test]
    fn a_typed_code_forgives_spaces_and_nothing_else() {
        assert_eq!(typed_code(" 123 456 ").as_deref(), Some("123456"));
        assert_eq!(typed_code("123-456").as_deref(), Some("123456"));
        for refused in ["", "12345", "1234567", "12345a", "１２３４５６"] {
            assert_eq!(typed_code(refused), None, "{refused:?}");
        }
    }

    #[test]
    fn a_code_is_kept_bound_to_its_address() {
        let kept = vec![
            code_hash(PEPPER, "a@example.com", "111111"),
            code_hash(PEPPER, "a@example.com", "222222"),
        ];
        assert!(code_matches(&kept, PEPPER, "a@example.com", "222222"));
        assert!(!code_matches(&kept, PEPPER, "a@example.com", "333333"));
        // The same code sent to another address, or kept under another pepper, is not this one.
        assert!(!code_matches(&kept, PEPPER, "b@example.com", "111111"));
        assert!(!code_matches(
            &kept,
            b"another pepper",
            "a@example.com",
            "111111"
        ));
        assert!(!code_matches(&[], PEPPER, "a@example.com", "111111"));
        // Neither the address nor the code can be read from what is kept.
        assert!(!kept[0].contains("111111") && !kept[0].contains("example"));
        assert_ne!(
            email_key(PEPPER, "a@example.com"),
            email_key(PEPPER, "b@example.com")
        );
        assert!(!email_key(PEPPER, "a@example.com").contains("example"));
    }

    #[test]
    fn a_session_token_is_exactly_what_the_worker_made() {
        let made = token(&[7u8; 32]);
        assert_eq!(made.len(), 43);
        assert_eq!(bearer(Some(&format!("Bearer {made}"))), Some(made.as_str()));
        for refused in [
            None,
            Some("Bearer"),
            Some("Bearer short"),
            Some("bearer AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"),
            Some("Basic AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"),
            Some("Bearer AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="),
            Some("Bearer AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"),
        ] {
            assert_eq!(bearer(refused), None, "{refused:?}");
        }
        // Kept as a hash: a row cannot sign anyone in.
        assert_eq!(kept(&made).len(), 64);
        assert_ne!(kept(&made), made);
        // An account id is 22 characters, which the relay takes (16 to 64).
        assert_eq!(token(&[9u8; 16]).len(), 22);
    }

    #[test]
    fn a_computer_is_named_by_its_tag_and_a_tidy_name() {
        assert_eq!(
            computer_tag("abcdefghijklmnopqrstuv"),
            Some("abcdefghijklmnopqrstuv")
        );
        for refused in [
            "",
            "short",
            "abcdefghijklmnopqrstu!",
            "abcdefghijklmnopqrstuvw",
        ] {
            assert_eq!(computer_tag(refused), None, "{refused:?}");
        }
        assert_eq!(computer_name(Some("  Desk\u{7}top  ")), "Desktop");
        assert_eq!(computer_name(Some("")), "Computer");
        assert_eq!(computer_name(None), "Computer");
        assert_eq!(computer_name(Some(&"n".repeat(200))).len(), 64);
    }

    #[test]
    fn the_limit_follows_the_subscription_and_never_guesses_upward() {
        let state = |status: &str, past_due_since| Billing {
            status: status.into(),
            past_due_since,
            ..Billing::default()
        };
        let now = 1_800_000_000;
        let plan = |billing: &Billing, now: i64| plan(billing, now, Some(now - 1));
        assert_eq!(plan(&state("active", None), now), ("plus", PLUS_LIMIT));
        assert_eq!(plan(&state("trialing", None), now), ("plus", PLUS_LIMIT));
        // A failed payment keeps the limit for a week from when it first failed.
        assert_eq!(
            plan(&state("past_due", Some(now - 60)), now),
            ("plus", PLUS_LIMIT)
        );
        assert_eq!(
            plan(
                &state("past_due", Some(now - PAST_DUE_GRACE_SECONDS + 1)),
                now
            ),
            ("plus", PLUS_LIMIT)
        );
        assert_eq!(
            plan(&state("past_due", Some(now - PAST_DUE_GRACE_SECONDS)), now),
            ("free", FREE_LIMIT)
        );
        for free in [
            "none",
            "canceled",
            "unpaid",
            "incomplete",
            "incomplete_expired",
            "paused",
            "",
            "a word Stripe adds next year",
        ] {
            assert_eq!(
                plan(&state(free, None), now),
                ("free", FREE_LIMIT),
                "{free}"
            );
        }
    }

    #[test]
    fn a_free_account_holds_the_plus_number_until_the_paywall() {
        let now = 1_800_000_000;
        let none = Billing {
            status: "none".into(),
            period_end: None,
            cancel_at: None,
            past_due_since: None,
        };
        // No date yet, or a date still to come: free tunnels, as many as Ghost Plus.
        assert_eq!(plan(&none, now, None), ("free", PLUS_LIMIT));
        assert_eq!(plan(&none, now, Some(now + 1)), ("free", PLUS_LIMIT));
        // From the date on, the free number.
        assert_eq!(plan(&none, now, Some(now)), ("free", FREE_LIMIT));
        assert_eq!(plan(&none, now, Some(now - 86_400)), ("free", FREE_LIMIT));
        // The kept key changes with the limit, so the version rises at the paywall.
        assert_ne!(plan_key("free", PLUS_LIMIT), plan_key("free", FREE_LIMIT));
    }

    #[test]
    fn an_entitlement_carries_what_the_relay_checks() {
        let input = entitlement_input(&Claims {
            env: "preview",
            key_id: "k1",
            account: "account-0000000000000001",
            computer: "abcdefghijklmnopqrstuv",
            plan: "plus",
            limit: PLUS_LIMIT,
            version: 4,
            now: 1_800_000_000,
        });
        let claims = input.strip_prefix("v1.").unwrap();
        let claims: serde_json::Value =
            serde_json::from_slice(&crate::admin::decode(claims).unwrap()).unwrap();
        assert_eq!(
            claims,
            serde_json::json!({
                "env": "preview",
                "kid": "k1",
                "aid": "account-0000000000000001",
                "rid": "abcdefghijklmnopqrstuv",
                "plan": "plus",
                "limit": 25,
                "ver": 4,
                "iat": 1_800_000_000i64,
                "exp": 1_800_003_600i64,
            })
        );
        let whole = entitlement(&input, &[1u8; 64]);
        let parts: Vec<&str> = whole.split('.').collect();
        assert_eq!(parts.len(), 3);
        assert_eq!(crate::admin::decode(parts[2]).unwrap(), vec![1u8; 64]);
    }

    #[test]
    fn a_signing_key_is_an_id_and_a_key_or_nothing() {
        let key = encode(&[5u8; 48]);
        assert_eq!(
            signing_key(&format!("k1:{key}\n")),
            Some(("k1".to_owned(), vec![5u8; 48]))
        );
        for refused in [
            String::new(),
            key.clone(),
            format!(":{key}"),
            format!("k 1:{key}"),
            "k1:not base64!".to_owned(),
            format!("k1:{}", encode(&[5u8; 8])),
        ] {
            assert_eq!(signing_key(&refused), None, "{refused:?}");
        }
    }
}
