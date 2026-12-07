//! A project's variables (docs/project-environment.md) for its page, for the starts of its chats'
//! agents, and for the agent terminal. Values are opened on blocking workers, only here, and only
//! for this device: no remote call and no agent tool reads or writes them.

use super::actor::{ChatMsg, storage_error};
use super::{SessionError, SessionManager, lock};
use crate::chatstore::ChatStore;
use crate::chatstore::project_env::{Command, Reply};
use crate::project_env::{
    ChatEnv, EnvError, MAX_BYTES, MAX_VARS, OpenVar, ProjectEnv, SealedVar, check_name,
    check_value, env_script,
};
use crate::time::now_millis;
use ghost_process::{LaunchSpec, ResolvedEnv};
use ghost_protocol::project_env::{ProjectEnvEntry, ProjectEnvInput, ProjectEnvironment};
use std::collections::{BTreeMap, BTreeSet};
use std::ffi::OsString;
use std::path::PathBuf;
use std::sync::Arc;

const UNAVAILABLE: &str = "Project variables are not available in this build.";
/// Where Claude Code reads a script before each command.
const CLAUDE_ENV_FILE: &str = "CLAUDE_ENV_FILE";

/// What an agent's start was given, for telling later changes apart.
#[derive(Debug, Clone, Default)]
pub(crate) struct AppliedEnv {
    pub(crate) fingerprint: String,
    pub(crate) names: BTreeMap<String, bool>,
    /// Claude Code's script: changes reach its commands through it at once.
    pub(crate) script: Option<Script>,
    /// Hides the project's secret values in what the chat shows and keeps.
    pub(crate) masker: crate::project_env::Masker,
    /// The same values for the protocol log's redactor, handed over once the start is adopted.
    pub(crate) log_secrets: LogSecrets,
}

/// Secret values on their way to the protocol log's redactor. Never printed.
#[derive(Clone, Default)]
pub(crate) struct LogSecrets(pub(crate) Vec<zeroize::Zeroizing<String>>);

impl std::fmt::Debug for LogSecrets {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "LogSecrets({})", self.0.len())
    }
}

impl LogSecrets {
    pub(crate) fn of(env: &ChatEnv) -> LogSecrets {
        LogSecrets(env.secrets().into_iter().map(|(_, value)| value).collect())
    }

    /// The values as the redactor takes them.
    pub(crate) fn plain(&self) -> Vec<String> {
        self.0
            .iter()
            .map(|value| value.as_str().to_owned())
            .collect()
    }
}

/// A chat's `CLAUDE_ENV_FILE` and the values it reads ([`crate::project_env::env_stub`]).
#[derive(Debug, Clone)]
pub(crate) struct Script {
    /// `CLAUDE_ENV_FILE`: written once, as the agent starts.
    pub(crate) path: PathBuf,
    /// The variables, written again on every change.
    pub(crate) values: PathBuf,
    /// The person's own script, which ours reads first.
    pub(crate) own: Option<PathBuf>,
    /// One write at a time, and only the newest: a change counts up, and a write that finds a
    /// newer count leaves the file to the newer one.
    pub(crate) generation: Arc<std::sync::atomic::AtomicU64>,
    pub(crate) writing: Arc<tokio::sync::Mutex<()>>,
}

fn env_error(error: EnvError) -> SessionError {
    SessionError::OptionInvalid(error.to_string())
}

fn unexpected() -> SessionError {
    SessionError::Internal("the project variables answered out of turn".into())
}

/// Opens `sealed` on a blocking worker.
async fn open(
    keys: Arc<ProjectEnv>,
    project_id: String,
    sealed: Vec<SealedVar>,
) -> Result<Vec<OpenVar>, EnvError> {
    tokio::task::spawn_blocking(move || keys.open_vars(&project_id, sealed))
        .await
        .unwrap_or_else(|_| Err(EnvError::Vault("Reading the variables stopped.".into())))
}

/// A chat's project and its readable variables, opened for one start or one command.
pub(crate) async fn chat_env(
    store: &ChatStore,
    keys: Option<Arc<ProjectEnv>>,
    chat_id: &str,
) -> Result<ChatEnv, String> {
    let Some(keys) = keys else {
        return Ok(ChatEnv::default());
    };
    let (project_id, sealed) = match store
        .project_env(Command::ForChat(chat_id.to_owned()))
        .await
        .map_err(|error| storage_error(&error).to_string())?
    {
        Reply::ForChat { project_id, vars } => (project_id, vars),
        _ => return Err(unexpected().to_string()),
    };
    let Some(project) = project_id.clone() else {
        return Ok(ChatEnv::default());
    };
    if sealed.is_empty() {
        return Ok(ChatEnv::new(project_id, Vec::new()));
    }
    let vars = open(keys, project, sealed)
        .await
        .map_err(|error| error.to_string())?;
    Ok(ChatEnv::new(project_id, vars))
}

