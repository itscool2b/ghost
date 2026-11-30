//! The Terms of Service and the Privacy Policy as the site publishes them now. Since 30 November
//! 2026 the owner edits both on the site's admin page instead of in a release, and a material
//! change takes a new version there. Both documents promise "an in-app notice" for material
//! changes, so the app reads the version from `onghost.dev/api/legal` and shows its notice when
//! the person has not accepted that version (`lib/legal.ts`). The version compiled into the app
//! stands in until the site has answered, and wherever it never does.
//!
//! What is sent, and who decides: one GET of a public address, carrying nothing about the
//! person or the computer. It goes with the automatic update check and stops with it (Settings,
//! General), and once as setup opens, so the documents a new person accepts are the ones the
//! site shows. A development build, a staging build and a smoke launch never ask.

use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{Manager, State};

use crate::sync::lock;

const ADDRESS: &str = "https://onghost.dev/api/legal";
/// The answer is a few dozen bytes; anything much larger is not it.
const MAX_ANSWER: usize = 4096;

/// The documents' version as the site publishes it, and the day it takes effect as people read it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct PublishedLegal {
    /// The effective date, `YYYY-MM-DD`, then `-2`, `-3` for a later version the same day.
    pub version: String,
    /// "December 5, 2026".
    pub date: String,
}

/// The last answer this launch has had.
#[derive(Default)]
pub struct Published(Mutex<Option<PublishedLegal>>);

/// `YYYY-MM-DD`, then `-N` for N from 2.
fn version_ok(version: &str) -> bool {
    let (Some(day), Some(rest)) = (version.get(..10), version.get(10..)) else {
        return false;
    };
    let day = day.bytes().enumerate().all(|(at, b)| {
        if at == 4 || at == 7 {
            b == b'-'
        } else {
            b.is_ascii_digit()
        }
    });
    day && (rest.is_empty()
        || rest.strip_prefix('-').is_some_and(|n| {
            !n.is_empty()
                && n.len() <= 4
                && !n.starts_with('0')
                && n.bytes().all(|b| b.is_ascii_digit())
                && n != "1"
        }))
}

/// "December 5, 2026": a month's name, a day and a year, nothing else.
fn date_ok(date: &str) -> bool {
    !date.is_empty()
        && date.len() <= 32
        && date
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == ' ' || c == ',')
}

/// The site's answer, when it is one.
fn parse(answer: &[u8]) -> Option<PublishedLegal> {
    if answer.len() > MAX_ANSWER {
        return None;
    }
    let published: PublishedLegal = serde_json::from_slice(answer).ok()?;
    (version_ok(&published.version) && date_ok(&published.date)).then_some(published)
}

/// Asks the site now and keeps what it says. Quiet: a failure leaves the last answer, or none.
pub async fn refresh(app: &tauri::AppHandle) -> Option<PublishedLegal> {
    let state = app.try_state::<Published>()?;
    if ghost_core::paths::DEVELOPMENT_BUILD || crate::updater::staging() {
        return lock(&state.0).clone();
    }
    match fetch().await {
        Ok(published) => {
            *lock(&state.0) = Some(published.clone());
            Some(published)
        }
        Err(error) => {
            tracing::debug!(%error, "the documents' version was not read");
            lock(&state.0).clone()
        }
    }
}

async fn fetch() -> Result<PublishedLegal, String> {
    let client = reqwest::Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(15))
        .user_agent(concat!("ghost/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|error| error.to_string())?;
    let response = client
        .get(ADDRESS)
        .send()
        .await
        .map_err(|error| error.to_string())?;
    if !response.status().is_success() {
        return Err(format!("the site answered {}", response.status()));
    }
    if response
        .content_length()
        .is_some_and(|length| length > MAX_ANSWER as u64)
    {
        return Err("the answer is too large".into());
    }
    let bytes = response.bytes().await.map_err(|error| error.to_string())?;
    parse(&bytes).ok_or_else(|| "the answer is not the documents' version".into())
}

/// The documents' version as the site last said this launch, without asking it again.
#[tauri::command]
#[specta::specta]
pub fn legal_published(state: State<'_, Published>) -> Option<PublishedLegal> {
    lock(&state.0).clone()
}

/// Asks the site for the documents' version now: setup's first page, so a new person accepts
/// the documents the site shows.
#[tauri::command]
#[specta::specta]
pub async fn legal_refresh(app: tauri::AppHandle) -> Option<PublishedLegal> {
    refresh(&app).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_version_and_a_date_are_taken() {
        let ok = |text: &str| parse(text.as_bytes());
        assert_eq!(
            ok(r#"{"version":"2026-12-05","date":"December 5, 2026"}"#),
            Some(PublishedLegal {
                version: "2026-12-05".into(),
                date: "December 5, 2026".into(),
            })
        );
        assert!(ok(r#"{"version":"2026-12-05-2","date":"December 5, 2026"}"#).is_some());
        for bad in [
            r#"{"version":"2026-12-05-1","date":"December 5, 2026"}"#,
            r#"{"version":"2026-12-05-02","date":"December 5, 2026"}"#,
            r#"{"version":"2026/12/05","date":"December 5, 2026"}"#,
            r#"{"version":"2026-12-05","date":"<script>"}"#,
            r#"{"version":"2026-12-05","date":""}"#,
            r#"{"version":"2026-12-05"}"#,
            "not json",
        ] {
            assert_eq!(ok(bad), None, "{bad}");
        }
        let large = format!(
            r#"{{"version":"2026-12-05","date":"December 5, 2026","pad":"{}"}}"#,
            "x".repeat(MAX_ANSWER)
        );
        assert_eq!(ok(&large), None, "too large to be the answer");
    }
}
