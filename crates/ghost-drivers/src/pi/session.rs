//! One owner correlates Pi RPC, run state, explicit extension dialogs and the owned process.
use super::{
    metadata::{self, Metadata},
    translate, ui, wire,
};
use crate::driver::{
    DriverCommand, DriverContext, DriverError, DriverEvent, DriverExit, DriverStatus,
    LoggedCommand, ReadyInfo, ResumeOutcome, SessionSetup, SteerResult, StopPlan,
};
use futures::future::BoxFuture;
use ghost_process::{
    LineSink, LogNote, MAX_LINE_BYTES, PIPE_EOF_GRACE, ProtocolLog, STDERR_TAIL_BYTES,
    ShutdownPlan, SpawnSpec, StdoutItem,
};
use ghost_protocol::session::{AuthCommand, AuthPrompt, ConfigValue};
use ghost_protocol::{
    AutoAnswer, Autonomy, AutonomyState, Capabilities, ErrorKind, GhostEvent, NoticeLevel,
    PromptPart, StopReason, UiRequest, UsageInfo,
};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, VecDeque},
    sync::Arc,
    time::Duration,
};
use tokio::{sync::oneshot, time::Instant};

type Reply = oneshot::Sender<Result<(), DriverError>>;
type AutonomyReply = oneshot::Sender<Result<AutonomyState, DriverError>>;
/// How long a `/compact` may take: Pi summarizes the conversation with the model first.
const COMPACT_DEADLINE: Duration = Duration::from_secs(30 * 60);
/// The longest status line kept from Pi's extensions (with its ellipsis, the 80 characters the
/// chat's status row shows), and how many entries are tracked.
const STATUS_CHARS: usize = 79;
const STATUS_ENTRIES: usize = 32;
/// Said when Pi settled or stopped with a steering message it had queued but not yet read: the
/// queue is cleared so the message cannot open the next prompt.
const STEER_DROPPED: &str = "Pi finished before it read your steering message, so it was not delivered. Send it again as a new message.";
fn error(message: impl Into<String>) -> DriverError {
    DriverError {
        kind: ErrorKind::ProtocolError,
        message: message.into(),
        detail: None,
    }
}
fn setting_error() -> DriverError {
    error("Pi did not apply this setting before its deadline.")
}
fn log_command(log: &ProtocolLog, command: &DriverCommand) {
    if let Ok(value) = serde_json::to_value(LoggedCommand::from(command)) {
        log.command(value);
    }
}
fn is_config(command: &DriverCommand) -> bool {
    matches!(
        command,
        DriverCommand::SetOption { .. } | DriverCommand::SetAutonomy { .. }
    )
}
/// What Ghost's access levels mean for Pi. With Ghost's control extension loaded, Pi asks Ghost
/// before every call that can change something unless the level is Full access, and the session's
/// permission policy answers what the level allows (file edits under Auto edit). Without it,
/// Pi only runs on Full access.
fn autonomy(level: Autonomy, controlled: bool) -> AutonomyState {
    if !controlled {
        return AutonomyState {
            requested: Autonomy::FullAuto,
            native_mode: None,
            auto_answer: AutoAnswer::Never,
            note: Some(
                "Pi controls tool access. Extension dialogs always require your answer.".into(),
            ),
        };
    }
    AutonomyState {
        requested: level,
        native_mode: None,
        auto_answer: match level {
            Autonomy::FullAuto => AutoAnswer::All,
            Autonomy::AutoEdit => AutoAnswer::Kinds {
                kinds: crate::acp::dialect::EDIT_KINDS.to_vec(),
            },
            Autonomy::Ask => AutoAnswer::Never,
        },
        note: None,
    }
}
/// The access level as Ghost's control extension names it.
fn access_word(level: Autonomy) -> &'static str {
    match level {
        Autonomy::FullAuto => "full_auto",
        Autonomy::AutoEdit => "auto_edit",
        Autonomy::Ask => "ask",
    }
}
fn access_level(word: &str) -> Option<Autonomy> {
    [Autonomy::FullAuto, Autonomy::AutoEdit, Autonomy::Ask]
        .into_iter()
        .find(|level| access_word(*level) == word)
}
/// A secret for this process only: Ghost's control extension obeys commands that carry it and
/// Ghost answers only questions whose title carries it.
fn control_token() -> String {
    format!(
        "{}{}",
        uuid::Uuid::now_v7().simple(),
        uuid::Uuid::now_v7().simple()
    )
}
/// A provider id as Pi names it, safe to put in a sign-in command.
fn provider_id(provider: &str) -> bool {
    provider != "unknown"
        && (1..=64).contains(&provider.len())
        && provider.as_bytes()[0].is_ascii_alphanumeric()
        && provider
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
}
/// Pi's words when the model it would use has no credentials (`No API key found for ...`), or
/// when it has no model because nothing is signed in (`No model selected.`, followed by Pi's
/// sign-in help).
fn missing_key(text: &str) -> bool {
    let text = text.trim_start();
    text.starts_with("No API key found")
        || text.starts_with("No model selected")
        || expired_sign_in(text).is_some()
}
/// The provider whose sign-in Pi could not renew because the provider refused it
/// (`OAuth refresh failed for openai: ... (400): {"error": "invalid_grant"}`): the person has to
/// sign in again. A refresh that failed on the way (offline, a timeout) has no refusal in it and
/// stays an ordinary error, since trying again may work.
fn expired_sign_in(text: &str) -> Option<&str> {
    let rest = text
        .trim_start()
        .strip_prefix("OAuth refresh failed for ")?;
    let provider = rest.split(|c: char| c == ':' || c.is_whitespace()).next()?;
    let refused = [
        "invalid_grant",
        "(400)",
        "(401)",
        "(403)",
        "HTTP 400",
        "HTTP 401",
        "HTTP 403",
    ]
    .iter()
    .any(|sign| rest.contains(sign));
    (refused && provider_id(provider)).then_some(provider)
}
/// The sign-in card for Pi: `pi auth login <provider>` (Pi 1.5.1 and newer) when the provider is
/// known, and Pi itself, where `/login` signs in to any provider on every version.
fn auth_prompt(launch: &ghost_process::LaunchSpec, provider: Option<&str>) -> AuthPrompt {
    let base: Vec<String> = std::iter::once(launch.program.as_os_str())
        .chain(launch.args.iter().map(|arg| arg.as_os_str()))
        .map(|arg| arg.to_string_lossy().into_owned())
        .collect();
    let env: Vec<(String, String)> = launch
        .set_env
        .iter()
        .map(|(key, value)| {
            (
                key.to_string_lossy().into_owned(),
                value.to_string_lossy().into_owned(),
            )
        })
        .collect();
    let mut commands = Vec::new();
    if let Some(provider) = provider {
        commands.push(AuthCommand {
            label: format!("Sign in to {provider} (Pi 1.5.1 or newer)"),
            argv: base
                .iter()
                .cloned()
                .chain(["auth".into(), "login".into(), provider.into()])
                .collect(),
            env: env.clone(),
        });
    }
    commands.push(AuthCommand {
        label: "Open Pi, then type /login".into(),
        argv: base,
        env,
    });
    AuthPrompt {
        message: match provider {
            Some(provider) => format!(
                "Pi has no API key or sign-in for {provider}. Sign in, then try again."
            ),
            None => "Pi has no model it can use: no provider is signed in. Sign in to one, then try again.".into(),
        },
        commands,
    }
}
fn auth_error() -> DriverError {
    DriverError {
        kind: ErrorKind::AuthRequired,
        message: "Pi needs you to sign in to a model provider.".into(),
        detail: None,
    }
}
fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
        && id.as_bytes()[0].is_ascii_alphanumeric()
        && id.as_bytes()[id.len() - 1].is_ascii_alphanumeric()
}
fn native_id(setup: &SessionSetup) -> Result<String, DriverError> {
    // Ask and Auto edit need Ghost's control extension; whether Pi loaded it is known only once
    // Pi lists its commands, and a start without it fails then, before any prompt.
    if setup.native_start.resume_at.is_some()
        || setup.native_start.file_checkpointing
        || !setup.add_dirs.is_empty()
    {
        return Err(error("Pi does not support these startup options."));
    }
    if setup.native_start.fork && setup.resume.is_none() {
        return Err(error("Pi fork requires a source session."));
    }
    if setup
        .resume
        .as_ref()
        .is_some_and(|s| s.trim().is_empty() || s.contains('\0') || s.starts_with('-'))
    {
        return Err(error("Pi resume needs a session id or transcript path."));
    }
    if setup.resume.is_some()
        && !setup.native_start.fork
        && setup.native_start.new_session_id.is_some()
    {
        return Err(error(
            "An ordinary Pi resume cannot also choose a new session id.",
        ));
    }
    let id = setup
        .native_start
        .new_session_id
        .clone()
        .unwrap_or_else(|| uuid::Uuid::now_v7().to_string());
    if !valid_id(&id) {
        return Err(error("Pi's new session id is invalid."));
    }
    if setup.native_start.fork && setup.resume.as_deref() == Some(&id) {
        return Err(error("Pi fork must use a different session id."));
    }
    Ok(id)
}
fn launch(setup: &SessionSetup, id: &str) -> ghost_process::LaunchSpec {
    let mut launch = setup.launch.clone();
    launch.args.extend(["--mode".into(), "rpc".into()]);
    if let Some(source) = &setup.resume {
        launch.args.extend([
            if setup.native_start.fork {
                "--fork"
            } else {
                "--session"
            }
            .into(),
            source.into(),
        ]);
    }
    if setup.resume.is_none() || setup.native_start.fork {
        launch.args.extend(["--session-id".into(), id.into()]);
    }
    launch
}