/// Gives a start its project's variables: Claude Code on this computer through its script, read
/// before each of its commands, so a change reaches it at once; every other agent in its process's
/// environment, sign-in names left out ([`crate::project_env::AGENT_SIGN_IN`]).
pub(crate) async fn apply(
    env: &ChatEnv,
    keys: Option<&Arc<ProjectEnv>>,
    resolved: &ResolvedEnv,
    mut launch: LaunchSpec,
    agent: &str,
    native: bool,
    chat_id: &str,
) -> Result<(LaunchSpec, AppliedEnv), String> {
    let mut applied = AppliedEnv {
        fingerprint: env.fingerprint(),
        names: env.names(),
        script: None,
        masker: crate::project_env::Masker::new(env),
        log_secrets: LogSecrets::of(env),
    };
    let scripts = keys.map(|keys| keys.scripts().to_path_buf());
    match scripts {
        Some(scripts) if agent == "claude" && native => {
            // Files of their own for each start: removing a session's never touches the next one's.
            let stem = format!("{}-{}", file_safe(chat_id), uuid::Uuid::now_v7().simple());
            let own = resolved
                .vars
                .get(&ghost_process::EnvKey::from(CLAUDE_ENV_FILE))
                .map(PathBuf::from)
                .filter(|own| own.parent() != Some(scripts.as_path()));
            let script = Script {
                path: scripts.join(format!("{stem}.sh")),
                values: scripts.join(format!("{stem}.values.sh")),
                own,
                generation: Arc::default(),
                writing: Arc::default(),
            };
            write_script(&script, env, &BTreeSet::new()).await?;
            write_stub(&script).await?;
            launch.set_env.retain(|(name, _)| {
                ghost_process::EnvKey::from(name.as_os_str())
                    != ghost_process::EnvKey::from(CLAUDE_ENV_FILE)
            });
            launch.set_env.push((
                CLAUDE_ENV_FILE.into(),
                OsString::from(script.path.to_string_lossy().replace('\\', "/")),
            ));
            applied.script = Some(script);
        }
        _ => launch.set_env.extend(env.launch_vars()),
    }
    Ok((launch, applied))
}

/// Writes a chat's variables whole, so Claude Code never reads half of them. `gone`: names an
/// earlier script set that this one no longer does.
pub(crate) async fn write_script(
    script: &Script,
    env: &ChatEnv,
    gone: &BTreeSet<String>,
) -> Result<(), String> {
    let text = env_script(env, script.own.as_deref(), gone);
    write_owner_only(script.values.clone(), text).await
}

/// Writes `CLAUDE_ENV_FILE` itself, which only reads the variables' script: Claude Code keeps its
/// text for the whole session ([`crate::project_env::env_stub`]).
async fn write_stub(script: &Script) -> Result<(), String> {
    let text = zeroize::Zeroizing::new(crate::project_env::env_stub(&script.values));
    write_owner_only(script.path.clone(), text).await
}

/// Writes `text` to `path` at once, readable by this user only.
async fn write_owner_only(path: PathBuf, text: zeroize::Zeroizing<String>) -> Result<(), String> {
    tokio::task::spawn_blocking(move || {
        if let Some(dir) = path.parent() {
            owner_only_dir(dir)?;
        }
        crate::fsutil::write_atomic(&path, text.as_bytes()).map_err(std::io::Error::other)?;
        owner_only_file(&path)
    })
    .await
    .map_err(|_| "Writing the agent's variables stopped.".to_owned())?
    .map_err(|_| "The project's variables could not be written for the agent.".to_owned())
}

/// The scripts' folder, readable by this user only. On Windows the profile's folder already is
/// (it is under the user's own AppData); on macOS and Linux a home folder may not be.
fn owner_only_dir(dir: &std::path::Path) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt as _;
        std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700))?;
    }
    Ok(())
}

fn owner_only_file(path: &std::path::Path) -> std::io::Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt as _;
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))?;
    }
    #[cfg(not(unix))]
    let _ = path;
    Ok(())
}

