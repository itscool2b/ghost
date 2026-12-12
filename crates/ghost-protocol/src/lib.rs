//! The shared vocabulary of Ghost.
//!
//! Every agent driver (Claude Code, Codex, Pi, any ACP agent) translates its native stream into
//! [`GhostEvent`]s, the UI renders only `GhostEvent`s, and the chat store saves them. The shape follows
//! the Agent Client Protocol's `session/update` vocabulary because that is already the cross-agent
//! standard; native-only extras (rate-limit windows, effort levels) are additive. [`session`] holds
//! the IPC and session-state types the desktop commands exchange.
//!
//! Wire format: JSON, internally tagged with `"type"` in `snake_case`. Timestamps are Unix
//! milliseconds (`i64`), exported to TypeScript as `number` (safe up to 2^53).
//!
//! Stored events outlive the build that wrote them. Any field added to a stored type from M1a on is
//! an `Option` with `#[serde(default)]`, and the enums that reach storage or come from agents read a
//! name they do not know as their fallback (`lenient.rs`).

pub mod activity;
pub mod agents;
pub mod changes;
pub mod commands;
pub mod composer;
pub mod conversation;
pub mod coordinator;
pub mod factory;
pub mod folder_resolution;
pub mod forms;
pub mod git;
mod lenient;
pub mod mcp;
pub mod memory;
pub mod plugins;
pub mod project_env;
pub mod project_tools;
pub mod remote;
pub mod repository_publication;
pub mod search;
pub mod session;
pub mod setup_actions;
pub mod tasks;
pub mod workspace;
pub mod workspace_removal;

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::lenient::lenient_enum;

/// Unix time in milliseconds.
pub type Millis = i64;

/// Upper bound for one serialized [`EventBatch`] frame sent to the UI. Tauri evaluates JSON payloads
/// under 8 KiB inline and falls back to a slower fetch path above that, so producers split batches to
/// stay below this.
pub const MAX_FRAME_BYTES: usize = 8 * 1024;

/// What every non-delta event serializes within once the session's normalizer has cut it, leaving
/// room for a frame's own fields. Text deltas have no cap: the frame batcher splits them.
pub const EVENT_BUDGET: usize = MAX_FRAME_BYTES - 1024;

/// One normalized event in a chat.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum GhostEvent {
    /// The session actor started a turn for the queued prompt `prompt_id`.
    TurnStarted {
        turn_id: String,
        prompt_id: Option<String>,
        /// Who sent the prompt. Absent in rows written before December 2026, which the UI still
        /// reads by their text; present, it is the only thing that marks a prompt as Ghost's own.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        origin: Option<PromptOrigin>,
    },
    TurnEnded {
        turn_id: String,
        stop_reason: StopReason,
        usage: Option<TokenUsage>,
        duration_ms: Option<u64>,
        /// Ended by recovery at startup: Ghost quit or crashed while the turn ran.
        recovered: bool,
    },
    /// The user's prompt text, as sent. The session actor emits it; drivers never do.
    UserMessageDelta {
        message_id: String,
        text: String,
    },
    // Delivery state for an explicit user message directed to an already running turn.
    SteeringStatus {
        message_id: String,
        state: composer::SteeringState,
        detail: Option<String>,
    },
    MessageDelta {
        message_id: String,
        text: String,
    },
    MessageCompleted {
        message_id: String,
    },
    ThoughtDelta {
        thought_id: String,
        text: String,
    },
    ThoughtCompleted {
        thought_id: String,
        duration_ms: Option<u32>,
    },
    ToolCall(ToolCall),
    ToolUpdate(ToolUpdate),
    PermissionRequested(PermissionRequest),
    PermissionResolved {
        request_id: String,
        decision: PermissionDecision,
        by: ResolvedBy,
    },
    UiRequest(UiRequest),
    /// The answer to a [`UiRequest`]; `None` when it was dismissed, withdrawn or closed.
    UiResolved {
        request_id: String,
        answer: Option<UiAnswer>,
        by: ResolvedBy,
    },
    PlanUpdated {
        entries: Vec<PlanEntry>,
    },
    /// A background task's record: a subagent or a background command ([`tasks`]).
    TaskUpdated(tasks::BackgroundTask),
    /// One step of a background task's work, added or replaced by its `step_id`.
    TaskStep {
        task_id: String,
        step: tasks::TaskStep,
    },
    UsageUpdated(UsageInfo),
    LimitsUpdated {
        windows: Vec<LimitWindow>,
    },
    /// Live header state; never stored.
    SessionUpdated(SessionInfo),
    /// What happened to a queued prompt (the composer's queue); never stored.
    PromptLifecycle {
        prompt_id: String,
        state: PromptState,
        /// The prompt's first 256 characters, sent with `Queued`.
        preview: Option<String>,
        /// Exact hold when queued or when a queued row's hold changes; absent for other states
        /// and older producers.
        #[serde(default)]
        held: Option<bool>,
        /// Who sent the prompt, sent with `Queued` when Ghost did ([`PromptOrigin`]).
        #[serde(default, skip_serializing_if = "Option::is_none")]
        origin: Option<PromptOrigin>,
    },
    Notice {
        level: NoticeLevel,
        message: String,
    },
    Error {
        kind: ErrorKind,
        message: String,
        /// More context, such as the agent's redacted stderr tail.
        detail: Option<String>,
        recoverable: bool,
    },
}

impl GhostEvent {
    /// The serde tag (`"message_delta"`, ...), stored in `events.kind`.
    pub fn kind(&self) -> &'static str {
        match self {
            GhostEvent::TurnStarted { .. } => "turn_started",
            GhostEvent::TurnEnded { .. } => "turn_ended",
            GhostEvent::UserMessageDelta { .. } => "user_message_delta",
            GhostEvent::SteeringStatus { .. } => "steering_status",
            GhostEvent::MessageDelta { .. } => "message_delta",
            GhostEvent::MessageCompleted { .. } => "message_completed",
            GhostEvent::ThoughtDelta { .. } => "thought_delta",
            GhostEvent::ThoughtCompleted { .. } => "thought_completed",
            GhostEvent::ToolCall(_) => "tool_call",
            GhostEvent::ToolUpdate(_) => "tool_update",
            GhostEvent::PermissionRequested(_) => "permission_requested",
            GhostEvent::PermissionResolved { .. } => "permission_resolved",
            GhostEvent::UiRequest(_) => "ui_request",
            GhostEvent::UiResolved { .. } => "ui_resolved",
            GhostEvent::PlanUpdated { .. } => "plan_updated",
            GhostEvent::TaskUpdated(_) => "task_updated",
            GhostEvent::TaskStep { .. } => "task_step",
            GhostEvent::UsageUpdated(_) => "usage_updated",
            GhostEvent::LimitsUpdated { .. } => "limits_updated",
            GhostEvent::SessionUpdated(_) => "session_updated",
            GhostEvent::PromptLifecycle { .. } => "prompt_lifecycle",
            GhostEvent::Notice { .. } => "notice",
            GhostEvent::Error { .. } => "error",
        }
    }

    /// Whether the event is stored as a history row. `in_turn`: the event is tagged with a turn.
    ///
    /// Live state belongs in snapshots, so `SessionUpdated`, `PromptLifecycle` and `LimitsUpdated`
    /// are never stored, and `UsageUpdated` only inside a turn. Everything else is, including agent
    /// output that arrives outside any turn.
    pub fn is_stored(&self, in_turn: bool) -> bool {
        match self {
            GhostEvent::SessionUpdated(_)
            | GhostEvent::PromptLifecycle { .. }
            | GhostEvent::LimitsUpdated { .. } => false,
            GhostEvent::UsageUpdated(_) => in_turn,
            GhostEvent::TurnStarted { .. }
            | GhostEvent::TurnEnded { .. }
            | GhostEvent::UserMessageDelta { .. }
            | GhostEvent::SteeringStatus { .. }
            | GhostEvent::MessageDelta { .. }
            | GhostEvent::MessageCompleted { .. }
            | GhostEvent::ThoughtDelta { .. }
            | GhostEvent::ThoughtCompleted { .. }
            | GhostEvent::ToolCall(_)
            | GhostEvent::ToolUpdate(_)
            | GhostEvent::PermissionRequested(_)
            | GhostEvent::PermissionResolved { .. }
            | GhostEvent::UiRequest(_)
            | GhostEvent::UiResolved { .. }
            | GhostEvent::PlanUpdated { .. }
            | GhostEvent::TaskUpdated(_)
            | GhostEvent::TaskStep { .. }
            | GhostEvent::Notice { .. }
            | GhostEvent::Error { .. } => true,
        }
    }
}

lenient_enum! {
    /// Who a prompt came from.
    #[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Type)]
    #[serde(rename_all = "snake_case")]
    pub enum PromptOrigin {
        /// The person: typed, dictated, or sent in their name from their phone or a bot.
        #[default]
        Person = "person",
        /// Ghost, for the chat's Software Factory: a task, an assignment, a report, a routine.
        Project = "project",
        /// Ghost, to carry on the turn a usage limit stopped, on another account.
        Continuation = "continuation",
    }
    fallback = Person;
}

impl PromptOrigin {
    /// Whether Ghost, not the person, sent the prompt.
    pub fn is_ghost(self) -> bool {
        !matches!(self, PromptOrigin::Person)
    }
}

