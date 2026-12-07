//! A project's environment (docs/project-environment.md): variables and secrets its agents' commands
//! get, set on the project's page. A secret's value goes in and never comes back out: the page
//! shows its name, and the agent's commands get its value.

use crate::Millis;
use serde::{Deserialize, Serialize};
use specta::Type;

/// One variable as the project's page shows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct ProjectEnvEntry {
    pub name: String,
    /// A secret's value is never shown again, and is hidden wherever a chat would show it.
    pub secret: bool,
    /// The value of a plain variable; `None` for a secret, and for one that cannot be opened.
    pub value: Option<String>,
    /// Sealed under a key this device no longer has: it reaches no agent until it is added again.
    pub unreadable: bool,
    pub updated_at: Millis,
}

/// A project's variables, and what this device allows.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct ProjectEnvironment {
    pub project_id: String,
    /// By name.
    pub entries: Vec<ProjectEnvEntry>,
    /// Why variables cannot be kept here (no secure storage for their key), when they cannot.
    pub unavailable: Option<String>,
    /// How many variables a project holds at most.
    pub max_entries: u32,
    /// How many bytes its names and values hold at most, together.
    pub max_bytes: u32,
}

/// A variable to add or replace. Its value never reaches a log: `Debug` leaves it out.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct ProjectEnvInput {
    pub name: String,
    pub value: String,
    pub secret: bool,
}

impl std::fmt::Debug for ProjectEnvInput {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ProjectEnvInput")
            .field("name", &self.name)
            .field("secret", &self.secret)
            .finish_non_exhaustive()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_input_never_prints_its_value() {
        let input = ProjectEnvInput {
            name: "STRIPE_KEY".into(),
            value: concat!("never", "-printed").into(),
            secret: true,
        };
        let printed = format!("{input:?}");
        assert!(printed.contains("STRIPE_KEY"));
        assert!(!printed.contains(concat!("never", "-printed")));
    }
}