/// Claude Code's script holds the project's values only while its session runs: it goes when the
/// session ends, after a write in progress; a write still waiting leaves it gone.
pub(crate) fn remove_script(script: Script, rt: &tokio::runtime::Handle) {
    script
        .generation
        .fetch_add(1, std::sync::atomic::Ordering::AcqRel);
    rt.spawn(async move {
        let _turn = script.writing.lock().await;
        script
            .generation
            .fetch_add(1, std::sync::atomic::Ordering::AcqRel);
        let (path, values) = (script.path.clone(), script.values.clone());
        let _ = tokio::task::spawn_blocking(move || {
            let _ = std::fs::remove_file(path);
            let _ = std::fs::remove_file(values);
        })
        .await;
    });
}

/// Removes every chat's script: at start, before any agent runs, and at quit.
pub fn sweep_scripts(keys: &ProjectEnv) {
    let Ok(entries) = std::fs::read_dir(keys.scripts()) else {
        return;
    };
    for entry in entries.flatten() {
        let _ = std::fs::remove_file(entry.path());
    }
}

/// A chat id as a file name: ids are UUIDs, but nothing outside the folder is ever named.
fn file_safe(chat_id: &str) -> String {
    chat_id
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' {
                c
            } else {
                '_'
            }
        })
        .take(80)
        .collect()
}

impl SessionManager {
    /// Gives the profile's key for project variables. Without one (tests, the CLI) projects keep
    /// none, and agents start without them.
    pub fn set_project_env_keys(&self, keys: Option<Arc<ProjectEnv>>) {
        if let Some(keys) = &keys {
            sweep_scripts(keys);
        }
        *lock(&self.shared().project_env) = keys;
    }

    /// A project's variables as its page shows them: secrets without their values.
    pub async fn project_env(&self, project_id: &str) -> Result<ProjectEnvironment, SessionError> {
        let sealed = match self
            .deps()
            .store
            .project_env(Command::List(project_id.to_owned()))
            .await
            .map_err(|error| storage_error(&error))?
        {
            Reply::Vars(Some(vars)) => vars,
            Reply::Vars(None) => {
                return Err(SessionError::Organization(
                    "This project is no longer here.".into(),
                ));
            }
            _ => return Err(unexpected()),
        };
        let keys = self.shared().project_env();
        let unavailable = match &keys {
            Some(keys) => keys.unavailable(),
            None => Some(UNAVAILABLE.into()),
        };
        let opened = match keys {
            Some(keys) if unavailable.is_none() => open(keys, project_id.to_owned(), sealed)
                .await
                .map_err(env_error)?,
            _ => sealed
                .into_iter()
                .map(|var| OpenVar {
                    name: var.name,
                    secret: var.secret,
                    value: None,
                    updated_at: var.updated_at,
                })
                .collect(),
        };
        Ok(ProjectEnvironment {
            project_id: project_id.to_owned(),
            entries: opened
                .into_iter()
                .map(|var| ProjectEnvEntry {
                    unreadable: var.value.is_none(),
                    value: if var.secret {
                        None
                    } else {
                        var.value.map(|value| value.to_string())
                    },
                    name: var.name,
                    secret: var.secret,
                    updated_at: var.updated_at,
                })
                .collect(),
            unavailable,
            max_entries: MAX_VARS as u32,
            max_bytes: MAX_BYTES as u32,
        })
    }

