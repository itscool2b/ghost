//! A project's variables reach an agent other than Claude Code in its process's environment: after a
//! change it starts again before its next message, resuming its session, and that message goes to
//! the new start (docs/project-environment.md).

use super::*;
use crate::agent_accounts::TokenVault;
use crate::chatstore::QueuedRow;
use crate::project_env::{MemoryVault, ProjectEnv};
use ghost_drivers::driver::{LoggedCommand, ResumeOutcome};
use ghost_drivers::testing::ScriptHandle;
use ghost_protocol::PromptPart;
use ghost_protocol::project_env::ProjectEnvInput;
use ghost_protocol::workspace::{ProjectChatCreate, ProjectCreate, ProjectInput};

/// Each start's value of `CHECK` and the session it resumed.
type Starts = Arc<Mutex<Vec<(Option<String>, Option<String>)>>>;

struct Recording {
    inner: Arc<dyn DriverFactory>,
    starts: Starts,
}

struct RecordingDriver {
    inner: Box<dyn AgentDriver>,
    starts: Starts,
}

impl DriverFactory for Recording {
    fn create(&self, kind: ghost_protocol::DriverKind) -> Box<dyn AgentDriver> {
        Box::new(RecordingDriver {
            inner: self.inner.create(kind),
            starts: Arc::clone(&self.starts),
        })
    }
}

impl AgentDriver for RecordingDriver {
    fn run(self: Box<Self>, ctx: DriverContext) -> BoxFuture<'static, DriverExit> {
        let check = ctx
            .setup
            .launch
            .set_env
            .iter()
            .find(|(name, _)| name == "CHECK")
            .map(|(_, value)| value.to_string_lossy().into_owned());
        lock(&self.starts).push((check, ctx.setup.resume.clone()));
        self.inner.run(ctx)
    }
}

/// A chat in a project whose secret `CHECK` is `value`, its agent ready, and what it shows.
struct Setup {
    rig: Rig,
    project: String,
    chat: String,
    sink: Arc<Sink>,
    starts: Starts,
}

async fn project_chat(drivers: Vec<ScriptedDriver>, value: &str) -> Setup {
    let starts = Starts::default();
    let rig = rig_with(
        Arc::new(Recording {
            inner: ghost_drivers::testing::ScriptedDriverFactory::new(drivers),
            starts: Arc::clone(&starts),
        }),
        WriterConfig::STANDARD,
        Knobs::STANDARD,
    );
    let vault: Arc<dyn TokenVault> = Arc::new(MemoryVault::default());
    rig.manager
        .set_project_env_keys(Some(Arc::new(ProjectEnv::open(
            &rig.profile.dir,
            Ok(vault),
        ))));
    let project = rig
        .manager
        .project_create(ProjectCreate {
            project: ProjectInput {
                name: "Variables".into(),
                color: None,
                default_agent: None,
                default_model: None,
            },
            folder: rig.folder.to_string_lossy().into_owned(),
        })
        .await
        .expect("project");
    rig.manager
        .set_project_env(&project.id, check(value))
        .await
        .expect("first value");
    let chat = rig
        .manager
        .chat_project_create(ProjectChatCreate {
            agent_id: "mock".into(),
            folder_id: project.folders[0].id.clone(),
            allow_busy_folder: false,
        })
        .await
        .expect("chat")
        .chat;
    status(&rig, &chat.id, SessionStatus::Ready).await;
    let sink = Arc::new(Sink::default());
    rig.manager
        .attach(&chat.id, sink.clone())
        .await
        .expect("attach");
    Setup {
        rig,
        project: project.id,
        chat: chat.id,
        sink,
        starts,
    }
}

fn ready(native: &str, resumed: ResumeOutcome) -> Step {
    let mut step = ready_step(native);
    if let Step::Emit(DriverEvent::Ready(info)) = &mut step {
        info.capabilities.resume = true;
        info.resumed = resumed;
    }
    step
}

fn end_turn(stop_reason: StopReason) -> Step {
    Step::EndTurn {
        stop_reason,
        usage: None,
        error: None,
    }
}

fn check(value: &str) -> Vec<ProjectEnvInput> {
    vec![ProjectEnvInput {
        name: "CHECK".into(),
        value: value.into(),
        secret: true,
    }]
}

