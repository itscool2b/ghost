//! Plans: what this computer tells a relay that counts connections against a Ghost account.
//!
//! The relay decides (`apps/relay/src/plan.ts`, `docs/remote-sessions.md`, "Plans"). This side
//! shows it the entitlement the website signed for this computer, lists its connections in the
//! order it wants them kept, names the connection each accepted socket belongs to, and keeps
//! what the relay answered for Settings. It decides nothing: the app is open source, so a limit
//! kept here is a limit anyone can patch out.
//!
//! None of it is sent to a relay that did not say it counts (`f{"plan":1}`): an older relay
//! ends the desktop's socket on a frame it does not know.

use std::collections::HashSet;

use serde::Deserialize;
use sha2::{Digest, Sha256};

use crate::registry::Registry;

/// The name the website and the relay know this computer by: a hash of its relay id, so the id
/// a phone pairs with never reaches the website. The same as `roomTag` in the relay.
pub fn room_tag(host_id: &str) -> String {
    let mut hash = Sha256::new();
    hash.update(b"ghost plan v1 room ");
    hash.update(host_id.as_bytes());
    let mut tag = crate::crypto::encode(&hash.finalize());
    tag.truncate(22);
    tag
}

/// A paired browser or iPhone.
pub fn device_slot(id: &str) -> String {
    format!("d:{id}")
}

/// A bot link or an automation's address.
pub fn bot_slot(id: &str) -> String {
    format!("b:{id}")
}

/// A pairing link that has not been opened yet.
pub fn pairing_slot(id: &str) -> String {
    format!("p:{id}")
}

/// Every connection of the open workspace, in the order they are kept when the plan has room
/// for fewer: devices, the most recently seen first, then links and automations, the most
/// recently used first, then the pairing link that is open.
pub fn slots(registry: &mut Registry, now: i64) -> Vec<String> {
    let mut devices: Vec<(i64, String)> = registry
        .devices()
        .iter()
        .map(|device| (device.last_seen_at, device_slot(&device.id)))
        .collect();
    devices.sort_by_key(|entry| std::cmp::Reverse(entry.0));
    let mut bots: Vec<(i64, String)> = registry
        .bots()
        .iter()
        .map(|bot| {
            (
                bot.last_used_at.unwrap_or(bot.created_at),
                bot_slot(&bot.id),
            )
        })
        .collect();
    bots.sort_by_key(|entry| std::cmp::Reverse(entry.0));
    let mut slots: Vec<String> = devices
        .into_iter()
        .chain(bots)
        .map(|(_, slot)| slot)
        .collect();
    if let Some(pairing) = registry.pairing(now) {
        slots.push(pairing_slot(&pairing.id));
    }
    slots
}

/// The list as the relay takes it (`s`). `was` says a pairing link became a device, so the
/// socket the link was opened on stays.
pub fn slots_frame(slots: &[String], was: Option<(&str, &str)>) -> String {
    let mut body = serde_json::json!({ "slots": slots });
    if let Some((old, new)) = was {
        body["was"] = serde_json::json!({ old: new });
    }
    format!("s{body}")
}

/// Whether the relay said it counts connections (`f`). Anything it does not say, or says in a
/// way this build does not read, is no.
pub fn relay_counts(body: &str) -> bool {
    serde_json::from_str::<serde_json::Value>(body).is_ok_and(|said| {
        said["plan"] == serde_json::json!(1) || said["plan"] == serde_json::json!(true)
    })
}

/// How this computer's list fared, as the relay answered it (`s`).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Report {
    /// `free` or `plus`, as the entitlement said.
    pub plan: String,
    pub limit: u32,
    /// Connections granted over the whole account, this computer's included.
    pub used: u32,
    /// This computer's connections the relay does not serve: over the plan's limit.
    pub over: HashSet<String>,
}

#[derive(Deserialize)]
struct Answer {
    #[serde(default)]
    error: Option<String>,
    #[serde(default)]
    plan: String,
    #[serde(default)]
    limit: u32,
    #[serde(default)]
    used: u32,
    #[serde(default)]
    over: Vec<String>,
}