lenient_enum! {
    /// Why a turn ended.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
    #[serde(rename_all = "snake_case")]
    pub enum StopReason {
        EndTurn = "end_turn",
        MaxTokens = "max_tokens",
        MaxTurnRequests = "max_turn_requests",
        Refusal = "refusal",
        /// The agent confirmed a cancel.
        Cancelled = "cancelled",
        /// Ghost ended the turn without the agent: a force stop, a crash, a quit.
        Interrupted = "interrupted",
        Error = "error",
        /// A reason Ghost does not know (an agent's, or a newer build's).
        Other = "other",
    }
    fallback = Other;
}

/// Token accounting for a turn, when the agent reports it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct TokenUsage {
    pub input_tokens: u64,
    pub output_tokens: u64,
    /// Tokens read from the prompt cache (ACP `cachedReadTokens`, Claude `cache_read_input_tokens`).
    pub cache_read_tokens: Option<u64>,
    /// Tokens written to the prompt cache (ACP `cachedWriteTokens`, Claude
    /// `cache_creation_input_tokens`).
    pub cache_write_tokens: Option<u64>,
    /// ACP `thoughtTokens`.
    pub reasoning_tokens: Option<u64>,
    pub scope: UsageScope,
}

lenient_enum! {
    /// What a [`TokenUsage`] counts.
    #[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Type)]
    #[serde(rename_all = "snake_case")]
    pub enum UsageScope {
        /// This turn alone.
        #[default]
        Turn = "turn",
        /// The whole native session so far ("this session" in the UI).
        Session = "session",
    }
    fallback = Session;
}

/// A tool invocation started by the agent.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct ToolCall {
    pub tool_call_id: String,
    pub kind: ToolKind,
    pub title: String,
    pub status: ToolStatus,
    pub locations: Vec<ToolLocation>,
    /// The tool's raw input as the agent sent it, for the expanded view.
    pub raw_input: Option<serde_json::Value>,
    /// The tool's own name (ACP `ToolCall.name`).
    pub tool_name: Option<String>,
    /// ACP tool calls carry content from the start.
    pub content: Vec<ToolContent>,
    /// More than entry text was cut to fit the event budget; `blob` holds the original event's JSON.
    pub truncated: Option<Truncation>,
}

/// Progress or result for a previously announced [`ToolCall`]. Mirrors ACP's update: `None` keeps a
/// field; `content: Some(v)` replaces the content, and `Some([])` clears it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct ToolUpdate {
    pub tool_call_id: String,
    pub status: Option<ToolStatus>,
    pub title: Option<String>,
    pub kind: Option<ToolKind>,
    pub locations: Option<Vec<ToolLocation>>,
    pub raw_input: Option<serde_json::Value>,
    /// ACP `ToolCallUpdateFields.name`.
    pub tool_name: Option<String>,
    pub content: Option<Vec<ToolContent>>,
    /// As on [`ToolCall`].
    pub truncated: Option<Truncation>,
}

lenient_enum! {
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
    #[serde(rename_all = "snake_case")]
    pub enum ToolKind {
        Read = "read",
        Edit = "edit",
        Delete = "delete",
        Move = "move",
        Search = "search",
        Execute = "execute",
        Think = "think",
        Fetch = "fetch",
        SwitchMode = "switch_mode",
        Other = "other",
    }
    fallback = Other;
}

lenient_enum! {
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
    #[serde(rename_all = "snake_case")]
    pub enum ToolStatus {
        Pending = "pending",
        InProgress = "in_progress",
        Completed = "completed",
        Failed = "failed",
    }
    fallback = Pending;
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct ToolLocation {
    pub path: String,
    pub line: Option<u32>,
}

/// Rich content attached to a tool call or update.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ToolContent {
    Text {
        text: String,
        truncated: Option<Truncation>,
    },
    Diff {
        path: String,
        /// `None` when the file is new.
        old_text: Option<String>,
        new_text: String,
        truncated: Option<Truncation>,
    },
    Terminal {
        output: String,
        exit_code: Option<i32>,
        truncated: Option<Truncation>,
    },
}

/// Inline content was cut; `blob` is the sha256 of the full content in the profile's attachments.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct Truncation {
    pub total_bytes: u64,
    pub blob: Option<String>,
}

/// The agent asks before running a tool, or asks the user a question through a permission request.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PermissionRequest {
    pub request_id: String,
    /// Set only when it names a tool block already shown.
    pub tool_call_id: Option<String>,
    pub title: String,
    /// What the permission policy decides on; `None` is never auto-answered.
    pub kind: Option<ToolKind>,
    /// Some agents' permission requests never become tool blocks, so the card shows the input.
    pub raw_input: Option<serde_json::Value>,
    pub content: Vec<ToolContent>,
    pub locations: Vec<ToolLocation>,
    pub options: Vec<PermissionOption>,
    /// As on [`ToolCall`].
    pub truncated: Option<Truncation>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PermissionOption {
    pub option_id: String,
    pub kind: PermissionOptionKind,
    pub label: String,
}

lenient_enum! {
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
    #[serde(rename_all = "snake_case")]
    pub enum PermissionOptionKind {
        AllowOnce = "allow_once",
        AllowAlways = "allow_always",
        RejectOnce = "reject_once",
        RejectAlways = "reject_always",
        /// Shown, never auto-selected.
        Other = "other",
    }
    fallback = Other;
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum PermissionDecision {
    Selected {
        option_id: String,
        /// The plan as the person edited it before accepting it: only on a plan approval that
        /// was accepted with edits ([`Capabilities::plan_edits`]). `None` for every other answer,
        /// and absent from what is stored and sent then, so older records read as they did.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        plan: Option<String>,
        /// What the person wrote when they sent a plan back: only on a plan approval declined
        /// with words, by an agent that reads them with the refusal
        /// ([`Capabilities::plan_notes`]). Absent otherwise, as `plan` is.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
    },
    Cancelled,
}

lenient_enum! {
    /// Who answered a permission request or a question.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
    #[serde(rename_all = "snake_case")]
    pub enum ResolvedBy {
        User = "user",
        /// The permission policy, under the chat's autonomy.
        Auto = "auto",
        /// The agent withdrew it.
        Agent = "agent",
        /// Its turn ended or was cancelled.
        Turn = "turn",
        /// Recovery, or the agent's process ended.
        System = "system",
        Other = "other",
    }
    fallback = Other;
}

/// An agent asks the UI for input that isn't a tool permission (Claude or Cursor questions,
/// Pi extension UI, ACP elicitation, MCP forms). Never auto-answered.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
pub struct UiRequest {
    pub request_id: String,
    pub prompt: UiPrompt,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum UiPrompt {
    Confirm {
        message: String,
    },
    Select {
        message: String,
        options: Vec<String>,
    },
    Input {
        message: String,
        placeholder: Option<String>,
    },
    // A group of independent questions, answered together and never by the permission policy.
    Questions {
        message: String,
        questions: Vec<UiQuestion>,
    },
    Notify {
        message: String,
    },
    /// An MCP server's form (MCP elicitation, form mode), answered with [`UiAnswer::Form`].
    /// `source` names the server.
    Form {
        message: String,
        source: Option<String>,
        fields: Vec<forms::UiField>,
    },
    /// An MCP server asks the user to finish something in the browser (URL mode). Answered
    /// with [`UiAnswer::Confirm`]: yes once the page is opened, no to decline.
    Link {
        message: String,
        source: Option<String>,
        /// http or https only.
        url: String,
    },
}

/// One question in a grouped prompt. The driver keeps the original native question and maps it by
/// `id`, so display normalization never changes the key sent back to the agent.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct UiQuestion {
    /// Stable within the request and unique among its questions.
    pub id: String,
    pub header: String,
    pub question: String,
    pub options: Vec<UiQuestionOption>,
    pub multi_select: bool,
    pub allow_free_text: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct UiQuestionOption {
    pub label: String,
    pub description: String,
}

/// The answer to a [`UiRequest`], matching its [`UiPrompt`] (`Notify` takes none).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum UiAnswer {
    Confirm {
        yes: bool,
    },
    Select {
        index: u32,
    },
    Input {
        text: String,
    },
    Questions {
        answers: Vec<UiQuestionAnswer>,
    },
    /// A form submitted (`accept`) with its answered fields, or declined with none.
    Form {
        accept: bool,
        values: Vec<forms::UiFieldValue>,
    },
}

/// One answer per question. A single-select question accepts one option or free text; a
/// multi-select question accepts multiple options and optional free text. Nothing is preselected.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct UiQuestionAnswer {
    pub question_id: String,
    /// Distinct indices into the question's options, in their displayed order.
    pub selected: Vec<u32>,
    /// Nonblank when present, and accepted only when the question allows free text.
    pub text: Option<String>,
}