    /// Adds or replaces variables, all or none, then tells the project's running chats.
    pub async fn set_project_env(
        &self,
        project_id: &str,
        inputs: Vec<ProjectEnvInput>,
    ) -> Result<ProjectEnvironment, SessionError> {
        if inputs.is_empty() {
            return Err(SessionError::OptionInvalid("Add a variable first.".into()));
        }
        if inputs.len() > MAX_VARS {
            return Err(SessionError::OptionInvalid(format!(
                "A project holds at most {MAX_VARS} variables."
            )));
        }
        let current = self.project_env(project_id).await?;
        if let Some(why) = current.unavailable {
            return Err(SessionError::AgentUnavailable(why));
        }
        let mut seen: BTreeMap<String, &str> = BTreeMap::new();
        for input in &inputs {
            check_name(&input.name).map_err(SessionError::OptionInvalid)?;
            check_value(&input.name, &input.value).map_err(SessionError::OptionInvalid)?;
            let folded = input.name.to_ascii_uppercase();
            if let Some(earlier) = seen.insert(folded.clone(), &input.name) {
                return Err(SessionError::OptionInvalid(format!(
                    "{earlier} is listed twice. Keep one."
                )));
            }
            // Windows reads names without case: two that differ only in it would be one variable.
            if let Some(existing) = current
                .entries
                .iter()
                .find(|entry| entry.name.to_ascii_uppercase() == folded && entry.name != input.name)
            {
                return Err(SessionError::OptionInvalid(format!(
                    "{} is already set. Names that differ only in case are one variable on Windows, so use {} to replace it.",
                    existing.name, existing.name
                )));
            }
        }
        let Some(keys) = self.shared().project_env() else {
            return Err(SessionError::AgentUnavailable(UNAVAILABLE.into()));
        };
        let project = project_id.to_owned();
        let now = now_millis();
        let sealed = tokio::task::spawn_blocking(move || {
            inputs
                .iter()
                .map(|input| keys.seal(&project, &input.name, input.secret, &input.value, now))
                .collect::<Result<Vec<SealedVar>, EnvError>>()
        })
        .await
        .map_err(|_| SessionError::Internal("sealing the variables stopped".into()))?
        .map_err(env_error)?;
        match self
            .deps()
            .store
            .project_env(Command::Set {
                project_id: project_id.to_owned(),
                vars: sealed,
            })
            .await
            .map_err(|error| storage_error(&error))?
        {
            Reply::Done => {}
            Reply::Refused(why) => return Err(SessionError::OptionInvalid(why)),
            _ => return Err(unexpected()),
        }
        self.project_env_changed(project_id).await;
        self.project_env(project_id).await
    }

    /// Deletes a variable, then tells the project's running chats.
    pub async fn remove_project_env(
        &self,
        project_id: &str,
        name: &str,
    ) -> Result<ProjectEnvironment, SessionError> {
        match self
            .deps()
            .store
            .project_env(Command::Remove {
                project_id: project_id.to_owned(),
                name: name.to_owned(),
            })
            .await
            .map_err(|error| storage_error(&error))?
        {
            Reply::Done => {}
            Reply::Refused(why) => return Err(SessionError::OptionInvalid(why)),
            _ => return Err(unexpected()),
        }
        self.project_env_changed(project_id).await;
        self.project_env(project_id).await
    }

    /// Tells every running chat of the project its variables now, so Claude Code's script is
    /// written again at once and other agents get them before their next message.
    pub(crate) async fn project_env_changed(&self, project_id: &str) {
        let chats = match self
            .deps()
            .store
            .project_env(Command::Chats(project_id.to_owned()))
            .await
        {
            Ok(Reply::Chats(chats)) => chats,
            _ => return,
        };
        let running: Vec<_> = chats
            .iter()
            .filter_map(|chat| self.existing_actor(chat).map(|mailbox| (chat, mailbox)))
            .collect();
        let Some((first, _)) = running.first() else {
            return;
        };
        let env = match chat_env(&self.deps().store, self.shared().project_env(), first).await {
            Ok(env) => env,
            Err(error) => {
                tracing::warn!(project_id, %error, "the project's variables could not be read for its chats");
                return;
            }
        };
        for (_, mailbox) in running {
            let _ = mailbox.send(ChatMsg::ProjectEnvChanged { env: env.clone() });
        }
    }

    /// Tells one chat its project's variables: after it moved to another project.
    pub(crate) async fn chat_env_changed(&self, chat_id: &str) {
        let Some(mailbox) = self.existing_actor(chat_id) else {
            return;
        };
        if let Ok(env) = chat_env(&self.deps().store, self.shared().project_env(), chat_id).await {
            let _ = mailbox.send(ChatMsg::ProjectEnvChanged { env });
        }
    }

    /// A chat's variables for one command of the agent terminal: read at each command, so it
    /// always has the current values.
    pub async fn chat_command_env(&self, chat_id: &str) -> Result<ChatEnv, SessionError> {
        chat_env(&self.deps().store, self.shared().project_env(), chat_id)
            .await
            .map_err(SessionError::OptionInvalid)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_chat_id_never_names_a_file_outside_the_folder() {
        assert_eq!(file_safe("0193-ab"), "0193-ab");
        assert_eq!(file_safe("../x"), "___x");
        assert_eq!(file_safe(r"a\b/c"), "a_b_c");
    }
}
