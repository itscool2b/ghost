//! The Dashboard's activity calendar: the lines agents' edit tools changed, over time.

use crate::Millis;
use serde::{Deserialize, Serialize};
use specta::Type;

/// Lines one agent's edits changed in one quarter hour.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct LineEditBucket {
    /// The agent's id (`claude`, `codex`), or empty when the turn does not say.
    pub agent: String,
    /// When the quarter hour began, in Unix milliseconds. Every time zone's days start on a
    /// quarter hour, so the window can place it in its own day.
    pub at: Millis,
    pub lines: u32,
}

/// The line edits since a moment, oldest first.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct LineEdits {
    pub buckets: Vec<LineEditBucket>,
    /// False while ended turns are still waiting to be counted: the figures are not final yet.
    pub complete: bool,
}

/// One agent's share of a project's work.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct ProjectAgentUse {
    /// The agent's id (`claude`, `codex`); an agent reached two ways is one agent.
    pub agent: String,
    pub turns: u32,
    /// The project's chats that ran it.
    pub chats: u32,
}

/// One chat's turns, for the project's list of chats.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct ProjectChatTurns {
    pub chat_id: String,
    pub turns: u32,
    /// When its last turn began, if it ran one.
    pub last_turn_at: Option<Millis>,
}

/// Turns begun in one quarter hour: the window places it in its own day.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct ActivityBucket {
    pub at: Millis,
    pub turns: u32,
}

/// One project's activity, for its page: what its chats did, which agents did it, and when.
/// Counts alone; nothing here holds a prompt, a path or a value. Deleted chats are left out;
/// archived ones count, since their work was done.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct ProjectOverview {
    pub project_id: String,
    pub chats: u32,
    /// Chats that began a turn in the last seven days.
    pub active_this_week: u32,
    pub turns: u32,
    /// Time agents worked: each ended turn from its start to its end, in milliseconds.
    pub worked_ms: u64,
    /// Lines the agents' edit tools changed.
    pub lines: u64,
    /// False while ended turns are still waiting to be counted for `lines`.
    pub lines_complete: bool,
    /// Input and output tokens the agents reported. A turn's own usage counts once; an agent that
    /// reports its session's running total counts each session's last total once.
    pub tokens: u64,
    /// The agents by turns, most first.
    pub agents: Vec<ProjectAgentUse>,
    /// Each chat's turns, for the chats that ran any.
    pub chat_turns: Vec<ProjectChatTurns>,
    /// Turns begun over the last 30 days, oldest first.
    pub activity: Vec<ActivityBucket>,
}
