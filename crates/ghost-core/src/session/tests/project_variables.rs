//! A project's variables reach an agent other than Claude Code in its process's environment: after a
//! change it starts again before its next message, resuming its session, and that message goes to
//! the new start (docs/project-environment.md).

use super::*;
use crate::agent_accounts::TokenVault;
use crate::project_env::{MemoryVault, ProjectEnv};
use ghost_drivers::driver::{LoggedCommand, ResumeOutcome};
use ghost_drivers::testing::ScriptHandle;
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

fn ready(native: &str, resumed: ResumeOutcome) -> Step {
    let mut step = ready_step(native);
    if let Step::Emit(DriverEvent::Ready(info)) = &mut step {
        info.capabilities.resume = true;
        info.resumed = resumed;
    }
    step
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

fn turns_ended(sink: &Sink) -> usize {
    lock(&sink.frames)
        .iter()
        .flat_map(|frame| &frame.events)
        .filter(|event| matches!(event, GhostEvent::TurnEnded { .. }))
        .count()
}

#[tokio::test]
async fn a_changed_variable_starts_the_agent_again_before_its_next_message() {
    let (old, new) = (secret("first"), secret("second"));
    let (first, h1) = ScriptedDriver::new(vec![
        ready("native-env", ResumeOutcome::New),
        Step::Expect(CommandMatch::Prompt),
        Step::EndTurn {
            stop_reason: StopReason::EndTurn,
            usage: None,
            error: None,
        },
        Step::Expect(CommandMatch::Shutdown),
    ]);
    let (second, h2) = ScriptedDriver::new(vec![
        ready("native-env", ResumeOutcome::Resumed),
        Step::Expect(CommandMatch::Prompt),
        delta(&format!("It was {old}, now {new}.")),
        Step::EndTurn {
            stop_reason: StopReason::EndTurn,
            usage: None,
            error: None,
        },
        Step::Expect(CommandMatch::Prompt),
        Step::EndTurn {
            stop_reason: StopReason::EndTurn,
            usage: None,
            error: None,
        },
        Step::Expect(CommandMatch::Shutdown),
    ]);
    let starts = Starts::default();
    let rig = rig_with(
        Arc::new(Recording {
            inner: ghost_drivers::testing::ScriptedDriverFactory::new(vec![first, second]),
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
        .set_project_env(&project.id, check(&old))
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

    // A message before any change goes to the agent as it is.
    let ack = rig.manager.send(&chat.id, "one".into()).await.expect("one");
    assert!(!ack.queued, "an idle agent takes a message at once");
    tokio::time::timeout(Duration::from_secs(30), h1.wait_for(CommandMatch::Prompt))
        .await
        .expect("the first message reached the agent");
    eventually("the first turn ended", || turns_ended(&sink) == 1).await;

    // The change itself starts nothing: the agent is idle and nobody asked it anything.
    rig.manager
        .set_project_env(&project.id, check(&new))
        .await
        .expect("second value");
    assert_eq!(lock(&starts).len(), 1, "a change alone restarts nothing");

    // The next message starts it again first, resuming its session, and goes to the new start.
    let ack = rig.manager.send(&chat.id, "two".into()).await.expect("two");
    assert!(
        ack.queued,
        "it waits while the agent starts again, rather than going to the old process"
    );
    tokio::time::timeout(Duration::from_secs(30), h2.wait_for(CommandMatch::Prompt))
        .await
        .expect("the next message reached the new start");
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
        .send(&chat.id, "three".into())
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
