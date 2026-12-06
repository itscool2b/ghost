use crate::{error::AppError, state::AppState};
use ghost_protocol::activity::{LineEdits, ProjectOverview};
use ghost_protocol::search::SearchResults;
use tauri::State;

#[tauri::command]
#[specta::specta]
pub async fn workspace_search(
    state: State<'_, AppState>,
    query: String,
    include_archived: bool,
) -> Result<SearchResults, AppError> {
    Ok(state.sessions()?.search(query, include_archived).await?)
}

/// The Dashboard's line edits since `since` (Unix milliseconds), by agent and quarter hour.
#[tauri::command]
#[specta::specta]
pub async fn dashboard_line_edits(
    state: State<'_, AppState>,
    since: ghost_protocol::Millis,
) -> Result<LineEdits, AppError> {
    Ok(state.sessions()?.line_edits(since).await?)
}

/// One project's page: its chats, turns, the time agents worked, tokens, edits, the agents it used
/// most and its last 30 days. Counts alone.
#[tauri::command]
#[specta::specta]
pub async fn project_overview(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<ProjectOverview, AppError> {
    Ok(state.sessions()?.project_overview(&project_id).await?)
}
