//! Where Hermes keeps its own things, for the few places Ghost reads them without running Hermes:
//! the names of its MCP servers before a chat starts, its plugin and skill inventory, and the
//! home a reviewed vendor command is pinned to (docs/hermes.md, "Which Hermes").
//!
//! A Hermes chat runs on whichever profile Hermes is set to. That is Hermes' own choice
//! (`hermes profile use <name>`), which `hermes acp` follows like every other Hermes command, so
//! Ghost has no setting for it. What Ghost reads beside the chat has to follow the same choice,
//! or it reads one profile while the chat runs on another.
//!
//! Three facts about Hermes are used, each checked every day by the Hermes watch
//! (`.github/scripts/hermes-commands.mjs`, `profile-active-path`):
//!
//! - `HERMES_HOME`, when set, is the home, whatever else is on disk.
//! - Otherwise the root home is `~/.hermes`; on Windows it is `%LOCALAPPDATA%\hermes`, where
//!   Hermes' installer puts it (seen on Hermes 0.22.5; `hermes config path` prints it).
//! - A profile other than the default lives in `<root>/profiles/<name>`, and the profile Hermes is
//!   set to is named by the one line of `<root>/active_profile` (seen on Hermes 0.23.5).

use std::io::Read;
use std::path::{Path, PathBuf};

/// The longest profile name read. Hermes' own are short words.
const MAX_NAME: usize = 64;

/// The home Hermes runs on now: `HERMES_HOME`, else the home of the profile it is set to under
/// its root home. `variable` reads an environment variable as an absolute path; `None` when the
/// account's own folder cannot be told.
pub fn home(variable: impl Fn(&str) -> Option<PathBuf>) -> Option<PathBuf> {
    home_on(cfg!(windows), variable)
}

/// [`home`] for the system named, so both layouts are tested on any system.
pub fn home_on(windows: bool, variable: impl Fn(&str) -> Option<PathBuf>) -> Option<PathBuf> {
    if let Some(home) = variable("HERMES_HOME") {
        return Some(home);
    }
    Some(active_home(&root_home(windows, variable)?))
}

/// Hermes' root home with no `HERMES_HOME`. On Windows the installer's folder under the
/// account's local app data, when it is there; a Hermes set up another way keeps `.hermes` in the
/// account's folder, as on every other system.
fn root_home(windows: bool, variable: impl Fn(&str) -> Option<PathBuf>) -> Option<PathBuf> {
    if windows {
        if let Some(installed) = variable("LOCALAPPDATA").map(|local| local.join("hermes"))
            && installed.is_dir()
        {
            return Some(installed);
        }
        return variable("USERPROFILE")
            .or_else(|| variable("HOME"))
            .map(|folder| folder.join(".hermes"));
    }
    variable("HOME").map(|folder| folder.join(".hermes"))
}

/// The home of the profile Hermes is set to under `root`: `root` itself for the default profile,
/// for no choice, and for a choice that names no folder there.
pub fn active_home(root: &Path) -> PathBuf {
    active_profile(root)
        .map(|name| root.join("profiles").join(name))
        .filter(|home| home.is_dir())
        .unwrap_or_else(|| root.to_path_buf())
}

/// The profile `root/active_profile` names, when it is a real file holding one plain name other
/// than `default`. The name only ever picks a folder under `root/profiles`, so it is held to the
/// letters a folder of its own can have.
fn active_profile(root: &Path) -> Option<String> {
    let file = root.join("active_profile");
    let metadata = std::fs::symlink_metadata(&file).ok()?;
    if !metadata.is_file() {
        return None;
    }
    let mut text = String::new();
    std::fs::File::open(&file)
        .ok()?
        .take(MAX_NAME as u64 + 8)
        .read_to_string(&mut text)
        .ok()?;
    let name = text.trim();
    let plain = !name.is_empty()
        && name.len() <= MAX_NAME
        && name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_');
    (plain && name != "default").then(|| name.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn variables<'a>(list: &'a [(&'a str, &'a Path)]) -> impl Fn(&str) -> Option<PathBuf> + 'a {
        move |name| {
            list.iter()
                .find(|(known, _)| *known == name)
                .map(|(_, path)| path.to_path_buf())
        }
    }

    #[test]
    fn the_home_is_the_variable_then_the_systems_own_place() {
        let folder = tempfile::tempdir().expect("a folder");
        let account = folder.path().join("account");
        let local = folder.path().join("local");
        std::fs::create_dir_all(&account).expect("made");
        std::fs::create_dir_all(&local).expect("made");
        let set = folder.path().join("elsewhere");
        // HERMES_HOME wins on both systems, and nothing under it is consulted.
        for windows in [false, true] {
            assert_eq!(
                home_on(
                    windows,
                    variables(&[("HERMES_HOME", set.as_path()), ("HOME", account.as_path())])
                ),
                Some(set.clone())
            );
        }
        assert_eq!(
            home_on(false, variables(&[("HOME", account.as_path())])),
            Some(account.join(".hermes"))
        );
        assert_eq!(home_on(false, variables(&[])), None);
        // Windows: the installer's folder when it is there, else the account's `.hermes`.
        let windows = [
            ("LOCALAPPDATA", local.as_path()),
            ("USERPROFILE", account.as_path()),
        ];
        assert_eq!(
            home_on(true, variables(&windows)),
            Some(account.join(".hermes")),
            "no installer folder yet"
        );
        std::fs::create_dir(local.join("hermes")).expect("made");
        assert_eq!(
            home_on(true, variables(&windows)),
            Some(local.join("hermes"))
        );
        assert_eq!(home_on(true, variables(&[])), None);
    }

    #[test]
    fn the_profile_hermes_is_set_to_is_followed() {
        let folder = tempfile::tempdir().expect("a folder");
        let root = folder.path().join(".hermes");
        std::fs::create_dir_all(root.join("profiles").join("coder")).expect("made");
        assert_eq!(active_home(&root), root, "no choice");
        let choose = |text: &str| std::fs::write(root.join("active_profile"), text).expect("set");
        choose("coder\n");
        assert_eq!(active_home(&root), root.join("profiles").join("coder"));
        assert_eq!(
            home_on(false, variables(&[("HOME", folder.path())])),
            Some(root.join("profiles").join("coder"))
        );
        // The default, a profile with no folder, and anything that is not one plain name.
        for text in [
            "default",
            "gone",
            "",
            "  \n",
            "../coder",
            "profiles/coder",
            "co der",
            &"x".repeat(MAX_NAME + 1),
        ] {
            choose(text);
            assert_eq!(active_home(&root), root, "{text:?}");
        }
        // A folder in the file's place names nothing.
        std::fs::remove_file(root.join("active_profile")).expect("removed");
        std::fs::create_dir(root.join("active_profile")).expect("made");
        assert_eq!(active_home(&root), root);
    }
}
