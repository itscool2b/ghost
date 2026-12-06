//! The agent terminal in the window (docs/agent-terminal.md): what a chat's terminal panel reads
//! and sends. Commands start only from an agent's tools; the person watches them, types into
//! them and stops them here. Only the app's own current page reaches these commands: there is no
//! remote operation for them.

use std::sync::Arc;
use std::time::Duration;

use ghost_core::agent_terminals::{
    AgentTerminalChunk, AgentTerminalInfo, AgentTerminalNews, AgentTerminals,
};
use ghost_core::onboarding::GeneralPreferences;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State, Webview};

use crate::error::{AppError, AppErrorCode};
use crate::state::AppState;

/// Every window hears that an agent's command started or ended (`AgentTerminalEvent`).
pub const EVENT: &str = "ghost-agent-terminal";

/// What every window hears when an agent's command starts or ends.
#[derive(Debug, Clone, Serialize, specta::Type)]
pub struct AgentTerminalEvent {
    pub news: AgentTerminalNews,
    /// The panel opens beside the chat for a command that starts (Settings > Terminal).
    pub opens: bool,
}

/// The longest one read of the panel waits for output.
const MAX_READ_WAIT_MS: u32 = 20_000;

fn current(view: &Webview, state: &AppState) -> Result<AgentTerminals, AppError> {
    if state.quit.is_quitting() || !state.pages.for_view(view.label()).is_current() {
        return Err(AppError::new(
            AppErrorCode::SessionNotReady,
            "This page is no longer active.",
        ));
    }
    state
        .chats()
        .and_then(|chats| chats.manager.agent_terminals())
        .ok_or_else(|| {
            AppError::new(
                AppErrorCode::SessionNotReady,
                "The agent terminal is not available yet.",
            )
        })
}

fn gone() -> AppError {
    AppError::new(
        AppErrorCode::InvalidArgument,
        "This command is no longer listed.",
    )
}

/// A chat's commands, oldest first: what the panel shows as tabs.
#[tauri::command]
#[specta::specta]
pub fn agent_terminals(
    webview: Webview,
    state: State<'_, AppState>,
    chat_id: String,
) -> Result<Vec<AgentTerminalInfo>, AppError> {
    Ok(current(&webview, &state)?.list(&chat_id))
}

/// A command's output from `offset`, waiting up to `wait_ms` for some when there is none yet.
#[tauri::command]
#[specta::specta]
pub async fn agent_terminal_read(
    webview: Webview,
    state: State<'_, AppState>,
    id: String,
    offset: f64,
    wait_ms: u32,
) -> Result<AgentTerminalChunk, AppError> {
    let terminals = current(&webview, &state)?;
    let offset = if offset.is_finite() && offset > 0.0 {
        offset as u64
    } else {
        0
    };
    let wait = Duration::from_millis(u64::from(wait_ms.min(MAX_READ_WAIT_MS)));
    terminals.read(&id, offset, wait).await.ok_or_else(gone)
}

/// What the person typed into a running command.
#[tauri::command]
#[specta::specta]
pub fn agent_terminal_write(
    webview: Webview,
    state: State<'_, AppState>,
    id: String,
    text: String,
) -> Result<(), AppError> {
    let terminals = current(&webview, &state)?;
    let terminal = terminals.by_id(&id).ok_or_else(gone)?;
    terminals
        .write(&terminal, text.into_bytes())
        .map_err(|error| AppError::new(AppErrorCode::InvalidArgument, error.to_string()))
}

/// Stops a command and everything it started.
#[tauri::command]
#[specta::specta]
pub fn agent_terminal_stop(
    webview: Webview,
    state: State<'_, AppState>,
    id: String,
) -> Result<(), AppError> {
    let terminals = current(&webview, &state)?;
    let terminal = terminals.by_id(&id).ok_or_else(gone)?;
    terminals.stop(&terminal);
    Ok(())
}

/// The active profile's agent terminals tell every window what starts and ends (after setup,
/// a change in Settings and a profile switch), and whether the panel opens for it.
pub fn apply_preferences(app: &AppHandle, general: &GeneralPreferences) {
    let Some(terminals) = app
        .try_state::<AppState>()
        .and_then(|state| state.chats())
        .and_then(|chats| chats.manager.agent_terminals())
    else {
        return;
    };
    let handle = app.clone();
    let opens = general.terminal_opens;
    terminals.set_observer(Some(Arc::new(move |news| {
        let _ = handle.emit(EVENT, AgentTerminalEvent { news, opens });
    })));
}
