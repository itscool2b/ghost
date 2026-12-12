//! Software Factory (an experiment): who does which kind of work.
//!
//! The coordinator and its workers are ordinary chats (`coordinator.rs`). This is how Ghost picks
//! the agent, model and thinking level each one runs on: the person's rule for the kind of work,
//! else what the coordinator was asked for, else the router's choice by mode.
use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::lenient::lenient_enum;

lenient_enum! {
    /// A kind of work. The coordinator is routed as a kind of its own.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Type)]
    #[serde(rename_all = "snake_case")]
    pub enum FactoryKind {
        Coordinator = "coordinator",
        Logic = "logic",
        Implementation = "implementation",
        Design = "design",
        Infrastructure = "infrastructure",
        Writing = "writing",
        Review = "review",
        Research = "research",
    }
    fallback = Implementation;
}

impl FactoryKind {
    /// The kinds a worker can be: every kind but the coordinator.
    pub const WORK: [FactoryKind; 7] = [
        FactoryKind::Logic,
        FactoryKind::Implementation,
        FactoryKind::Design,
        FactoryKind::Infrastructure,
        FactoryKind::Writing,
        FactoryKind::Review,
        FactoryKind::Research,
    ];

    /// Its place in [`FactoryKind::ALL`], for tables kept in that order.
    pub fn index(self) -> usize {
        FactoryKind::ALL
            .iter()
            .position(|kind| *kind == self)
            .unwrap_or(0)
    }

    /// How the kind is named to people and agents.
    pub fn label(self) -> &'static str {
        match self {
            FactoryKind::Coordinator => "Coordinator",
            FactoryKind::Logic => "Logic and architecture",
            FactoryKind::Implementation => "Implementation",
            FactoryKind::Design => "Design",
            FactoryKind::Infrastructure => "Infrastructure",
            FactoryKind::Writing => "Writing",
            FactoryKind::Review => "Review and tests",
            FactoryKind::Research => "Research",
        }
    }

    /// The kind named `name` by its wire name, or `None` for a name this build does not know.
    pub fn parse(name: &str) -> Option<FactoryKind> {
        let name = name.trim();
        FactoryKind::ALL
            .iter()
            .copied()
            .find(|kind| kind.as_str().eq_ignore_ascii_case(name))
    }
}

lenient_enum! {
    /// How the router weighs quality against cost.
    #[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, Serialize, Type)]
    #[serde(rename_all = "snake_case")]
    pub enum FactoryMode {
        /// The cheapest model within three points of the best for the kind.
        LowestCost = "lowest_cost",
        /// The cheapest model within a point of the best.
        #[default]
        Balanced = "balanced",
        /// The best model for the kind, whatever it costs.
        BestQuality = "best_quality",
    }
    fallback = Balanced;
}

impl FactoryMode {
    pub fn label(self) -> &'static str {
        match self {
            FactoryMode::LowestCost => "lowest cost",
            FactoryMode::Balanced => "balanced",
            FactoryMode::BestQuality => "best quality",
        }
    }
}

lenient_enum! {
    /// Why a chat runs on what it runs on.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Type)]
    #[serde(rename_all = "snake_case")]
    pub enum RouteSource {
        /// The person's rule for the kind of work.
        Rule = "rule",
        /// The coordinator named the agent or model, as the person asked it to.
        Coordinator = "coordinator",
        /// The router chose by mode.
        Auto = "auto",
        /// Nothing else applied: the coordinator's own agent.
        Fallback = "fallback",
    }
    fallback = Fallback;
}

/// The person's rule for a kind of work: this agent, and optionally this model and thinking
/// level (`None`: the agent's or the model's own default).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct FactoryRoute {
    pub agent: String,
    pub model: Option<String>,
    pub effort: Option<String>,
}

/// Settings > Software Factory.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct FactoryPreferences {
    /// The router's mode for a project that has not chosen its own.
    pub mode: FactoryMode,
    /// The person's rules, by kind ([`FactoryKind::as_str`]). A kind without one is routed by mode.
    pub routes: BTreeMap<String, FactoryRoute>,
    /// Skip an account whose limit for the model is all but used up, and rank one that is getting
    /// there lower.
    pub avoid_near_limit: bool,
    /// Agents the router and the coordinator may not pick, by agent id. A rule may still name one.
    pub excluded_agents: Vec<String>,
}

impl Default for FactoryPreferences {
    fn default() -> Self {
        Self {
            mode: FactoryMode::Balanced,
            routes: BTreeMap::new(),
            avoid_near_limit: true,
            excluded_agents: Vec::new(),
        }
    }
}

impl FactoryPreferences {
    /// The person's rule for `kind`, if there is one.
    pub fn rule(&self, kind: FactoryKind) -> Option<&FactoryRoute> {
        self.routes.get(kind.as_str())
    }
}

/// What a kind of work runs on and why, with names for people.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct RouteChoice {
    pub kind: FactoryKind,
    pub agent: String,
    pub agent_name: String,
    /// `None`: the agent's own default model.
    pub model: Option<String>,
    pub model_name: Option<String>,
    /// `None`: the model's own default thinking level.
    pub effort: Option<String>,
    pub effort_name: Option<String>,
    pub source: RouteSource,
    /// One line saying why, as the person and the coordinator read it.
    pub note: String,
}

/// Giving the Software Factory a task: it starts the project's coordinator when there is none
/// (or the last one was archived), else the coordinator is sent the task.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct FactoryTaskInput {
    pub project_id: String,
    /// The project folder a new coordinator works from. `None`: the project's first folder.
    pub folder_id: Option<String>,
    pub task: String,
    /// Saved as the project's mode. `None` keeps the project's (or Settings') mode.
    pub mode: Option<FactoryMode>,
}

/// The limits on what the person and agents write here.
pub mod limits {
    /// The saved preferences, as JSON.
    pub const PREFERENCES_BYTES: usize = 16 * 1024;
    pub const EXCLUDED_AGENTS: usize = 32;
    /// An agent id, a model id or a thinking level in a rule.
    pub const IDENTIFIER_BYTES: usize = 256;
    /// One task for the factory.
    pub const TASK_BYTES: usize = 8 * 1024;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_kind_and_mode_reads_back_and_unknown_names_fall_back() {
        for kind in FactoryKind::ALL {
            let wire = serde_json::to_string(kind).unwrap();
            assert_eq!(wire, format!("\"{}\"", kind.as_str()));
            assert_eq!(serde_json::from_str::<FactoryKind>(&wire).unwrap(), *kind);
            assert_eq!(FactoryKind::parse(kind.as_str()), Some(*kind));
        }
        assert_eq!(FactoryKind::parse("marketing"), None);
        assert_eq!(
            serde_json::from_str::<FactoryKind>("\"marketing\"").unwrap(),
            FactoryKind::Implementation
        );
        assert_eq!(
            serde_json::from_str::<FactoryMode>("\"cheapest\"").unwrap(),
            FactoryMode::Balanced
        );
        assert_eq!(FactoryKind::Design.index(), 3);
        assert_eq!(FactoryKind::WORK.len() + 1, FactoryKind::ALL.len());
    }

    #[test]
    fn the_defaults_are_balanced_with_limits_avoided() {
        let preferences = FactoryPreferences::default();
        assert_eq!(preferences.mode, FactoryMode::Balanced);
        assert!(preferences.avoid_near_limit);
        assert!(preferences.routes.is_empty() && preferences.excluded_agents.is_empty());
        assert_eq!(preferences.rule(FactoryKind::Design), None);
    }
}