#[derive(Debug)]
enum Purpose {
    State,
    Models,
    Levels,
    Commands,
    Stats,
    Prompt,
    Clear,
    Abort,
    Setting(Option<Reply>),
    /// A steer for this aura turn. Pi queues it and reads it before its next model call.
    Steer {
        turn: String,
        reply: Option<oneshot::Sender<SteerResult>>,
    },
    /// Clears steering Pi queued after the turn it was meant for settled. `notify` says the
    /// message was already reported delivered, so dropping it needs a notice.
    Strand {
        notify: bool,
    },
    /// A `ghost-control` command to Ghost's control extension. It counts once the extension's
    /// report with the same `seq` says the change took.
    Control {
        seq: String,
        want: Want,
        reply: ControlReply,
    },
    /// Ghost's `/compact`, run as Pi's `compact` command for the turn that asked for it. Its
    /// answer ends that turn only: a Stop may have ended it and let the next one start first.
    Compact {
        turn: String,
    },
    /// Takes back a follow-up Pi queued as its run ended, to send it again as a prompt.
    Requeue,
}
#[derive(Debug, Clone, PartialEq, Eq)]
enum Want {
    Access(Autonomy),
    Workflow(String),
    Report,
}
#[derive(Debug)]
enum ControlReply {
    None,
    Setting(Reply),
    Autonomy(AutonomyReply),
}
struct Pending {
    command: String,
    purpose: Purpose,
    deadline: Instant,
    startup: bool,
    activity_revision: u64,
}
#[derive(Debug)]
enum DialogKind {
    /// Another extension's question: Ghost's question card.
    Ui,
    /// Ghost's control extension asks before a tool call: Ghost's approval card.
    Approval,
    /// The plan Pi submitted in Plan mode, and the person's edits to it.
    Plan {
        plan: String,
        edited: Option<String>,
    },
}
struct Dialog {
    frame: Value,
    turn: Option<String>,
    deadline: Option<Instant>,
    kind: DialogKind,
}
/// What Ghost's control extension last reported.
#[derive(Debug)]
struct Control {
    /// Pi registered the extension's command.
    loaded: bool,
    /// The extension reported at least once.
    reported: bool,
    /// The last report's sequence number.
    seq: Option<String>,
    access: Autonomy,
    /// `execute` or `plan`.
    workflow: String,
    /// The extension can keep Plan mode in this Pi.
    plan: bool,
    next: u64,
}
struct Setting {
    reply: Option<Reply>,
    deadline: Instant,
}
struct Session {
    setup: SessionSetup,
    sink: LineSink,
    log: ProtocolLog,
    spawn_id: String,
    native_id: String,
    next_id: u64,
    pending: BTreeMap<String, Pending>,
    dialogs: BTreeMap<String, Dialog>,
    metadata: Metadata,
    translator: translate::Translator,
    outbox: VecDeque<DriverEvent>,
    held: VecDeque<(Instant, DriverCommand)>,
    before_ready: VecDeque<DriverEvent>,
    desired: VecDeque<(String, ghost_protocol::session::ConfigValue)>,
    setting: Option<Setting>,
    ready: bool,
    state_seen: bool,
    idle: bool,
    run_active: bool,
    compacting: bool,
    activity_revision: u64,
    turn: Option<String>,
    interrupted: bool,
    init_deadline: Instant,
    last_activity: Instant,
    failure: Option<DriverError>,
    stopping: bool,
    stats_dirty: bool,
    usage: UsageInfo,
    last_error: Option<String>,
    run_failed: bool,
    /// Steering messages Pi last reported in its queue (`queue_update`).
    queued_steering: usize,
    /// Follow-up messages Pi last reported in its queue.
    queued_follow_ups: usize,
    /// The prompt of the open turn, when it went to Pi as a follow-up of work Pi was doing, to
    /// send again if Pi's run ended without reading it.
    follow_up: Option<Value>,
    /// The secret Ghost's control extension and Ghost share for this process.
    token: String,
    control: Control,
    /// The Plan/Execute workflow the start asked for.
    initial_workflow: String,
    /// Pi answered the model list at least once.
    models_seen: bool,
    /// The open turn failed because the model has no credentials.
    auth_failed: bool,
    /// The provider Pi named when its sign-in expired, for the sign-in card.
    auth_provider: Option<String>,
    /// Pi has a command of its own named `compact`, so Ghost does not run `/compact` itself.
    native_compact: bool,
    /// Status and widget text of Pi's extensions, by key, and the line made of them.
    agent_lines: BTreeMap<String, String>,
    agent_line: Option<String>,
}
impl Session {
    fn send(&mut self, frame: Value) {
        if self.sink.send(frame.to_string()).is_err() {
            self.failure
                .get_or_insert_with(|| error("Pi closed its input."));
        }
    }
    fn request(
        &mut self,
        mut frame: Value,
        purpose: Purpose,
        startup: bool,
        deadline: Option<Instant>,
    ) {
        self.next_id += 1;
        let id = format!("aura_{}", self.next_id);
        frame["id"] = json!(id);
        let command = frame["type"].as_str().unwrap_or_default().to_owned();
        self.pending.insert(
            id,
            Pending {
                command,
                purpose,
                startup,
                activity_revision: self.activity_revision,
                deadline: deadline.unwrap_or_else(|| Instant::now() + self.setup.timings.request),
            },
        );
        self.send(frame);
    }
    fn query(&mut self, name: &str, purpose: Purpose, startup: bool) {
        self.request(json!({"type":name}), purpose, startup, None);
    }
    fn notice(&mut self, message: impl Into<String>) {
        self.outbox.push_back(DriverEvent::Event {
            turn: None,
            event: GhostEvent::Notice {
                level: NoticeLevel::Warning,
                message: message.into(),
            },
        });
    }
    fn idle(&mut self, idle: bool) {
        if self.idle != idle {
            self.idle = idle;
            self.outbox.push_back(DriverEvent::RunState { idle });
        }
    }
    fn emit(&mut self, event: GhostEvent) {
        let event = DriverEvent::Event {
            turn: self.turn.clone(),
            event,
        };
        if self.ready {
            self.outbox.push_back(event);
        } else {
            // An extension may start work during loading. Never violate the actor's startup phase.
            if self.before_ready.len() >= 256
                || self
                    .before_ready
                    .iter()
                    .map(DriverEvent::approx_bytes)
                    .sum::<usize>()
                    >= 8 * 1024 * 1024
            {
                self.failure = Some(error(
                    "Pi produced too much output before session initialization completed.",
                ));
            } else {
                self.before_ready.push_back(event);
            }
        }
    }
    fn stats(&mut self) {
        if self
            .pending
            .values()
            .any(|p| matches!(p.purpose, Purpose::Stats))
        {
            self.stats_dirty = true;
        } else {
            self.query("get_session_stats", Purpose::Stats, false);
        }
    }
    fn refresh(&mut self) {
        for (command, purpose) in [
            ("get_state", Purpose::State),
            ("get_available_thinking_levels", Purpose::Levels),
            ("get_commands", Purpose::Commands),
        ] {
            if !self.pending.values().any(|p| p.command == command) {
                self.query(command, purpose, false);
            }
        }
        self.stats();
    }
    fn configuring(&self) -> bool {
        self.setting.is_some()
            || self.pending.values().any(|p| {
                matches!(
                    p.purpose,
                    Purpose::Setting(_)
                        | Purpose::Clear
                        | Purpose::Abort
                        | Purpose::Strand { .. }
                        | Purpose::Control { .. }
                        | Purpose::Requeue
                ) || (self.ready && matches!(p.purpose, Purpose::State | Purpose::Levels))
            })
    }
    /// Pi's options, with the Plan workflow when Ghost's control extension can keep it.
    fn options(&self) -> Vec<ghost_protocol::session::ConfigOption> {
        let mut options = self.metadata.options();
        if self.control.loaded && self.control.plan {
            options.push(crate::controls::workflow(&self.control.workflow));
        }
        options
    }
    /// Sends Ghost's control extension a change (or asks for its state) as the extension command
    /// Pi runs at once, even mid-run. Only this process's token makes the extension obey.
    fn control_request(
        &mut self,
        want: Want,
        reply: ControlReply,
        startup: bool,
        deadline: Option<Instant>,
    ) {
        self.control.next += 1;
        let seq = self.control.next.to_string();
        let words = match &want {
            Want::Access(level) => format!("access {}", access_word(*level)),
            Want::Workflow(workflow) => format!("workflow {workflow}"),
            Want::Report => "report".into(),
        };
        let message = format!("/ghost-control {} {seq} {words}", self.token);
        self.request(
            json!({"type":"prompt","message":message}),
            Purpose::Control { seq, want, reply },
            startup,
            deadline,
        );
    }
    /// A report from Ghost's control extension (`setStatus` under `ghost-control`). A report
    /// without this process's token is not the extension's, and changes nothing.
    fn control_report(&mut self, frame: &Value) {
        let Some(report) = frame["statusText"]
            .as_str()
            .and_then(|text| serde_json::from_str::<Value>(text).ok())
        else {
            return;
        };
        let (Some(token), Some(seq), Some(access), Some(workflow), Some(plan)) = (
            report["token"].as_str(),
            report["seq"].as_str(),
            report["access"].as_str().and_then(access_level),
            report["workflow"].as_str(),
            report["plan"].as_bool(),
        ) else {
            return;
        };
        if token != self.token || !matches!(workflow, "plan" | "execute") {
            return;
        }
        let changed = self.control.workflow != workflow || self.control.plan != plan;
        self.control.reported = true;
        self.control.seq = Some(seq.into());
        self.control.access = access;
        self.control.workflow = workflow.into();
        self.control.plan = plan;
        // An approved plan turns Plan mode off from inside the turn.
        if changed && self.ready {
            self.outbox.push_back(DriverEvent::Options(self.options()));
        }
    }
    /// What a control command's reply means, once its report came.
    fn control_done(&mut self, seq: &str, want: Want, reply: ControlReply, handled: bool) {
        let took = handled
            && self.control.seq.as_deref() == Some(seq)
            && match &want {
                Want::Access(level) => self.control.access == *level,
                Want::Workflow(workflow) => self.control.workflow == *workflow,
                Want::Report => true,
            };
        let failed = || error("Ghost's Pi extension did not confirm the change. Nothing changed.");
        match reply {
            ControlReply::None => {
                if !took {
                    self.failure = Some(error(
                        "Ghost's Pi extension did not report its state. Restart the chat; no prompt was sent.",
                    ));
                }
            }
            ControlReply::Setting(reply) => {
                if took {
                    self.outbox.push_back(DriverEvent::Options(self.options()));
                }
                let _ = reply.send(if took { Ok(()) } else { Err(failed()) });
            }
            ControlReply::Autonomy(reply) => {
                let _ = reply.send(if took {
                    Ok(autonomy(self.control.access, true))
                } else {
                    Err(failed())
                });
            }
        }
    }
    /// Pi's extensions' status and widget text, as one line beside the chat's status.
    fn agent_text(&mut self, key: String, text: Option<String>) {
        match text {
            Some(text)
                if self.agent_lines.contains_key(&key)
                    || self.agent_lines.len() < STATUS_ENTRIES =>
            {
                self.agent_lines
                    .insert(key, text.chars().take(1024).collect());
            }
            Some(_) => return,
            None => {
                self.agent_lines.remove(&key);
            }
        }
        let line = ui::status_line(self.agent_lines.values().cloned(), STATUS_CHARS);
        if line != self.agent_line {
            self.agent_line = line.clone();
            self.outbox.push_back(DriverEvent::AgentStatus(line));
        }
    }
    /// The model has no credentials: Ghost's sign-in card, with the provider when Pi named one.
    fn sign_in(&mut self) -> DriverError {
        // The provider Pi named in an expired sign-in comes first: it is the one to sign in to.
        let provider = std::mem::take(&mut self.auth_provider).or_else(|| {
            self.metadata
                .model
                .as_ref()
                .map(|model| model.provider.clone())
                .filter(|provider| provider_id(provider))
        });
        self.outbox.push_back(DriverEvent::AuthRequired(auth_prompt(
            &self.setup.launch,
            provider.as_deref(),
        )));
        auth_error()
    }
    fn startup(&mut self) {
        if self.ready
            || self.stopping
            || self.failure.is_some()
            || !self.state_seen
            || self.configuring()
            || self.pending.values().any(|p| p.startup)
        {
            return;
        }
        if let Some((id, value)) = self.desired.pop_front() {
            if let Some(request) = self.metadata.request(&id, &value) {
                self.request(request, Purpose::Setting(None), true, None);
            } else {
                self.failure = Some(error(format!(
                    "Pi does not offer the requested {id} setting."
                )));
            }
            return;
        }
        // No model with credentials, and none selected: nothing can run until the person signs
        // in. Pi still starts this way, so the sign-in card comes now, not after a first prompt.
        if self.models_seen
            && self.metadata.models.is_empty()
            && self
                .metadata
                .model
                .as_ref()
                .is_none_or(|model| model.provider == "unknown")
        {
            self.failure = Some(self.sign_in());
            return;
        }
        // Ghost's control extension must be in the state the start asked for: anything else
        // would run Pi on access the person did not choose.
        if self.control.loaded
            && (self.control.access != self.setup.autonomy
                || self.control.workflow != self.initial_workflow)
        {
            self.failure = Some(error(
                "Ghost's Pi extension did not take the chosen access or mode. Restart the chat; no prompt was sent.",
            ));
            return;
        }
        let controlled = self.control.loaded;
        self.outbox.push_back(DriverEvent::Options(self.options()));
        self.outbox.push_back(DriverEvent::Autonomy(autonomy(
            self.control.access,
            controlled,
        )));
        self.outbox
            .push_back(DriverEvent::RunState { idle: self.idle });
        self.ready = true;
        self.outbox.push_back(DriverEvent::Ready(ReadyInfo {
            native_session_id: Some(self.native_id.clone()),
            agent_name: Some("Pi".into()),
            agent_version: None,
            spawn_id: self.spawn_id.clone(),
            replay: None,
            resumed: if self.setup.resume.is_some() && !self.setup.native_start.fork {
                ResumeOutcome::Resumed
            } else {
                ResumeOutcome::New
            },
            capabilities: Capabilities {
                images: true,
                steer: true,
                interrupt: true,
                resume: true,
                fork: true,
                set_model: !self.metadata.models.is_empty(),
                set_effort: !self.metadata.levels.is_empty(),
                usage: true,
                slash_commands: true,
                permissions: controlled,
                plans: controlled && self.control.plan,
                plan_edits: controlled && self.control.plan,
                plan_notes: controlled && self.control.plan,
                autonomy_levels: if controlled {
                    vec![Autonomy::FullAuto, Autonomy::AutoEdit, Autonomy::Ask]
                } else {
                    vec![Autonomy::FullAuto]
                },
                ..Default::default()
            },
        }));
        self.outbox.append(&mut self.before_ready);
    }
    fn state(&mut self, data: &Value, requested_at_revision: u64) -> bool {
        let Some(id) = wire::text(data, "sessionId").filter(|s| valid_id(s)) else {
            return false;
        };
        let (Some(streaming), Some(compacting), Some(pending)) = (
            data["isStreaming"].as_bool(),
            data["isCompacting"].as_bool(),
            data["pendingMessageCount"].as_u64(),
        ) else {
            return false;
        };
        let expected =
            if self.state_seen || self.setup.resume.is_none() || self.setup.native_start.fork {
                Some(self.native_id.as_str())
            } else {
                self.setup.resume.as_deref().filter(|s| valid_id(s))
            };
        if expected.is_some_and(|expected| expected != id) {
            self.failure = Some(error("Pi opened a different session than requested."));
            return false;
        }
        self.native_id = id.into();
        self.state_seen = true;
        self.metadata.state(data);
        // The RPC handler may capture state before a concurrently emitted lifecycle event.
        // A delayed initial snapshot must not undo newer busy/idle evidence.
        if !self.ready && requested_at_revision == self.activity_revision {
            self.run_active = streaming || pending > 0;
            self.compacting = compacting;
            self.idle(!self.run_active && !self.compacting);
        }
        self.outbox.push_back(DriverEvent::Title(
            data["sessionName"].as_str().map(str::to_owned),
        ));
        true
    }
    fn finish(&mut self, reason: StopReason, err: Option<DriverError>) {
        for event in self.translator.close_open() {
            self.emit(event);
        }
        if let Some(turn) = self.turn.take() {
            self.withdraw(Some(&turn));
            self.outbox.push_back(DriverEvent::TurnEnded {
                turn_id: turn,
                stop_reason: reason,
                usage: self.translator.usage(),
                error: err,
            });
        }
    }
    fn withdraw(&mut self, turn: Option<&str>) {
        let ids: Vec<_> = self
            .dialogs
            .iter()
            .filter(|(_, d)| turn.is_none() || d.turn.as_deref() == turn)
            .map(|(id, _)| id.clone())
            .collect();
        for id in ids {
            self.cancel_dialog(id);
        }
    }
    /// Answers a dialog `cancelled` (for Ghost's own questions, that blocks the call or ends the
    /// plan review) and withdraws its card.
    fn cancel_dialog(&mut self, id: String) {
        if let Some(dialog) = self.dialogs.remove(&id) {
            self.send(ui::response(&dialog.frame, None));
            self.outbox.push_back(match dialog.kind {
                DialogKind::Ui => DriverEvent::UiWithdrawn { request_id: id },
                DialogKind::Approval | DialogKind::Plan { .. } => {
                    DriverEvent::PermissionWithdrawn { request_id: id }
                }
            });
        }
    }
    /// The person's answer to one of Ghost's own cards.
    fn answer_permission(&mut self, id: &str, outcome: crate::driver::PermissionOutcome) {
        use crate::driver::PermissionOutcome;
        if self
            .dialogs
            .get(id)
            .is_none_or(|dialog| matches!(dialog.kind, DialogKind::Ui))
        {
            return;
        }
        let Some(dialog) = self.dialogs.remove(id) else {
            return;
        };
        let response = match (dialog.kind, outcome) {
            (DialogKind::Approval, PermissionOutcome::Selected(option)) => {
                ui::approval_response(&dialog.frame, Some(option == "allow"))
            }
            (DialogKind::Plan { plan, edited }, PermissionOutcome::Selected(option)) => {
                ui::plan_response(
                    &dialog.frame,
                    Some(if option == "allow" {
                        ui::PlanAnswer::Approve(edited.unwrap_or(plan))
                    } else {
                        ui::PlanAnswer::Decline
                    }),
                )
            }
            (_, PermissionOutcome::Cancelled) | (DialogKind::Ui, _) => {
                ui::response(&dialog.frame, None)
            }
        };
        self.send(response);
    }
    fn interrupt(&mut self) {
        self.withdraw(None);
        let held = std::mem::take(&mut self.held);
        for (arrived, command) in held {
            if let DriverCommand::Prompt { turn, .. } = command {
                self.outbox.push_back(DriverEvent::TurnEnded {
                    turn_id: turn.turn_id,
                    stop_reason: StopReason::Cancelled,
                    usage: None,
                    error: None,
                });
            } else {
                self.held.push_back((arrived, command));
            }
        }
        if self.interrupted {
            return;
        }
        self.interrupted = true;
        // Clearing first prevents a queued follow-up from starting after abort reaches idle.
        self.query("clear_queue", Purpose::Clear, false);
    }
    /// Pi takes a steer for the run in progress and reads it after the current tool calls, before
    /// its next model call; a run that would end continues for it. Only a running, unstopped turn
    /// whose prompt Pi has accepted can be steered.
    fn steer(
        &mut self,
        turn_id: String,
        parts: &[PromptPart],
        reply: oneshot::Sender<SteerResult>,
    ) {
        if reply.is_closed() {
            return;
        }
        let running = self.ready
            && !self.stopping
            && self.failure.is_none()
            && !self.interrupted
            && self.run_active
            && self.turn.as_deref() == Some(turn_id.as_str())
            && !self.pending.values().any(|p| {
                matches!(
                    p.purpose,
                    Purpose::Prompt | Purpose::Clear | Purpose::Abort | Purpose::Steer { .. }
                )
            });
        if !running {
            let _ = reply.send(SteerResult::Rejected {
                message: "The selected turn is no longer running or has not started yet.".into(),
            });
            return;
        }
        let mut request = match crate::attachments::pi(parts, self.setup.attachment_dir.as_deref())
        {
            Ok(request) => request,
            Err(message) => {
                let _ = reply.send(SteerResult::Rejected { message });
                return;
            }
        };
        request["type"] = json!("steer");
        self.request(
            request,
            Purpose::Steer {
                turn: turn_id,
                reply: Some(reply),
            },
            false,
            None,
        );
    }
    /// Clears steering Pi still holds once nothing will read it, unless a clear is already due.
    fn clear_stranded(&mut self, notify: bool) {
        if self.queued_steering == 0
            || self.stopping
            || self.pending.values().any(|p| {
                matches!(
                    p.purpose,
                    Purpose::Clear | Purpose::Strand { .. } | Purpose::Requeue
                )
            })
        {
            return;
        }
        self.query("clear_queue", Purpose::Strand { notify }, false);
    }
    fn ui(&mut self, frame: Value) {
        let method = wire::text(&frame, "method").unwrap_or_default();
        if self.stopping {
            if ui::blocking(method) {
                self.send(ui::response(&frame, None));
            }
            return;
        }
        match method {
            "select" | "confirm" | "input" | "editor" => {
                let id = translate::id(frame["id"].as_str().unwrap_or_default());
                if self.dialogs.contains_key(&id) {
                    self.failure = Some(error("Pi reused a pending dialog id."));
                    return;
                }
                let own = ui::ghost_title(&frame, ui::APPROVAL, "confirm", &self.token)
                    .map(|mine| (mine, true))
                    .or_else(|| {
                        ui::ghost_title(&frame, ui::PLAN_REVIEW, "editor", &self.token)
                            .map(|mine| (mine, false))
                    });
                let card = match own {
                    // Ghost's title without this process's token: something other than Ghost's
                    // extension asks in Ghost's name. Refused, which blocks what it asked about.
                    Some((false, _)) => {
                        self.send(ui::response(&frame, None));
                        self.notice("A Pi extension asked in Ghost's name without this session's token. Its request was refused.");
                        return;
                    }
                    Some((true, true)) => {
                        let translator = &self.translator;
                        match ui::approval(&id, &frame, |tool| translator.knows(tool)) {
                            Some(card) => Some((card, DialogKind::Approval)),
                            None => {
                                self.send(ui::response(&frame, None));
                                self.notice("Ghost could not read Pi's approval question, so the tool call was blocked.");
                                return;
                            }
                        }
                    }
                    Some((true, false)) => {
                        let plan = frame["prefill"].as_str().unwrap_or_default().to_owned();
                        Some((
                            crate::controls::plan_review(&id, &plan),
                            DialogKind::Plan { plan, edited: None },
                        ))
                    }
                    None => None,
                };
                let prompt = match &card {
                    Some(_) => None,
                    None => match ui::prompt(&frame) {
                        Some(prompt) => Some(prompt),
                        None => {
                            self.send(ui::response(&frame, None));
                            self.notice(
                                "Pi requested an unsupported, oversized or malformed dialog; it was cancelled.",
                            );
                            return;
                        }
                    },
                };
                let request_bytes = frame.to_string().len();
                if self.dialogs.len() >= 256
                    || request_bytes > 1024 * 1024
                    || self
                        .dialogs
                        .values()
                        .map(|d| d.frame.to_string().len())
                        .sum::<usize>()
                        .saturating_add(request_bytes)
                        > 8 * 1024 * 1024
                {
                    self.send(ui::response(&frame, None));
                    self.notice(
                        "Pi exceeded the pending dialog limit; the new dialog was cancelled.",
                    );
                    return;
                }
                let deadline = frame["timeout"]
                    .as_u64()
                    .filter(|ms| *ms > 0)
                    .map(|ms| Instant::now() + Duration::from_millis(ms.min(86_400_000)));
                let (event, kind) = match (card, prompt) {
                    (Some((request, kind)), _) => (
                        DriverEvent::Permission {
                            turn: self.turn.clone(),
                            request,
                        },
                        kind,
                    ),
                    (None, Some(prompt)) => (
                        DriverEvent::UiRequest {
                            turn: self.turn.clone(),
                            request: UiRequest {
                                request_id: id.clone(),
                                prompt,
                            },
                        },
                        DialogKind::Ui,
                    ),
                    (None, None) => return,
                };
                self.dialogs.insert(
                    id,
                    Dialog {
                        frame,
                        turn: self.turn.clone(),
                        deadline,
                        kind,
                    },
                );
                self.outbox.push_back(event);
            }
            "notify" => {
                if let Some(message) = frame["message"].as_str() {
                    self.outbox.push_back(DriverEvent::Event {
                        turn: None,
                        event: GhostEvent::Notice {
                            level: match frame["notifyType"].as_str() {
                                Some("error") => NoticeLevel::Error,
                                Some("warning") => NoticeLevel::Warning,
                                _ => NoticeLevel::Info,
                            },
                            message: message.into(),
                        },
                    });
                }
            }
            "setStatus" if frame["statusKey"] == "ghost-control" => self.control_report(&frame),
            // Extensions' status and widget lines show beside the chat's status, as one line.
            "setStatus" => {
                if let Some(key) = frame["statusKey"].as_str() {
                    let text = frame["statusText"].as_str().map(str::to_owned);
                    self.agent_text(format!("status:{key}"), text);
                }
            }
            "setWidget" => {
                if let Some(key) = frame["widgetKey"].as_str() {
                    let lines = frame["widgetLines"].as_array().map(|lines| {
                        lines
                            .iter()
                            .filter_map(Value::as_str)
                            .take(32)
                            .collect::<Vec<_>>()
                            .join(" · ")
                    });
                    self.agent_text(format!("widget:{key}"), lines);
                }
            }
            // The terminal's title and composer replacement have no product surface. They never
            // receive replies and never become hidden user prompts.
            "setTitle" | "set_editor_text" => {}
            _ => {
                self.send(ui::response(&frame, None));
                self.notice("Pi requested an unknown extension interaction; it was cancelled.");
            }
        }
    }
    fn incoming(&mut self, incoming: wire::Incoming) {
        self.last_activity = Instant::now();
        match incoming {
            wire::Incoming::Invalid(_) => {
                self.failure = Some(error("Pi sent an invalid RPC envelope."));
            }
            wire::Incoming::Ui(frame) => self.ui(frame),
            wire::Incoming::Response {
                id,
                command,
                success,
                data,
                error: detail,
            } => {
                let Some(pending) = self.pending.remove(&id) else {
                    return;
                };
                if pending.command != command {
                    self.failure = Some(error(
                        "Pi replied with the wrong command for a pending request.",
                    ));
                    return;
                }
                if !success {
                    let mut err = error(format!("Pi rejected {command}."));
                    err.detail = detail;
                    match pending.purpose {
                        Purpose::Setting(reply) => {
                            if let Some(reply) = reply {
                                let _ = reply.send(Err(err.clone()));
                            } else {
                                self.failure = Some(err);
                            }
                        }
                        Purpose::Prompt => {
                            // No credentials for the model: the sign-in card, not Pi's words.
                            let err = if err.detail.as_deref().is_some_and(missing_key) {
                                self.auth_provider = err
                                    .detail
                                    .as_deref()
                                    .and_then(expired_sign_in)
                                    .map(str::to_owned);
                                self.sign_in()
                            } else {
                                err
                            };
                            self.follow_up = None;
                            self.finish(StopReason::Error, Some(err));
                            self.idle(!self.run_active && !self.compacting);
                        }
                        Purpose::Control { seq, want, reply } => {
                            if pending.startup {
                                self.failure = Some(err);
                            } else {
                                self.control_done(&seq, want, reply, false);
                            }
                        }
                        Purpose::Compact { turn } => {
                            if self.turn.as_deref() == Some(turn.as_str()) {
                                self.run_active = false;
                                self.finish(
                                    StopReason::Error,
                                    Some(DriverError {
                                        kind: ErrorKind::AgentError,
                                        message: "Pi could not compact the conversation.".into(),
                                        detail: err.detail,
                                    }),
                                );
                                self.idle(!self.compacting);
                            }
                        }
                        // Pi may still hold the follow-up: it must not open a later prompt.
                        Purpose::Requeue => self.failure = Some(err),
                        Purpose::State | Purpose::Levels
                            if pending.startup || self.setting.is_some() =>
                        {
                            self.failure = Some(err)
                        }
                        Purpose::Clear | Purpose::Abort => self.failure = Some(err),
                        Purpose::Steer { reply, .. } => {
                            if let Some(reply) = reply {
                                let _ = reply.send(SteerResult::Rejected {
                                    message: err.detail.unwrap_or_else(|| {
                                        "Pi did not take the steering message.".into()
                                    }),
                                });
                            }
                        }
                        // Pi may still hold the message; a prompt waits for the clear, so
                        // failing to clear must stop the session rather than send it.
                        Purpose::Strand { .. } => self.failure = Some(err),
                        _ => self.notice(format!("Pi could not provide {command}.")),
                    }
                } else {
                    match pending.purpose {
                        Purpose::State => {
                            if !self.state(&data, pending.activity_revision) {
                                self.failure.get_or_insert_with(|| {
                                    error("Pi returned malformed or inconsistent session state.")
                                });
                            }
                        }
                        Purpose::Models => {
                            if self.metadata.models(&data) {
                                self.models_seen = true;
                            } else {
                                self.notice("Pi returned an invalid model list.");
                            }
                        }
                        Purpose::Levels => {
                            if !self.metadata.levels(&data) {
                                if self.setting.is_some() {
                                    self.failure = Some(error(
                                        "Pi returned invalid thinking levels after changing a setting.",
                                    ));
                                } else {
                                    self.notice("Pi returned invalid thinking levels.");
                                }
                            }
                        }
                        Purpose::Commands => {
                            if !self.setup.mcp_servers.is_empty()
                                && !data["commands"].as_array().is_some_and(|commands| {
                                    commands
                                        .iter()
                                        .any(|c| c["name"] == "ghost-shared-mcp-ready")
                                })
                            {
                                if self
                                    .setup
                                    .mcp_servers
                                    .iter()
                                    .any(|server| !crate::mcp::managed(server))
                                {
                                    self.failure = Some(error(
                                        "Pi did not load Ghost's shared MCP extension. Update Pi to a compatible version and restart; no prompt was sent.",
                                    ));
                                } else {
                                    self.setup.mcp_servers.clear();
                                    self.notice("Project memory context remains available. Pi did not load the optional memory MCP tools.");
                                }
                            }
                            let named = |name: &str| {
                                data["commands"].as_array().is_some_and(|commands| {
                                    commands.iter().any(|c| c["name"] == name)
                                })
                            };
                            self.native_compact = named("compact");
                            if !self.ready {
                                self.control.loaded = named("ghost-control");
                                if !self.control.loaded
                                    && (self.setup.autonomy != Autonomy::FullAuto
                                        || self.initial_workflow == "plan")
                                {
                                    // Without the extension nothing would ask before a tool call.
                                    self.failure = Some(error(
                                        "Pi did not load Ghost's approval extension, so Ghost cannot ask before Pi changes anything. Choose Full access or update Pi, then start again. No prompt was sent.",
                                    ));
                                } else if self.control.loaded && !self.control.reported {
                                    self.control_request(
                                        Want::Report,
                                        ControlReply::None,
                                        true,
                                        None,
                                    );
                                }
                            }
                            self.outbox
                                .push_back(DriverEvent::Commands(metadata::commands(&data)));
                            self.outbox.push_back(DriverEvent::Loaded(
                                ghost_protocol::session::SessionLoaded {
                                    skills: metadata::skills(&data),
                                    ..Default::default()
                                }
                                .bounded(),
                            ));
                        }
                        Purpose::Stats => {
                            if self.stats_dirty {
                                self.stats_dirty = false;
                                self.stats();
                            } else if data.get("cost").is_some()
                                || data.get("contextUsage").is_some()
                            {
                                self.usage = metadata::usage(&data);
                                self.outbox.push_back(DriverEvent::Event {
                                    turn: None,
                                    event: GhostEvent::UsageUpdated(self.usage.clone()),
                                });
                            }
                        }
                        Purpose::Setting(reply) => {
                            self.setting = Some(Setting {
                                reply,
                                deadline: pending.deadline,
                            });
                            // Pi may clamp thinking levels. Acknowledgement follows authoritative reads.
                            self.request(
                                json!({"type":"get_state"}),
                                Purpose::State,
                                pending.startup,
                                Some(pending.deadline),
                            );
                            self.request(
                                json!({"type":"get_available_thinking_levels"}),
                                Purpose::Levels,
                                pending.startup,
                                Some(pending.deadline),
                            );
                        }
                        Purpose::Control { seq, want, reply } => {
                            let handled = wire::text(&data, "disposition") == Some("handled");
                            self.control_done(&seq, want, reply, handled);
                        }
                        Purpose::Compact { turn }
                            if self.turn.as_deref() != Some(turn.as_str()) =>
                        {
                            // Stopped already; the turn ended with the abort.
                        }
                        Purpose::Compact { .. } => {
                            self.run_active = false;
                            if let (Some(before), Some(after)) = (
                                data["tokensBefore"].as_u64(),
                                data["estimatedTokensAfter"].as_u64(),
                            ) {
                                self.outbox.push_back(DriverEvent::Event {
                                    turn: self.turn.clone(),
                                    event: GhostEvent::Notice {
                                        level: NoticeLevel::Info,
                                        message: format!(
                                            "Pi compacted the conversation from {before} to about {after} tokens."
                                        ),
                                    },
                                });
                            }
                            self.finish(StopReason::EndTurn, None);
                            self.idle(!self.compacting);
                            if !self.stopping {
                                self.refresh();
                            }
                        }
                        Purpose::Requeue => {
                            self.queued_steering = 0;
                            self.queued_follow_ups = 0;
                            if data["steering"].as_array().is_some_and(|s| !s.is_empty()) {
                                self.notice(STEER_DROPPED);
                            }
                            let taken = data["followUp"]
                                .as_array()
                                .is_some_and(|messages| !messages.is_empty());
                            // A Stop or a close since: the follow-up is not sent again, and the
                            // abort that follows ends the turn.
                            let wanted = !self.interrupted && !self.stopping;
                            match self.follow_up.take().filter(|_| taken && wanted) {
                                // Pi's run ended before it read the follow-up: send it again,
                                // now that Pi is idle, for the same turn.
                                Some(mut prompt) => {
                                    if let Some(object) = prompt.as_object_mut() {
                                        object.remove("streamingBehavior");
                                        object.remove("id");
                                    }
                                    self.request(prompt, Purpose::Prompt, false, None);
                                }
                                None if self.interrupted => {}
                                None => {
                                    self.finish(self.translator.reason(), None);
                                    self.idle(!self.run_active && !self.compacting);
                                }
                            }
                        }
                        Purpose::Prompt => match wire::text(&data, "disposition") {
                            Some("started" | "queued") => {}
                            Some("handled") => {
                                // Nothing waits in Pi's queue for this turn any more.
                                self.follow_up = None;
                                self.finish(StopReason::EndTurn, None);
                                self.idle(!self.run_active && !self.compacting);
                                if !self.stopping {
                                    self.refresh();
                                }
                            }
                            _ => {
                                self.failure =
                                    Some(error("Pi returned an unknown prompt disposition."))
                            }
                        },
                        Purpose::Steer { turn, reply } => {
                            let current = self.run_active
                                && !self.interrupted
                                && self.turn.as_deref() == Some(turn.as_str());
                            let result = match wire::text(&data, "disposition") {
                                // An input handler took it, or Pi queued it for this run.
                                Some("handled") => SteerResult::Accepted,
                                Some("queued") if current => SteerResult::Accepted,
                                Some("queued") => {
                                    // The turn settled while Pi took the message: nothing
                                    // will read it now, so it is cleared, never kept for later.
                                    self.clear_stranded(false);
                                    SteerResult::Rejected {
                                        message: "The turn finished before Pi read this message, so it was not delivered.".into(),
                                    }
                                }
                                _ => SteerResult::Unconfirmed {
                                    message: "Pi returned an unknown steering outcome. It was not retried.".into(),
                                },
                            };
                            if let Some(reply) = reply {
                                let _ = reply.send(result);
                            }
                        }
                        Purpose::Strand { notify } => {
                            self.queued_steering = 0;
                            if notify && data["steering"].as_array().is_some_and(|s| !s.is_empty())
                            {
                                self.notice(STEER_DROPPED);
                            }
                        }
                        Purpose::Clear => {
                            self.queued_steering = 0;
                            self.queued_follow_ups = 0;
                            if data["steering"].as_array().is_some_and(|s| !s.is_empty()) {
                                self.notice("Pi had not read your steering message yet, so stopping dropped it.");
                            }
                            // Follow-ups an extension queued; Ghost's own is part of this turn.
                            let ours = usize::from(self.follow_up.take().is_some());
                            let follow_ups = data["followUp"]
                                .as_array()
                                .map_or(0, Vec::len)
                                .saturating_sub(ours);
                            if follow_ups > 0 {
                                self.notice(format!(
                                    "Pi had {follow_ups} queued follow-up message{} that stopping dropped.",
                                    if follow_ups == 1 { "" } else { "s" }
                                ));
                            }
                            self.query("abort", Purpose::Abort, false)
                        }
                        Purpose::Abort => {
                            // The pinned RPC contract waits for the session to become idle. A handled
                            // prompt or extension-only run need not emit another agent_settled.
                            self.run_active = false;
                            self.compacting = false;
                            self.activity_revision = self.activity_revision.wrapping_add(1);
                            self.finish(StopReason::Cancelled, None);
                            self.idle(true);
                            self.interrupted = false;
                        }
                    }
                }
                if !self
                    .pending
                    .values()
                    .any(|p| matches!(p.purpose, Purpose::State | Purpose::Levels))
                    && let Some(setting) = self.setting.take()
                {
                    self.outbox.push_back(DriverEvent::Options(self.options()));
                    if let Some(reply) = setting.reply {
                        let _ = reply.send(self.failure.clone().map_or(Ok(()), Err));
                    }
                }
                self.startup();
                if self.ready
                    && matches!(
                        command.as_str(),
                        "get_state" | "get_available_thinking_levels" | "get_available_models"
                    )
                {
                    self.outbox.push_back(DriverEvent::Options(self.options()));
                }
            }
            wire::Incoming::Event(frame) => self.event(frame),
        }
    }
    fn event(&mut self, frame: Value) {
        if matches!(
            wire::text(&frame, "type"),
            Some(
                "agent_start"
                    | "agent_settled"
                    | "auto_retry_start"
                    | "compaction_start"
                    | "compaction_end"
            )
        ) {
            self.activity_revision = self.activity_revision.wrapping_add(1);
        }
        for event in self.translator.ingest(&frame) {
            self.emit(event);
        }
        if self.translator.is_exhausted() {
            self.failure = Some(error(
                "Pi exceeded the transcript tracking limit. Partial output was preserved; restart to continue.",
            ));
            return;
        }
        match wire::text(&frame, "type") {
            Some("agent_start" | "auto_retry_start") => {
                self.run_active = true;
                self.idle(false);
            }
            Some("compaction_start") => {
                self.compacting = true;
                self.idle(false);
            }
            Some("agent_end") => {} // Retry, compaction and queued work may still follow.
            Some("agent_settled")
                if self.follow_up.is_some()
                    && self.queued_follow_ups > 0
                    && !self.interrupted
                    && !self.stopping =>
            {
                // The turn's follow-up came as Pi's run was ending, so the run settled without
                // it. It is taken back and sent again as a prompt; the turn stays open.
                self.run_active = false;
                self.query("clear_queue", Purpose::Requeue, false);
            }
            Some("agent_settled") => {
                // Pi 1.0.2 emits this boundary without fields. Cancellation comes from our
                // interrupt or the completed assistant's stopReason, not an invented flag.
                self.follow_up = None;
                let reason = if self.interrupted {
                    StopReason::Cancelled
                } else if self.run_failed {
                    StopReason::Error
                } else {
                    self.translator.reason()
                };
                let failure = if reason == StopReason::Error
                    && std::mem::take(&mut self.auth_failed)
                    && self.turn.is_some()
                {
                    self.last_error = None;
                    Some(self.sign_in())
                } else if reason == StopReason::Error {
                    Some(DriverError {
                        kind: ErrorKind::AgentError,
                        message: "Pi could not finish the turn.".into(),
                        detail: self.last_error.take(),
                    })
                } else {
                    None
                };
                self.run_active = false;
                self.finish(reason, failure);
                self.idle(!self.compacting);
                self.interrupted = false;
                // Pi runs again for steering it holds before settling, so any left now came too
                // late for this turn.
                self.clear_stranded(true);
                if !self.stopping {
                    self.refresh();
                }
            }
            Some("message_end") if frame["message"]["role"] == "assistant" => {
                self.last_error = frame["message"]["errorMessage"].as_str().map(str::to_owned);
                self.auth_failed = self.last_error.as_deref().is_some_and(missing_key);
                self.auth_provider = self
                    .last_error
                    .as_deref()
                    .and_then(expired_sign_in)
                    .map(str::to_owned);
            }
            Some("thinking_level_changed") => {
                if let Some(level) = wire::text(&frame, "level") {
                    self.metadata.level = Some(level.into());
                    self.outbox.push_back(DriverEvent::Options(self.options()));
                }
            }
            Some("session_info_changed") => self.outbox.push_back(DriverEvent::Title(
                frame["name"].as_str().map(str::to_owned),
            )),
            Some("compaction_end") => {
                // Manual compaction is independent of the agent loop and does not emit
                // agent_settled. Automatic compaction keeps run_active until that boundary.
                self.compacting = false;
                self.idle(!self.run_active);
                self.usage.context_used = None;
                self.outbox.push_back(DriverEvent::Event {
                    turn: None,
                    event: GhostEvent::UsageUpdated(self.usage.clone()),
                });
                if !self.stopping {
                    self.stats();
                }
            }
            Some("auto_retry_end") => {
                self.run_failed = frame["success"] == false;
                if self.run_failed {
                    self.last_error = frame["finalError"].as_str().map(str::to_owned);
                    self.notice("Pi exhausted its automatic retries.");
                }
            }
            Some("extension_error") => self.notice("A Pi extension reported an error."),
            Some("queue_update") => {
                self.queued_steering = frame["steering"].as_array().map_or(0, Vec::len);
                self.queued_follow_ups = frame["followUp"].as_array().map_or(0, Vec::len);
                if !self.run_active {
                    self.clear_stranded(false);
                }
            }
            _ => {}
        }
    }
    fn command(&mut self, command: DriverCommand) {
        log_command(&self.log, &command);
        match command {
            DriverCommand::McpAction { reply, .. } => crate::mcp::unsupported(
                reply,
                "Pi RPC does not expose session MCP status or OAuth controls. Use Pi's /mcp native panel; restart this idle chat to apply shared definitions.",
            ),
            DriverCommand::Interrupt => self.interrupt(),
            DriverCommand::RespondUi { request_id, answer } => {
                if self
                    .dialogs
                    .get(&request_id)
                    .is_some_and(|dialog| matches!(dialog.kind, DialogKind::Ui))
                    && let Some(dialog) = self.dialogs.remove(&request_id)
                {
                    self.send(ui::response(&dialog.frame, answer));
                }
            }
            DriverCommand::RespondPermission {
                request_id,
                outcome,
            } => self.answer_permission(&request_id, outcome),
            DriverCommand::EditPlan { request_id, plan } => {
                if let Some(Dialog {
                    kind: DialogKind::Plan { edited, .. },
                    ..
                }) = self.dialogs.get_mut(&request_id)
                {
                    *edited = Some(plan);
                }
            }
            DriverCommand::DeclinePlan { request_id, note } => {
                if self
                    .dialogs
                    .get(&request_id)
                    .is_some_and(|dialog| matches!(dialog.kind, DialogKind::Plan { .. }))
                    && let Some(dialog) = self.dialogs.remove(&request_id)
                {
                    let answer = match note.filter(|note| !note.trim().is_empty()) {
                        Some(note) => ui::PlanAnswer::Revise(note),
                        None => ui::PlanAnswer::Decline,
                    };
                    self.send(ui::plan_response(&dialog.frame, Some(answer)));
                }
            }
            DriverCommand::Steer {
                turn_id,
                parts,
                reply,
                ..
            } => self.steer(turn_id, &parts, reply),
            DriverCommand::RewindFiles { reply, .. } => {
                let _ = reply.send(Err(error(
                    "Pi does not support file rewind through this driver.",
                )));
            }
            other => self.held.push_back((Instant::now(), other)),
        }
    }
    /// Ghost's `/compact` for this prompt: the focus it gives, when the prompt is one.
    fn compact_focus(&self, parts: &[PromptPart]) -> Option<String> {
        if self.native_compact {
            return None;
        }
        match parts {
            [PromptPart::Text { text }] => metadata::compact_request(text).map(str::to_owned),
            _ => None,
        }
    }
    fn dispatch(&mut self, arrived: Instant, command: DriverCommand) {
        self.dispatch_as(arrived, command, false);
    }
    /// `follow_up`: Pi is busy with work no turn of Ghost's asked for; the prompt waits in Pi's
    /// queue and Pi reads it when that work is done, in the same run.
    fn dispatch_as(&mut self, arrived: Instant, command: DriverCommand, follow_up: bool) {
        match command {
            DriverCommand::Prompt { turn, parts } => {
                if self.turn.is_some() {
                    self.outbox.push_back(DriverEvent::TurnEnded {
                        turn_id: turn.turn_id,
                        stop_reason: StopReason::Error,
                        usage: None,
                        error: Some(error("Pi is already processing a prompt.")),
                    });
                    return;
                }
                if let Some(focus) = self.compact_focus(&parts).filter(|_| !follow_up) {
                    self.translator.begin_turn();
                    self.last_error = None;
                    self.run_failed = false;
                    self.auth_failed = false;
                    self.auth_provider = None;
                    self.turn = Some(turn.turn_id);
                    self.interrupted = false;
                    // Compaction is work of its own: busy until Pi answers.
                    self.run_active = true;
                    self.idle(false);
                    self.outbox
                        .push_back(DriverEvent::Status(DriverStatus::Prompting));
                    let mut request = json!({"type":"compact"});
                    if !focus.is_empty() {
                        request["customInstructions"] = json!(focus);
                    }
                    self.request(
                        request,
                        Purpose::Compact {
                            turn: self.turn.clone().unwrap_or_default(),
                        },
                        false,
                        Some(Instant::now() + COMPACT_DEADLINE),
                    );
                    return;
                }
                let mut request =
                    match crate::attachments::pi(&parts, self.setup.attachment_dir.as_deref()) {
                        Ok(request) => request,
                        Err(message) => {
                            self.outbox.push_back(DriverEvent::TurnEnded {
                                turn_id: turn.turn_id,
                                stop_reason: StopReason::Error,
                                usage: None,
                                error: Some(error(message)),
                            });
                            return;
                        }
                    };
                self.translator.begin_turn();
                self.last_error = None;
                self.run_failed = false;
                self.auth_failed = false;
                self.auth_provider = None;
                self.turn = Some(turn.turn_id);
                self.interrupted = false;
                self.follow_up = None;
                if follow_up {
                    request["streamingBehavior"] = json!("followUp");
                    self.follow_up = Some(request.clone());
                }
                self.idle(false);
                self.outbox
                    .push_back(DriverEvent::Status(DriverStatus::Prompting));
                self.request(request, Purpose::Prompt, false, None);
            }
            DriverCommand::SetOption {
                option_id,
                value,
                reply,
            } => {
                if reply.is_closed() {
                    return;
                }
                if arrived + self.setup.timings.request <= Instant::now() {
                    let _ = reply.send(Err(setting_error()));
                    return;
                }
                if option_id == crate::controls::WORKFLOW {
                    let workflow = match value {
                        ConfigValue::Choice { value }
                            if self.control.loaded
                                && self.control.plan
                                && matches!(value.as_str(), "plan" | "execute") =>
                        {
                            value
                        }
                        _ => {
                            let _ = reply.send(Err(error("Pi does not offer this workflow.")));
                            return;
                        }
                    };
                    if workflow == self.control.workflow {
                        let _ = reply.send(Ok(()));
                    } else {
                        self.control_request(
                            Want::Workflow(workflow),
                            ControlReply::Setting(reply),
                            false,
                            Some(arrived + self.setup.timings.request),
                        );
                    }
                    return;
                }
                if let Some(request) = self.metadata.request(&option_id, &value) {
                    self.request(
                        request,
                        Purpose::Setting(Some(reply)),
                        false,
                        Some(arrived + self.setup.timings.request),
                    );
                } else {
                    let _ = reply.send(Err(error("Pi does not offer this setting value.")));
                }
            }
            DriverCommand::SetAutonomy {
                autonomy: requested,
                reply,
            } => {
                if !self.control.loaded {
                    let _ = reply.send(if requested == Autonomy::FullAuto {
                        Ok(autonomy(requested, false))
                    } else {
                        Err(error(
                            "Pi did not load Ghost's approval extension, so only Full access is available.",
                        ))
                    });
                } else if requested == self.control.access {
                    let _ = reply.send(Ok(autonomy(requested, true)));
                } else if arrived + self.setup.timings.request <= Instant::now() {
                    let _ = reply.send(Err(setting_error()));
                } else {
                    self.control_request(
                        Want::Access(requested),
                        ControlReply::Autonomy(reply),
                        false,
                        Some(arrived + self.setup.timings.request),
                    );
                }
            }
            _ => {}
        }
    }
    fn expire(&mut self) {
        let now = Instant::now();
        if !self.ready
            && !self.stopping
            && (now >= self.init_deadline
                || now >= self.last_activity + self.setup.timings.open_idle)
        {
            self.failure
                .get_or_insert_with(|| error("Pi did not finish starting before its deadline."));
        }
        let ids: Vec<_> = self
            .pending
            .iter()
            .filter(|(_, p)| p.deadline <= now)
            .map(|(id, _)| id.clone())
            .collect();
        for id in ids {
            if let Some(pending) = self.pending.remove(&id) {
                match pending.purpose {
                    Purpose::Setting(reply) => {
                        if let Some(reply) = reply {
                            let _ = reply.send(Err(setting_error()));
                        }
                        self.failure = Some(error(
                            "Pi's setting outcome is unknown. Restart the session to reconcile it.",
                        ));
                    }
                    Purpose::State | Purpose::Levels
                        if pending.startup || self.setting.is_some() =>
                    {
                        self.failure = Some(error("Pi session state timed out."))
                    }
                    Purpose::Prompt
                    | Purpose::Clear
                    | Purpose::Abort
                    | Purpose::Strand { .. }
                    | Purpose::Requeue => {
                        self.failure = Some(error("Pi did not acknowledge a required command."))
                    }
                    // A change whose outcome is unknown could leave Pi on access the person did
                    // not choose: the session stops rather than guess.
                    Purpose::Control { reply, .. } => {
                        match reply {
                            ControlReply::Setting(reply) => {
                                let _ = reply.send(Err(setting_error()));
                            }
                            ControlReply::Autonomy(reply) => {
                                let _ = reply.send(Err(setting_error()));
                            }
                            ControlReply::None => {}
                        }
                        self.failure = Some(error(
                            "Ghost's Pi extension did not answer in time. Restart the chat.",
                        ));
                    }
                    Purpose::Compact { turn } if self.turn.as_deref() != Some(turn.as_str()) => {}
                    Purpose::Compact { .. } => {
                        self.run_active = false;
                        self.finish(
                            StopReason::Error,
                            Some(error("Pi did not finish compacting before its deadline.")),
                        );
                        self.idle(!self.compacting);
                    }
                    Purpose::Steer { reply, .. } => {
                        if let Some(reply) = reply {
                            let _ = reply.send(SteerResult::Unconfirmed {
                                message:
                                    "Pi did not confirm the steering message. It was not retried."
                                        .into(),
                            });
                        }
                    }
                    _ => self.notice(format!(
                        "Pi did not answer {} before its deadline.",
                        pending.command
                    )),
                }
            }
        }
        if self.setting.as_ref().is_some_and(|s| s.deadline <= now)
            && let Some(setting) = self.setting.take()
        {
            if let Some(reply) = setting.reply {
                let _ = reply.send(Err(setting_error()));
            }
            self.failure = Some(error(
                "Pi's applied setting could not be confirmed. Restart the session.",
            ));
        }
        let held = std::mem::take(&mut self.held);
        for (arrived, command) in held {
            if is_config(&command) && arrived + self.setup.timings.request <= now {
                match command {
                    DriverCommand::SetOption { reply, .. } => {
                        let _ = reply.send(Err(setting_error()));
                    }
                    DriverCommand::SetAutonomy { reply, .. } => {
                        let _ = reply.send(Err(setting_error()));
                    }
                    _ => {}
                }
            } else {
                self.held.push_back((arrived, command));
            }
        }
        let ids: Vec<_> = self
            .dialogs
            .iter()
            .filter(|(_, d)| d.deadline.is_some_and(|t| t <= now))
            .map(|(id, _)| id.clone())
            .collect();
        for id in ids {
            self.cancel_dialog(id);
        }
        self.startup();
    }
}