/// A secret's value, built at run time so no scanner takes it for a real credential.
fn secret(word: &str) -> String {
    [word, "only", "for", "this", "test"].join("-")
}

fn prompts(handle: &ScriptHandle) -> usize {
    handle
        .commands()
        .iter()
        .filter(|command| matches!(command, LoggedCommand::Prompt { .. }))
        .count()
}

/// A prompt's text parts, the note about the variables included.
fn words(command: &LoggedCommand) -> String {
    let LoggedCommand::Prompt { parts, .. } = command else {
        panic!("a prompt, got {command:?}");
    };
    parts
        .iter()
        .filter_map(|part| match part {
            PromptPart::Text { text } => Some(text.as_str()),
            _ => None,
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn turns_ended(sink: &Sink) -> usize {
    lock(&sink.frames)
        .iter()
        .flat_map(|frame| &frame.events)
        .filter(|event| matches!(event, GhostEvent::TurnEnded { .. }))
        .count()
}

/// The stored queue, in order.
async fn stored(rig: &Rig, chat: &str) -> Vec<QueuedRow> {
    let (reply, answer) = tokio::sync::oneshot::channel();
    let chat = chat.to_owned();
    rig.store.with_store(move |store| {
        let rows = crate::chatstore::rows::queued(store.conn(), &chat).expect("queued rows");
        let _ = reply.send(rows);
    });
    answer.await.expect("stored queue")
}

#[tokio::test]
async fn a_changed_variable_starts_the_agent_again_before_its_next_message() {
    let (old, new) = (secret("first"), secret("second"));
    let (first, h1) = ScriptedDriver::new(vec![
        ready("native-env", ResumeOutcome::New),
        Step::Expect(CommandMatch::Prompt),
        end_turn(StopReason::EndTurn),
        Step::Expect(CommandMatch::Shutdown),
        Step::Exit(DriverExit::Closed),
    ]);
    let (second, h2) = ScriptedDriver::new(vec![
        ready("native-env", ResumeOutcome::Resumed),
        Step::Expect(CommandMatch::Prompt),
        delta(&format!("It was {old}, now {new}.")),
        end_turn(StopReason::EndTurn),
        Step::Expect(CommandMatch::Prompt),
        end_turn(StopReason::EndTurn),
        Step::Expect(CommandMatch::Shutdown),
        Step::Exit(DriverExit::Closed),
    ]);
    let Setup {
        rig,
        project,
        chat,
        sink,
        starts,
    } = project_chat(vec![first, second], &old).await;

    // A message before any change goes to the agent as it is.
    let ack = rig.manager.send(&chat, "one".into()).await.expect("one");
    assert!(!ack.queued, "an idle agent takes a message at once");
    tokio::time::timeout(Duration::from_secs(30), h1.wait_for(CommandMatch::Prompt))
        .await
        .expect("the first message reached the agent");
    eventually("the first turn ended", || turns_ended(&sink) == 1).await;

    // The change itself starts nothing: the agent is idle and nobody asked it anything.
    rig.manager
        .set_project_env(&project, check(&new))
        .await
        .expect("second value");
    assert_eq!(lock(&starts).len(), 1, "a change alone restarts nothing");

    // The next message starts it again first, resuming its session, and goes to the new start.
    let ack = rig.manager.send(&chat, "two".into()).await.expect("two");
    assert!(
        ack.queued,
        "it waits while the agent starts again, rather than going to the old process"
    );
    let sent = tokio::time::timeout(Duration::from_secs(30), h2.wait_for(CommandMatch::Prompt))
        .await
        .expect("the next message reached the new start");
    assert!(words(&sent).contains("two"), "{}", words(&sent));
    assert_eq!(
        prompts(&h1),
        1,
        "the old process never got the next message"
    );
    assert!(
        h1.commands().contains(&LoggedCommand::Shutdown),
        "the old process was stopped"
    );
    assert_eq!(
        *lock(&starts),
        vec![
            (Some(old.clone()), None),
            (Some(new.clone()), Some("native-env".into())),
        ],
        "the new start has the new value and resumes the session"
    );

    // The old value stays hidden as well as the new one: the agent had it and has read it.
    eventually("the second turn ended", || turns_ended(&sink) == 2).await;
    let said: String = lock(&sink.frames)
        .iter()
        .flat_map(|frame| &frame.events)
        .filter_map(|event| match event {
            GhostEvent::MessageDelta { text, .. } => Some(text.as_str()),
            _ => None,
        })
        .collect();
    assert_eq!(said, "It was [secret CHECK], now [secret CHECK].");
    let frames = serde_json::to_string(&*lock(&sink.frames)).expect("frames");
    assert!(
        !frames.contains(&old) && !frames.contains(&new),
        "no frame holds either value"
    );

    // Once it has them, a message goes straight to it again.
    let ack = rig
        .manager
        .send(&chat, "three".into())
        .await
        .expect("three");
    assert!(!ack.queued, "the agent started with the current values");
    eventually("the third message reached the new start", || {
        prompts(&h2) == 2
    })
    .await;
    assert_eq!(lock(&starts).len(), 2, "nothing started a third time");
    rig.manager.shutdown_all(Duration::from_secs(5)).await;
}

/// Prompts the person held stay held through a start for changed variables: only the one they
/// sent on goes, to the new start.
#[tokio::test]
async fn a_start_for_changed_variables_keeps_held_prompts_held() {
    let (old, new) = (secret("first"), secret("second"));
    let (first, h1) = ScriptedDriver::new(vec![
        ready("native-held", ResumeOutcome::New),
        Step::Expect(CommandMatch::Prompt),
        Step::Expect(CommandMatch::Interrupt),
        end_turn(StopReason::Cancelled),
        Step::Expect(CommandMatch::Shutdown),
        Step::Exit(DriverExit::Closed),
    ]);
    let (second, h2) = ScriptedDriver::new(vec![
        ready("native-held", ResumeOutcome::Resumed),
        Step::Expect(CommandMatch::Prompt),
        end_turn(StopReason::EndTurn),
        Step::Expect(CommandMatch::Shutdown),
        Step::Exit(DriverExit::Closed),
    ]);
    let Setup {
        rig,
        project,
        chat,
        sink,
        starts,
    } = project_chat(vec![first, second], &old).await;

    // A prompt queued behind a running turn, held when the person stops that turn.
    rig.manager.send(&chat, "work".into()).await.expect("work");
    tokio::time::timeout(Duration::from_secs(30), h1.wait_for(CommandMatch::Prompt))
        .await
        .expect("the first message reached the agent");
    let held = rig.manager.send(&chat, "held".into()).await.expect("held");
    assert!(held.queued);
    rig.manager.interrupt(&chat).await.expect("interrupt");
    eventually("the turn ended", || turns_ended(&sink) == 1).await;
    status(&rig, &chat, SessionStatus::Ready).await;

    // After a change, a new prompt waits behind the held one, and the person sends it on.
    rig.manager
        .set_project_env(&project, check(&new))
        .await
        .expect("second value");
    let later = rig
        .manager
        .send(&chat, "later".into())
        .await
        .expect("later");
    assert!(later.queued, "it waits behind the held prompt");
    rig.manager
        .send_now(&chat, &later.prompt_id)
        .await
        .expect("send now");

    let sent = tokio::time::timeout(Duration::from_secs(30), h2.wait_for(CommandMatch::Prompt))
        .await
        .expect("the prompt sent on reached the new start");
    assert!(words(&sent).contains("later"), "{}", words(&sent));
    assert!(!words(&sent).contains("held"), "{}", words(&sent));
    assert_eq!(prompts(&h1), 1, "the old process got only the first");
    assert_eq!(
        *lock(&starts),
        vec![
            (Some(old.clone()), None),
            (Some(new.clone()), Some("native-held".into())),
        ]
    );
    eventually("the sent prompt's turn ended", || turns_ended(&sink) == 2).await;
    let deadline = tokio::time::Instant::now() + Duration::from_secs(30);
    let rows = loop {
        let rows = stored(&rig, &chat).await;
        if rows.len() == 1 || tokio::time::Instant::now() > deadline {
            break rows;
        }
        tokio::time::sleep(Duration::from_millis(5)).await;
    };
    assert_eq!(rows.len(), 1, "{rows:?}");
    assert_eq!(rows[0].id, held.prompt_id);
    assert!(
        rows[0].held,
        "the held prompt is still the person's to send"
    );
    assert_eq!(prompts(&h2), 1, "nothing else went to the agent");
    rig.manager.shutdown_all(Duration::from_secs(5)).await;
}
