use super::*;
use crate::driver::{
    AgentSpawner, DriverCommand, DriverEvent, DriverTimings, EventReceiver, SessionSetup,
    SteerResult, StopPlan, TurnRef, event_channel,
};
use ghost_process::testing::{FakeAgentEnd, FakeLine, FakeSpawner};
use ghost_process::{
    EnvMap, EnvSource, LaunchSpec, ProcessCwd, ProcessSpawner, ProtocolLog, ResolvedEnv,
    ShutdownPlan, SpawnError, SpawnSpec, SpawnedProcess,
};
use ghost_protocol::{Autonomy, GhostEvent, PromptPart, StopReason};
use serde_json::{Value, json};
use std::{collections::BTreeMap, path::PathBuf, sync::Arc, time::Duration};
use tokio::{
    sync::{mpsc, oneshot},
    time::timeout,
};

struct Quiet(Arc<FakeSpawner>);
impl AgentSpawner for Quiet {
    fn spawn(&self, spec: SpawnSpec) -> BoxFuture<'static, Result<SpawnedProcess, SpawnError>> {
        self.0.spawn(spec, ProtocolLog::disabled())
    }
}
pub(super) fn setup() -> SessionSetup {
    SessionSetup {
        mcp_servers: Vec::new(),
        attachment_dir: None,
        attachment_writer: None,
        chat_id: "chat".into(),
        agent_id: "pi".into(),
        dialect: "pi".into(),
        folder: PathBuf::from("/work"),
        agent_folder: "/work".into(),
        add_dirs: vec![],
        launch: LaunchSpec {
            label: "pi".into(),
            program: "/bin/pi".into(),
            args: vec![],
            cwd: ProcessCwd::ChatFolder,
            set_env: vec![],
            daemons: vec![],
            startup_timeout: Duration::from_secs(60),
        },
        env: Arc::new(ResolvedEnv {
            vars: EnvMap::new(),
            source: EnvSource::Fallback {
                reason: "test".into(),
            },
            warnings: vec![],
            resolved_at_ms: 0,
        }),
        resume: None,
        native_start: Default::default(),
        autonomy: Autonomy::FullAuto,
        desired: BTreeMap::new(),
        timings: DriverTimings::STANDARD,
        client_version: "0.1".into(),
    }
}
struct Harness {
    tx: mpsc::UnboundedSender<DriverCommand>,
    events: EventReceiver,
    end: FakeAgentEnd,
    run: tokio::task::JoinHandle<DriverExit>,
}
impl Harness {
    async fn start() -> Self {
        Self::start_with(setup()).await
    }
    async fn start_with(setup: SessionSetup) -> Self {
        let (spawner, mut ends) = FakeSpawner::new();
        let (tx, commands) = mpsc::unbounded_channel();
        let (events, rx) = event_channel();
        let run = tokio::spawn(Box::new(PiDriver::new()).run(DriverContext {
            commands,
            events,
            spawner: Arc::new(Quiet(spawner)),
            setup,
        }));
        let end = timeout(Duration::from_secs(2), ends.recv())
            .await
            .unwrap()
            .unwrap();
        Self {
            tx,
            events: rx,
            end,
            run,
        }
    }
    async fn wire(&mut self) -> Value {
        serde_json::from_str(
            &timeout(Duration::from_secs(2), self.end.from_client.recv())
                .await
                .expect("wire deadline")
                .expect("wire"),
        )
        .unwrap()
    }
    fn send(&self, value: Value) {
        self.end
            .to_client
            .send(FakeLine::Line(value.to_string()))
            .unwrap();
    }
    async fn event(&mut self) -> DriverEvent {
        timeout(Duration::from_secs(2), self.events.recv())
            .await
            .expect("event deadline")
            .unwrap()
    }
    fn reply(&self, request: &Value, data: Value) {
        self.send(json!({"type":"response","id":request["id"],"command":request["type"],"success":true,"data":data}));
    }
    fn id(&self) -> String {
        let args = &self.end.spec.launch.args;
        args.iter()
            .position(|s| s == "--session-id")
            .map(|n| args[n + 1].to_string_lossy().into_owned())
            .unwrap_or_else(|| "resumed".into())
    }
    fn state(&self) -> Value {
        json!({"sessionId":self.id(),"model":{"provider":"test","id":"model","name":"Model"},
        "thinkingLevel":"off","isStreaming":false,"isCompacting":false,"pendingMessageCount":0,"autoCompactionEnabled":true})
    }
    async fn answer_query(&mut self) {
        let query = self.wire().await;
        self.answer(&query);
    }
    fn answer(&self, query: &Value) {
        let data = match query["type"].as_str().unwrap() {
            "get_state" => self.state(),
            "get_available_models" => {
                json!({"models":[{"provider":"test","id":"model","name":"Model"}]})
            }
            "get_available_thinking_levels" => json!({"levels":["off","low","high"]}),
            "get_commands" => json!({"commands":[]}),
            "get_session_stats" => {
                json!({"tokens":{"input":0,"output":0},"cost":0.0,"contextUsage":{"tokens":0,"contextWindow":100000}})
            }
            other => panic!("unexpected query {other}"),
        };
        self.reply(query, data);
    }
    async fn ready(&mut self) {
        for _ in 0..5 {
            self.answer_query().await;
        }
        loop {
            if let DriverEvent::Ready(info) = self.event().await {
                assert_eq!(info.native_session_id, Some(self.id()));
                assert!(
                    info.capabilities.fork
                        && info.capabilities.steer
                        && !info.capabilities.permissions
                );
                break;
            }
        }
    }
    fn prompt(&self) {
        self.tx
            .send(DriverCommand::Prompt {
                turn: TurnRef {
                    turn_id: "turn".into(),
                },
                parts: vec![PromptPart::Text {
                    text: "hello".into(),
                }],
            })
            .unwrap();
    }
    /// A prompt Pi accepted and began, with output that proves the driver saw the run start.
    async fn running(&mut self) {
        self.prompt();
        let prompt = self.wire().await;
        self.reply(&prompt, json!({"disposition":"started"}));
        self.send(json!({"type":"agent_start"}));
        self.send(json!({"type":"message_start","message":{"role":"assistant"}}));
        self.send(json!({"type":"message_update","assistantMessageEvent":{"type":"text_delta","contentIndex":0,"delta":"Working"}}));
        loop {
            if let DriverEvent::Event {
                event: GhostEvent::MessageDelta { .. },
                ..
            } = self.event().await
            {
                break;
            }
        }
    }
    fn steer(&self, turn: &str) -> oneshot::Receiver<SteerResult> {
        let (reply, receive) = oneshot::channel();
        self.tx
            .send(DriverCommand::Steer {
                turn_id: turn.into(),
                message_id: "m1".into(),
                parts: vec![PromptPart::Text {
                    text: "also check the tests".into(),
                }],
                reply,
            })
            .unwrap();
        receive
    }
    /// Answers the refresh queries Pi's driver sends after a turn, until `kind` arrives.
    async fn wire_until(&mut self, kind: &str) -> Value {
        loop {
            let frame = self.wire().await;
            if frame["type"] == kind {
                return frame;
            }
            self.answer(&frame);
        }
    }
    async fn notice(&mut self) -> String {
        loop {
            if let DriverEvent::Event {
                event: GhostEvent::Notice { message, .. },
                ..
            } = self.event().await
            {
                return message;
            }
        }
    }
    /// The token the driver gave Ghost's control extension.
    fn token(&self) -> String {
        let settings = self
            .end
            .spec
            .launch
            .set_env
            .iter()
            .find(|(key, _)| key == "GHOST_PI_CONTROL")
            .map(|(_, value)| value.to_string_lossy().into_owned())
            .expect("the control extension's settings");
        serde_json::from_str::<Value>(&settings).unwrap()["token"]
            .as_str()
            .unwrap()
            .to_owned()
    }
    /// What Ghost's control extension reports, as Pi forwards it.
    fn report(&self, seq: &str, access: &str, workflow: &str) {
        self.send(json!({"type":"extension_ui_request","id":format!("status-{seq}"),
            "method":"setStatus","statusKey":"ghost-control",
            "statusText":json!({"token":self.token(),"seq":seq,"access":access,"workflow":workflow,"plan":true}).to_string()}));
    }
    /// Startup with Ghost's control extension loaded and reporting `access`.
    async fn controlled(&mut self, access: &str, workflow: &str) -> crate::driver::ReadyInfo {
        self.report("start", access, workflow);
        for _ in 0..5 {
            let query = self.wire().await;
            if query["type"] == "get_commands" {
                self.reply(
                    &query,
                    json!({"commands":[{"name":"ghost-control","source":"extension"},{"name":"review","source":"extension"}]}),
                );
            } else {
                self.answer(&query);
            }
        }
        loop {
            if let DriverEvent::Ready(info) = self.event().await {
                return info;
            }
        }
    }
    /// Answers a control command with the extension's report and Pi's reply.
    async fn obey(&mut self, words: &str, access: &str, workflow: &str) {
        let command = self.wire().await;
        let message = command["message"].as_str().unwrap().to_owned();
        let token = self.token();
        let rest = message
            .strip_prefix(&format!("/ghost-control {token} "))
            .expect("a control command with this session's token");
        let (seq, said) = rest.split_once(' ').unwrap();
        assert_eq!(said, words);
        self.report(seq, access, workflow);
        self.reply(&command, json!({"disposition":"handled"}));
    }
    async fn stop(mut self) {
        self.tx
            .send(DriverCommand::Shutdown {
                plan: StopPlan {
                    cancel_grace: Duration::ZERO,
                    process: ShutdownPlan::FORCE,
                },
            })
            .unwrap();
        while self.events.recv().await.is_some() {}
        assert_eq!(self.run.await.unwrap(), DriverExit::Closed);
    }
}