pub(super) async fn run(ctx: DriverContext) -> DriverExit {
    let DriverContext {
        mut commands,
        events,
        spawner,
        setup,
    } = ctx;
    let native_id = match native_id(&setup) {
        Ok(id) => id,
        Err(err) => return DriverExit::StartFailed(err),
    };
    let mut native_launch = launch(&setup, &native_id);
    let _mcp_extension = if !setup.mcp_servers.is_empty() {
        use std::io::Write;
        if !setup.mcp_servers.iter().all(super::shared_mcp_supported) {
            return DriverExit::StartFailed(error(
                "Pi supports stdio and HTTP MCP with letters, numbers, underscores and hyphens in server names.",
            ));
        }
        let mut file = match tempfile::Builder::new()
            .prefix("ghost-shared-mcp-")
            .suffix(".ts")
            .tempfile()
        {
            Ok(file) => file,
            Err(_) => {
                return DriverExit::StartFailed(error(
                    "Ghost could not prepare Pi's session MCP extension.",
                ));
            }
        };
        if file.write_all(super::SHARED_MCP_EXTENSION).is_err() {
            return DriverExit::StartFailed(error(
                "Ghost could not write Pi's session MCP extension.",
            ));
        }
        native_launch
            .args
            .extend(["--extension".into(), file.path().as_os_str().to_owned()]);
        native_launch.set_env.push((
            "GHOST_SHARED_MCP".into(),
            super::shared_mcp_json(&setup.mcp_servers).into(),
        ));
        Some(file)
    } else {
        None
    };
    // Ghost's control extension goes with every Pi session: approvals, Plan mode and changes to
    // both while Pi runs. Its settings travel in the environment, which it clears on reading.
    let token = control_token();
    let initial_workflow = match setup.desired.get(crate::controls::WORKFLOW) {
        Some(ConfigValue::Choice { value }) if value == "plan" => "plan",
        _ => "execute",
    };
    let _control_extension = {
        use std::io::Write;
        let mut file = match tempfile::Builder::new()
            .prefix("ghost-control-")
            .suffix(".ts")
            .tempfile()
        {
            Ok(file) => file,
            Err(_) => {
                return DriverExit::StartFailed(error("Ghost could not prepare its Pi extension."));
            }
        };
        if file.write_all(super::CONTROL_EXTENSION).is_err() {
            return DriverExit::StartFailed(error("Ghost could not write its Pi extension."));
        }
        native_launch
            .args
            .extend(["--extension".into(), file.path().as_os_str().to_owned()]);
        native_launch.set_env.push((
            "GHOST_PI_CONTROL".into(),
            json!({
                "token": token,
                "access": access_word(setup.autonomy),
                "workflow": initial_workflow,
            })
            .to_string()
            .into(),
        ));
        file
    };
    let spec = SpawnSpec {
        launch: native_launch,
        folder: setup.folder.clone(),
        env: Arc::clone(&setup.env),
        max_line_bytes: MAX_LINE_BYTES,
    };
    let mut spawning = spawner.spawn(spec);
    let mut early = VecDeque::from([DriverEvent::Status(DriverStatus::Spawning)]);
    let mut held = VecDeque::new();
    let process = loop {
        let bytes = early.front().map_or(0, DriverEvent::approx_bytes);
        tokio::select! {
            command=commands.recv()=>match command {None|Some(DriverCommand::Shutdown {..})=>return DriverExit::Closed,Some(command)=>held.push_back((Instant::now(),command))},
            permit=events.reserve(bytes),if !early.is_empty()=>{let Ok(permit)=permit else {return DriverExit::Closed;};if let Some(event)=early.pop_front() {permit.send(event);}},
            result=&mut spawning=>match result {Ok(process)=>break process,Err(err)=>return DriverExit::StartFailed(crate::acp::spawn_failure(&err))},
        }
    };
    let mut start = setup.start_note(&process.spawn_id);
    start["native_session_id"] = json!(native_id);
    process.log.note(LogNote::Start(start));
    for (_, command) in &held {
        log_command(&process.log, command);
    }
    // Access and the workflow went to Ghost's extension with its settings, not as Pi settings.
    let native = |key: &str| key != crate::controls::ACCESS && key != crate::controls::WORKFLOW;
    let desired = setup
        .desired
        .iter()
        .filter(|(key, _)| key.as_str() == "model")
        .chain(
            setup
                .desired
                .iter()
                .filter(|(key, _)| key.as_str() != "model" && native(key)),
        )
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect();
    let autonomy_level = setup.autonomy;
    let deadline = Instant::now() + setup.timings.open_ceiling.min(setup.launch.startup_timeout);
    let mut s = Session {
        setup,
        sink: process.io.stdin,
        log: process.log,
        spawn_id: process.spawn_id.clone(),
        native_id,
        next_id: 0,
        pending: BTreeMap::new(),
        dialogs: BTreeMap::new(),
        metadata: Metadata::default(),
        translator: translate::Translator::new(process.spawn_id),
        outbox: early,
        held,
        before_ready: VecDeque::new(),
        desired,
        setting: None,
        ready: false,
        state_seen: false,
        idle: false,
        run_active: false,
        compacting: false,
        activity_revision: 0,
        turn: None,
        interrupted: false,
        init_deadline: deadline,
        last_activity: Instant::now(),
        failure: None,
        stopping: false,
        stats_dirty: false,
        usage: UsageInfo::default(),
        last_error: None,
        run_failed: false,
        queued_steering: 0,
        queued_follow_ups: 0,
        follow_up: None,
        token,
        control: Control {
            loaded: false,
            reported: false,
            seq: None,
            access: autonomy_level,
            workflow: initial_workflow.into(),
            plan: false,
            next: 0,
        },
        initial_workflow: initial_workflow.into(),
        models_seen: false,
        auth_failed: false,
        auth_provider: None,
        native_compact: false,
        agent_lines: BTreeMap::new(),
        agent_line: None,
    };
    s.outbox
        .push_back(DriverEvent::Status(DriverStatus::Initializing));
    for (name, purpose) in [
        ("get_state", Purpose::State),
        ("get_available_models", Purpose::Models),
        ("get_available_thinking_levels", Purpose::Levels),
        ("get_commands", Purpose::Commands),
        ("get_session_stats", Purpose::Stats),
    ] {
        s.query(name, purpose, true);
    }
    let control = process.control;
    let stdin_observer = s.sink.clone();
    let mut stdout = crate::incoming_images::ImageLineSource::new(
        process.io.stdout,
        s.setup.attachment_writer.clone(),
    );
    let mut exit = control.exited();
    let mut exited = None;
    let mut process_done = false;
    let mut eof = false;
    let mut requested_close = false;
    let mut closing: Option<(Instant, ShutdownPlan)> = None;
    let mut shutdown: Option<BoxFuture<'static, ghost_process::ShutdownReport>> = None;
    let mut drain_used = Duration::ZERO;
    let mut drain_since: Option<Instant> = None;
    loop {
        if s.failure.is_some() && closing.is_none() && shutdown.is_none() && !process_done {
            if s.ready
                && let Some(failure) = &s.failure
            {
                s.outbox.push_back(DriverEvent::Event {
                    turn: None,
                    event: GhostEvent::Error {
                        kind: failure.kind,
                        message: failure.message.clone(),
                        detail: failure.detail.clone(),
                        recoverable: true,
                    },
                });
            }
            closing = Some((Instant::now(), ShutdownPlan::STANDARD));
        }
        if let Some((due, plan)) = closing
            && (Instant::now() >= due || s.idle)
        {
            s.stopping = true;
            closing = None;
            s.withdraw(None);
            s.pending.clear();
            s.held.clear();
            s.sink.close();
            shutdown = Some(control.shutdown(plan));
        }
        if eof && process_done && s.outbox.is_empty() {
            break;
        }
        while s.ready
            && s.idle
            && !s.configuring()
            && !eof
            && !requested_close
            && !s.stopping
            && !process_done
            && s.failure.is_none()
            && let Some((arrived, command)) = s.held.pop_front()
        {
            s.dispatch(arrived, command);
        }
        // Pi is busy with work of its own (an extension started a run): the session sends the
        // next prompt anyway (rule 9), and Pi takes it as a follow-up of that run.
        if s.ready
            && !s.idle
            && s.run_active
            && s.turn.is_none()
            && !s.compacting
            && !s.interrupted
            && !s.configuring()
            && !eof
            && !requested_close
            && !s.stopping
            && !process_done
            && s.failure.is_none()
            && !s.pending.values().any(|p| {
                matches!(
                    p.purpose,
                    Purpose::Prompt | Purpose::Compact { .. } | Purpose::Steer { .. }
                )
            })
            && matches!(s.held.front(), Some((_, DriverCommand::Prompt { parts, .. })) if s.compact_focus(parts).is_none())
            && let Some((arrived, command)) = s.held.pop_front()
        {
            s.dispatch_as(arrived, command, true);
        }
        let bytes = s.outbox.front().map_or(0, DriverEvent::approx_bytes);
        let full = s.outbox.len() >= 64
            || s.outbox
                .iter()
                .map(DriverEvent::approx_bytes)
                .sum::<usize>()
                >= 8 * 1024 * 1024;
        match (process_done && !eof && !full, drain_since) {
            (true, None) => drain_since = Some(Instant::now()),
            (false, Some(since)) => {
                drain_used += since.elapsed();
                drain_since = None;
            }
            _ => {}
        }
        let drain_deadline =
            drain_since.map(|since| since + PIPE_EOF_GRACE.saturating_sub(drain_used));
        let deadline = s
            .pending
            .values()
            .map(|p| p.deadline)
            .chain(s.dialogs.values().filter_map(|d| d.deadline))
            .chain(
                s.held
                    .iter()
                    .filter(|(_, c)| is_config(c))
                    .map(|(arrived, _)| *arrived + s.setup.timings.request),
            )
            .chain(
                (!s.ready && s.failure.is_none() && !requested_close).then_some(
                    s.init_deadline
                        .min(s.last_activity + s.setup.timings.open_idle),
                ),
            )
            .chain(s.setting.as_ref().map(|setting| setting.deadline))
            .chain(closing.map(|c| c.0))
            .chain(drain_deadline.filter(|_| !full && !eof))
            .min()
            .unwrap_or_else(|| Instant::now() + Duration::from_secs(86400));
        tokio::select! {
            ()=stdin_observer.writer_closed(),if !s.stopping&&!process_done&&s.failure.is_none()=>{
                if let Some(info)=control.try_exited() {exited=Some(info);process_done=true;}
                else {s.failure=Some(error("Pi stopped accepting input. Restart the session to continue."));}
            },
            command=commands.recv(),if !requested_close&&s.failure.is_none()&&!s.stopping&&!process_done=>match command {
                None|Some(DriverCommand::Shutdown {..})=>{
                    let plan=match command {Some(DriverCommand::Shutdown {plan})=>plan,_=>StopPlan {cancel_grace:Duration::ZERO,process:ShutdownPlan::STANDARD}};
                    s.log.command(json!({"type":"shutdown"}));requested_close=true;s.stopping=true;
                    s.outbox.push_back(DriverEvent::Status(DriverStatus::Closing));if !s.idle {s.interrupt();}
                    closing=Some((Instant::now()+plan.cancel_grace,plan.process));
                },Some(command)=>s.command(command),
            },
            permit=events.reserve(bytes),if !s.outbox.is_empty()=>{let Ok(permit)=permit else {control.kill_tree();return DriverExit::Closed;};if let Some(event)=s.outbox.pop_front() {permit.send(event);}},
            item=stdout.next(),if !eof&&!full=>match item {
                Some(StdoutItem::Line(line))=>s.incoming(wire::parse_line(&line)),
                Some(StdoutItem::Oversized {..})=>s.failure=Some(error("Pi sent an oversized RPC frame; partial output was preserved.")),
                None=>{eof=true;if !process_done&&shutdown.is_none() {closing=Some((Instant::now()+Duration::from_secs(2),ShutdownPlan::FORCE));}}
            },
            info=&mut exit,if !process_done=>{exited=Some(info);process_done=true;},
            report=async {if let Some(task)=&mut shutdown {Some(task.await)} else {None}},if shutdown.is_some()=>{
                shutdown=None;process_done=true;if let Some(report)=report {exited=exited.or(report.exit);}
            },
            _=tokio::time::sleep_until(deadline)=>{s.expire();if drain_deadline.is_some_and(|due|Instant::now()>=due)&&!full {eof=true;}},
        }
    }
    if requested_close {
        DriverExit::Closed
    } else if !s.ready {
        let mut err = s
            .failure
            .unwrap_or_else(|| error("Pi exited before opening the session."));
        let tail = control.stderr_tail(STDERR_TAIL_BYTES);
        if err.detail.is_none() && !tail.trim().is_empty() {
            err.detail = Some(tail);
        }
        DriverExit::StartFailed(err)
    } else {
        DriverExit::Crashed {
            exit: exited,
            stderr_tail: control.stderr_tail(STDERR_TAIL_BYTES),
        }
    }
}