/// One piece of a prompt. M1a sends `Text` only; M2c adds images and mentions.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum PromptPart {
    Text {
        text: String,
    },
    /// `blob` is the sha256 of the image in the profile's attachments.
    Image {
        blob: String,
        mime: String,
    },
    Mention {
        path: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PlanEntry {
    pub content: String,
    pub status: PlanStatus,
    pub priority: Option<PlanPriority>,
}

lenient_enum! {
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
    #[serde(rename_all = "snake_case")]
    pub enum PlanStatus {
        Pending = "pending",
        InProgress = "in_progress",
        Completed = "completed",
    }
    fallback = Pending;
}

lenient_enum! {
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
    #[serde(rename_all = "snake_case")]
    pub enum PlanPriority {
        High = "high",
        Medium = "medium",
        Low = "low",
    }
    fallback = Medium;
}

/// Context-window and spend information for the session.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, Type)]
pub struct UsageInfo {
    pub context_used: Option<u64>,
    pub context_size: Option<u64>,
    /// The session's cumulative cost.
    pub cost: Option<Cost>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
pub struct Cost {
    pub amount: f64,
    pub currency: String,
}

/// One account rate-limit window (Claude's five-hour/weekly windows, Codex's primary/secondary).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
pub struct LimitWindow {
    pub label: String,
    pub used_percent: f64,
    pub resets_at: Option<Millis>,
    /// What the window limits. Windows saved before December 2026 read as `Other`.
    #[serde(default)]
    pub kind: LimitKind,
    /// The model a model-only window limits, as the agent names it ("Fable").
    #[serde(default)]
    pub model: Option<String>,
    /// The agent says this window is the one holding the account back now.
    #[serde(default)]
    pub active: bool,
    /// How near the agent grades this window to stopping the account. Claude grades every window;
    /// Codex says only when one is reached. Unsaid, and windows saved before December 2026, read
    /// as `Normal`, which is left off the wire.
    #[serde(default, skip_serializing_if = "LimitSeverity::is_normal")]
    pub severity: LimitSeverity,
}

lenient_enum! {
    /// What a [`LimitWindow`] limits.
    #[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Type)]
    #[serde(rename_all = "snake_case")]
    pub enum LimitKind {
        /// The short window every model shares (Claude's five hours, Codex's primary).
        Session = "session",
        /// The weekly window every model shares.
        Week = "week",
        /// A window of one model's own (Claude's Fable week, a Codex model's allowance): it limits
        /// only that model.
        Model = "model",
        /// A window Ghost cannot place.
        #[default]
        Other = "other",
    }
    fallback = Other;
}

lenient_enum! {
    /// How near a [`LimitWindow`] is to stopping the account, as its agent grades it.
    #[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord, Serialize, Type)]
    #[serde(rename_all = "snake_case")]
    pub enum LimitSeverity {
        /// Not near, or the agent does not grade its windows.
        #[default]
        Normal = "normal",
        /// The agent warns that the window is filling.
        Warning = "warning",
        /// Nearly or wholly used up.
        Critical = "critical",
    }
    fallback = Normal;
}

impl LimitSeverity {
    /// Whether the agent has nothing to warn about (serde leaves the field out then).
    pub fn is_normal(&self) -> bool {
        *self == Self::Normal
    }

    /// Whether the agent warns about the window: it is filling or used up.
    pub fn warns(self) -> bool {
        self != Self::Normal
    }
}

impl LimitWindow {
    /// Whether this window limits a chat on `model` (a model id or name; `None`: unknown).
    ///
    /// Windows every model shares always count. A model-only window counts only when the chat is on
    /// that model: Fable's full week does not stop a chat on Opus.
    pub fn binds(&self, model: Option<&str>) -> bool {
        match self.kind {
            LimitKind::Model => match (self.model.as_deref(), model) {
                (Some(limited), Some(model)) => model_matches(limited, model),
                _ => false,
            },
            _ => true,
        }
    }
}

/// Whether the model a window names ("Fable", "Opus 5.5", `gpt-6.3-astra`) is the model a chat
/// runs (`fable`, `claude-fable-5-2`, "Fable 5.2"). Compared by words, ignoring case: every word of
/// the window's name that holds a letter is a word of the chat's model. Version numbers alone do
/// not decide it, so "Opus 5.5" still names a chat on `opus`.
pub fn model_matches(limited: &str, model: &str) -> bool {
    let words = |text: &str| -> Vec<String> {
        text.split(|c: char| !c.is_ascii_alphanumeric())
            .filter(|word| !word.is_empty())
            .map(str::to_ascii_lowercase)
            .collect()
    };
    let named: Vec<String> = words(limited)
        .into_iter()
        .filter(|word| word.chars().any(|c| c.is_ascii_alphabetic()))
        .collect();
    if named.is_empty() {
        return false;
    }
    let model = words(model);
    named.iter().all(|word| model.contains(word))
}

/// What a chat's model is called, for [`LimitWindow::binds`]: the Model option's value and the name
/// of its choice, and for Claude's `default` (an alias) its description too, which names the model
/// it stands for ("Opus 5.5 · Best for everyday, complex tasks"). Other descriptions are left out:
/// they may name other models in passing. `None` without a Model option.
pub fn model_text(options: &[session::ConfigOption]) -> Option<String> {
    let option = options
        .iter()
        .find(|option| option.category == session::ConfigCategory::Model)?;
    let session::ConfigKind::Select { current, choices } = &option.kind else {
        return None;
    };
    let mut text = current.clone();
    if let Some(choice) = choices.iter().find(|choice| &choice.value == current) {
        text.push(' ');
        text.push_str(&choice.name);
        if current == "default"
            && let Some(description) = &choice.description
        {
            text.push(' ');
            text.push_str(description);
        }
    }
    Some(text)
}

/// How far apart two reports' reset times may be and still name one period: Claude's stream says
/// seconds and its usage reply milliseconds.
const SAME_RESET_MILLIS: u64 = 60_000;

/// Merges a report of an account's limit windows into the windows known for it. A report may name
/// only some of them (Claude's stream reports its two shared windows; `get_usage` every one): a
/// window it names replaces the known one of the same kind (and model); a known session, week or
/// model window it leaves out stays while its reset is still ahead, so a model's own week does not
/// vanish between full reports. Windows Ghost cannot place last only as long as the report that
/// named them. Within one period a window only fills, so its grade only rises: a report grading a
/// window lower than a known one of the same period keeps the known grade (Claude's stream warns
/// later than its usage reply), and the colour does not flicker between the two. Ordered session,
/// week, model, other.
pub fn merge_limit_windows(
    known: &[LimitWindow],
    report: &[LimitWindow],
    now: Millis,
) -> Vec<LimitWindow> {
    let same = |a: &LimitWindow, b: &LimitWindow| {
        a.kind == b.kind
            && match a.kind {
                LimitKind::Model => {
                    a.model.as_deref().map(str::to_ascii_lowercase)
                        == b.model.as_deref().map(str::to_ascii_lowercase)
                }
                LimitKind::Other => a.label == b.label,
                LimitKind::Session | LimitKind::Week => true,
            }
    };
    let mut merged: Vec<LimitWindow> = report
        .iter()
        .map(|reported| {
            let mut window = reported.clone();
            let same_period = |earlier: &&LimitWindow| {
                same(earlier, reported)
                    && match (earlier.resets_at, reported.resets_at) {
                        (Some(earlier_at), Some(reported_at)) => {
                            earlier_at > now
                                && earlier_at.abs_diff(reported_at) <= SAME_RESET_MILLIS
                        }
                        _ => false,
                    }
            };
            if let Some(earlier) = known.iter().find(same_period) {
                window.severity = window.severity.max(earlier.severity);
            }
            window
        })
        .collect();
    for window in known {
        if window.kind != LimitKind::Other
            && window.resets_at.is_some_and(|at| at > now)
            && !merged.iter().any(|reported| same(reported, window))
        {
            merged.push(window.clone());
        }
    }
    let rank = |window: &LimitWindow| match window.kind {
        LimitKind::Session => 0,
        LimitKind::Week => 1,
        LimitKind::Model => 2,
        LimitKind::Other => 3,
    };
    merged.sort_by_key(rank);
    merged
}

/// The window that limits a chat on `model` the most, of those that bind it ([`LimitWindow::binds`]).
pub fn binding_window<'a>(
    windows: &'a [LimitWindow],
    model: Option<&str>,
) -> Option<&'a LimitWindow> {
    windows
        .iter()
        .filter(|window| window.binds(model))
        .max_by(|a, b| a.used_percent.total_cmp(&b.used_percent))
}

/// Live header state of a chat. Never stored; coalesced to at most one per frame.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct SessionInfo {
    #[serde(default)]
    pub worktree_setup: Option<worktree_setup::WorktreeSetupAttempt>,
    pub status: SessionStatus,
    /// What is happening now: "Starting Hermes", "Stopping the turn; press Esc again to force stop".
    pub detail: Option<String>,
    pub native_session_id: Option<String>,
    pub agent_name: Option<String>,
    pub agent_version: Option<String>,
    pub title: Option<String>,
    /// Display labels of the current Model, Effort and Mode choices.
    pub model: Option<String>,
    pub effort: Option<String>,
    pub mode: Option<String>,
    pub autonomy: Autonomy,
    /// Some queued prompts are held ("Send queued" shows).
    pub queue_held: bool,
    /// Increments when capabilities, options, slash commands or the autonomy state change: the UI
    /// refetches `chat_lists`.
    pub revision: u32,
    /// Why the queued prompts are not going to the agent yet, while any are queued. `None` with
    /// prompts queued means the next one is on its way.
    pub queue_wait: Option<QueueWait>,
    /// The prompt on its way to the agent while its folder checkpoint saves: shown as sending in
    /// the transcript, not in the queue. `None` once it went, or when a stop or a failed
    /// checkpoint put it back in the queue, held.
    #[serde(default)]
    pub sending: Option<session::SendingPrompt>,
    /// The added account ([`agents::AgentAccount`]) the current or last start signed in with.
    /// `None`: the agent's own sign-in, or no start yet.
    #[serde(default)]
    pub account_id: Option<String>,
    /// The agent said its usage limit is reached. Cleared when a turn completes or the agent is
    /// ready again on another account. Boxed, as `account_switch` is: both are rare, and inline
    /// they would make every [`GhostEvent`] as large as this one.
    #[serde(default)]
    pub usage_limit: Option<Box<UsageLimit>>,
    /// The account the chat chose and its agent does not run on yet (a continue on another account
    /// on its way): the chip shows it as pending while the agent runs, and as the chat's account
    /// while it is stopped, since its next start signs in with it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub account_switch: Option<Box<AccountSwitch>>,
}

