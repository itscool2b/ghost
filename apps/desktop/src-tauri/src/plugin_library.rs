//! Thin Plugin library commands. Rust owns which CLI commands run, the cache and the harness
//! status; the renderer only asks for a snapshot or a refresh.
use ghost_protocol::plugins::PluginLibrary;
use tauri::{State, ipc::Channel};

use crate::{error::AppError, state::AppState};

/// One section per agent. `refresh` is the explicit Refresh: agents are probed again and every
/// listing reruns. Otherwise a listing is reused until its agent's installed version changes.
#[tauri::command]
#[specta::specta]
pub async fn plugin_library_snapshot(
    state: State<'_, AppState>,
    refresh: bool,
    channel: Channel<PluginLibrary>,
) -> Result<PluginLibrary, AppError> {
    let sessions = state.sessions()?;
    let generation = sessions.generation();
    Ok(sessions
        .plugin_library_progressive(refresh, |library| {
            generation.is_current() && channel.send(library).is_ok()
        })
        .await?)
}
