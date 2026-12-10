//! The active profile controls native menus and window materials as well as the web UI.

use std::sync::RwLock;

use ghost_core::onboarding::{AppearancePreference, ThemePreference};
use tauri::{AppHandle, Manager, Theme};

use crate::state::AppState;

/// The theme the native chrome is painted in: the open profile's, and Ghost's until one is known
/// or while the profile is locked. Kept here because the system reports a change of appearance
/// with no profile at hand ([`repaint`]).
static PALETTE: RwLock<ThemePreference> = RwLock::new(ThemePreference::Aura);

fn palette() -> ThemePreference {
    *PALETTE
        .read()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

pub fn native_theme(preference: AppearancePreference) -> Option<Theme> {
    match preference {
        AppearancePreference::System => None,
        AppearancePreference::Light => Some(Theme::Light),
        AppearancePreference::Dark => Some(Theme::Dark),
    }
}

/// Applies the profile's appearance and theme to the native side: menus, the window's material,
/// its opaque ground and, on Windows, its title bar.
pub fn apply(app: &AppHandle, preference: AppearancePreference, chosen: ThemePreference) {
    *PALETTE
        .write()
        .unwrap_or_else(|poisoned| poisoned.into_inner()) = chosen;
    let theme = native_theme(preference);
    app.set_theme(theme);
    for window in app.webview_windows().values() {
        if let Err(error) = window.set_theme(theme) {
            tracing::warn!(%error, "native appearance could not be updated");
        }
        if let Some(resolved) = theme.or_else(|| window.theme().ok()) {
            repaint(app, window, resolved);
        }
    }
}

/// Locked and unavailable profiles use System and Ghost without reading another profile's
/// preference.
pub fn refresh(app: &AppHandle) {
    let (preference, chosen) = app
        .try_state::<AppState>()
        .and_then(|state| state.setup_service())
        .and_then(|service| service.preferences().ok())
        .map(|preferences| (preferences.appearance, preferences.theme))
        .unwrap_or_default();
    apply(app, preference, chosen);
}

/// ThemeChanged reports the effective theme, including automatic OS changes in System mode.
pub fn repaint(app: &AppHandle, window: &tauri::WebviewWindow, theme: Theme) {
    let opaque = app
        .try_state::<AppState>()
        .is_some_and(|state| state.app_info().glass == crate::glass::GlassEffect::None);
    crate::window::paint_appearance(window, theme, palette(), opaque);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn system_removes_the_native_override() {
        assert_eq!(native_theme(AppearancePreference::System), None);
        assert_eq!(
            native_theme(AppearancePreference::Light),
            Some(Theme::Light)
        );
        assert_eq!(native_theme(AppearancePreference::Dark), Some(Theme::Dark));
    }
}