/// What the relay answered: how the list fared, or that it holds no entitlement for this
/// computer that counts (`Err`). `None` for an answer this build cannot read, which changes
/// nothing.
pub fn report(body: &str) -> Option<Result<Report, ()>> {
    let answer: Answer = serde_json::from_str(body).ok()?;
    if answer.error.is_some() {
        return Some(Err(()));
    }
    // Only the two plans there are: a word this build does not know is shown as no plan's name.
    let plan = match answer.plan.as_str() {
        "free" | "plus" => answer.plan,
        _ => String::new(),
    };
    Some(Ok(Report {
        plan,
        limit: answer.limit,
        used: answer.used,
        over: answer.over.into_iter().take(256).collect(),
    }))
}

/// What the app holds and what the relay last said, for one installation.
#[derive(Debug, Default)]
pub(crate) struct State {
    /// The newest entitlement the app has for this computer; none while signed out.
    pub entitlement: Option<String>,
    /// The relay turned this computer away for want of an account (426).
    pub required: bool,
    /// The relay this computer is connected to counts connections. False while not connected.
    pub counted: bool,
    /// What the relay last said of this computer's list; none before it answered, and once
    /// it said it holds no entitlement.
    pub report: Option<Report>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_computer_is_named_as_the_relay_names_it() {
        // `roomTag("host-1")` in apps/relay/src/plan.ts: the first 22 characters of the
        // base64url SHA-256 of "ghost plan v1 room host-1".
        let mut hash = Sha256::new();
        hash.update(b"ghost plan v1 room host-1");
        let whole = crate::crypto::encode(&hash.finalize());
        assert_eq!(room_tag("host-1"), whole[..22]);
        assert_eq!(room_tag("host-1").len(), 22);
        assert_ne!(room_tag("host-1"), room_tag("host-2"));
    }

    #[test]
    fn the_list_is_spelled_as_the_relay_reads_it() {
        let slots = vec![device_slot("a1"), bot_slot("b2"), pairing_slot("p3")];
        assert_eq!(
            slots_frame(&slots, None),
            r#"s{"slots":["d:a1","b:b2","p:p3"]}"#
        );
        assert_eq!(
            slots_frame(&slots[..1], Some(("p:p3", "d:a1"))),
            r#"s{"slots":["d:a1"],"was":{"p:p3":"d:a1"}}"#
        );
    }

    #[test]
    fn only_a_relay_that_says_so_counts() {
        assert!(relay_counts(r#"{"plan":1}"#));
        assert!(relay_counts(r#"{"push":1,"plan":true}"#));
        for body in [
            "",
            "{}",
            r#"{"push":1}"#,
            r#"{"plan":0}"#,
            r#"{"plan":"1"}"#,
            "[1]",
        ] {
            assert!(!relay_counts(body), "{body}");
        }
    }

    #[test]
    fn an_answer_is_read_and_an_unknown_one_changes_nothing() {
        let read = report(
            r#"{"plan":"free","exp":1,"limit":3,"used":4,"allowed":["d:a"],"over":["b:x","d:y"],"others":[],"stale":false}"#,
        );
        let Some(Ok(report_read)) = read else {
            panic!("an answer");
        };
        assert_eq!(report_read.plan, "free");
        assert_eq!((report_read.limit, report_read.used), (3, 4));
        assert!(report_read.over.contains("b:x") && report_read.over.contains("d:y"));
        assert_eq!(report(r#"{"error":"no_entitlement"}"#), Some(Err(())));
        assert_eq!(report("not json"), None);
        // A plan this build has no name for is no name, never a guess.
        let odd = report(r#"{"plan":"<b>gold</b>","limit":9,"used":1,"over":[]}"#);
        assert_eq!(
            odd.and_then(Result::ok).map(|report| report.plan),
            Some(String::new())
        );
    }
}