#[tokio::test(start_paused = true)]
async fn prompt_acceptance_and_agent_end_are_not_completion() {
    let mut h = Harness::start().await;
    h.ready().await;
    h.prompt();
    let prompt = h.wire().await;
    h.reply(&prompt, json!({"disposition":"started"}));
    h.send(json!({"type":"agent_start"}));
    h.send(json!({"type":"agent_end","messages":[],"willRetry":true}));
    h.send(json!({"type":"agent_settled"}));
    let mut ends = 0;
    loop {
        match h.event().await {
            DriverEvent::TurnEnded { stop_reason, .. } => {
                assert_eq!(stop_reason, StopReason::EndTurn);
                ends += 1;
            }
            DriverEvent::RunState { idle: true } => break,
            _ => {}
        }
    }
    assert_eq!(ends, 1);
    h.stop().await;
}
#[tokio::test(start_paused = true)]
async fn a_steer_reaches_the_running_turn_and_counts_once_pi_queues_it() {
    let mut h = Harness::start().await;
    h.ready().await;
    // Nothing is running yet, and nothing is sent.
    assert!(matches!(
        h.steer("turn").await.unwrap(),
        SteerResult::Rejected { .. }
    ));
    h.running().await;
    assert!(matches!(
        h.steer("another").await.unwrap(),
        SteerResult::Rejected { .. }
    ));
    let reply = h.steer("turn");
    let steer = h.wire().await;
    assert_eq!(steer["type"], "steer");
    assert_eq!(steer["message"], "also check the tests");
    h.send(json!({"type":"queue_update","steering":["also check the tests"],"followUp":[]}));
    h.reply(&steer, json!({"disposition":"queued"}));
    assert_eq!(reply.await.unwrap(), SteerResult::Accepted);
    // Pi reads it before its next model call, then settles: nothing is left to clear.
    h.send(json!({"type":"queue_update","steering":[],"followUp":[]}));
    h.send(json!({"type":"message_start","message":{"role":"user","content":[{"type":"text","text":"also check the tests"}]}}));
    h.send(json!({"type":"agent_settled"}));
    loop {
        if let DriverEvent::TurnEnded { stop_reason, .. } = h.event().await {
            assert_eq!(stop_reason, StopReason::EndTurn);
            break;
        }
    }
    for _ in 0..4 {
        let query = h.wire().await;
        assert_ne!(query["type"], "clear_queue");
        h.answer(&query);
    }
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn pi_refusing_a_steer_is_reported_with_its_reason() {
    let mut h = Harness::start().await;
    h.ready().await;
    h.running().await;
    let reply = h.steer("turn");
    let steer = h.wire().await;
    h.send(json!({"type":"response","id":steer["id"],"command":"steer","success":false,"error":"Extension command \"/deploy\" cannot be queued."}));
    assert_eq!(
        reply.await.unwrap(),
        SteerResult::Rejected {
            message: "Extension command \"/deploy\" cannot be queued.".into()
        }
    );
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn a_steer_pi_takes_after_the_turn_settled_is_cleared_and_not_delivered() {
    let mut h = Harness::start().await;
    h.ready().await;
    h.running().await;
    let reply = h.steer("turn");
    let steer = h.wire().await;
    // Pi settled before it read the steer, then queued it with nothing left to read it.
    h.send(json!({"type":"agent_settled"}));
    h.send(json!({"type":"queue_update","steering":["also check the tests"],"followUp":[]}));
    h.reply(&steer, json!({"disposition":"queued"}));
    assert!(matches!(reply.await.unwrap(), SteerResult::Rejected { .. }));
    let clear = h.wire_until("clear_queue").await;
    // The next prompt waits until Pi confirms the queue is empty.
    h.prompt();
    let mut early = Vec::new();
    while let Ok(Some(line)) = timeout(Duration::from_millis(5), h.end.from_client.recv()).await {
        early.push(serde_json::from_str::<Value>(&line).unwrap());
    }
    assert!(early.iter().all(|frame| frame["type"] != "prompt"));
    for frame in &early {
        h.answer(frame);
    }
    h.reply(
        &clear,
        json!({"steering":["also check the tests"],"followUp":[]}),
    );
    assert_eq!(h.wire_until("prompt").await["message"], "hello");
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn a_steer_still_queued_when_pi_settles_is_cleared_with_a_notice() {
    let mut h = Harness::start().await;
    h.ready().await;
    h.running().await;
    let reply = h.steer("turn");
    let steer = h.wire().await;
    h.send(json!({"type":"queue_update","steering":["also check the tests"],"followUp":[]}));
    h.reply(&steer, json!({"disposition":"queued"}));
    assert_eq!(reply.await.unwrap(), SteerResult::Accepted);
    h.send(json!({"type":"agent_settled"}));
    let clear = h.wire_until("clear_queue").await;
    h.reply(
        &clear,
        json!({"steering":["also check the tests"],"followUp":[]}),
    );
    assert!(h.notice().await.contains("was not delivered"));
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn stopping_says_when_pi_had_not_read_a_steer() {
    let mut h = Harness::start().await;
    h.ready().await;
    h.running().await;
    let reply = h.steer("turn");
    let steer = h.wire().await;
    h.send(json!({"type":"queue_update","steering":["also check the tests"],"followUp":[]}));
    h.reply(&steer, json!({"disposition":"queued"}));
    assert_eq!(reply.await.unwrap(), SteerResult::Accepted);
    h.tx.send(DriverCommand::Interrupt).unwrap();
    let clear = h.wire().await;
    assert_eq!(clear["type"], "clear_queue");
    // A stop never steers.
    assert!(matches!(
        h.steer("turn").await.unwrap(),
        SteerResult::Rejected { .. }
    ));
    h.reply(
        &clear,
        json!({"steering":["also check the tests"],"followUp":[]}),
    );
    assert!(h.notice().await.contains("stopping dropped it"));
    assert_eq!(h.wire().await["type"], "abort");
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn missing_mcp_extension_api_omits_only_optional_memory_tools_without_failing_session() {
    let mut setup = setup();
    setup.mcp_servers = vec![crate::mcp::tests::memory()];
    let mut h = Harness::start_with(setup).await;
    h.ready().await;
    h.stop().await;
}
#[tokio::test(start_paused = true)]
async fn missing_mcp_extension_api_refuses_real_shared_definitions_before_ready() {
    let mut setup = setup();
    setup.mcp_servers = vec![crate::mcp::tests::server()];
    let mut h = Harness::start_with(setup).await;
    for _ in 0..4 {
        h.answer_query().await;
    }
    let mut ready = false;
    while let Some(event) = h.events.recv().await {
        ready |= matches!(event, DriverEvent::Ready(_));
    }
    assert!(!ready);
    assert!(matches!(h.run.await.unwrap(), DriverExit::StartFailed(_)));
}
#[tokio::test(start_paused = true)]
async fn interrupt_clears_queue_before_abort_and_withdraws_dialogs() {
    let mut h = Harness::start().await;
    h.ready().await;
    h.prompt();
    let prompt = h.wire().await;
    h.reply(&prompt, json!({"disposition":"started"}));
    h.send(json!({"type":"agent_start"}));
    h.send(json!({"type":"extension_ui_request","id":"ask","method":"confirm","title":"Approve","message":"Run extension?"}));
    loop {
        if matches!(h.event().await, DriverEvent::UiRequest { .. }) {
            break;
        }
    }
    h.tx.send(DriverCommand::Interrupt).unwrap();
    let cancelled = h.wire().await;
    assert_eq!(cancelled["cancelled"], true);
    let clear = h.wire().await;
    assert_eq!(clear["type"], "clear_queue");
    h.reply(&clear, json!({"steering":[],"followUp":[]}));
    let abort = h.wire().await;
    assert_eq!(abort["type"], "abort");
    // The actual native settlement has no aborted field and can precede the abort reply.
    h.send(json!({"type":"agent_settled"}));
    h.reply(&abort, Value::Null);
    let mut withdrawn = false;
    loop {
        match h.event().await {
            DriverEvent::UiWithdrawn { .. } => withdrawn = true,
            DriverEvent::TurnEnded { stop_reason, .. } => {
                assert!(withdrawn);
                assert_eq!(stop_reason, StopReason::Cancelled);
                break;
            }
            _ => {}
        }
    }
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn native_assistant_abort_is_preserved_at_the_empty_settled_boundary() {
    let mut h = Harness::start().await;
    h.ready().await;
    h.prompt();
    let prompt = h.wire().await;
    h.reply(&prompt, json!({"disposition":"started"}));
    h.send(json!({"type":"agent_start"}));
    h.send(json!({"type":"message_end","message":{"role":"assistant","content":[],"stopReason":"aborted"}}));
    h.send(json!({"type":"agent_settled"}));
    loop {
        if let DriverEvent::TurnEnded { stop_reason, .. } = h.event().await {
            assert_eq!(stop_reason, StopReason::Cancelled);
            break;
        }
    }
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn manual_extension_compaction_returns_idle_without_agent_settled() {
    let mut h = Harness::start().await;
    h.ready().await;
    h.send(json!({"type":"compaction_start","reason":"manual"}));
    loop {
        if matches!(h.event().await, DriverEvent::RunState { idle: false }) {
            break;
        }
    }
    h.send(json!({"type":"compaction_end","reason":"manual","aborted":false,"willRetry":false}));
    loop {
        let event = h.event().await;
        assert!(!matches!(event, DriverEvent::TurnEnded { .. }));
        if matches!(event, DriverEvent::RunState { idle: true }) {
            break;
        }
    }
    let stats = h.wire().await;
    assert_eq!(stats["type"], "get_session_stats");
    h.reply(
        &stats,
        json!({"cost":0,"contextUsage":{"tokens":null,"contextWindow":100000}}),
    );
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn delayed_initial_state_does_not_overwrite_newer_run_events() {
    for was_streaming in [false, true] {
        let mut h = Harness::start().await;
        let mut queries = Vec::new();
        for _ in 0..5 {
            queries.push(h.wire().await);
        }
        let mut state = h.state();
        state["isStreaming"] = json!(was_streaming);
        h.send(json!({"type":"agent_start"}));
        if was_streaming {
            h.send(json!({"type":"agent_settled"}));
        }
        for query in queries {
            let data = match query["type"].as_str().unwrap() {
                "get_state" => state.clone(),
                "get_available_models" => json!({"models":[]}),
                "get_available_thinking_levels" => json!({"levels":["off"]}),
                "get_commands" => json!({"commands":[]}),
                "get_session_stats" => json!({"cost":0}),
                other => panic!("unexpected query {other}"),
            };
            h.reply(&query, data);
        }
        let mut last_idle = None;
        loop {
            match h.event().await {
                DriverEvent::RunState { idle } => last_idle = Some(idle),
                DriverEvent::Ready(_) => break,
                _ => {}
            }
        }
        assert_eq!(last_idle, Some(was_streaming));
        h.stop().await;
    }
}

#[tokio::test(start_paused = true)]
async fn zero_dialog_timeout_remains_answerable_like_native_no_timeout() {
    let mut h = Harness::start().await;
    h.ready().await;
    h.send(
        json!({"type":"extension_ui_request","id":"q","method":"input","title":"Name","timeout":0}),
    );
    loop {
        if matches!(h.event().await, DriverEvent::UiRequest { .. }) {
            break;
        }
    }
    tokio::time::advance(Duration::from_secs(1)).await;
    h.tx.send(DriverCommand::RespondUi {
        request_id: "q".into(),
        answer: Some(ghost_protocol::UiAnswer::Input {
            text: "still valid".into(),
        }),
    })
    .unwrap();
    let response = h.wire().await;
    assert_eq!(
        response,
        json!({"type":"extension_ui_response","id":"q","value":"still valid"})
    );
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn automatic_compaction_keeps_the_agent_busy_until_settlement() {
    let mut h = Harness::start().await;
    h.ready().await;
    h.prompt();
    let prompt = h.wire().await;
    h.reply(&prompt, json!({"disposition":"started"}));
    h.send(json!({"type":"agent_start"}));
    h.send(json!({"type":"compaction_start","reason":"overflow"}));
    h.send(json!({"type":"compaction_end","reason":"overflow","aborted":false,"willRetry":true}));
    h.send(json!({"type":"message_update","assistantMessageEvent":{"type":"text_delta","contentIndex":0,"delta":"continued"}}));
    loop {
        let event = h.event().await;
        assert!(!matches!(
            event,
            DriverEvent::RunState { idle: true } | DriverEvent::TurnEnded { .. }
        ));
        if matches!(
            event,
            DriverEvent::Event {
                event: ghost_protocol::GhostEvent::MessageDelta { .. },
                ..
            }
        ) {
            break;
        }
    }
    h.send(json!({"type":"agent_settled"}));
    loop {
        if matches!(h.event().await, DriverEvent::RunState { idle: true }) {
            break;
        }
    }
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn handled_prompt_finishes_without_an_agent_run() {
    let mut h = Harness::start().await;
    h.ready().await;
    h.prompt();
    let prompt = h.wire().await;
    h.reply(&prompt, json!({"disposition":"handled"}));
    loop {
        if let DriverEvent::TurnEnded {
            turn_id,
            stop_reason,
            ..
        } = h.event().await
        {
            assert_eq!(turn_id, "turn");
            assert_eq!(stop_reason, StopReason::EndTurn);
            break;
        }
    }
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn applied_settings_require_authoritative_reads_before_queued_prompt() {
    use ghost_protocol::session::ConfigValue;
    let mut h = Harness::start().await;
    h.ready().await;
    let (reply, mut receive) = tokio::sync::oneshot::channel();
    h.tx.send(DriverCommand::SetOption {
        option_id: "effort".into(),
        value: ConfigValue::Choice {
            value: "high".into(),
        },
        reply,
    })
    .unwrap();
    let setting = h.wire().await;
    assert_eq!(setting["type"], "set_thinking_level");
    h.prompt();
    h.reply(&setting, Value::Null);
    let state = h.wire().await;
    assert_eq!(state["type"], "get_state");
    let levels = h.wire().await;
    assert_eq!(levels["type"], "get_available_thinking_levels");
    h.reply(&state, h.state());
    assert!(
        timeout(Duration::from_millis(10), &mut receive)
            .await
            .is_err()
    );
    assert!(h.end.from_client.try_recv().is_err());
    h.reply(&levels, json!({"levels":["off","low","high"]}));
    assert!(receive.await.unwrap().is_ok());
    assert_eq!(h.wire().await["type"], "prompt");
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn sent_setting_timeout_closes_and_never_releases_queued_prompt() {
    use ghost_protocol::session::ConfigValue;
    let mut h = Harness::start().await;
    h.ready().await;
    let (reply, receive) = tokio::sync::oneshot::channel();
    h.tx.send(DriverCommand::SetOption {
        option_id: "effort".into(),
        value: ConfigValue::Choice {
            value: "high".into(),
        },
        reply,
    })
    .unwrap();
    assert_eq!(h.wire().await["type"], "set_thinking_level");
    h.prompt();
    tokio::time::advance(Duration::from_secs(31)).await;
    assert!(receive.await.unwrap().is_err());
    while h.events.recv().await.is_some() {}
    assert!(matches!(h.run.await.unwrap(), DriverExit::Crashed { .. }));
    while let Ok(line) = h.end.from_client.try_recv() {
        assert_ne!(
            serde_json::from_str::<Value>(&line).unwrap()["type"],
            "prompt"
        );
    }
}

#[tokio::test(start_paused = true)]
async fn extension_dialog_timeout_withdraws_and_late_answer_is_ignored() {
    let mut h = Harness::start().await;
    h.ready().await;
    h.send(json!({"type":"extension_ui_request","id":"q","method":"input","title":"Name","timeout":100}));
    loop {
        if matches!(h.event().await, DriverEvent::UiRequest { .. }) {
            break;
        }
    }
    tokio::time::advance(Duration::from_millis(101)).await;
    let cancel = h.wire().await;
    assert_eq!(cancel["cancelled"], true);
    loop {
        if matches!(h.event().await, DriverEvent::UiWithdrawn { .. }) {
            break;
        }
    }
    h.tx.send(DriverCommand::RespondUi {
        request_id: "q".into(),
        answer: Some(ghost_protocol::UiAnswer::Input {
            text: "late".into(),
        }),
    })
    .unwrap();
    assert!(
        timeout(Duration::from_millis(10), h.end.from_client.recv())
            .await
            .is_err()
    );
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn oversized_dialog_is_cancelled_without_a_partial_question() {
    let mut h = Harness::start().await;
    h.ready().await;
    h.send(json!({"type":"extension_ui_request","id":"oversized","method":"select",
        "title":"Choose","options":[format!("{} allow", "x".repeat(64)), format!("{} deny", "x".repeat(64))]}));
    assert_eq!(
        h.wire().await,
        json!({"type":"extension_ui_response","id":"oversized","cancelled":true})
    );
    loop {
        match h.event().await {
            DriverEvent::UiRequest { .. } => panic!("a truncated question must never be shown"),
            DriverEvent::Event {
                event: ghost_protocol::GhostEvent::Notice { message, .. },
                ..
            } if message.contains("oversized") => break,
            _ => {}
        }
    }
    h.send(
        json!({"type":"extension_ui_request","id":"small","method":"confirm","title":"Continue?"}),
    );
    loop {
        if let DriverEvent::UiRequest { request, .. } = h.event().await {
            assert_eq!(request.request_id, "small");
            break;
        }
    }
    h.tx.send(DriverCommand::RespondUi {
        request_id: "small".into(),
        answer: Some(ghost_protocol::UiAnswer::Confirm { yes: false }),
    })
    .unwrap();
    assert_eq!(
        h.wire().await,
        json!({"type":"extension_ui_response","id":"small","confirmed":false})
    );
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn malformed_initial_state_fails_without_ready() {
    let mut h = Harness::start().await;
    let query = h.wire().await;
    h.reply(&query, json!({"sessionId":h.id()}));
    while let Some(event) = h.events.recv().await {
        assert!(!matches!(event, DriverEvent::Ready(_)));
    }
    assert!(matches!(h.run.await.unwrap(), DriverExit::StartFailed(_)));
}

#[tokio::test(start_paused = true)]
async fn missing_startup_reply_has_a_bounded_deadline() {
    let mut h = Harness::start().await;
    tokio::time::advance(Duration::from_secs(61)).await;
    while let Some(event) = h.events.recv().await {
        assert!(!matches!(event, DriverEvent::Ready(_)));
    }
    assert!(matches!(h.run.await.unwrap(), DriverExit::StartFailed(_)));
}

#[tokio::test(start_paused = true)]
async fn fresh_starts_in_the_same_chat_have_distinct_native_ids() {
    let first = Harness::start().await;
    let second = Harness::start().await;
    assert_ne!(first.id(), second.id());
    first.stop().await;
    second.stop().await;
}

#[tokio::test(start_paused = true)]
async fn exhausted_retries_end_as_error_even_without_an_assistant_snapshot() {
    let mut h = Harness::start().await;
    h.ready().await;
    h.prompt();
    let prompt = h.wire().await;
    h.reply(&prompt, json!({"disposition":"started"}));
    h.send(json!({"type":"agent_start"}));
    h.send(json!({"type":"auto_retry_end","success":false,"attempt":3,"finalError":"provider unavailable"}));
    h.send(json!({"type":"agent_settled"}));
    loop {
        if let DriverEvent::TurnEnded {
            stop_reason, error, ..
        } = h.event().await
        {
            assert_eq!(stop_reason, StopReason::Error);
            assert_eq!(
                error.unwrap().detail.as_deref(),
                Some("provider unavailable")
            );
            break;
        }
    }
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn a_dropped_setting_receiver_never_mutates_native_state() {
    use ghost_protocol::session::ConfigValue;
    let mut h = Harness::start().await;
    h.ready().await;
    let (reply, receive) = tokio::sync::oneshot::channel();
    drop(receive);
    h.tx.send(DriverCommand::SetOption {
        option_id: "effort".into(),
        value: ConfigValue::Choice {
            value: "high".into(),
        },
        reply,
    })
    .unwrap();
    h.prompt();
    assert_eq!(h.wire().await["type"], "prompt");
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn process_exit_drains_buffered_transcript_under_event_backpressure() {
    let mut h = Harness::start().await;
    h.ready().await;
    h.prompt();
    let prompt = h.wire().await;
    h.reply(&prompt, json!({"disposition":"started"}));
    h.send(json!({"type":"agent_start"}));
    h.send(json!({"type":"message_start","message":{"role":"assistant","content":[]}}));
    let chunk = "x".repeat(256);
    for _ in 0..500 {
        h.send(json!({"type":"message_update","assistantMessageEvent":{
        "type":"text_delta","contentIndex":0,"delta":chunk}}));
    }
    h.send(json!({"type":"message_end","message":{"role":"assistant","content":[{"type":"text","text":chunk.repeat(500)}],
        "stopReason":"stop","usage":{"input":1,"output":2}}}));
    h.send(json!({"type":"agent_settled"}));
    h.end.to_client.send(FakeLine::Eof).unwrap();
    let (placeholder, _) = tokio::sync::oneshot::channel();
    let exit = std::mem::replace(&mut h.end.exit, placeholder);
    exit.send(ghost_process::ExitInfo {
        code: Some(0),
        signal: None,
        at_ms: 0,
    })
    .unwrap();
    for _ in 0..500 {
        tokio::task::yield_now().await;
    }
    tokio::time::advance(Duration::from_secs(10)).await;
    let mut text = String::new();
    let mut ended = 0;
    while let Some(event) = h.events.recv().await {
        match event {
            DriverEvent::Event {
                event: ghost_protocol::GhostEvent::MessageDelta { text: delta, .. },
                ..
            } => text.push_str(&delta),
            DriverEvent::TurnEnded { .. } => ended += 1,
            _ => {}
        }
    }
    assert_eq!(text, chunk.repeat(500));
    assert_eq!(ended, 1);
    assert!(matches!(h.run.await.unwrap(), DriverExit::Crashed { .. }));
}

fn ask_setup(level: Autonomy) -> SessionSetup {
    let mut setup = setup();
    setup.autonomy = level;
    setup
}

/// A question from Ghost's control extension before a tool call.
fn approval(id: &str, token: &str, tool: &str, input: Value) -> Value {
    json!({"type":"extension_ui_request","id":id,"method":"confirm",
        "title":format!("ghost-approval:{token}"),
        "message":json!({"toolCallId":"call_1","parentToolCallId":null,"toolName":tool,"input":input,"plan":false}).to_string()})
}

#[tokio::test(start_paused = true)]
async fn ask_without_ghosts_extension_fails_before_ready_and_sends_no_prompt() {
    let mut h = Harness::start_with(ask_setup(Autonomy::Ask)).await;
    let settings = h
        .end
        .spec
        .launch
        .set_env
        .iter()
        .find(|(key, _)| key == "GHOST_PI_CONTROL")
        .map(|(_, value)| value.to_string_lossy().into_owned())
        .unwrap();
    assert_eq!(
        serde_json::from_str::<Value>(&settings).unwrap()["access"],
        "ask"
    );
    assert!(
        h.end
            .spec
            .launch
            .args
            .iter()
            .any(|arg| arg == "--extension")
    );
    for _ in 0..5 {
        h.answer_query().await;
    }
    let mut ready = false;
    while let Some(event) = h.events.recv().await {
        ready |= matches!(event, DriverEvent::Ready(_));
    }
    assert!(!ready);
    let DriverExit::StartFailed(failure) = h.run.await.unwrap() else {
        panic!("a start without the approval extension must fail");
    };
    assert!(failure.message.contains("approval extension"));
}

#[tokio::test(start_paused = true)]
async fn the_extension_opens_every_access_level_plans_and_hides_its_own_command() {
    let mut h = Harness::start_with(ask_setup(Autonomy::Ask)).await;
    let mut commands = None;
    let mut options = None;
    let mut autonomy = None;
    h.report("start", "ask", "execute");
    for _ in 0..5 {
        let query = h.wire().await;
        if query["type"] == "get_commands" {
            h.reply(
                &query,
                json!({"commands":[{"name":"ghost-control"},{"name":"ghost-shared-mcp-ready"},{"name":"review"}]}),
            );
        } else {
            h.answer(&query);
        }
    }
    let info = loop {
        match h.event().await {
            DriverEvent::Commands(list) => commands = Some(list),
            DriverEvent::Options(list) => options = Some(list),
            DriverEvent::Autonomy(state) => autonomy = Some(state),
            DriverEvent::Ready(info) => break info,
            _ => {}
        }
    };
    assert!(info.capabilities.permissions && info.capabilities.plans);
    assert!(info.capabilities.plan_edits && info.capabilities.plan_notes);
    assert_eq!(
        info.capabilities.autonomy_levels,
        [Autonomy::FullAuto, Autonomy::AutoEdit, Autonomy::Ask]
    );
    let autonomy = autonomy.unwrap();
    assert_eq!(autonomy.requested, Autonomy::Ask);
    assert_eq!(autonomy.auto_answer, ghost_protocol::AutoAnswer::Never);
    let names: Vec<_> = commands.unwrap().into_iter().map(|c| c.name).collect();
    assert_eq!(names, ["review", "compact"]);
    assert!(options.unwrap().iter().any(|option| {
        option.id == crate::controls::WORKFLOW
            && matches!(&option.kind, ghost_protocol::session::ConfigKind::Select { current, .. } if current == "execute")
    }));
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn an_extension_that_did_not_take_the_chosen_access_stops_the_start() {
    let mut h = Harness::start_with(ask_setup(Autonomy::Ask)).await;
    // Something reports Full access although Ghost asked for Ask.
    h.report("start", "full_auto", "execute");
    for _ in 0..5 {
        let query = h.wire().await;
        if query["type"] == "get_commands" {
            h.reply(&query, json!({"commands":[{"name":"ghost-control"}]}));
        } else {
            h.answer(&query);
        }
    }
    let mut ready = false;
    while let Some(event) = h.events.recv().await {
        ready |= matches!(event, DriverEvent::Ready(_));
    }
    assert!(!ready);
    assert!(matches!(h.run.await.unwrap(), DriverExit::StartFailed(_)));
}

#[tokio::test(start_paused = true)]
async fn a_report_with_another_token_is_not_the_extensions() {
    let mut h = Harness::start_with(ask_setup(Autonomy::Ask)).await;
    h.send(json!({"type":"extension_ui_request","id":"s","method":"setStatus","statusKey":"ghost-control",
        "statusText":json!({"token":"someone-else-entirely","seq":"start","access":"ask","workflow":"execute","plan":true}).to_string()}));
    for _ in 0..5 {
        let query = h.wire().await;
        if query["type"] == "get_commands" {
            h.reply(&query, json!({"commands":[{"name":"ghost-control"}]}));
        } else {
            h.answer(&query);
        }
    }
    // No report of its own yet: the driver asks the extension for one before Ready.
    let command = h.wire().await;
    assert_eq!(command["type"], "prompt");
    let message = command["message"].as_str().unwrap();
    assert!(message.starts_with(&format!("/ghost-control {} ", h.token())));
    assert!(message.ends_with(" report"));
    // Handled, but no report came: the start fails rather than guess the state.
    h.reply(&command, json!({"disposition":"handled"}));
    let mut ready = false;
    while let Some(event) = h.events.recv().await {
        ready |= matches!(event, DriverEvent::Ready(_));
    }
    assert!(!ready);
    assert!(matches!(h.run.await.unwrap(), DriverExit::StartFailed(_)));
}

#[tokio::test(start_paused = true)]
async fn an_approval_is_ghosts_permission_card_and_only_allow_runs_the_call() {
    use crate::driver::PermissionOutcome;
    let mut h = Harness::start_with(ask_setup(Autonomy::Ask)).await;
    h.controlled("ask", "execute").await;
    h.running().await;
    let token = h.token();
    h.send(json!({"type":"message_update","assistantMessageEvent":{"type":"toolcall_start","contentIndex":1,"id":"call_1","toolName":"write"}}));
    h.send(approval(
        "a1",
        &token,
        "write",
        json!({"path":"notes.txt","content":"hi"}),
    ));
    let request = loop {
        if let DriverEvent::Permission { turn, request } = h.event().await {
            assert_eq!(turn.as_deref(), Some("turn"));
            break request;
        }
    };
    assert_eq!(request.title, "Write notes.txt");
    assert_eq!(request.kind, Some(ghost_protocol::ToolKind::Edit));
    assert_eq!(request.tool_call_id.as_deref(), Some("call_1"));
    // A question card answer cannot answer an approval.
    h.tx.send(DriverCommand::RespondUi {
        request_id: "a1".into(),
        answer: Some(ghost_protocol::UiAnswer::Confirm { yes: true }),
    })
    .unwrap();
    h.tx.send(DriverCommand::RespondPermission {
        request_id: "a1".into(),
        outcome: PermissionOutcome::Selected("allow".into()),
    })
    .unwrap();
    assert_eq!(
        h.wire().await,
        json!({"type":"extension_ui_response","id":"a1","confirmed":true})
    );
    h.send(approval(
        "a2",
        &token,
        "bash",
        json!({"command":"rm -rf build"}),
    ));
    loop {
        if let DriverEvent::Permission { request, .. } = h.event().await {
            assert_eq!(request.kind, Some(ghost_protocol::ToolKind::Execute));
            break;
        }
    }
    h.tx.send(DriverCommand::RespondPermission {
        request_id: "a2".into(),
        outcome: PermissionOutcome::Selected("deny".into()),
    })
    .unwrap();
    assert_eq!(
        h.wire().await,
        json!({"type":"extension_ui_response","id":"a2","confirmed":false})
    );
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn a_question_in_ghosts_name_without_the_token_is_refused() {
    let mut h = Harness::start_with(ask_setup(Autonomy::Ask)).await;
    h.controlled("ask", "execute").await;
    h.send(approval(
        "x",
        "not-this-session",
        "write",
        json!({"path":"a"}),
    ));
    assert_eq!(
        h.wire().await,
        json!({"type":"extension_ui_response","id":"x","cancelled":true})
    );
    loop {
        match h.event().await {
            DriverEvent::Permission { .. } | DriverEvent::UiRequest { .. } => {
                panic!("a question in Ghost's name without the token is never shown")
            }
            DriverEvent::Event {
                event: GhostEvent::Notice { message, .. },
                ..
            } if message.contains("Ghost's name") => break,
            _ => {}
        }
    }
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn interrupt_withdraws_an_approval_and_the_call_is_blocked() {
    let mut h = Harness::start_with(ask_setup(Autonomy::Ask)).await;
    h.controlled("ask", "execute").await;
    h.running().await;
    let token = h.token();
    h.send(approval("a1", &token, "bash", json!({"command":"make"})));
    loop {
        if matches!(h.event().await, DriverEvent::Permission { .. }) {
            break;
        }
    }
    h.tx.send(DriverCommand::Interrupt).unwrap();
    assert_eq!(
        h.wire().await,
        json!({"type":"extension_ui_response","id":"a1","cancelled":true})
    );
    let clear = h.wire().await;
    h.reply(&clear, json!({"steering":[],"followUp":[]}));
    let abort = h.wire().await;
    h.reply(&abort, Value::Null);
    let mut withdrawn = false;
    loop {
        match h.event().await {
            DriverEvent::PermissionWithdrawn { request_id } => {
                assert_eq!(request_id, "a1");
                withdrawn = true;
            }
            DriverEvent::TurnEnded { .. } => {
                assert!(withdrawn, "withdrawn before the turn ends");
                break;
            }
            _ => {}
        }
    }
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn access_changes_go_through_the_extension_and_wait_for_its_report() {
    let mut h = Harness::start_with(ask_setup(Autonomy::Ask)).await;
    h.controlled("ask", "execute").await;
    let (reply, receive) = oneshot::channel();
    h.tx.send(DriverCommand::SetAutonomy {
        autonomy: Autonomy::AutoEdit,
        reply,
    })
    .unwrap();
    h.obey("access auto_edit", "auto_edit", "execute").await;
    let state = receive.await.unwrap().unwrap();
    assert_eq!(state.requested, Autonomy::AutoEdit);
    assert!(matches!(
        state.auto_answer,
        ghost_protocol::AutoAnswer::Kinds { .. }
    ));
    // Handled without a matching report: the change did not take, and the driver says so.
    let (reply, receive) = oneshot::channel();
    h.tx.send(DriverCommand::SetAutonomy {
        autonomy: Autonomy::FullAuto,
        reply,
    })
    .unwrap();
    let command = h.wire().await;
    h.reply(&command, json!({"disposition":"handled"}));
    assert!(receive.await.unwrap().is_err());
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn plan_mode_switches_through_the_extension_and_the_plan_is_ghosts_plan_approval() {
    use crate::driver::PermissionOutcome;
    use ghost_protocol::session::{ConfigKind, ConfigValue};
    let mut h = Harness::start_with(ask_setup(Autonomy::FullAuto)).await;
    h.controlled("full_auto", "execute").await;
    let (reply, receive) = oneshot::channel();
    h.tx.send(DriverCommand::SetOption {
        option_id: crate::controls::WORKFLOW.into(),
        value: ConfigValue::Choice {
            value: "plan".into(),
        },
        reply,
    })
    .unwrap();
    h.obey("workflow plan", "full_auto", "plan").await;
    assert!(receive.await.unwrap().is_ok());
    let workflow = |options: &[ghost_protocol::session::ConfigOption]| {
        options.iter().find_map(|option| match &option.kind {
            ConfigKind::Select { current, .. } if option.id == crate::controls::WORKFLOW => {
                Some(current.clone())
            }
            _ => None,
        })
    };
    loop {
        if let DriverEvent::Options(options) = h.event().await
            && workflow(&options).as_deref() == Some("plan")
        {
            break;
        }
    }
    h.running().await;
    let token = h.token();
    h.send(
        json!({"type":"extension_ui_request","id":"p1","method":"editor",
        "title":format!("ghost-plan:{token}"),"prefill":"1. Build\n2. Test"}),
    );
    let request = loop {
        if let DriverEvent::Permission { request, .. } = h.event().await {
            break request;
        }
    };
    assert_eq!(request.kind, Some(ghost_protocol::ToolKind::SwitchMode));
    assert_eq!(
        request.raw_input.as_ref().unwrap()["plan"],
        "1. Build\n2. Test"
    );
    h.tx.send(DriverCommand::EditPlan {
        request_id: "p1".into(),
        plan: "1. Build\n2. Test\n3. Ship".into(),
    })
    .unwrap();
    h.tx.send(DriverCommand::RespondPermission {
        request_id: "p1".into(),
        outcome: PermissionOutcome::Selected("allow".into()),
    })
    .unwrap();
    let answer = h.wire().await;
    assert_eq!(
        serde_json::from_str::<Value>(answer["value"].as_str().unwrap()).unwrap(),
        json!({"decision":"approve","plan":"1. Build\n2. Test\n3. Ship"})
    );
    // The extension turns Plan mode off when the plan is approved, and says so.
    h.report("plan", "full_auto", "execute");
    loop {
        if let DriverEvent::Options(options) = h.event().await
            && workflow(&options).as_deref() == Some("execute")
        {
            break;
        }
    }
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn a_plan_sent_back_with_words_keeps_planning_and_without_words_stops() {
    use ghost_protocol::session::ConfigValue;
    let mut setup = ask_setup(Autonomy::Ask);
    setup.desired.insert(
        crate::controls::WORKFLOW.into(),
        ConfigValue::Choice {
            value: "plan".into(),
        },
    );
    let mut h = Harness::start_with(setup).await;
    h.controlled("ask", "plan").await;
    h.running().await;
    let token = h.token();
    for (id, note, expected) in [
        (
            "p1",
            Some("Add tests first".to_owned()),
            json!({"decision":"revise","note":"Add tests first"}),
        ),
        ("p2", None, json!({"decision":"decline"})),
        ("p3", Some("   ".to_owned()), json!({"decision":"decline"})),
    ] {
        h.send(
            json!({"type":"extension_ui_request","id":id,"method":"editor",
            "title":format!("ghost-plan:{token}"),"prefill":"1. Build"}),
        );
        loop {
            if matches!(h.event().await, DriverEvent::Permission { .. }) {
                break;
            }
        }
        h.tx.send(DriverCommand::DeclinePlan {
            request_id: id.into(),
            note,
        })
        .unwrap();
        let answer = h.wire().await;
        assert_eq!(
            serde_json::from_str::<Value>(answer["value"].as_str().unwrap()).unwrap(),
            expected
        );
    }
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn no_usable_model_at_start_is_the_sign_in_card() {
    let mut h = Harness::start().await;
    for _ in 0..5 {
        let query = h.wire().await;
        match query["type"].as_str().unwrap() {
            "get_state" => {
                let mut state = h.state();
                state["model"] = json!({"provider":"unknown","id":"unknown","name":"unknown"});
                h.reply(&query, state);
            }
            "get_available_models" => h.reply(&query, json!({"models":[]})),
            _ => h.answer(&query),
        }
    }
    let mut auth = None;
    while let Some(event) = h.events.recv().await {
        assert!(!matches!(event, DriverEvent::Ready(_)));
        if let DriverEvent::AuthRequired(prompt) = event {
            auth = Some(prompt);
        }
    }
    let auth = auth.expect("the sign-in card");
    // No provider was named, so only Pi's own /login is offered.
    assert_eq!(auth.commands.len(), 1);
    assert_eq!(auth.commands[0].argv, ["/bin/pi"]);
    let DriverExit::StartFailed(failure) = h.run.await.unwrap() else {
        panic!("the start fails");
    };
    assert_eq!(failure.kind, ghost_protocol::ErrorKind::AuthRequired);
}

#[tokio::test(start_paused = true)]
async fn a_prompt_pi_refuses_for_a_missing_key_is_the_sign_in_card() {
    let mut h = Harness::start().await;
    h.ready().await;
    h.prompt();
    let prompt = h.wire().await;
    h.send(json!({"type":"response","id":prompt["id"],"command":"prompt","success":false,
        "error":"No API key found for test.\n\nUse /login to log into a provider via OAuth or API key."}));
    let mut auth = None;
    loop {
        match h.event().await {
            DriverEvent::AuthRequired(prompt) => auth = Some(prompt),
            DriverEvent::TurnEnded { error, .. } => {
                assert_eq!(error.unwrap().kind, ghost_protocol::ErrorKind::AuthRequired);
                break;
            }
            _ => {}
        }
    }
    let auth = auth.expect("the card comes before the turn ends");
    assert_eq!(auth.commands[0].argv, ["/bin/pi", "auth", "login", "test"]);
    h.stop().await;
}

/// Pi's own sign-in expired and the provider refused to renew it (seen with a real Pi 1.0.2 on
/// Windows): the turn ends on the sign-in card for the provider Pi named, not on Pi's raw error.
#[tokio::test(start_paused = true)]
async fn an_expired_sign_in_pi_cannot_renew_is_the_sign_in_card() {
    let mut h = Harness::start().await;
    h.ready().await;
    h.prompt();
    let prompt = h.wire().await;
    h.reply(&prompt, json!({"disposition":"started"}));
    h.send(json!({"type":"agent_start"}));
    h.send(json!({"type":"message_end","message":{"role":"assistant","content":[],
        "stopReason":"error",
        "errorMessage":"OAuth refresh failed for openai: OpenAI OAuth token request failed (400): {\n  \"error\": \"invalid_grant\"\n}"}}));
    h.send(json!({"type":"agent_settled"}));
    let mut auth = None;
    loop {
        match h.event().await {
            DriverEvent::AuthRequired(prompt) => auth = Some(prompt),
            DriverEvent::TurnEnded { error, .. } => {
                assert_eq!(error.unwrap().kind, ghost_protocol::ErrorKind::AuthRequired);
                break;
            }
            _ => {}
        }
    }
    let auth = auth.expect("the card comes before the turn ends");
    assert_eq!(
        auth.commands[0].argv,
        ["/bin/pi", "auth", "login", "openai"]
    );
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn compact_runs_pis_compact_command_for_its_turn() {
    let mut h = Harness::start().await;
    h.ready().await;
    h.tx.send(DriverCommand::Prompt {
        turn: TurnRef {
            turn_id: "turn".into(),
        },
        parts: vec![PromptPart::Text {
            text: "/compact keep the test plan".into(),
        }],
    })
    .unwrap();
    let compact = h.wire().await;
    assert_eq!(compact["type"], "compact");
    assert_eq!(compact["customInstructions"], "keep the test plan");
    h.send(json!({"type":"compaction_start","reason":"manual"}));
    h.send(json!({"type":"compaction_end","reason":"manual","aborted":false,"willRetry":false}));
    h.reply(
        &compact,
        json!({"summary":"...","tokensBefore":150000,"estimatedTokensAfter":32000}),
    );
    let mut noticed = false;
    loop {
        match h.event().await {
            DriverEvent::Event {
                event: GhostEvent::Notice { message, .. },
                ..
            } if message.contains("150000") => noticed = true,
            DriverEvent::RunState { idle: true } => {
                panic!("busy until Pi answers the command, though compaction itself ended")
            }
            DriverEvent::TurnEnded { stop_reason, .. } => {
                assert_eq!(stop_reason, StopReason::EndTurn);
                break;
            }
            _ => {}
        }
    }
    assert!(noticed);
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn a_failed_compact_ends_its_turn_with_pis_reason() {
    let mut h = Harness::start().await;
    h.ready().await;
    h.tx.send(DriverCommand::Prompt {
        turn: TurnRef {
            turn_id: "turn".into(),
        },
        parts: vec![PromptPart::Text {
            text: "/compact".into(),
        }],
    })
    .unwrap();
    let compact = h.wire().await;
    assert!(compact.get("customInstructions").is_none());
    h.send(
        json!({"type":"response","id":compact["id"],"command":"compact","success":false,
        "error":"Nothing to compact (session too small)"}),
    );
    loop {
        if let DriverEvent::TurnEnded { error, .. } = h.event().await {
            assert_eq!(
                error.unwrap().detail.as_deref(),
                Some("Nothing to compact (session too small)")
            );
            break;
        }
    }
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn extension_status_and_widgets_become_one_status_line() {
    let mut h = Harness::start().await;
    h.ready().await;
    h.send(json!({"type":"extension_ui_request","id":"s1","method":"setStatus","statusKey":"build","statusText":"Turn 3 running"}));
    h.send(json!({"type":"extension_ui_request","id":"w1","method":"setWidget","widgetKey":"todo","widgetLines":["2/5 done"]}));
    let mut lines = Vec::new();
    while lines.len() < 2 {
        if let DriverEvent::AgentStatus(line) = h.event().await {
            lines.push(line);
        }
    }
    assert_eq!(lines[1].as_deref(), Some("Turn 3 running · 2/5 done"));
    h.send(
        json!({"type":"extension_ui_request","id":"s2","method":"setStatus","statusKey":"build"}),
    );
    h.send(
        json!({"type":"extension_ui_request","id":"w2","method":"setWidget","widgetKey":"todo"}),
    );
    let mut last = Some(String::new());
    while last.is_some() {
        if let DriverEvent::AgentStatus(line) = h.event().await {
            last = line;
        }
    }
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn a_prompt_during_pis_own_work_is_a_follow_up_and_is_sent_again_if_pi_missed_it() {
    let mut h = Harness::start().await;
    h.ready().await;
    // An extension started a run of its own: no turn of Ghost's is open.
    h.send(json!({"type":"agent_start"}));
    loop {
        if matches!(h.event().await, DriverEvent::RunState { idle: false }) {
            break;
        }
    }
    h.prompt();
    let prompt = h.wire().await;
    assert_eq!(prompt["streamingBehavior"], "followUp");
    h.reply(&prompt, json!({"disposition":"queued"}));
    h.send(json!({"type":"queue_update","steering":[],"followUp":["hello"]}));
    // Pi's run ended before it read the follow-up.
    h.send(json!({"type":"agent_settled"}));
    let clear = h.wire_until("clear_queue").await;
    h.reply(&clear, json!({"steering":[],"followUp":["hello"]}));
    let again = h.wire().await;
    assert_eq!(again["type"], "prompt");
    assert_eq!(again["message"], "hello");
    assert!(again.get("streamingBehavior").is_none());
    h.reply(&again, json!({"disposition":"started"}));
    h.send(json!({"type":"agent_start"}));
    h.send(json!({"type":"agent_settled"}));
    let mut ends = 0;
    loop {
        match h.event().await {
            DriverEvent::TurnEnded { turn_id, .. } => {
                assert_eq!(turn_id, "turn");
                ends += 1;
            }
            DriverEvent::RunState { idle: true } if ends == 1 => break,
            _ => {}
        }
    }
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn a_stopped_compacts_late_answer_does_not_end_the_next_turn() {
    let mut h = Harness::start().await;
    h.ready().await;
    h.tx.send(DriverCommand::Prompt {
        turn: TurnRef {
            turn_id: "compact".into(),
        },
        parts: vec![PromptPart::Text {
            text: "/compact".into(),
        }],
    })
    .unwrap();
    let compact = h.wire().await;
    assert_eq!(compact["type"], "compact");
    h.tx.send(DriverCommand::Interrupt).unwrap();
    let clear = h.wire_until("clear_queue").await;
    h.reply(&clear, json!({"steering":[],"followUp":[]}));
    let abort = h.wire_until("abort").await;
    h.reply(&abort, json!({}));
    loop {
        if let DriverEvent::TurnEnded {
            turn_id,
            stop_reason,
            ..
        } = h.event().await
        {
            assert_eq!(
                (turn_id.as_str(), stop_reason),
                ("compact", StopReason::Cancelled)
            );
            break;
        }
    }
    h.prompt();
    let prompt = h.wire_until("prompt").await;
    h.reply(&prompt, json!({"disposition":"started"}));
    h.send(json!({"type":"agent_start"}));
    // Pi answers the aborted compaction only now.
    h.send(json!({"type":"response","id":compact["id"],"command":"compact","success":false,"error":"Compaction aborted"}));
    h.send(json!({"type":"agent_settled"}));
    loop {
        if let DriverEvent::TurnEnded {
            turn_id,
            stop_reason,
            error,
            ..
        } = h.event().await
        {
            assert_eq!(turn_id, "turn");
            assert_eq!(stop_reason, StopReason::EndTurn, "{error:?}");
            break;
        }
    }
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn a_follow_up_taken_back_after_a_stop_is_not_sent_again() {
    let mut h = Harness::start().await;
    h.ready().await;
    h.send(json!({"type":"agent_start"}));
    loop {
        if matches!(h.event().await, DriverEvent::RunState { idle: false }) {
            break;
        }
    }
    h.prompt();
    let prompt = h.wire().await;
    h.reply(&prompt, json!({"disposition":"queued"}));
    h.send(json!({"type":"queue_update","steering":[],"followUp":["hello"]}));
    h.send(json!({"type":"agent_settled"}));
    let take_back = h.wire_until("clear_queue").await;
    // The person stops before Pi hands the follow-up back.
    h.tx.send(DriverCommand::Interrupt).unwrap();
    let clear = h.wire_until("clear_queue").await;
    h.reply(&take_back, json!({"steering":[],"followUp":["hello"]}));
    h.reply(&clear, json!({"steering":[],"followUp":[]}));
    // Only the abort follows: the stopped message never runs.
    let abort = h.wire().await;
    assert_eq!(abort["type"], "abort");
    h.reply(&abort, json!({}));
    loop {
        if let DriverEvent::TurnEnded { stop_reason, .. } = h.event().await {
            assert_eq!(stop_reason, StopReason::Cancelled);
            break;
        }
    }
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn a_follow_up_pi_reads_in_its_run_ends_with_that_run() {
    let mut h = Harness::start().await;
    h.ready().await;
    h.send(json!({"type":"agent_start"}));
    loop {
        if matches!(h.event().await, DriverEvent::RunState { idle: false }) {
            break;
        }
    }
    h.prompt();
    let prompt = h.wire().await;
    h.reply(&prompt, json!({"disposition":"queued"}));
    h.send(json!({"type":"queue_update","steering":[],"followUp":["hello"]}));
    h.send(json!({"type":"queue_update","steering":[],"followUp":[]}));
    h.send(json!({"type":"agent_settled"}));
    loop {
        if let DriverEvent::TurnEnded { stop_reason, .. } = h.event().await {
            assert_eq!(stop_reason, StopReason::EndTurn);
            break;
        }
    }
    for _ in 0..4 {
        let query = h.wire().await;
        assert_ne!(query["type"], "clear_queue");
        assert_ne!(query["type"], "prompt");
        h.answer(&query);
    }
    h.stop().await;
}

#[tokio::test(start_paused = true)]
async fn an_editor_is_a_question_and_an_empty_answer_keeps_its_text() {
    let mut h = Harness::start().await;
    h.ready().await;
    h.send(json!({"type":"extension_ui_request","id":"e","method":"editor","title":"Commit message","prefill":"Fix the build"}));
    loop {
        if let DriverEvent::UiRequest { request, .. } = h.event().await {
            assert!(
                matches!(request.prompt, ghost_protocol::UiPrompt::Input { message, .. } if message.contains("Fix the build"))
            );
            break;
        }
    }
    h.tx.send(DriverCommand::RespondUi {
        request_id: "e".into(),
        answer: Some(ghost_protocol::UiAnswer::Input {
            text: String::new(),
        }),
    })
    .unwrap();
    assert_eq!(
        h.wire().await,
        json!({"type":"extension_ui_response","id":"e","value":"Fix the build"})
    );
    h.stop().await;
}

#[cfg(feature = "replay")]
async fn replay_events(name: &str, source: &str) -> Vec<DriverEvent> {
    let fixture = crate::replay::Fixture::parse(name, source).unwrap();
    let report = crate::replay::run(&fixture).await;
    assert!(report.mismatches.is_empty(), "{:?}", report.mismatches);
    report
        .events
        .iter()
        .cloned()
        .map(|v| serde_json::from_value(v).unwrap())
        .collect()
}

#[cfg(feature = "replay")]
#[tokio::test(start_paused = true)]
async fn pinned_protocol_fixture_replays_without_envelope_or_contract_mismatches() {
    let events = replay_events(
        "pi-basic",
        include_str!("../../../../docs/spikes/pi-rpc/fixtures/basic.jsonl"),
    )
    .await;
    let ended: Vec<_> = events
        .iter()
        .filter_map(|event| {
            if let DriverEvent::TurnEnded {
                usage, stop_reason, ..
            } = event
            {
                Some((usage, stop_reason))
            } else {
                None
            }
        })
        .collect();
    assert_eq!(ended.len(), 1);
    assert_eq!(*ended[0].1, StopReason::EndTurn);
    assert_eq!(ended[0].0.as_ref().unwrap().input_tokens, 3);
    let text: String = events
        .iter()
        .filter_map(|event| {
            if let DriverEvent::Event {
                event: ghost_protocol::GhostEvent::MessageDelta { text, .. },
                ..
            } = event
            {
                Some(text.as_str())
            } else {
                None
            }
        })
        .collect();
    assert_eq!(text, "ok");
}

#[cfg(feature = "replay")]
#[tokio::test(start_paused = true)]
async fn thinking_tool_replay_preserves_one_thought_tool_and_final_result() {
    use ghost_protocol::{GhostEvent, ToolContent, ToolStatus};
    let events = replay_events(
        "pi-thinking-tool",
        include_str!("../../../../docs/spikes/pi-rpc/fixtures/thinking-tool.jsonl"),
    )
    .await;
    let mut thought = String::new();
    let mut text = String::new();
    let mut completed_thoughts = 0;
    let mut tools = 0;
    let mut final_tool = None;
    let mut turns = 0;
    for event in events {
        match event {
            DriverEvent::Event { event, .. } => match event {
                GhostEvent::ThoughtDelta { text, .. } => thought.push_str(&text),
                GhostEvent::ThoughtCompleted { .. } => completed_thoughts += 1,
                GhostEvent::MessageDelta { text: delta, .. } => text.push_str(&delta),
                GhostEvent::ToolCall(tool) => {
                    tools += 1;
                    assert_eq!(tool.tool_call_id, "tool-read-1");
                }
                GhostEvent::ToolUpdate(update) if update.status == Some(ToolStatus::Completed) => {
                    final_tool = update.content;
                }
                _ => {}
            },
            DriverEvent::TurnEnded {
                usage, stop_reason, ..
            } => {
                turns += 1;
                assert_eq!(stop_reason, StopReason::EndTurn);
                let usage = usage.unwrap();
                assert_eq!(
                    (
                        usage.input_tokens,
                        usage.output_tokens,
                        usage.cache_read_tokens
                    ),
                    (8, 4, Some(5))
                );
            }
            _ => {}
        }
    }
    assert_eq!(thought, "Inspect the file.");
    assert_eq!(completed_thoughts, 1);
    assert_eq!(text, "ok");
    assert_eq!((tools, turns), (1, 1));
    assert!(
        matches!(final_tool.as_deref(), Some([ToolContent::Text { text, .. }]) if text == "complete file")
    );
}

#[cfg(feature = "replay")]
#[tokio::test(start_paused = true)]
async fn interrupted_dialog_replay_withdraws_before_ending_and_keeps_partial_text() {
    use ghost_protocol::GhostEvent;
    let events = replay_events(
        "pi-interrupted-dialog",
        include_str!("../../../../docs/spikes/pi-rpc/fixtures/interrupted-dialog.jsonl"),
    )
    .await;
    let request = events
        .iter()
        .position(|event| matches!(event, DriverEvent::UiRequest { .. }))
        .unwrap();
    let withdrawn = events.iter().position(|event| matches!(event, DriverEvent::UiWithdrawn { request_id } if request_id == "dialog-1")).unwrap();
    let ended = events
        .iter()
        .position(|event| {
            matches!(
                event,
                DriverEvent::TurnEnded {
                    stop_reason: StopReason::Cancelled,
                    ..
                }
            )
        })
        .unwrap();
    assert!(request < withdrawn && withdrawn < ended);
    assert_eq!(
        events
            .iter()
            .filter(|event| matches!(event, DriverEvent::TurnEnded { .. }))
            .count(),
        1
    );
    let text: String = events
        .iter()
        .filter_map(|event| match event {
            DriverEvent::Event {
                event: GhostEvent::MessageDelta { text, .. },
                ..
            } => Some(text.as_str()),
            _ => None,
        })
        .collect();
    assert_eq!(text, "partial");
}