#[cfg(test)]
mod startup_tests {
    use super::*;
    #[test]
    fn fresh_resume_and_fork_args_preserve_the_native_identity_contract() {
        let mut setup = super::super::tests::setup();
        let fresh = native_id(&setup).unwrap();
        assert_ne!(fresh, setup.chat_id);
        let fresh_launch = launch(&setup, &fresh);
        assert!(
            fresh_launch
                .args
                .windows(2)
                .any(|w| w[0] == "--session-id" && w[1] == fresh.as_str())
        );
        setup.resume = Some("source-id".into());
        let resumed = launch(&setup, &native_id(&setup).unwrap());
        assert!(
            resumed
                .args
                .windows(2)
                .any(|w| w[0] == "--session" && w[1] == "source-id")
        );
        assert!(!resumed.args.iter().any(|a| a == "--session-id"));
        setup.native_start.fork = true;
        let fork = native_id(&setup).unwrap();
        let fork_launch = launch(&setup, &fork);
        assert!(
            fork_launch
                .args
                .windows(2)
                .any(|w| w[0] == "--fork" && w[1] == "source-id")
        );
        assert!(
            fork_launch
                .args
                .windows(2)
                .any(|w| w[0] == "--session-id" && w[1] == fork.as_str())
        );
        assert_eq!(setup.resume.as_deref(), Some("source-id"));
    }
    #[test]
    fn malformed_or_unsupported_startup_choices_fail_before_spawn() {
        let mut setup = super::super::tests::setup();
        // Ask is decided once Pi lists its commands: it needs Ghost's extension, not a flag.
        setup.autonomy = Autonomy::Ask;
        assert!(native_id(&setup).is_ok());
        setup.autonomy = Autonomy::FullAuto;
        setup.native_start.new_session_id = Some("../other".into());
        assert!(native_id(&setup).is_err());
        setup.native_start.new_session_id = None;
        setup.native_start.fork = true;
        assert!(native_id(&setup).is_err());
        setup.native_start.fork = false;
        setup.native_start.file_checkpointing = true;
        assert!(native_id(&setup).is_err());
    }

