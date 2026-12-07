//! A project's variables on its page (docs/project-environment.md). Only the app's own current page
//! reads or changes them: no remote operation and no agent tool reaches these commands, and no
//! command ever returns a secret's value.
use crate::{
    error::{AppError, AppErrorCode},
    state::AppState,
};
use ghost_protocol::project_env::{ProjectEnvInput, ProjectEnvironment};
use tauri::{State, Webview};

fn current(view: &Webview, state: &AppState) -> Result<(), AppError> {
    if state.quit.is_quitting() || !state.pages.for_view(view.label()).is_current() {
        return Err(AppError::new(
            AppErrorCode::SessionNotReady,
            "This page is no longer active.",
        ));
    }
    Ok(())
}

/// A project's variables: plain values, and secrets by name only.
#[tauri::command]
#[specta::specta]
pub async fn project_env(
    webview: Webview,
    state: State<'_, AppState>,
    project_id: String,
) -> Result<ProjectEnvironment, AppError> {
    current(&webview, &state)?;
    Ok(state.sessions()?.project_env(&project_id).await?)
}

/// Adds or replaces variables, all or none; the project's running chats get them.
#[tauri::command]
#[specta::specta]
pub async fn project_env_set(
    webview: Webview,
    state: State<'_, AppState>,
    project_id: String,
    entries: Vec<ProjectEnvInput>,
) -> Result<ProjectEnvironment, AppError> {
    current(&webview, &state)?;
    Ok(state
        .sessions()?
        .set_project_env(&project_id, entries)
        .await?)
}

/// Deletes a variable; the project's running chats lose it.
#[tauri::command]
#[specta::specta]
pub async fn project_env_remove(
    webview: Webview,
    state: State<'_, AppState>,
    project_id: String,
    name: String,
) -> Result<ProjectEnvironment, AppError> {
    current(&webview, &state)?;
    Ok(state
        .sessions()?
        .remove_project_env(&project_id, &name)
        .await?)
}
