//! Added agent accounts in the session manager: what a start on one passes to Claude Code, and how
//! a chat stopped by a usage limit continues on another account: once, on the account it chose,
//! with a short continuation where the resumed session holds the prompt and the prompt itself
//! where it does not, after the turn under way, after Ghost restarts, and by itself when asked.

mod support;

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use ghost_core::agent_accounts::{AgentAccountsStore, TokenVault};
use ghost_drivers::driver::{
    DriverError, DriverEvent, DriverExit, LoggedCommand, ReadyInfo, ResumeOutcome,
};
use ghost_drivers::testing::{CommandMatch, ScriptedDriver, Step};
use ghost_process::EnvKey;
use ghost_protocol::{
    AccountSwitch, ErrorKind, GhostEvent, HoldCause, LimitKind, LimitWindow, PromptOrigin,
    QueueWait, SessionStatus, StopReason, UsageLimit,
};
use support::*;

const TOKEN: &str =
    "sk-ant-oat01-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-AA";
const API_KEY: &str = "sk-ant-api03-the-person-s-own-key-for-other-tools";

#[derive(Default)]
struct Vault(Mutex<HashMap<String, String>>);

impl Vault {
    fn tokens(&self) -> std::sync::MutexGuard<'_, HashMap<String, String>> {
        self.0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

impl TokenVault for Vault {
    fn load(&self, account: &str) -> Result<Option<String>, String> {
        Ok(self.tokens().get(account).cloned())
    }
    fn save(&self, account: &str, token: &str) -> Result<(), String> {
        self.tokens().insert(account.into(), token.into());
        Ok(())
    }
    fn remove(&self, account: &str) -> Result<(), String> {
        self.tokens().remove(account);
        Ok(())
    }
}

#[cfg(test)]
fn claude() -> ghost_agents::FixedAgent {
    let spec = ghost_agents::get("claude").expect("Claude Code").clone();
    ghost_agents::FixedAgent::new(spec, ready(), Some(launch()))
}

fn variable(setup: &ghost_drivers::driver::SessionSetup, name: &str) -> Option<String> {
    let key = EnvKey::from(name);
    setup
        .launch
        .set_env
        .iter()
        .rev()
        .find(|(set, _)| EnvKey::from(set.as_os_str()) == key)
        .map(|(_, value)| value.to_string_lossy().into_owned())
        .or_else(|| {
            setup
                .env
                .vars
                .get(&key)
                .map(|value| value.to_string_lossy().into_owned())
        })
}

/// A reset far ahead, so a limit read back after a restart still applies.
const RESETS: i64 = 4_102_444_800_000;

fn limit() -> UsageLimit {
    UsageLimit {
        message: "You've hit your 5-hour limit · resets 5:30pm (America/New_York)".into(),
        resets_at: Some(RESETS),
        kind: None,
        model: None,
    }
}

/// A ready agent that resumed the session it was asked to: it holds the stopped prompt.
fn resumed_step(native: &str) -> Step {
    Step::Emit(DriverEvent::Ready(ReadyInfo {
        resumed: ResumeOutcome::Resumed,
        ..ready_info(native)
    }))
}

/// The limit turn: the prompt, the account's windows full, the agent's limit report, the turn
/// ended by the limit. The process stays.
fn limit_turn() -> Vec<Step> {
    vec![
        Step::Expect(CommandMatch::Prompt),
        Step::Emit(limits(100.0)),
        Step::Emit(DriverEvent::UsageLimit(limit())),
        limit_end(),
    ]
}

fn limit_end() -> Step {
    Step::EndTurn {
        stop_reason: StopReason::Error,
        usage: None,
        error: Some(DriverError {
            kind: ErrorKind::UsageLimit,
            message: limit().message,
            detail: None,
        }),
    }
}

/// A finished turn on the next account, which reports room.
fn done_turn() -> Vec<Step> {
    vec![
        Step::Expect(CommandMatch::Prompt),
        Step::Emit(limits(3.0)),
        Step::EndTurn {
            stop_reason: StopReason::EndTurn,
            usage: None,
            error: None,
        },
    ]
}

/// A driver's script: it starts, comes up with `ready`, then plays `turn`.
fn script(ready: Step, turn: Vec<Step>) -> Vec<Step> {
    let mut steps = vec![Step::Spawn(launch()), ready];
    steps.extend(turn);
    steps
}

fn options() -> Options {
    let mut options = Options {
        agents: vec![claude()],
        ..Options::default()
    };
    options
        .env
        .insert(EnvKey::from("ANTHROPIC_API_KEY"), API_KEY.into());
    options
}

/// Gives the harness an accounts store on `vault` and adds Work; returns Work's id.
#[cfg(test)]
async fn with_work(h: &Harness, vault: &Arc<Vault>) -> String {
    let shared: Arc<dyn TokenVault> = vault.clone();
    h.manager
        .set_agent_accounts(Some(Arc::new(AgentAccountsStore::open(
            &h.profile.dir,
            Ok(shared),
        ))));
    h.manager
        .add_agent_account("claude", "Work".into(), TOKEN.into())
        .await
        .expect("add")
        .accounts[0]
        .id
        .clone()
}

/// The snapshot once the usage limit holds the prompt.
#[cfg(test)]
async fn held(h: &Harness, chat: &str) -> ghost_protocol::session::ChatSnapshot {
    loop {
        let attach = h
            .manager
            .attach(chat, Sink::new("held"))
            .await
            .expect("attach");
        if attach.snapshot.queue.iter().any(|row| row.held) {
            return attach.snapshot;
        }
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    }
}

fn prompt_text(command: &LoggedCommand) -> String {
    match command {
        LoggedCommand::Prompt { parts, .. } => format!("{parts:?}"),
        other => panic!("not a prompt: {other:?}"),
    }
}

const CONTINUATION: &str = "Your usage limit stopped the last turn";

/// The limit holds the failed prompt, lists it and keeps the process. Continue on another account
/// starts the agent again on that account's token, resuming the same session, and sends a short
/// continuation in the prompt's place (the resumed session holds the prompt): nothing is typed and
/// nothing is asked twice. The transcript marks the continuation as Ghost's and says where it went.
#[tokio::test(start_paused = true)]
async fn a_limited_chat_continues_on_another_account_where_it_stopped() {
    let (first, first_handle) = ScriptedDriver::new(
        script(ready_step("n1"), limit_turn())
            .into_iter()
            .chain([
                Step::Expect(CommandMatch::Shutdown),
                Step::Exit(DriverExit::Closed),
            ])
            .collect(),
    );
    let (second, second_handle) = ScriptedDriver::new(script(resumed_step("n1"), done_turn()));
    let h = Harness::with(vec![first, second], options());
    let vault = Arc::new(Vault::default());
    let work = with_work(&h, &vault).await;

    let chat = h.chat_with("claude").await;
    let sink = Sink::new("main");
    h.manager
        .attach(&chat.id, sink.clone())
        .await
        .expect("attach");
    h.status(&chat.id, SessionStatus::Ready).await;
    let ack = h
        .manager
        .send(&chat.id, "hello".into())
        .await
        .expect("send");
    let snapshot = held(&h, &chat.id).await;
    // The agent's own sign-in ran first, with the person's environment as it is.
    let started = &h.factory.setups()[0];
    assert_eq!(variable(started, "CLAUDE_CODE_OAUTH_TOKEN"), None);
    assert_eq!(
        variable(started, "ANTHROPIC_API_KEY").as_deref(),
        Some(API_KEY)
    );
    assert_eq!(snapshot.session.usage_limit, Some(Box::new(limit())));
    assert_eq!(snapshot.session.account_id, None);
    assert_eq!(snapshot.session.account_switch, None);
    assert_eq!(
        snapshot.session.queue_wait,
        Some(QueueWait::Held {
            after: HoldCause::UsageLimit
        })
    );
    assert_eq!(
        snapshot.queue[0].prompt_id, ack.prompt_id,
        "the same prompt"
    );
    // The live view listed it again, held, the moment the limit put it back.
    sink.wait_for("the held prompt listed", |event| {
        matches!(event, GhostEvent::PromptLifecycle { prompt_id, held: Some(true), .. } if *prompt_id == ack.prompt_id)
    })
    .await;
    assert_eq!(
        snapshot.session.status,
        SessionStatus::Ready,
        "the process stays"
    );
    assert!(
        !first_handle
            .commands()
            .iter()
            .any(|command| matches!(command, LoggedCommand::Shutdown))
    );

    let accounts = h
        .manager
        .switch_chat_account(&chat.id, "claude", Some(work.clone()))
        .await
        .expect("switch");
    assert_eq!(
        accounts.active.as_deref(),
        Some(work.as_str()),
        "new chats start on it too, once this chat accepted"
    );
    let resent = command(&second_handle, CommandMatch::Prompt).await;
    let text = prompt_text(&resent);
    assert!(text.contains(CONTINUATION), "{text}");
    assert!(
        !text.contains("hello"),
        "the prompt is not asked twice: {text}"
    );
    let resumed = &h.factory.setups()[1];
    assert_eq!(resumed.resume.as_deref(), Some("n1"), "the same session");
    assert_eq!(
        variable(resumed, "CLAUDE_CODE_OAUTH_TOKEN").as_deref(),
        Some(TOKEN)
    );
    assert_eq!(
        variable(resumed, "ANTHROPIC_API_KEY"),
        None,
        "a key Claude Code prefers over the account's token is left out"
    );
    assert!(
        !h.redactor
            .redact_text(&format!("token {TOKEN}"))
            .contains(TOKEN),
        "logs never keep the token"
    );
    // The continuation is Ghost's, never the person's words: the prompt's turns are the person's
    // first try, then Ghost's continuation, and nothing else.
    sink.wait_for("the continuation's turn", |event| {
        matches!(event, GhostEvent::TurnStarted { prompt_id: Some(id), origin: Some(PromptOrigin::Continuation), .. } if *id == ack.prompt_id)
    })
    .await;
    let origins: Vec<_> = sink
        .events()
        .into_iter()
        .filter_map(|(_, event)| match event {
            GhostEvent::TurnStarted {
                prompt_id: Some(id),
                origin,
                ..
            } if id == ack.prompt_id => Some(origin),
            _ => None,
        })
        .collect();
    let person = Some(PromptOrigin::Person);
    let continuation = Some(PromptOrigin::Continuation);
    assert_eq!(origins, [person, continuation]);
    sink.wait_for("where it went on", |event| {
        matches!(event, GhostEvent::Notice { message, .. } if message == "Continued on Work after the usage limit.")
    })
    .await;
    h.status(&chat.id, SessionStatus::Ready).await;
    let attach = h
        .manager
        .attach(&chat.id, Sink::new("after"))
        .await
        .expect("attach");
    assert_eq!(
        attach.snapshot.session.account_id.as_deref(),
        Some(work.as_str())
    );
    assert_eq!(attach.snapshot.session.usage_limit, None);
    assert_eq!(attach.snapshot.session.account_switch, None);
    assert!(attach.snapshot.queue.is_empty());
    // Each account keeps the usage it reported: the main account at its limit, Work fresh.
    let usage = h.manager.agent_usage("claude");
    let used = |account: Option<&str>| {
        usage
            .accounts
            .iter()
            .find(|entry| entry.account_id.as_deref() == account)
            .map(|entry| entry.windows[0].used_percent)
    };
    assert_eq!(used(None), Some(100.0));
    assert_eq!(used(Some(work.as_str())), Some(3.0));
}

/// When the next start cannot resume the session, the new session does not hold the prompt: the
/// prompt itself goes, once.
#[tokio::test(start_paused = true)]
async fn a_new_session_after_the_switch_gets_the_prompt_itself() {
    let (first, _) = ScriptedDriver::new(
        script(ready_step("n1"), limit_turn())
            .into_iter()
            .chain([
                Step::Expect(CommandMatch::Shutdown),
                Step::Exit(DriverExit::Closed),
            ])
            .collect(),
    );
    let (second, second_handle) = ScriptedDriver::new(script(ready_step("n2"), done_turn()));
    let h = Harness::with(vec![first, second], options());
    let vault = Arc::new(Vault::default());
    let work = with_work(&h, &vault).await;
    let chat = h.chat_with("claude").await;
    h.status(&chat.id, SessionStatus::Ready).await;
    h.manager
        .send(&chat.id, "hello".into())
        .await
        .expect("send");
    held(&h, &chat.id).await;
    h.manager
        .switch_chat_account(&chat.id, "claude", Some(work))
        .await
        .expect("switch");
    let text = prompt_text(&command(&second_handle, CommandMatch::Prompt).await);
    assert!(text.contains("hello"), "{text}");
    assert!(!text.contains(CONTINUATION), "{text}");
    assert_eq!(
        second_handle
            .commands()
            .iter()
            .filter(|command| matches!(command, LoggedCommand::Prompt { .. }))
            .count(),
        1,
        "sent once"
    );
}

/// A subagent can meet the limit while the turn goes on. A continue chosen then waits for the turn
/// to end (it is never cut short), the chip says where it is going, and the chat moves as soon as
/// the turn ends at the limit, before anything queued goes on the account that ran out.
#[tokio::test(start_paused = true)]
async fn a_continue_chosen_mid_turn_waits_for_the_turn_to_end() {
    let (first, first_handle) = ScriptedDriver::new(vec![
        Step::Spawn(launch()),
        ready_step("n1"),
        Step::Expect(CommandMatch::Prompt),
        Step::Emit(limits(100.0)),
        Step::Emit(DriverEvent::UsageLimit(limit())),
        Step::EmitInTurn(DriverEvent::Permission {
            turn: None,
            request: permission("p1", None),
        }),
        Step::Expect(CommandMatch::RespondPermission {
            request_id: Some("p1".into()),
        }),
        limit_end(),
        Step::Expect(CommandMatch::Shutdown),
        Step::Exit(DriverExit::Closed),
    ]);
    let (second, second_handle) = ScriptedDriver::new(script(resumed_step("n1"), done_turn()));
    let h = Harness::with(vec![first, second], options());
    let vault = Arc::new(Vault::default());
    let work = with_work(&h, &vault).await;
    let chat = h.chat_with("claude").await;
    let sink = Sink::new("main");
    h.manager
        .attach(&chat.id, sink.clone())
        .await
        .expect("attach");
    h.status(&chat.id, SessionStatus::Ready).await;
    h.manager
        .send(&chat.id, "hello".into())
        .await
        .expect("send");
    sink.wait_for("the card", |event| {
        matches!(event, GhostEvent::PermissionRequested(_))
    })
    .await;
    h.manager
        .switch_chat_account(&chat.id, "claude", Some(work.clone()))
        .await
        .expect("accepted mid-turn");
    let attach = h
        .manager
        .attach(&chat.id, Sink::new("mid"))
        .await
        .expect("attach");
    assert_eq!(
        attach.snapshot.session.account_switch,
        Some(Box::new(AccountSwitch {
            account_id: Some(work.clone()),
            name: Some("Work".into()),
            waiting: true,
        }))
    );
    assert_eq!(
        attach.snapshot.session.account_id, None,
        "the running process is still on the agent's own sign-in"
    );
    assert!(
        !first_handle
            .commands()
            .iter()
            .any(|command| matches!(command, LoggedCommand::Shutdown)),
        "the turn goes on"
    );
    h.manager
        .respond_permission(&chat.id, "p1", Some("once".into()))
        .await
        .expect("answer");
    let text = prompt_text(&command(&second_handle, CommandMatch::Prompt).await);
    assert!(text.contains(CONTINUATION), "{text}");
    assert_eq!(
        variable(&h.factory.setups()[1], "CLAUDE_CODE_OAUTH_TOKEN").as_deref(),
        Some(TOKEN)
    );
    h.status(&chat.id, SessionStatus::Ready).await;
    let attach = h
        .manager
        .attach(&chat.id, Sink::new("after"))
        .await
        .expect("attach");
    assert_eq!(attach.snapshot.session.account_switch, None);
    assert_eq!(attach.snapshot.session.usage_limit, None);
}

/// The limit card and the prompt it holds come back after Ghost restarts, and the continue works
/// from there, still with a continuation in the prompt's place.
#[tokio::test(start_paused = true)]
async fn the_limit_card_comes_back_after_a_restart_and_continues_from_there() {
    let (first, _) = ScriptedDriver::new(
        script(ready_step("n1"), limit_turn())
            .into_iter()
            .chain([
                Step::Expect(CommandMatch::Shutdown),
                Step::Exit(DriverExit::Closed),
            ])
            .collect(),
    );
    let h = Harness::with(vec![first], options());
    let vault = Arc::new(Vault::default());
    let work = with_work(&h, &vault).await;
    let chat = h.chat_with("claude").await;
    h.status(&chat.id, SessionStatus::Ready).await;
    let ack = h
        .manager
        .send(&chat.id, "hello".into())
        .await
        .expect("send");
    held(&h, &chat.id).await;

    let (second, second_handle) = ScriptedDriver::new(script(resumed_step("n1"), done_turn()));
    let h = h.restart(vec![second], options()).await;
    let shared: Arc<dyn TokenVault> = vault.clone();
    h.manager
        .set_agent_accounts(Some(Arc::new(AgentAccountsStore::open(
            &h.profile.dir,
            Ok(shared),
        ))));
    let attach = h
        .manager
        .attach(&chat.id, Sink::new("back"))
        .await
        .expect("attach");
    assert_eq!(attach.snapshot.session.usage_limit, Some(Box::new(limit())));
    assert_eq!(attach.snapshot.queue[0].prompt_id, ack.prompt_id);
    assert_eq!(
        attach.snapshot.session.queue_wait,
        Some(QueueWait::Held {
            after: HoldCause::UsageLimit
        })
    );
    h.manager
        .switch_chat_account(&chat.id, "claude", Some(work))
        .await
        .expect("switch");
    let text = prompt_text(&command(&second_handle, CommandMatch::Prompt).await);
    assert!(text.contains(CONTINUATION), "{text}");
    h.status(&chat.id, SessionStatus::Ready).await;
    let attach = h
        .manager
        .attach(&chat.id, Sink::new("after"))
        .await
        .expect("attach");
    assert_eq!(attach.snapshot.session.usage_limit, None);
}

/// With "Continue on another account" on, the limit moves the chat to the account with room by
/// itself and says so; the agent's account for new chats stays as it was.
#[tokio::test(start_paused = true)]
async fn the_limit_continues_by_itself_on_the_account_with_room_when_asked() {
    let (first, _) = ScriptedDriver::new(
        script(ready_step("n1"), limit_turn())
            .into_iter()
            .chain([
                Step::Expect(CommandMatch::Shutdown),
                Step::Exit(DriverExit::Closed),
            ])
            .collect(),
    );
    let (second, second_handle) = ScriptedDriver::new(script(resumed_step("n1"), done_turn()));
    let h = Harness::with(vec![first, second], options());
    let vault = Arc::new(Vault::default());
    with_work(&h, &vault).await;
    h.manager.set_continue_on_another_account(true);
    let chat = h.chat_with("claude").await;
    let sink = Sink::new("main");
    h.manager
        .attach(&chat.id, sink.clone())
        .await
        .expect("attach");
    h.status(&chat.id, SessionStatus::Ready).await;
    h.manager
        .send(&chat.id, "hello".into())
        .await
        .expect("send");
    let text = prompt_text(&command(&second_handle, CommandMatch::Prompt).await);
    assert!(text.contains(CONTINUATION), "{text}");
    assert_eq!(
        variable(&h.factory.setups()[1], "CLAUDE_CODE_OAUTH_TOKEN").as_deref(),
        Some(TOKEN)
    );
    sink.wait_for("it says so", |event| {
        matches!(event, GhostEvent::Notice { message, .. } if message.contains("account with the most room"))
    })
    .await;
    let accounts = h.manager.agent_accounts("claude").await.expect("list");
    assert_eq!(accounts.active, None, "only this chat moved");
}

/// With no other account that has room, the card waits for the person: an added account at its
/// limit is skipped, and the agent's own sign-in is the one that ran out.
#[tokio::test(start_paused = true)]
async fn the_limit_waits_for_the_person_when_no_account_has_room() {
    let (first, _) = ScriptedDriver::new(script(ready_step("n1"), limit_turn()));
    let h = Harness::with(vec![first], options());
    let vault = Arc::new(Vault::default());
    let work = with_work(&h, &vault).await;
    // Work last reported its session full (the book a local profile keeps).
    let book = h.profile.dir.join("agent-usage.json");
    std::fs::write(
        &book,
        serde_json::json!({
            "version": 1,
            "entries": [{
                "agent_id": "claude",
                "account_id": work,
                "windows": [{
                    "label": "5 hours", "used_percent": 100.0, "resets_at": RESETS,
                    "kind": "session", "model": null, "active": true
                }],
                "observed_at": 1
            }]
        })
        .to_string(),
    )
    .expect("book");
    h.manager.persist_agent_usage(&book);
    h.manager.set_continue_on_another_account(true);
    let chat = h.chat_with("claude").await;
    h.status(&chat.id, SessionStatus::Ready).await;
    h.manager
        .send(&chat.id, "hello".into())
        .await
        .expect("send");
    let snapshot = held(&h, &chat.id).await;
    assert_eq!(snapshot.session.usage_limit, Some(Box::new(limit())));
    assert_eq!(snapshot.session.account_switch, None);
    assert_eq!(h.factory.setups().len(), 1, "nothing started again");
}

/// Claude names the session window even when only the chat's model's own week is full: the limit
/// is read against the windows Ghost knows and names the model, so the card can offer another
/// model on the same account.
#[tokio::test(start_paused = true)]
async fn a_limit_of_the_models_own_week_names_the_model() {
    let window = |kind, model: Option<&str>, used| LimitWindow {
        label: "w".into(),
        used_percent: used,
        resets_at: Some(RESETS),
        kind,
        model: model.map(str::to_owned),
        active: false,
        severity: ghost_protocol::LimitSeverity::Normal,
    };
    let model = ghost_protocol::session::ConfigOption {
        id: "model".into(),
        name: "Model".into(),
        description: None,
        category: ghost_protocol::session::ConfigCategory::Model,
        kind: ghost_protocol::session::ConfigKind::Select {
            current: "fable".into(),
            choices: vec![ghost_protocol::session::ConfigChoice {
                value: "fable".into(),
                name: "Fable 5.2".into(),
                description: None,
                group: None,
            }],
        },
        pending: None,
    };
    let (first, _) = ScriptedDriver::new(vec![
        Step::Spawn(launch()),
        ready_step("n1"),
        Step::Emit(DriverEvent::Options(vec![model])),
        Step::Expect(CommandMatch::Prompt),
        Step::Emit(DriverEvent::Event {
            turn: None,
            event: GhostEvent::LimitsUpdated {
                windows: vec![
                    window(LimitKind::Session, None, 10.0),
                    window(LimitKind::Week, None, 20.0),
                    window(LimitKind::Model, Some("Fable"), 100.0),
                ],
            },
        }),
        Step::Emit(DriverEvent::UsageLimit(limit())),
        limit_end(),
    ]);
    let h = Harness::with(vec![first], options());
    let chat = h.chat_with("claude").await;
    h.status(&chat.id, SessionStatus::Ready).await;
    h.manager
        .send(&chat.id, "hello".into())
        .await
        .expect("send");
    let snapshot = held(&h, &chat.id).await;
    let limit = snapshot.session.usage_limit.expect("the limit");
    assert_eq!(limit.kind, Some(LimitKind::Model));
    assert_eq!(limit.model.as_deref(), Some("Fable"));
}

fn limits(used: f64) -> DriverEvent {
    DriverEvent::Event {
        turn: None,
        event: ghost_protocol::GhostEvent::LimitsUpdated {
            windows: vec![LimitWindow {
                label: "5 hours".into(),
                used_percent: used,
                resets_at: Some(RESETS),
                kind: LimitKind::Session,
                model: None,
                active: used >= 100.0,
                severity: if used >= 100.0 {
                    ghost_protocol::LimitSeverity::Critical
                } else {
                    ghost_protocol::LimitSeverity::Normal
                },
            }],
        },
    }
}

/// A refused token on an added account names the account and offers no vendor sign-in, which
/// would sign in the agent's own account instead; the stopped chat still says which account it was.
#[tokio::test(start_paused = true)]
async fn a_refused_account_token_names_the_account_and_offers_no_vendor_sign_in() {
    let (driver, _) = ScriptedDriver::new(vec![
        Step::Spawn(launch()),
        ready_step("n1"),
        Step::Expect(CommandMatch::Prompt),
        Step::Emit(DriverEvent::AuthRequired(
            ghost_protocol::session::AuthPrompt {
                message: "Claude Code needs you to sign in again.".into(),
                commands: vec![ghost_protocol::session::AuthCommand {
                    label: "Sign in to Claude Code".into(),
                    argv: vec!["claude".into(), "auth".into(), "login".into()],
                    env: Vec::new(),
                }],
            },
        )),
        Step::EndTurn {
            stop_reason: StopReason::Error,
            usage: None,
            error: Some(DriverError {
                kind: ErrorKind::AuthRequired,
                message: "Claude Code needs you to sign in again.".into(),
                detail: None,
            }),
        },
        Step::Expect(CommandMatch::Shutdown),
        Step::Exit(DriverExit::Closed),
    ]);
    let h = Harness::with(
        vec![driver],
        Options {
            agents: vec![claude()],
            ..Options::default()
        },
    );
    let vault: Arc<dyn TokenVault> = Arc::new(Vault::default());
    h.manager
        .set_agent_accounts(Some(Arc::new(AgentAccountsStore::open(
            &h.profile.dir,
            Ok(vault),
        ))));
    let work = h
        .manager
        .add_agent_account("claude", "Work".into(), TOKEN.into())
        .await
        .expect("add")
        .accounts[0]
        .id
        .clone();
    h.manager
        .use_agent_account("claude", Some(work.clone()))
        .await
        .expect("use");
    let chat = h.chat_with("claude").await;
    h.status(&chat.id, SessionStatus::Ready).await;
    h.manager
        .send(&chat.id, "hello".into())
        .await
        .expect("send");
    h.status(&chat.id, SessionStatus::AuthRequired).await;
    let attach = h
        .manager
        .attach(&chat.id, Sink::new("main"))
        .await
        .expect("attach");
    let auth = attach.snapshot.auth.expect("the refusal");
    assert!(
        auth.message.contains("refused the Work account's token"),
        "{}",
        auth.message
    );
    assert!(auth.commands.is_empty(), "no vendor sign-in");
    assert_eq!(
        attach.snapshot.session.account_id.as_deref(),
        Some(work.as_str())
    );
    assert!(attach.snapshot.queue[0].held, "the prompt waits");
}

/// A chosen account whose token is gone fails the start with a sentence saying so; it never runs
/// on the agent's own sign-in instead.
#[tokio::test(start_paused = true)]
async fn a_chosen_account_without_its_token_never_starts_on_another() {
    let (driver, _) = ScriptedDriver::new(vec![Step::Spawn(launch()), ready_step("n1")]);
    let h = Harness::with(
        vec![driver],
        Options {
            agents: vec![claude()],
            ..Options::default()
        },
    );
    let vault = Arc::new(Vault::default());
    let shared: Arc<dyn TokenVault> = vault.clone();
    h.manager
        .set_agent_accounts(Some(Arc::new(AgentAccountsStore::open(
            &h.profile.dir,
            Ok(shared),
        ))));
    let work = h
        .manager
        .add_agent_account("claude", "Work".into(), TOKEN.into())
        .await
        .expect("add")
        .accounts[0]
        .id
        .clone();
    h.manager
        .use_agent_account("claude", Some(work))
        .await
        .expect("use");
    vault.tokens().clear();
    let chat = h.chat_with("claude").await;
    h.status(&chat.id, SessionStatus::Failed).await;
    assert!(h.factory.setups().is_empty(), "no process started");
    let attach = h
        .manager
        .attach(&chat.id, Sink::new("main"))
        .await
        .expect("attach");
    let error = attach.snapshot.last_error.expect("the start failed");
    assert!(error.message.contains("Work"), "{}", error.message);
    // Other agents never read accounts.
    let accounts = h.manager.agent_accounts("mock").await.expect("list");
    assert!(accounts.unavailable.is_some());
}

/// Choosing an account for a stopped chat with nothing held is not a start: the choice is saved
/// and nothing starts until the chat does, and then it signs in with that account.
#[tokio::test(start_paused = true)]
async fn a_stopped_chat_takes_its_account_without_starting() {
    let (first, _first) = ScriptedDriver::new(script(ready_step("n1"), Vec::new()));
    let (second, _second) = ScriptedDriver::new(script(ready_step("n1"), Vec::new()));
    let h = Harness::with(vec![first, second], options());
    let vault = Arc::new(Vault::default());
    let work = with_work(&h, &vault).await;
    // A new chat starts at once: stopped, it waits for the person.
    let chat = h.chat_with("claude").await;
    h.status(&chat.id, SessionStatus::Ready).await;
    h.manager.stop(&chat.id).await.expect("stop");
    h.status(&chat.id, SessionStatus::Stopped).await;
    let started = h.factory.setups().len();

    h.manager
        .switch_chat_account(&chat.id, "claude", Some(work.clone()))
        .await
        .expect("chosen");
    tokio::time::sleep(std::time::Duration::from_secs(1)).await;
    assert_eq!(
        h.factory.setups().len(),
        started,
        "choosing an account is not a start"
    );

    h.manager.start(&chat.id, false).await.expect("start");
    h.status(&chat.id, SessionStatus::Ready).await;
    let setups = h.factory.setups();
    assert_eq!(setups.len(), started + 1);
    assert_eq!(
        variable(&setups[started], "CLAUDE_CODE_OAUTH_TOKEN").as_deref(),
        Some(TOKEN),
        "its start signs in with the account it chose"
    );
}

/// Send in the queue after a limit (once it resets, or with another model chosen) goes on where
/// the turn stopped, on the same process: the short continuation goes in the prompt's place, since
/// the session holds the prompt, the limit's card goes with it and nothing starts again.
#[tokio::test(start_paused = true)]
async fn send_after_a_limit_continues_where_it_stopped() {
    let (first, handle) = ScriptedDriver::new(
        script(ready_step("n1"), limit_turn())
            .into_iter()
            .chain(done_turn())
            .collect(),
    );
    let h = Harness::with(vec![first], options());
    let chat = h.chat_with("claude").await;
    let sink = Sink::new("main");
    h.manager
        .attach(&chat.id, sink.clone())
        .await
        .expect("attach");
    h.status(&chat.id, SessionStatus::Ready).await;
    let ack = h
        .manager
        .send(&chat.id, "hello".into())
        .await
        .expect("send");
    let snapshot = held(&h, &chat.id).await;
    assert!(snapshot.session.usage_limit.is_some());
    let first_try = prompt_text(&command(&handle, CommandMatch::Prompt).await);
    assert!(first_try.contains("hello"), "{first_try}");
    h.manager.resume_queue(&chat.id).await.expect("Send queued");
    let text = prompt_text(&command(&handle, CommandMatch::Prompt).await);
    assert!(text.contains(CONTINUATION), "{text}");
    assert!(
        !text.contains("hello"),
        "the prompt is not asked twice: {text}"
    );
    sink.wait_for("the continuation's turn", |event| {
        matches!(event, GhostEvent::TurnStarted { prompt_id: Some(id), origin: Some(PromptOrigin::Continuation), .. } if *id == ack.prompt_id)
    })
    .await;
    h.status(&chat.id, SessionStatus::Ready).await;
    let after = h
        .manager
        .attach(&chat.id, Sink::new("after"))
        .await
        .expect("attach");
    assert_eq!(after.snapshot.session.usage_limit, None);
    assert!(after.snapshot.queue.is_empty());
    assert_eq!(h.factory.setups().len(), 1, "nothing started again");
}

/// The snapshot once the agent reported the usage limit, its turn still under way.
#[cfg(test)]
async fn limited(h: &Harness, chat: &str) -> ghost_protocol::session::ChatSnapshot {
    loop {
        let attach = h
            .manager
            .attach(chat, Sink::new("limited"))
            .await
            .expect("attach");
        if attach.snapshot.session.usage_limit.is_some() {
            return attach.snapshot;
        }
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    }
}

/// A message typed while the agent starts again on the other account waits behind the
/// continuation, listed, and goes once the continuation's turn is done: nothing jumps ahead of the
/// turn the limit stopped, and nothing typed is lost.
#[tokio::test(start_paused = true)]
async fn a_message_typed_during_the_switch_goes_after_the_continuation() {
    let (first, _) = ScriptedDriver::new(
        script(ready_step("n1"), limit_turn())
            .into_iter()
            .chain([
                Step::Expect(CommandMatch::Shutdown),
                Step::Exit(DriverExit::Closed),
            ])
            .collect(),
    );
    let (second, second_handle) = ScriptedDriver::new(
        script(resumed_step("n1"), done_turn())
            .into_iter()
            .chain(done_turn())
            .collect(),
    );
    let h = Harness::with(vec![first, second], options());
    let vault = Arc::new(Vault::default());
    let work = with_work(&h, &vault).await;
    let chat = h.chat_with("claude").await;
    let sink = Sink::new("main");
    h.manager
        .attach(&chat.id, sink.clone())
        .await
        .expect("attach");
    h.status(&chat.id, SessionStatus::Ready).await;
    let ack = h
        .manager
        .send(&chat.id, "hello".into())
        .await
        .expect("send");
    held(&h, &chat.id).await;
    h.manager
        .switch_chat_account(&chat.id, "claude", Some(work))
        .await
        .expect("switch");
    let typed = h
        .manager
        .send(&chat.id, "and then this".into())
        .await
        .expect("typed while it starts");
    assert!(typed.queued, "it waits behind the continuation");
    sink.wait_for("the typed message listed", |event| {
        matches!(event, GhostEvent::PromptLifecycle { prompt_id, state: ghost_protocol::PromptState::Queued, .. } if *prompt_id == typed.prompt_id)
    })
    .await;
    // Listed in that order, the continuation in the held prompt's place.
    let listed: Vec<(String, Option<PromptOrigin>)> = sink
        .events()
        .into_iter()
        .filter_map(|(_, event)| match event {
            GhostEvent::PromptLifecycle {
                prompt_id,
                state: ghost_protocol::PromptState::Queued,
                origin,
                ..
            } => Some((prompt_id, origin)),
            _ => None,
        })
        .collect();
    let at = |id: &str, origin: Option<PromptOrigin>| {
        listed
            .iter()
            .position(|entry| entry.0 == id && entry.1 == origin)
            .unwrap_or_else(|| panic!("{id} listed as {origin:?}: {listed:?}"))
    };
    assert!(
        at(&ack.prompt_id, Some(PromptOrigin::Continuation)) < at(&typed.prompt_id, None),
        "{listed:?}"
    );
    let first_sent = prompt_text(&command(&second_handle, CommandMatch::Prompt).await);
    assert!(first_sent.contains(CONTINUATION), "{first_sent}");
    let second_sent = prompt_text(&command(&second_handle, CommandMatch::Prompt).await);
    assert!(second_sent.contains("and then this"), "{second_sent}");
    assert!(!second_sent.contains("hello"), "{second_sent}");
    h.status(&chat.id, SessionStatus::Ready).await;
    let after = h
        .manager
        .attach(&chat.id, Sink::new("after"))
        .await
        .expect("attach");
    assert!(after.snapshot.queue.is_empty());
    assert_eq!(after.snapshot.session.usage_limit, None);
}

/// A continue chosen mid-turn waits for the turn; a crash that ends the turn instead ends the wait
/// too, and the chat starts again on the account it chose, resuming its session.
#[tokio::test(start_paused = true)]
async fn a_crash_that_ends_the_turn_ends_the_wait_for_the_switch() {
    let (first, _) = ScriptedDriver::new(vec![
        Step::Spawn(launch()),
        ready_step("n1"),
        Step::Expect(CommandMatch::Prompt),
        Step::Emit(limits(100.0)),
        Step::Emit(DriverEvent::UsageLimit(limit())),
        Step::EmitInTurn(DriverEvent::Permission {
            turn: None,
            request: permission("p1", None),
        }),
        Step::Expect(CommandMatch::RespondPermission {
            request_id: Some("p1".into()),
        }),
        Step::Exit(DriverExit::Crashed {
            exit: None,
            stderr_tail: String::new(),
        }),
    ]);
    let (second, _second_handle) = ScriptedDriver::new(script(resumed_step("n1"), Vec::new()));
    let h = Harness::with(vec![first, second], options());
    let vault = Arc::new(Vault::default());
    let work = with_work(&h, &vault).await;
    let chat = h.chat_with("claude").await;
    let sink = Sink::new("main");
    h.manager
        .attach(&chat.id, sink.clone())
        .await
        .expect("attach");
    h.status(&chat.id, SessionStatus::Ready).await;
    h.manager
        .send(&chat.id, "hello".into())
        .await
        .expect("send");
    sink.wait_for("the card", |event| {
        matches!(event, GhostEvent::PermissionRequested(_))
    })
    .await;
    h.manager
        .switch_chat_account(&chat.id, "claude", Some(work.clone()))
        .await
        .expect("accepted mid-turn");
    h.manager
        .respond_permission(&chat.id, "p1", Some("once".into()))
        .await
        .expect("answer");
    eventually("it starts again on Work", || h.factory.setups().len() == 2).await;
    let resumed = &h.factory.setups()[1];
    assert_eq!(resumed.resume.as_deref(), Some("n1"), "the same session");
    assert_eq!(
        variable(resumed, "CLAUDE_CODE_OAUTH_TOKEN").as_deref(),
        Some(TOKEN)
    );
    h.status(&chat.id, SessionStatus::Ready).await;
    let attach = h
        .manager
        .attach(&chat.id, Sink::new("after"))
        .await
        .expect("attach");
    assert_eq!(
        attach.snapshot.session.account_id.as_deref(),
        Some(work.as_str())
    );
    assert_eq!(attach.snapshot.session.usage_limit, None);
    assert_eq!(attach.snapshot.session.account_switch, None);
}

/// A Stop ends the wait as well: the chat keeps its choice, says where its next start goes, starts
/// nothing by itself, and its next start signs in with that account, past the limit.
#[tokio::test(start_paused = true)]
async fn a_stop_that_ends_the_turn_keeps_the_choice_for_the_next_start() {
    let (first, _) = ScriptedDriver::new(vec![
        Step::Spawn(launch()),
        ready_step("n1"),
        Step::Expect(CommandMatch::Prompt),
        Step::Emit(limits(100.0)),
        Step::Emit(DriverEvent::UsageLimit(limit())),
        Step::Expect(CommandMatch::Interrupt),
        Step::EndTurn {
            stop_reason: StopReason::Cancelled,
            usage: None,
            error: None,
        },
        Step::Expect(CommandMatch::Shutdown),
        Step::Exit(DriverExit::Closed),
    ]);
    let (second, _second_handle) = ScriptedDriver::new(script(resumed_step("n1"), Vec::new()));
    let h = Harness::with(vec![first, second], options());
    let vault = Arc::new(Vault::default());
    let work = with_work(&h, &vault).await;
    let chat = h.chat_with("claude").await;
    h.status(&chat.id, SessionStatus::Ready).await;
    h.manager
        .send(&chat.id, "hello".into())
        .await
        .expect("send");
    let during = limited(&h, &chat.id).await;
    assert_eq!(during.session.status, SessionStatus::Running);
    h.manager
        .switch_chat_account(&chat.id, "claude", Some(work.clone()))
        .await
        .expect("accepted mid-turn");
    h.manager.stop(&chat.id).await.expect("stop");
    h.status(&chat.id, SessionStatus::Stopped).await;
    tokio::time::sleep(std::time::Duration::from_secs(1)).await;
    assert_eq!(h.factory.setups().len(), 1, "a Stop starts nothing");
    let stopped = h
        .manager
        .attach(&chat.id, Sink::new("stopped"))
        .await
        .expect("attach");
    assert_eq!(
        stopped.snapshot.session.account_switch,
        Some(Box::new(AccountSwitch {
            account_id: Some(work.clone()),
            name: Some("Work".into()),
            waiting: false,
        })),
        "the chip says where the next start goes"
    );
    h.manager.start(&chat.id, false).await.expect("start");
    h.status(&chat.id, SessionStatus::Ready).await;
    let resumed = &h.factory.setups()[1];
    assert_eq!(resumed.resume.as_deref(), Some("n1"));
    assert_eq!(
        variable(resumed, "CLAUDE_CODE_OAUTH_TOKEN").as_deref(),
        Some(TOKEN)
    );
    let after = h
        .manager
        .attach(&chat.id, Sink::new("after"))
        .await
        .expect("attach");
    assert_eq!(
        after.snapshot.session.account_id.as_deref(),
        Some(work.as_str())
    );
    assert_eq!(after.snapshot.session.usage_limit, None);
}

/// A continue whose start fails brings the limit's card back under the reason, with the
/// continuation still in the held prompt's place and the account still chosen, so Retry goes on
/// from there and the prompt is still not asked twice.
#[tokio::test(start_paused = true)]
async fn a_continue_that_cannot_start_brings_the_card_back() {
    let (first, _) = ScriptedDriver::new(
        script(ready_step("n1"), limit_turn())
            .into_iter()
            .chain([
                Step::Expect(CommandMatch::Shutdown),
                Step::Exit(DriverExit::Closed),
            ])
            .collect(),
    );
    let (refused, _) = ScriptedDriver::new(vec![
        Step::Spawn(launch()),
        Step::Exit(DriverExit::StartFailed(DriverError {
            kind: ErrorKind::SpawnFailed,
            message: "Claude Code would not start.".into(),
            detail: None,
        })),
    ]);
    let (third, third_handle) = ScriptedDriver::new(script(resumed_step("n1"), done_turn()));
    let h = Harness::with(vec![first, refused, third], options());
    let vault = Arc::new(Vault::default());
    let work = with_work(&h, &vault).await;
    let chat = h.chat_with("claude").await;
    h.status(&chat.id, SessionStatus::Ready).await;
    let ack = h
        .manager
        .send(&chat.id, "hello".into())
        .await
        .expect("send");
    held(&h, &chat.id).await;
    h.manager
        .switch_chat_account(&chat.id, "claude", Some(work.clone()))
        .await
        .expect("switch");
    h.status(&chat.id, SessionStatus::Failed).await;
    let failed = h
        .manager
        .attach(&chat.id, Sink::new("failed"))
        .await
        .expect("attach");
    assert_eq!(
        failed.snapshot.session.usage_limit,
        Some(Box::new(limit())),
        "the card comes back"
    );
    let error = failed.snapshot.last_error.expect("the reason");
    assert!(
        error.message.contains("would not start"),
        "{}",
        error.message
    );
    assert_eq!(failed.snapshot.queue.len(), 1);
    assert_eq!(failed.snapshot.queue[0].prompt_id, ack.prompt_id);
    assert_eq!(
        failed.snapshot.queue[0].origin,
        Some(PromptOrigin::Continuation)
    );
    assert_eq!(
        failed.snapshot.session.account_switch,
        Some(Box::new(AccountSwitch {
            account_id: Some(work.clone()),
            name: Some("Work".into()),
            waiting: false,
        }))
    );
    // Retry: the start goes again on Work, once what is left of the refused start is cleared
    // away, and the continuation goes, once.
    h.manager.start(&chat.id, true).await.expect("retry");
    eventually("it starts again", || h.factory.setups().len() == 3).await;
    let text = prompt_text(&command(&third_handle, CommandMatch::Prompt).await);
    assert!(text.contains(CONTINUATION), "{text}");
    assert!(!text.contains("hello"), "{text}");
    assert_eq!(
        variable(&h.factory.setups()[2], "CLAUDE_CODE_OAUTH_TOKEN").as_deref(),
        Some(TOKEN)
    );
    h.status(&chat.id, SessionStatus::Ready).await;
    let after = h
        .manager
        .attach(&chat.id, Sink::new("after"))
        .await
        .expect("attach");
    assert_eq!(after.snapshot.session.usage_limit, None);
    assert!(after.snapshot.queue.is_empty());
}

/// "Continue with" another agent after a limit: the held message goes to that agent at once, the
/// first with the handoff, and the earlier agent's limit, account and hold stay behind with it.
#[tokio::test(start_paused = true)]
async fn continuing_with_another_agent_takes_the_held_message_and_leaves_the_limit() {
    let (first, _) = ScriptedDriver::new(
        script(ready_step("n1"), limit_turn())
            .into_iter()
            .chain([
                Step::Expect(CommandMatch::Shutdown),
                Step::Exit(DriverExit::Closed),
            ])
            .collect(),
    );
    let (other, other_handle) = ScriptedDriver::new(script(ready_step("m1"), done_turn()));
    let mut with_other = options();
    with_other.agents.push(ghost_agents::FixedAgent::new(
        ghost_agents::get("mock").expect("the demo agent").clone(),
        ready(),
        Some(launch()),
    ));
    let h = Harness::with(vec![first, other], with_other);
    let vault = Arc::new(Vault::default());
    let work = with_work(&h, &vault).await;
    h.manager
        .use_agent_account("claude", Some(work.clone()))
        .await
        .expect("use");
    let chat = h.chat_with("claude").await;
    h.status(&chat.id, SessionStatus::Ready).await;
    let ack = h
        .manager
        .send(&chat.id, "hello".into())
        .await
        .expect("send");
    let limited = held(&h, &chat.id).await;
    assert_eq!(
        limited.session.account_id.as_deref(),
        Some(work.as_str()),
        "the limit came on Work"
    );
    // The view stops the agent, then saves the switch.
    h.manager.stop(&chat.id).await.expect("stop");
    h.status(&chat.id, SessionStatus::Stopped).await;
    let preview = h
        .manager
        .continuation_preview(
            &chat.id,
            ghost_protocol::conversation::ContinuationAction::SwitchAgent {
                agent_id: "mock".into(),
            },
        )
        .await
        .expect("preview");
    h.manager
        .continuation_apply(&chat.id, &preview.token)
        .await
        .expect("switch");
    let text = prompt_text(&command(&other_handle, CommandMatch::Prompt).await);
    assert!(text.contains("hello"), "the held message itself: {text}");
    assert!(!text.contains(CONTINUATION), "{text}");
    h.status(&chat.id, SessionStatus::Ready).await;
    let after = h
        .manager
        .attach(&chat.id, Sink::new("after"))
        .await
        .expect("attach");
    assert_eq!(after.snapshot.chat.agent_id, "mock");
    assert_eq!(after.snapshot.session.usage_limit, None);
    assert_eq!(after.snapshot.session.account_id, None);
    assert_eq!(after.snapshot.session.account_switch, None);
    assert_eq!(after.snapshot.session.queue_wait, None);
    assert!(after.snapshot.queue.is_empty());
    // The message's turns: the person's try on Claude Code, then the same message on the other.
    let stored = h.stored(&chat.id).await;
    let turns = stored
        .iter()
        .filter(|event| matches!(event, GhostEvent::TurnStarted { prompt_id: Some(id), .. } if *id == ack.prompt_id))
        .count();
    assert_eq!(turns, 2);
}

/// The account a chat chose stays the chat's own across a restart of Ghost: its next start signs
/// in with it, whatever account the agent's new chats use now.
#[tokio::test(start_paused = true)]
async fn a_chats_chosen_account_comes_back_after_a_restart() {
    let (first, _) = ScriptedDriver::new(script(ready_step("n1"), Vec::new()));
    let h = Harness::with(vec![first], options());
    let vault = Arc::new(Vault::default());
    let work = with_work(&h, &vault).await;
    let chat = h.chat_with("claude").await;
    h.status(&chat.id, SessionStatus::Ready).await;
    h.manager.stop(&chat.id).await.expect("stop");
    h.status(&chat.id, SessionStatus::Stopped).await;
    h.manager
        .switch_chat_account(&chat.id, "claude", Some(work.clone()))
        .await
        .expect("chosen");
    // New chats go back to the agent's own sign-in; this chat keeps Work.
    h.manager
        .use_agent_account("claude", None)
        .await
        .expect("own sign-in for new chats");

    let (second, _second_handle) = ScriptedDriver::new(script(ready_step("n1"), Vec::new()));
    let h = h.restart(vec![second], options()).await;
    let shared: Arc<dyn TokenVault> = vault.clone();
    h.manager
        .set_agent_accounts(Some(Arc::new(AgentAccountsStore::open(
            &h.profile.dir,
            Ok(shared),
        ))));
    let back = h
        .manager
        .attach(&chat.id, Sink::new("back"))
        .await
        .expect("attach");
    assert_eq!(
        back.snapshot
            .session
            .account_switch
            .as_ref()
            .and_then(|switch| switch.account_id.clone()),
        Some(work.clone()),
        "the chip names the chat's own choice"
    );
    h.manager.start(&chat.id, false).await.expect("start");
    h.status(&chat.id, SessionStatus::Ready).await;
    let setups = h.factory.setups();
    assert_eq!(
        variable(setups.last().expect("a start"), "CLAUDE_CODE_OAUTH_TOKEN").as_deref(),
        Some(TOKEN),
        "it signs in with Work"
    );
}