    #[test]
    fn access_levels_map_to_the_permission_policy_and_back() {
        for level in [Autonomy::FullAuto, Autonomy::AutoEdit, Autonomy::Ask] {
            assert_eq!(access_level(access_word(level)), Some(level));
        }
        assert_eq!(access_level("everything"), None);
        assert_eq!(
            autonomy(Autonomy::FullAuto, true).auto_answer,
            AutoAnswer::All
        );
        assert_eq!(autonomy(Autonomy::Ask, true).auto_answer, AutoAnswer::Never);
        assert!(matches!(
            autonomy(Autonomy::AutoEdit, true).auto_answer,
            AutoAnswer::Kinds { kinds } if kinds.contains(&ghost_protocol::ToolKind::Edit)
                && !kinds.contains(&ghost_protocol::ToolKind::Execute)
        ));
        // Without Ghost's extension nothing is answered for the person.
        assert_eq!(autonomy(Autonomy::Ask, false).requested, Autonomy::FullAuto);
        let token = control_token();
        assert!(token.len() >= 16 && token.bytes().all(|c| c.is_ascii_alphanumeric()));
        assert_ne!(token, control_token());
    }

    #[test]
    fn the_sign_in_card_names_the_provider_only_when_pi_did() {
        let mut launch = super::super::tests::setup().launch;
        launch.set_env = vec![(
            "PI_MANAGED_INSTALL_ROOT".into(),
            "/home/me/.pi/agent/install".into(),
        )];
        let card = auth_prompt(&launch, Some("anthropic"));
        assert_eq!(
            card.commands[0].argv,
            ["/bin/pi", "auth", "login", "anthropic"]
        );
        assert_eq!(card.commands[0].env[0].0, "PI_MANAGED_INSTALL_ROOT");
        assert_eq!(card.commands[1].argv, ["/bin/pi"]);
        assert!(card.message.contains("anthropic"));
        let card = auth_prompt(&launch, None);
        assert_eq!(card.commands.len(), 1);
        for provider in ["unknown", "", "-x", "a b", "a;rm", &"x".repeat(65)] {
            assert!(!provider_id(provider), "{provider:?}");
        }
        assert!(provider_id("openai-codex") && provider_id("google.vertex"));
        assert!(missing_key("No API key found for anthropic."));
        assert!(missing_key("No model selected.\n\nUse /login"));
        assert!(!missing_key("Rate limited"));
        // An expired sign-in the provider refused needs a new one, for the provider Pi named.
        let refused = "OAuth refresh failed for openai: OpenAI OAuth token request failed (400): {\n  \"error\": \"invalid_grant\"\n}";
        assert!(missing_key(refused));
        assert_eq!(expired_sign_in(refused), Some("openai"));
        assert_eq!(
            expired_sign_in(
                "OAuth refresh failed for anthropic: User OAuth refresh failed (HTTP 401): no"
            ),
            Some("anthropic")
        );
        // A renewal that failed on the way (offline, a timeout) may work next time: not a sign-in.
        for transient in [
            "OAuth refresh failed for openai: fetch failed",
            "OAuth refresh failed for openai: The operation was aborted due to timeout",
            "OAuth refresh failed for a;rm: invalid_grant",
        ] {
            assert!(!missing_key(transient), "{transient}");
        }
    }
}
