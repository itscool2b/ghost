//! What's new: after Ghost updates, its window opens on a card of what changed (owner,
//! 30 November 2026: "whenever we make an update ... make a nice card or something on boot ...
//! showcasing what is new ... if they're updating multiple versions at a time ... show them what's
//! new").
//!
//! The changes are the changelog's own lines, built into the page (`lib/whatsNew.ts`). This module
//! keeps one small file in the data folder, `whats-new.json`: the version that wrote it last and
//! the pull requests of the changes that version knew. A newer version shows the changes it has
//! that the file lacks, however many versions came between, and writes the file once the person
//! has seen them, so each change is shown once. The file is read and written only on this
//! computer; nothing about it is sent anywhere.

use std::io::Write;
use std::path::Path;

use serde::{Deserialize, Serialize};
use tauri::State;

use crate::{
    error::{AppError, AppErrorCode},
    state::AppState,
};

const FILE: &str = "whats-new.json";
/// The most changes one record holds: far more than the changelog will ever list.
const MAX_CHANGES: usize = 20_000;
/// A record larger than this is not one Ghost wrote.
const MAX_FILE: u64 = 1024 * 1024;

/// What the window recorded last.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct WhatsNewSeen {
    /// The version that recorded it.
    pub version: String,
    /// The pull requests of the changes that version knew, as the changelog numbers them.
    pub changes: Vec<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct WhatsNewStatus {
    /// The version running now.
    pub current: String,
    /// What was recorded last; none before the first record, including on copies from before
    /// this card existed.
    pub seen: Option<WhatsNewSeen>,
}

fn unavailable() -> AppError {
    AppError::new(
        AppErrorCode::DataDirUnknown,
        "Ghost has no data folder to keep what's new in.",
    )
}

/// The record in `dir`, or none when there is none Ghost can use: missing, too large, damaged.
fn read(dir: &Path) -> Option<WhatsNewSeen> {
    let path = dir.join(FILE);
    let size = std::fs::metadata(&path).ok()?.len();
    if size > MAX_FILE {
        return None;
    }
    let bytes = std::fs::read(&path).ok()?;
    let seen = serde_json::from_slice::<WhatsNewSeen>(&bytes).ok()?;
    (seen.changes.len() <= MAX_CHANGES && !seen.version.is_empty()).then_some(seen)
}

/// Writes the record whole or not at all: a temporary file beside it takes its name.
fn write(dir: &Path, seen: &WhatsNewSeen) -> std::io::Result<()> {
    let bytes = serde_json::to_vec(seen).map_err(std::io::Error::other)?;
    let mut file = tempfile::NamedTempFile::new_in(dir)?;
    file.write_all(&bytes)?;
    file.as_file().sync_all()?;
    file.persist(dir.join(FILE)).map_err(|error| error.error)?;
    Ok(())
}

/// The version running now and what the window recorded last.
#[tauri::command]
#[specta::specta]
pub fn whats_new_status(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<WhatsNewStatus, AppError> {
    let dir = state.data_dir().ok_or_else(unavailable)?;
    Ok(WhatsNewStatus {
        current: app.package_info().version.to_string(),
        seen: read(dir),
    })
}

/// Records that the person has seen `changes`, every change this version lists: the next
/// version shows only what it adds to them.
#[tauri::command]
#[specta::specta]
pub fn whats_new_seen(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    changes: Vec<u32>,
) -> Result<(), AppError> {
    if changes.len() > MAX_CHANGES {
        return Err(AppError::invalid_argument(
            "That is more changes than Ghost lists.",
        ));
    }
    let dir = state.data_dir().ok_or_else(unavailable)?;
    let seen = WhatsNewSeen {
        version: app.package_info().version.to_string(),
        changes: tidy(changes),
    };
    write(dir, &seen).map_err(|error| {
        tracing::warn!(%error, "could not record what's new as seen");
        AppError::new(
            AppErrorCode::StorageUnavailable,
            format!("Ghost could not save that you have seen what's new: {error}"),
        )
    })
}

/// The changes in order, each once.
fn tidy(mut changes: Vec<u32>) -> Vec<u32> {
    changes.sort_unstable();
    changes.dedup();
    changes
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seen(version: &str, changes: &[u32]) -> WhatsNewSeen {
        WhatsNewSeen {
            version: version.into(),
            changes: changes.to_vec(),
        }
    }

    #[test]
    fn a_record_reads_back_as_it_was_written() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(read(dir.path()), None, "nothing recorded yet");
        write(dir.path(), &seen("0.17.0", &[239, 240, 246])).unwrap();
        assert_eq!(read(dir.path()), Some(seen("0.17.0", &[239, 240, 246])));
        // A newer record replaces it whole.
        write(dir.path(), &seen("0.18.0", &[239, 240, 246, 250])).unwrap();
        assert_eq!(
            read(dir.path()),
            Some(seen("0.18.0", &[239, 240, 246, 250]))
        );
    }

    #[test]
    fn a_record_ghost_did_not_write_is_none() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE);
        for bytes in [
            &b"not json"[..],
            b"{}",
            br#"{"version":"","changes":[1]}"#,
            br#"{"version":"0.17.0","changes":[-1]}"#,
            br#"{"version":"0.17.0","changes":"all"}"#,
        ] {
            std::fs::write(&path, bytes).unwrap();
            assert_eq!(read(dir.path()), None, "{}", String::from_utf8_lossy(bytes));
        }
        let many = (0..=MAX_CHANGES as u32).collect::<Vec<_>>();
        std::fs::write(&path, serde_json::to_vec(&seen("0.17.0", &many)).unwrap()).unwrap();
        assert_eq!(read(dir.path()), None, "more changes than Ghost lists");
        std::fs::write(&path, vec![b' '; MAX_FILE as usize + 1]).unwrap();
        assert_eq!(read(dir.path()), None, "too large to be a record");
    }

    #[test]
    fn changes_are_kept_in_order_and_once() {
        assert_eq!(tidy(vec![246, 239, 246, 240]), vec![239, 240, 246]);
        assert_eq!(tidy(Vec::new()), Vec::<u32>::new());
    }
}