/// A continue on another account still to finish: the chat's next start signs in with it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct AccountSwitch {
    /// The added account; `None`: the agent's own sign-in.
    #[serde(default)]
    pub account_id: Option<String>,
    /// Its name, for an added account.
    #[serde(default)]
    pub name: Option<String>,
    /// It waits for the turn under way (or the agent's background work) to end.
    #[serde(default)]
    pub waiting: bool,
}

/// An agent's own report that its account's usage limit is reached.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct UsageLimit {
    /// The agent's own words ("You've hit your 5-hour limit · resets 5:30pm (America/New_York)").
    pub message: String,
    pub resets_at: Option<Millis>,
    /// Which window ran out, when the agent says or Ghost can tell.
    #[serde(default)]
    pub kind: Option<LimitKind>,
    /// The model whose own allowance ran out, when only that model's did ("Fable"): another model
    /// on the same account still works.
    #[serde(default)]
    pub model: Option<String>,
}

/// Why queued prompts wait. Prompts go in order: a held prompt waits for the person to send or
/// discard it, and every prompt queued behind it waits too ([`QueueWait::Held`]).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(tag = "reason", rename_all = "snake_case")]
pub enum QueueWait {
    Setup {
        state: worktree_setup::WorktreeSetupState,
        detail: Option<String>,
    },
    /// The agent is starting or resuming its session, on the added account named `account` when
    /// it starts on one.
    Starting {
        #[serde(default)]
        account: Option<String>,
    },
    /// The agent is working on a turn.
    Working,
    /// The turn ended, but the agent still reports work in progress (its Stop hooks, background
    /// tasks) since `since`. The next prompt goes when it reports idle, or at `sends_at` without
    /// that report.
    FinishingTurn {
        since: Option<Millis>,
        sends_at: Option<Millis>,
    },
    /// A permission request (or, with `question`, a question) waits for the person's answer.
    NeedsAnswer { question: bool },
    /// A checkpoint of the folder is being saved before the next prompt goes.
    SavingCheckpoint,
    /// The turn is being cancelled, or the agent is stopping.
    Stopping,
    /// A change to this chat (a move, a revert, a Git action or a worktree setup) is in progress.
    ChatChanging,
    /// The agent could not start; its error card says why.
    StartFailed,
    /// The agent needs its own sign-in.
    SignIn,
    /// The agent is stopped.
    Stopped,
    /// The chat's folder is missing.
    FolderMissing,
    /// The chat's project or folder was removed.
    WorkspaceRemoved,
    /// The next prompt is held, since `after`, and waits for the person with any behind it.
    Held { after: HoldCause },
}

/// What held the queued prompts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum HoldCause {
    /// Ghost restarted (or reopened the chat) with prompts still queued.
    Restart,
    /// The person stopped the turn or the agent.
    Stop,
    /// A turn failed, the agent crashed, or a checkpoint could not be saved.
    Error,
    /// The agent asked for its own sign-in.
    SignIn,
    /// The chat's project or folder was removed.
    WorkspaceRemoved,
    /// The agent reached its usage limit. Another account, or the reset, continues the chat.
    UsageLimit,
}

/// Where a chat's agent is in its life.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum SessionStatus {
    /// No process.
    #[default]
    Stopped,
    Starting,
    /// The process is up and no turn runs.
    Ready,
    /// Exactly one turn is in flight.
    Running,
    /// The agent was asked to cancel; waiting for its reply.
    Cancelling,
    Stopping,
    /// Could not start; no process.
    Failed,
    /// The agent needs its own sign-in; never a live process.
    AuthRequired,
}

/// What happened to a queued prompt.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum PromptState {
    Queued,
    /// On its way: its folder checkpoint is being saved, and it goes to the agent right after.
    Sending,
    Started,
    Completed,
    Cancelled,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct SlashCommand {
    pub name: String,
    pub description: String,
    pub input_hint: Option<String>,
}

lenient_enum! {
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
    #[serde(rename_all = "snake_case")]
    pub enum NoticeLevel {
        Info = "info",
        Warning = "warning",
        Error = "error",
    }
    fallback = Info;
}

lenient_enum! {
    /// What kind of failure an [`GhostEvent::Error`] reports, which decides the error card's actions.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
    #[serde(rename_all = "snake_case")]
    pub enum ErrorKind {
        AgentUnavailable = "agent_unavailable",
        FolderMissing = "folder_missing",
        FolderNotAllowed = "folder_not_allowed",
        SpawnFailed = "spawn_failed",
        StartTimeout = "start_timeout",
        ProtocolMismatch = "protocol_mismatch",
        AuthRequired = "auth_required",
        /// The account the agent runs on reached its usage limit.
        UsageLimit = "usage_limit",
        AgentError = "agent_error",
        AgentExited = "agent_exited",
        ProtocolError = "protocol_error",
        Storage = "storage",
        Internal = "internal",
        Other = "other",
    }
    fallback = Other;
}

/// How much an agent may do without asking.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum Autonomy {
    #[default]
    FullAuto,
    AutoEdit,
    Ask,
}

/// What the agent's dialect made of the requested autonomy. The session's permission policy reads
/// `auto_answer`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct AutonomyState {
    pub requested: Autonomy,
    /// The agent mode in effect, when Ghost knows it.
    pub native_mode: Option<String>,
    pub auto_answer: AutoAnswer,
    /// Shown next to the autonomy picker.
    pub note: Option<String>,
}

/// Which permission requests the session answers on the user's behalf.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum AutoAnswer {
    Never,
    /// Requests of the eight tool kinds; never `switch_mode`, `other` or a request without a kind.
    All,
    Kinds {
        kinds: Vec<ToolKind>,
    },
}

/// Which driver runs an agent. M1c and M1d add Codex app-server and Pi RPC.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum DriverKind {
    Acp,
    Claude,
    Codex,
    Headless,
    Pi,
    Mock,
}

/// What a driver supports. The UI shows or hides features from this, never from agent names.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct Capabilities {
    pub images: bool,
    pub steer: bool,
    pub interrupt: bool,
    pub resume: bool,
    pub fork: bool,
    pub rewind: bool,
    pub set_model: bool,
    pub set_effort: bool,
    pub permissions: bool,
    pub plans: bool,
    pub usage: bool,
    pub limits: bool,
    pub slash_commands: bool,
    pub add_dirs: bool,
    /// A plan waiting for approval can be accepted as the person edited it: the agent is told
    /// the edited text is the approved plan. Written only when true, so what an agent without
    /// it reports, and every record made before it existed, reads the same as before.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub plan_edits: bool,
    /// A plan waiting for approval can be declined with the person's words: the agent reads
    /// them with the refusal, in the same turn, and keeps planning. Written only when true, as
    /// `plan_edits` is.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub plan_notes: bool,
    pub autonomy_levels: Vec<Autonomy>,
}

/// A frame of events for one chat, sent from the core to the UI over a Tauri channel.
///
/// `seq_start` is the chat-wide sequence number of the first event, so the UI can detect gaps and
/// drop duplicates after a reconnect. Stored rows carry the same numbers.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
pub struct EventBatch {
    pub chat_id: String,
    pub seq_start: u32,
    pub events: Vec<GhostEvent>,
}

impl EventBatch {
    /// Serialized size in bytes, used to keep frames under [`MAX_FRAME_BYTES`].
    pub fn encoded_len(&self) -> usize {
        serde_json::to_vec(self)
            .map(|v| v.len())
            .unwrap_or(usize::MAX)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn window(kind: LimitKind, model: Option<&str>, used: f64) -> LimitWindow {
        LimitWindow {
            label: "w".into(),
            used_percent: used,
            resets_at: None,
            kind,
            model: model.map(str::to_owned),
            active: false,
            severity: LimitSeverity::Normal,
        }
    }

    /// Fable's own week binds a chat on Fable only: a chat on Opus is limited by the windows every
    /// model shares, so a full Fable week never reads as a full account there.
    #[test]
    fn a_model_week_binds_only_its_own_model() {
        let windows = [
            window(LimitKind::Session, None, 12.0),
            window(LimitKind::Week, None, 40.0),
            window(LimitKind::Model, Some("Fable"), 100.0),
        ];
        let on = |model: Option<&str>| binding_window(&windows, model).map(|w| w.used_percent);
        assert_eq!(on(Some("fable")), Some(100.0));
        assert_eq!(on(Some("claude-fable-5-2")), Some(100.0));
        assert_eq!(on(Some("Fable 5.2")), Some(100.0));
        assert_eq!(on(Some("opus")), Some(40.0));
        assert_eq!(on(Some("default")), Some(40.0));
        assert_eq!(on(None), Some(40.0));
        // "fable" inside another word is not Fable.
        assert!(!model_matches("Fable", "fabled-1"));
        assert!(!model_matches("", "fable"));
        assert!(!model_matches("5.5", "opus 5.5"));
        // A name with a version still names the family; a Codex slug names its own tier only.
        assert!(model_matches("Opus 5.5", "opus"));
        assert!(model_matches("Opus 5.5", "claude-opus-5-5"));
        assert!(model_matches("gpt-6.3-astra", "gpt-6.3-astra"));
        assert!(!model_matches("gpt-6.3-astra", "gpt-6.3-sol"));
        assert_eq!(binding_window(&[], Some("opus")), None);
    }

    /// Claude's `default` names the model it stands for only in its description.
    #[test]
    fn a_chats_model_text_names_what_default_stands_for() {
        use session::{ConfigCategory, ConfigChoice, ConfigKind, ConfigOption};
        let choice = |value: &str, name: &str, description: &str| ConfigChoice {
            value: value.into(),
            name: name.into(),
            description: Some(description.into()),
            group: None,
        };
        let options = |current: &str| {
            vec![ConfigOption {
                id: "model".into(),
                name: "Model".into(),
                description: None,
                category: ConfigCategory::Model,
                kind: ConfigKind::Select {
                    current: current.into(),
                    choices: vec![
                        choice(
                            "default",
                            "Default (recommended)",
                            "Opus 5.5 · Best for everyday, complex tasks",
                        ),
                        choice(
                            "fable",
                            "Fable 5.2",
                            "Most capable, uses limits faster than Opus",
                        ),
                        choice("sonnet", "Sonnet", "Fast and capable"),
                    ],
                },
                pending: None,
            }]
        };
        let fable_week = window(LimitKind::Model, Some("Fable"), 100.0);
        let opus_week = window(LimitKind::Model, Some("Opus"), 100.0);
        let on = |current: &str| model_text(&options(current));
        assert!(opus_week.binds(on("default").as_deref()));
        assert!(!fable_week.binds(on("default").as_deref()));
        assert!(fable_week.binds(on("fable").as_deref()));
        // Another choice's description is not read: Fable's mentions Opus.
        assert!(!opus_week.binds(on("fable").as_deref()));
        assert!(!fable_week.binds(on("sonnet").as_deref()));
        assert_eq!(model_text(&[]), None);
    }

    /// A partial report keeps the windows it leaves out until they reset; a full one replaces them.
    #[test]
    fn a_partial_limit_report_keeps_the_model_week_until_it_resets() {
        let at = |kind, model: Option<&str>, used, resets| LimitWindow {
            resets_at: resets,
            ..window(kind, model, used)
        };
        let known = vec![
            at(LimitKind::Session, None, 10.0, Some(500)),
            at(LimitKind::Week, None, 30.0, Some(900)),
            at(LimitKind::Model, Some("Fable"), 100.0, Some(900)),
            at(LimitKind::Model, Some("Opus"), 20.0, Some(150)),
            at(LimitKind::Other, None, 5.0, Some(900)),
        ];
        let stream = vec![
            at(LimitKind::Week, None, 35.0, Some(900)),
            at(LimitKind::Session, None, 12.0, Some(500)),
        ];
        let merged = merge_limit_windows(&known, &stream, 200);
        let summary: Vec<_> = merged
            .iter()
            .map(|w| (w.kind, w.model.as_deref(), w.used_percent))
            .collect();
        assert_eq!(
            summary,
            vec![
                (LimitKind::Session, None, 12.0),
                (LimitKind::Week, None, 35.0),
                // Kept: its reset is ahead. Opus's week reset at 150 and the unplaced one goes.
                (LimitKind::Model, Some("Fable"), 100.0),
            ]
        );
        // The same model in another case is the same window.
        let report = vec![at(LimitKind::Model, Some("fable"), 4.0, Some(2_000))];
        let merged = merge_limit_windows(&known, &report, 200);
        assert_eq!(
            merged
                .iter()
                .filter(|w| w.kind == LimitKind::Model)
                .map(|w| w.used_percent)
                .collect::<Vec<_>>(),
            vec![4.0]
        );
        assert_eq!(merge_limit_windows(&[], &stream, 200).len(), 2);
    }

    /// A report grading a window lower than a known report of the same period keeps the higher
    /// grade; a higher grade wins, and a new period takes the report's own.
    #[test]
    fn a_window_keeps_its_higher_grade_until_it_resets() {
        let graded = |used, resets, severity| LimitWindow {
            resets_at: Some(resets),
            severity,
            ..window(LimitKind::Week, None, used)
        };
        let known = vec![graded(86.0, 900_000, LimitSeverity::Warning)];
        // The stream says "allowed" at 87%, in seconds: the usage reply's warning stands.
        let stream = vec![graded(87.0, 930_000, LimitSeverity::Normal)];
        let merged = merge_limit_windows(&known, &stream, 200);
        assert_eq!(merged[0].used_percent, 87.0);
        assert_eq!(merged[0].severity, LimitSeverity::Warning);
        let used_up = vec![graded(100.0, 900_000, LimitSeverity::Critical)];
        assert_eq!(
            merge_limit_windows(&known, &used_up, 200)[0].severity,
            LimitSeverity::Critical
        );
        // The reset moved: another period, the report's grade.
        let next = vec![graded(3.0, 1_500_000, LimitSeverity::Normal)];
        assert_eq!(
            merge_limit_windows(&known, &next, 200)[0].severity,
            LimitSeverity::Normal
        );
        // The known period is over.
        assert_eq!(
            merge_limit_windows(&known, &stream, 950_000)[0].severity,
            LimitSeverity::Normal
        );
        // Normal stays off the wire; a grade is written and read back.
        let text = serde_json::to_string(&stream[0]).unwrap();
        assert!(!text.contains("severity"));
        let warned: LimitWindow =
            serde_json::from_str(&serde_json::to_string(&known[0]).unwrap()).unwrap();
        assert_eq!(warned.severity, LimitSeverity::Warning);
        assert!(warned.severity.warns() && !LimitSeverity::Normal.warns());
    }

    /// Windows and limits saved before kinds existed still read, as `Other` with no model.
    #[test]
    fn limit_windows_from_before_kinds_still_read() {
        let old: LimitWindow = serde_json::from_value(serde_json::json!({
            "label": "5 hours", "used_percent": 20.0, "resets_at": null
        }))
        .unwrap();
        assert_eq!(old.kind, LimitKind::Other);
        assert_eq!(old.model, None);
        assert!(!old.active);
        assert_eq!(old.severity, LimitSeverity::Normal);
        assert!(old.binds(Some("fable")));
        let limit: UsageLimit = serde_json::from_value(serde_json::json!({
            "message": "limit", "resets_at": null
        }))
        .unwrap();
        assert_eq!((limit.kind, limit.model), (None, None));
        let unknown: LimitWindow = serde_json::from_value(serde_json::json!({
            "label": "x", "used_percent": 1.0, "resets_at": null, "kind": "monthly"
        }))
        .unwrap();
        assert_eq!(unknown.kind, LimitKind::Other);
    }

    /// A turn the person started stores no origin field at all; Ghost's own turns name theirs, and
    /// a queue wait written before accounts rode on it still reads.
    #[test]
    fn prompt_origins_and_the_starting_wait_read_and_write() {
        let person = GhostEvent::TurnStarted {
            turn_id: "t".into(),
            prompt_id: None,
            origin: None,
        };
        assert_eq!(
            serde_json::to_value(&person).unwrap(),
            serde_json::json!({"type": "turn_started", "turn_id": "t", "prompt_id": null})
        );
        let ghost = GhostEvent::TurnStarted {
            turn_id: "t".into(),
            prompt_id: None,
            origin: Some(PromptOrigin::Continuation),
        };
        assert_eq!(
            serde_json::to_value(&ghost).unwrap()["origin"],
            "continuation"
        );
        let newer: GhostEvent = serde_json::from_value(serde_json::json!({
            "type": "turn_started", "turn_id": "t", "prompt_id": null, "origin": "robot"
        }))
        .unwrap();
        assert_eq!(
            newer,
            GhostEvent::TurnStarted {
                turn_id: "t".into(),
                prompt_id: None,
                origin: Some(PromptOrigin::Person),
            }
        );
        assert!(PromptOrigin::Project.is_ghost() && !PromptOrigin::Person.is_ghost());
        let old: QueueWait =
            serde_json::from_value(serde_json::json!({"reason": "starting"})).unwrap();
        assert_eq!(old, QueueWait::Starting { account: None });
        let on = QueueWait::Starting {
            account: Some("Work".into()),
        };
        assert_eq!(
            serde_json::to_value(&on).unwrap(),
            serde_json::json!({"reason": "starting", "account": "Work"})
        );
    }

    /// An answer is stored and sent as it always was; only a plan accepted with edits adds the
    /// plan, and an answer written before plans could be edited still reads.
    #[test]
    fn a_decision_keeps_an_edited_plan_and_older_answers_still_read() {
        let plain = PermissionDecision::Selected {
            option_id: "allow".into(),
            plan: None,
            note: None,
        };
        let stored = serde_json::to_value(&plain).unwrap();
        assert_eq!(
            stored,
            serde_json::json!({"type": "selected", "option_id": "allow"})
        );
        assert_eq!(
            serde_json::from_value::<PermissionDecision>(stored).unwrap(),
            plain
        );
        let edited = PermissionDecision::Selected {
            option_id: "allow".into(),
            plan: Some("1. Build\n2. Test".into()),
            note: None,
        };
        let stored = serde_json::to_value(&edited).unwrap();
        assert_eq!(stored["plan"], "1. Build\n2. Test");
        assert_eq!(
            serde_json::from_value::<PermissionDecision>(stored).unwrap(),
            edited
        );
        // A plan sent back with words keeps the words, and nothing else changes shape.
        let noted = PermissionDecision::Selected {
            option_id: "deny".into(),
            plan: None,
            note: Some("Which engines?".into()),
        };
        let stored = serde_json::to_value(&noted).unwrap();
        assert_eq!(
            stored,
            serde_json::json!({"type": "selected", "option_id": "deny", "note": "Which engines?"})
        );
        assert_eq!(
            serde_json::from_value::<PermissionDecision>(stored).unwrap(),
            noted
        );
        // Capabilities written before plans could be declined with words still read, and one
        // without the capability is written as it always was.
        let before = serde_json::to_value(Capabilities::default()).unwrap();
        assert!(before.get("plan_notes").is_none());
        assert!(
            !serde_json::from_value::<Capabilities>(before)
                .unwrap()
                .plan_notes
        );
    }
    use serde_json::json;

    #[test]
    fn queued_lifecycle_retains_exact_hold_and_accepts_legacy_missing_hold() {
        let event: GhostEvent = serde_json::from_value(json!({
            "type": "prompt_lifecycle", "prompt_id": "held", "state": "queued",
            "preview": "new held message", "held": true
        }))
        .unwrap();
        assert!(matches!(
            event,
            GhostEvent::PromptLifecycle {
                held: Some(true),
                ..
            }
        ));
        assert_eq!(round_trip(&event), event);
        let legacy: GhostEvent = serde_json::from_value(json!({
            "type": "prompt_lifecycle", "prompt_id": "legacy", "state": "queued",
            "preview": "older producer"
        }))
        .unwrap();
        assert!(matches!(
            legacy,
            GhostEvent::PromptLifecycle { held: None, .. }
        ));
    }

    fn round_trip(event: &GhostEvent) -> GhostEvent {
        let text = serde_json::to_string(event).expect("serialize");
        serde_json::from_str(&text).expect("deserialize")
    }

    /// Position of the variant in the declaration. Exhaustive, so a new variant fails to compile
    /// here until the samples below cover it.
    fn variant_index(event: &GhostEvent) -> usize {
        match event {
            GhostEvent::TurnStarted { .. } => 0,
            GhostEvent::TurnEnded { .. } => 1,
            GhostEvent::UserMessageDelta { .. } => 2,
            GhostEvent::MessageDelta { .. } => 3,
            GhostEvent::MessageCompleted { .. } => 4,
            GhostEvent::ThoughtDelta { .. } => 5,
            GhostEvent::ThoughtCompleted { .. } => 6,
            GhostEvent::ToolCall(_) => 7,
            GhostEvent::ToolUpdate(_) => 8,
            GhostEvent::PermissionRequested(_) => 9,
            GhostEvent::PermissionResolved { .. } => 10,
            GhostEvent::UiRequest(_) => 11,
            GhostEvent::UiResolved { .. } => 12,
            GhostEvent::PlanUpdated { .. } => 13,
            GhostEvent::UsageUpdated(_) => 14,
            GhostEvent::LimitsUpdated { .. } => 15,
            GhostEvent::SessionUpdated(_) => 16,
            GhostEvent::PromptLifecycle { .. } => 17,
            GhostEvent::Notice { .. } => 18,
            GhostEvent::Error { .. } => 19,
            GhostEvent::SteeringStatus { .. } => 20,
            GhostEvent::TaskUpdated(_) => 21,
            GhostEvent::TaskStep { .. } => 22,
        }
    }

    const VARIANTS: usize = 23;

    fn truncation() -> Option<Truncation> {
        Some(Truncation {
            total_bytes: 200_000,
            blob: Some("ab".repeat(32)),
        })
    }

    /// Every variant at least once, with every nested type and the optional fields both set and
    /// unset somewhere.
    fn samples() -> Vec<GhostEvent> {
        vec![
            GhostEvent::SteeringStatus {
                message_id: "steer".into(),
                state: composer::SteeringState::Accepted,
                detail: None,
            },
            GhostEvent::TurnStarted {
                turn_id: "t".into(),
                prompt_id: Some("p".into()),
                origin: Some(PromptOrigin::Project),
            },
            GhostEvent::TurnStarted {
                turn_id: "t".into(),
                prompt_id: None,
                origin: None,
            },
            GhostEvent::TurnEnded {
                turn_id: "t".into(),
                stop_reason: StopReason::Interrupted,
                usage: Some(TokenUsage {
                    input_tokens: 5_000_000_000,
                    output_tokens: 3,
                    cache_read_tokens: Some(9_216),
                    cache_write_tokens: Some(512),
                    reasoning_tokens: None,
                    scope: UsageScope::Session,
                }),
                duration_ms: Some(1_234),
                recovered: true,
            },
            GhostEvent::TurnEnded {
                turn_id: "t".into(),
                stop_reason: StopReason::Other,
                usage: None,
                duration_ms: None,
                recovered: false,
            },
            GhostEvent::UserMessageDelta {
                message_id: "t.u".into(),
                text: "Fix the build 🚀".into(),
            },
            GhostEvent::MessageDelta {
                message_id: "m".into(),
                text: "é 🚀".into(),
            },
            GhostEvent::MessageCompleted {
                message_id: "m".into(),
            },
            GhostEvent::ThoughtDelta {
                thought_id: "th".into(),
                text: "hmm".into(),
            },
            GhostEvent::ThoughtCompleted {
                thought_id: "th".into(),
                duration_ms: Some(1200),
            },
            GhostEvent::ToolCall(ToolCall {
                tool_call_id: "tc".into(),
                kind: ToolKind::Execute,
                title: "Ran npm test".into(),
                status: ToolStatus::InProgress,
                locations: vec![ToolLocation {
                    path: "package.json".into(),
                    line: Some(3),
                }],
                raw_input: Some(json!({"command": "npm test", "z": 1, "a": 2})),
                tool_name: Some("Bash".into()),
                content: vec![ToolContent::Terminal {
                    output: "ok".into(),
                    exit_code: None,
                    truncated: None,
                }],
                truncated: truncation(),
            }),
            GhostEvent::ToolUpdate(ToolUpdate {
                tool_call_id: "tc".into(),
                status: Some(ToolStatus::Completed),
                title: None,
                kind: Some(ToolKind::SwitchMode),
                locations: Some(Vec::new()),
                raw_input: None,
                tool_name: None,
                content: Some(vec![
                    ToolContent::Text {
                        text: "ok".into(),
                        truncated: None,
                    },
                    ToolContent::Diff {
                        path: "a.rs".into(),
                        old_text: None,
                        new_text: "fn x(){}".into(),
                        truncated: truncation(),
                    },
                    ToolContent::Terminal {
                        output: "done".into(),
                        exit_code: Some(0),
                        truncated: truncation(),
                    },
                ]),
                truncated: None,
            }),
            GhostEvent::ToolUpdate(ToolUpdate {
                tool_call_id: "tc".into(),
                status: None,
                title: Some("Read".into()),
                kind: None,
                locations: None,
                raw_input: Some(json!(["argv", 1])),
                tool_name: Some("Read".into()),
                content: Some(Vec::new()),
                truncated: None,
            }),
            GhostEvent::PermissionRequested(PermissionRequest {
                request_id: "p".into(),
                tool_call_id: Some("tc".into()),
                title: "Run rm -rf build?".into(),
                kind: Some(ToolKind::Delete),
                raw_input: Some(json!({"path": "build"})),
                content: vec![ToolContent::Text {
                    text: "rm -rf build".into(),
                    truncated: None,
                }],
                locations: vec![ToolLocation {
                    path: "build".into(),
                    line: None,
                }],
                options: vec![
                    PermissionOption {
                        option_id: "allow".into(),
                        kind: PermissionOptionKind::AllowOnce,
                        label: "Allow".into(),
                    },
                    PermissionOption {
                        option_id: "always".into(),
                        kind: PermissionOptionKind::Other,
                        label: "Always".into(),
                    },
                ],
                truncated: None,
            }),
            GhostEvent::PermissionResolved {
                request_id: "p".into(),
                decision: PermissionDecision::Selected {
                    option_id: "allow".into(),
                    plan: None,
                    note: None,
                },
                by: ResolvedBy::Auto,
            },
            GhostEvent::PermissionResolved {
                request_id: "p".into(),
                decision: PermissionDecision::Cancelled,
                by: ResolvedBy::System,
            },
            GhostEvent::UiRequest(UiRequest {
                request_id: "u".into(),
                prompt: UiPrompt::Select {
                    message: "Pick".into(),
                    options: vec!["a".into(), "b".into()],
                },
            }),
            GhostEvent::UiResolved {
                request_id: "u".into(),
                answer: Some(UiAnswer::Select { index: 1 }),
                by: ResolvedBy::User,
            },
            GhostEvent::UiResolved {
                request_id: "u".into(),
                answer: None,
                by: ResolvedBy::Agent,
            },
            GhostEvent::PlanUpdated {
                entries: vec![PlanEntry {
                    content: "Write tests".into(),
                    status: PlanStatus::InProgress,
                    priority: Some(PlanPriority::High),
                }],
            },
            GhostEvent::TaskUpdated(tasks::BackgroundTask {
                task_id: "a3c89c21b19145224".into(),
                kind: tasks::TaskKind::Agent,
                title: "Map account switching code".into(),
                agent_type: Some("Explore".into()),
                tool_call_id: Some("toolu_01".into()),
                parent_task_id: None,
                backgrounded: true,
                status: tasks::TaskStatus::Completed,
                activity: Some("Reading docs/agent-accounts.md".into()),
                tool_uses: Some(12),
                tokens: Some(48_210),
                duration_ms: Some(61_000),
                started_at: Some(1_793_658_476_000),
                ended_at: Some(1_793_658_537_330),
                prompt: Some("Find where accounts switch".into()),
                summary: Some("## Findings\n\nThe switch lives in `accounts.rs`.".into()),
                summary_truncated: truncation(),
            }),
            GhostEvent::TaskUpdated(tasks::BackgroundTask {
                task_id: "b1".into(),
                kind: tasks::TaskKind::Command,
                title: "Run website browser tests".into(),
                agent_type: None,
                tool_call_id: None,
                parent_task_id: Some("a3c89c21b19145224".into()),
                backgrounded: true,
                status: tasks::TaskStatus::Running,
                activity: None,
                tool_uses: None,
                tokens: None,
                duration_ms: None,
                started_at: None,
                ended_at: None,
                prompt: None,
                summary: None,
                summary_truncated: None,
            }),
            GhostEvent::TaskStep {
                task_id: "a3c89c21b19145224".into(),
                step: tasks::TaskStep {
                    step_id: "toolu_02".into(),
                    kind: tasks::TaskStepKind::Tool,
                    title: "Read accounts.rs".into(),
                    tool_kind: Some(ToolKind::Read),
                    status: Some(ToolStatus::Completed),
                    text: None,
                    truncated: None,
                },
            },
            GhostEvent::TaskStep {
                task_id: "a3c89c21b19145224".into(),
                step: tasks::TaskStep {
                    step_id: "u1.0".into(),
                    kind: tasks::TaskStepKind::Text,
                    title: String::new(),
                    tool_kind: None,
                    status: None,
                    text: Some("Now the **driver**.".into()),
                    truncated: truncation(),
                },
            },
            GhostEvent::UsageUpdated(UsageInfo {
                context_used: Some(1000),
                context_size: Some(200_000),
                cost: Some(Cost {
                    amount: 0.42,
                    currency: "USD".into(),
                }),
            }),
            GhostEvent::LimitsUpdated {
                windows: vec![LimitWindow {
                    label: "5h".into(),
                    used_percent: 37.5,
                    resets_at: Some(1_761_300_000_000),
                    kind: LimitKind::Model,
                    model: Some("Fable".into()),
                    active: true,
                    severity: LimitSeverity::Critical,
                }],
            },
            GhostEvent::SessionUpdated(SessionInfo {
                status: SessionStatus::AuthRequired,
                detail: Some("Starting Hermes".into()),
                native_session_id: Some("abc".into()),
                agent_name: Some("Hermes".into()),
                agent_version: Some("0.22.5".into()),
                autonomy: Autonomy::Ask,
                queue_held: true,
                revision: 7,
                ..Default::default()
            }),
            GhostEvent::PromptLifecycle {
                prompt_id: "p".into(),
                state: PromptState::Queued,
                preview: Some("Fix the build".into()),
                held: Some(false),
                origin: Some(PromptOrigin::Continuation),
            },
            GhostEvent::Notice {
                level: NoticeLevel::Error,
                message: "untested version".into(),
            },
            GhostEvent::Error {
                kind: ErrorKind::AgentExited,
                message: "The agent stopped unexpectedly (exit code 1).".into(),
                detail: Some("panic: boom".into()),
                recoverable: true,
            },
        ]
    }

    #[test]
    fn the_samples_cover_every_variant() {
        let mut seen = [false; VARIANTS];
        for event in samples() {
            seen[variant_index(&event)] = true;
        }
        assert!(seen.iter().all(|covered| *covered), "{seen:?}");
    }

    #[test]
    fn every_variant_round_trips() {
        for event in &samples() {
            assert_eq!(&round_trip(event), event);
        }
    }

    #[test]
    fn kind_is_the_serde_tag() {
        for event in samples() {
            let value = serde_json::to_value(&event).expect("serialize");
            assert_eq!(value["type"], event.kind(), "{event:?}");
        }
    }

    #[test]
    fn is_stored_for_every_variant() {
        for event in samples() {
            let (in_turn, outside) = match variant_index(&event) {
                // SessionUpdated, LimitsUpdated, PromptLifecycle: live state, never stored.
                15..=17 => (false, false),
                // UsageUpdated: only inside a turn.
                14 => (true, false),
                _ => (true, true),
            };
            assert_eq!(event.is_stored(true), in_turn, "{event:?} in a turn");
            assert_eq!(event.is_stored(false), outside, "{event:?} outside a turn");
        }
    }

    #[test]
    fn tags_are_snake_case() {
        let value = serde_json::to_value(GhostEvent::MessageDelta {
            message_id: "m1".into(),
            text: "hi".into(),
        })
        .expect("serialize");
        assert_eq!(
            value,
            json!({"type": "message_delta", "message_id": "m1", "text": "hi"})
        );
    }

    #[test]
    fn newtype_variants_flatten_their_struct() {
        let value = serde_json::to_value(GhostEvent::ToolCall(ToolCall {
            tool_call_id: "t1".into(),
            kind: ToolKind::Execute,
            title: "Ran npm test".into(),
            status: ToolStatus::InProgress,
            locations: vec![],
            raw_input: Some(json!({"command": "npm test"})),
            tool_name: None,
            content: vec![],
            truncated: None,
        }))
        .expect("serialize");
        assert_eq!(value["type"], "tool_call");
        assert_eq!(value["kind"], "execute");
        assert_eq!(value["status"], "in_progress");
        assert_eq!(value["raw_input"]["command"], "npm test");
    }

    #[test]
    fn json_objects_keep_their_key_order() {
        let event = GhostEvent::ToolCall(ToolCall {
            tool_call_id: "t".into(),
            kind: ToolKind::Other,
            title: "x".into(),
            status: ToolStatus::Pending,
            locations: vec![],
            raw_input: Some(serde_json::from_str(r#"{"zeta": 1, "alpha": 2}"#).expect("json")),
            tool_name: None,
            content: vec![],
            truncated: None,
        });
        let text = serde_json::to_string(&event).expect("serialize");
        assert!(
            text.contains(r#""raw_input":{"zeta":1,"alpha":2}"#),
            "{text}"
        );
    }

    #[test]
    fn tool_update_content_tells_keep_from_clear() {
        let keep: ToolUpdate = serde_json::from_value(json!({
            "tool_call_id": "t", "status": null, "title": null, "kind": null, "locations": null,
            "raw_input": null, "tool_name": null, "content": null, "truncated": null
        }))
        .expect("keep");
        assert_eq!(keep.content, None);
        let clear: ToolUpdate = serde_json::from_value(json!({
            "tool_call_id": "t", "status": null, "title": null, "kind": null, "locations": null,
            "raw_input": null, "tool_name": null, "content": [], "truncated": null
        }))
        .expect("clear");
        assert_eq!(clear.content, Some(Vec::new()));
    }

    #[test]
    fn unknown_event_type_is_an_error_not_a_panic() {
        let parsed: Result<GhostEvent, _> = serde_json::from_str(r#"{"type":"teleport","x":1}"#);
        assert!(parsed.is_err());
    }

    /// A row a newer build wrote: unknown names in lenient enums still parse.
    #[test]
    fn stored_rows_with_unknown_names_read_their_fallbacks() {
        let ended: GhostEvent = serde_json::from_value(json!({
            "type": "turn_ended", "turn_id": "t", "stop_reason": "paused_for_lunch",
            "usage": {"input_tokens": 1, "output_tokens": 2, "cache_read_tokens": null,
                      "cache_write_tokens": null, "reasoning_tokens": null, "scope": "lifetime"},
            "duration_ms": null, "recovered": false
        }))
        .expect("a newer build's turn_ended");
        let GhostEvent::TurnEnded {
            stop_reason, usage, ..
        } = ended
        else {
            panic!("expected turn_ended, got {ended:?}");
        };
        assert_eq!(stop_reason, StopReason::Other);
        assert_eq!(usage.map(|usage| usage.scope), Some(UsageScope::Session));

        let notice: GhostEvent =
            serde_json::from_value(json!({"type": "notice", "level": "fatal", "message": "m"}))
                .expect("notice");
        assert_eq!(
            notice,
            GhostEvent::Notice {
                level: NoticeLevel::Info,
                message: "m".into()
            }
        );
    }

    /// Checks one lenient enum: every variant's wire name is what serde writes and reads back, an
    /// unknown name reads as the fallback, and a value that is not a string is still an error.
    fn check_lenient<T>(all: &[T], fallback: T, as_str: fn(T) -> &'static str)
    where
        T: Copy + PartialEq + std::fmt::Debug + Serialize + serde::de::DeserializeOwned,
    {
        assert!(all.contains(&fallback));
        for &variant in all {
            let written = serde_json::to_value(variant).expect("serialize");
            assert_eq!(written, json!(as_str(variant)), "{variant:?}");
            let read: T = serde_json::from_value(written).expect("deserialize");
            assert_eq!(read, variant);
        }
        let unknown: T = serde_json::from_value(json!("from_a_newer_build")).expect("unknown");
        assert_eq!(unknown, fallback);
        let empty: T = serde_json::from_value(json!("")).expect("empty");
        assert_eq!(empty, fallback);
        for not_a_string in [json!(3), json!(null), json!(true), json!({}), json!(["x"])] {
            assert!(
                serde_json::from_value::<T>(not_a_string.clone()).is_err(),
                "{not_a_string} must not parse as {fallback:?}"
            );
        }
        // Through a borrowed &str too (from_str borrows where it can).
        let text = format!("\"{}\"", as_str(all[0]));
        assert_eq!(serde_json::from_str::<T>(&text).expect("from_str"), all[0]);
    }

    #[test]
    fn every_lenient_enum_reads_unknown_names_as_its_fallback() {
        check_lenient(StopReason::ALL, StopReason::Other, StopReason::as_str);
        check_lenient(
            PromptOrigin::ALL,
            PromptOrigin::Person,
            PromptOrigin::as_str,
        );
        check_lenient(LimitKind::ALL, LimitKind::Other, LimitKind::as_str);
        check_lenient(
            LimitSeverity::ALL,
            LimitSeverity::Normal,
            LimitSeverity::as_str,
        );
        check_lenient(
            factory::FactoryKind::ALL,
            factory::FactoryKind::Implementation,
            factory::FactoryKind::as_str,
        );
        check_lenient(
            factory::FactoryMode::ALL,
            factory::FactoryMode::Balanced,
            factory::FactoryMode::as_str,
        );
        check_lenient(
            factory::RouteSource::ALL,
            factory::RouteSource::Fallback,
            factory::RouteSource::as_str,
        );
        check_lenient(ToolKind::ALL, ToolKind::Other, ToolKind::as_str);
        check_lenient(ToolStatus::ALL, ToolStatus::Pending, ToolStatus::as_str);
        check_lenient(
            PermissionOptionKind::ALL,
            PermissionOptionKind::Other,
            PermissionOptionKind::as_str,
        );
        check_lenient(ResolvedBy::ALL, ResolvedBy::Other, ResolvedBy::as_str);
        check_lenient(PlanStatus::ALL, PlanStatus::Pending, PlanStatus::as_str);
        check_lenient(
            PlanPriority::ALL,
            PlanPriority::Medium,
            PlanPriority::as_str,
        );
        check_lenient(NoticeLevel::ALL, NoticeLevel::Info, NoticeLevel::as_str);
        check_lenient(ErrorKind::ALL, ErrorKind::Other, ErrorKind::as_str);
        check_lenient(UsageScope::ALL, UsageScope::Session, UsageScope::as_str);
        check_lenient(
            session::ConfigCategory::ALL,
            session::ConfigCategory::Other,
            session::ConfigCategory::as_str,
        );
        check_lenient(
            tasks::TaskKind::ALL,
            tasks::TaskKind::Other,
            tasks::TaskKind::as_str,
        );
        check_lenient(
            tasks::TaskStatus::ALL,
            tasks::TaskStatus::Stopped,
            tasks::TaskStatus::as_str,
        );
        check_lenient(
            tasks::TaskStepKind::ALL,
            tasks::TaskStepKind::Text,
            tasks::TaskStepKind::as_str,
        );
        check_lenient(
            remote::RemoteDeviceKind::ALL,
            remote::RemoteDeviceKind::Browser,
            remote::RemoteDeviceKind::as_str,
        );
    }

    #[test]
    fn fallbacks_are_the_documented_ones() {
        assert_eq!(StopReason::FALLBACK, StopReason::Other);
        assert_eq!(ToolKind::FALLBACK, ToolKind::Other);
        assert_eq!(ToolStatus::FALLBACK, ToolStatus::Pending);
        assert_eq!(PermissionOptionKind::FALLBACK, PermissionOptionKind::Other);
        assert_eq!(ResolvedBy::FALLBACK, ResolvedBy::Other);
        assert_eq!(PlanStatus::FALLBACK, PlanStatus::Pending);
        assert_eq!(PlanPriority::FALLBACK, PlanPriority::Medium);
        assert_eq!(NoticeLevel::FALLBACK, NoticeLevel::Info);
        assert_eq!(ErrorKind::FALLBACK, ErrorKind::Other);
        assert_eq!(UsageScope::FALLBACK, UsageScope::Session);
        assert_eq!(
            session::ConfigCategory::FALLBACK,
            session::ConfigCategory::Other
        );
        // A device of a kind this build does not know is offered what a browser is.
        assert_eq!(
            remote::RemoteDeviceKind::FALLBACK,
            remote::RemoteDeviceKind::Browser
        );
    }

    #[test]
    fn data_carrying_enums_round_trip() {
        for answer in [
            UiAnswer::Confirm { yes: false },
            UiAnswer::Select { index: 2 },
            UiAnswer::Input { text: "x".into() },
            UiAnswer::Questions {
                answers: vec![UiQuestionAnswer {
                    question_id: "q0".into(),
                    selected: vec![0, 2],
                    text: Some("Keep the existing behavior too".into()),
                }],
            },
        ] {
            let value = serde_json::to_value(&answer).expect("serialize");
            assert!(value["type"].is_string());
            assert_eq!(
                serde_json::from_value::<UiAnswer>(value).expect("deserialize"),
                answer
            );
        }
        for part in [
            PromptPart::Text { text: "hi".into() },
            PromptPart::Image {
                blob: "ab".repeat(32),
                mime: "image/png".into(),
            },
            PromptPart::Mention {
                path: "src/main.rs".into(),
            },
        ] {
            let value = serde_json::to_value(&part).expect("serialize");
            assert_eq!(
                serde_json::from_value::<PromptPart>(value).expect("deserialize"),
                part
            );
        }
        for auto in [
            AutoAnswer::Never,
            AutoAnswer::All,
            AutoAnswer::Kinds {
                kinds: vec![ToolKind::Execute],
            },
        ] {
            let state = AutonomyState {
                requested: Autonomy::FullAuto,
                native_mode: Some("dont_ask".into()),
                auto_answer: auto,
                note: None,
            };
            let value = serde_json::to_value(&state).expect("serialize");
            assert_eq!(
                serde_json::from_value::<AutonomyState>(value).expect("deserialize"),
                state
            );
        }
        assert_eq!(
            serde_json::to_value(AutoAnswer::Kinds {
                kinds: vec![ToolKind::Read]
            })
            .expect("serialize"),
            json!({"type": "kinds", "kinds": ["read"]})
        );
        assert_eq!(
            serde_json::to_value(DriverKind::Acp).expect("serialize"),
            json!("acp")
        );
        assert_eq!(
            serde_json::to_value(DriverKind::Claude).expect("serialize"),
            json!("claude")
        );
        assert_eq!(
            serde_json::from_value::<DriverKind>(json!("claude")).expect("deserialize"),
            DriverKind::Claude
        );
    }

    #[test]
    fn grouped_questions_keep_identity_and_selection_rules_on_the_wire() {
        let prompt = UiPrompt::Questions {
            message: "Choose how to proceed".into(),
            questions: vec![
                UiQuestion {
                    id: "q0".into(),
                    header: "Format".into(),
                    question: "Which format should I use?".into(),
                    options: vec![UiQuestionOption {
                        label: "Summary".into(),
                        description: "A brief overview".into(),
                    }],
                    multi_select: false,
                    allow_free_text: true,
                },
                UiQuestion {
                    id: "q1".into(),
                    header: "Sections".into(),
                    question: "Which sections should I include?".into(),
                    options: vec![UiQuestionOption {
                        label: "Tests".into(),
                        description: "Show the verification results".into(),
                    }],
                    multi_select: true,
                    allow_free_text: false,
                },
            ],
        };
        let value = serde_json::to_value(&prompt).expect("serialize");
        assert_eq!(value["type"], "questions");
        assert_eq!(value["questions"][0]["id"], "q0");
        assert_eq!(value["questions"][1]["id"], "q1");
        assert_eq!(
            value["questions"][0]["question"],
            "Which format should I use?"
        );
        assert_eq!(value["questions"][0]["multi_select"], false);
        assert_eq!(value["questions"][1]["multi_select"], true);
        assert_eq!(value["questions"][1]["allow_free_text"], false);
        assert_eq!(
            serde_json::from_value::<UiPrompt>(value).expect("deserialize"),
            prompt
        );
    }

    #[test]
    fn autonomy_defaults_to_full_auto() {
        assert_eq!(Autonomy::default(), Autonomy::FullAuto);
        assert_eq!(
            serde_json::to_value(Autonomy::AutoEdit).expect("serialize"),
            json!("auto_edit")
        );
        assert_eq!(SessionInfo::default().status, SessionStatus::Stopped);
        assert_eq!(SessionInfo::default().autonomy, Autonomy::FullAuto);
    }

    #[test]
    fn batch_encoded_len_matches_serialization() {
        let batch = EventBatch {
            chat_id: "c".into(),
            seq_start: 7,
            events: vec![GhostEvent::MessageDelta {
                message_id: "m".into(),
                text: "x".repeat(100),
            }],
        };
        assert_eq!(
            batch.encoded_len(),
            serde_json::to_vec(&batch).expect("serialize").len()
        );
        assert!(batch.encoded_len() < MAX_FRAME_BYTES);
        assert_eq!(
            serde_json::to_value(&batch).expect("serialize")["chat_id"],
            "c"
        );
    }

    #[test]
    fn the_event_budget_leaves_room_for_a_frame() {
        assert_eq!(EVENT_BUDGET, 7 * 1024);
        const { assert!(EVENT_BUDGET < MAX_FRAME_BYTES) };
    }
}

pub mod worktree_setup;
