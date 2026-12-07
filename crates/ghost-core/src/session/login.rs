//! Explicit vendor terminals: sign-in, account tokens and updates. No vendor command runs while
//! inspecting this plan; only the terminal the person starts runs it.
use super::workspace::{bounded, missing, usable};
use super::{SessionError, SessionManager};
use crate::chatstore::organization::OrganizationCommand;
use ghost_agents::maintenance::{
    MaintenanceCommand, MaintenanceError, check_unchanged, customize_command, login_command,
    token_command, update_command,
};
use ghost_process::{LaunchSpec, ProcessCwd, SpawnSpec};
use ghost_protocol::agents::AgentInstallation;
use ghost_protocol::workspace::WorkspaceFilter;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

impl SessionManager {
    /// Resolve only the already-detected native installation. The terminal owner must invoke this
    /// for an explicit user action, then launch the returned argv without shell interpolation.
    pub async fn prepare_login(&self, agent_id: &str) -> Result<SpawnSpec, SessionError> {
        let env = self.deps().env.get().await;
        self.prepare_vendor_terminal(agent_id, "sign-in", |installation| {
            login_command(installation, &env.vars)
        })
        .await
    }

    /// `claude setup-token` for an account added in Ghost: the browser sign-in that prints the
    /// token the person pastes into Add account. Like the sign-in, only an explicit Start runs it.
    pub async fn prepare_account_token(&self, agent_id: &str) -> Result<SpawnSpec, SessionError> {
        self.prepare_vendor_terminal(agent_id, "account token", token_command)
            .await
    }

    /// The agent's own update command (the one Update runs in the background), in a terminal the
    /// person watches: when the background update fails, its output and any prompt it asks show
    /// here instead of being lost. The same channel rules apply; nothing runs that Update would not.
    pub async fn prepare_agent_update(&self, agent_id: &str) -> Result<SpawnSpec, SessionError> {
        // The same command replaces the same files: it waits for working chats as Update does.
        self.refuse_update_while_working(agent_id).await?;
        let env = self.deps().env.get().await;
        let mut spec = self
            .prepare_vendor_terminal(agent_id, "update", |installation| {
                update_command(installation, &env.vars)
            })
            .await?;
        spec.launch.startup_timeout = Duration::from_secs(30);
        // The background update's failure is not the agent's news any more: this run is.
        self.deps().detector.forget_update(agent_id);
        Ok(spec)
    }

    /// The agent's own program, for Customize: what a person gets by typing its name in a
    /// terminal, in their home folder or, with `folder_id`, in one of a project's folders, where
    /// the agent's project-scoped MCP servers and plugins are kept. Detected again, as sign-in is,
    /// and not checked against a recorded identity: an agent that updated itself since detection
    /// still opens.
    pub async fn prepare_customize(
        &self,
        agent_id: &str,
        folder_id: Option<&str>,
    ) -> Result<SpawnSpec, SessionError> {
        if self.shared().is_shutting_down() {
            return Err(SessionError::ShuttingDown);
        }
        let detector = &self.deps().detector;
        if detector.agent(agent_id).is_none() {
            return Err(SessionError::UnknownAgent(agent_id.into()));
        }
        // The folder is checked before anything is detected: a refused one starts nothing.
        let project = match folder_id {
            Some(id) => Some(self.customize_folder(id).await?),
            None => None,
        };
        let (name, installation) = detector
            .fresh_installation(agent_id)
            .await
            .map_err(SessionError::AgentUnavailable)?;
        let env = self.deps().env.get().await;
        let command = customize_command(&installation, &env.vars)
            .map_err(|error| SessionError::AgentUnavailable(error.to_string()))?;
        let folder = match project {
            Some(folder) => folder,
            None => home(&env)?,
        };
        Ok(SpawnSpec {
            launch: LaunchSpec {
                label: name,
                program: command.program,
                args: command.args,
                cwd: ProcessCwd::Fixed(folder.clone()),
                set_env: command.set_env,
                daemons: Vec::new(),
                startup_timeout: Duration::from_secs(30),
            },
            folder,
            env,
            max_line_bytes: ghost_process::MAX_LINE_BYTES,
        })
    }

    /// The project folder Customize may start an agent in: one of the folders Ghost keeps for the
    /// person's projects, named by its ID, mapped on this device and a folder there now. The page
    /// never sends a path, so no folder outside Ghost's projects can be asked for.
    pub(super) async fn customize_folder(&self, folder_id: &str) -> Result<PathBuf, SessionError> {
        bounded(folder_id, "Folder ID", 128)?;
        let organization = self
            .organization(OrganizationCommand::Snapshot(WorkspaceFilter {
                include_archived: true,
                project_id: None,
            }))
            .await?;
        let folder = organization
            .projects
            .iter()
            .flat_map(|project| &project.folders)
            .find(|folder| folder.id == folder_id)
            .ok_or_else(missing)?;
        let path = PathBuf::from(usable(folder)?);
        if !path.is_absolute() {
            return Err(SessionError::Organization(
                "Locate this folder on this device.".into(),
            ));
        }
        // Read on its own thread within the folder check's short wait: a share that does not
        // answer refuses the start instead of holding the page.
        let shared = Arc::clone(self.shared());
        let wait = shared.knobs.folder_check_wait;
        let checked = path.clone();
        let present = tokio::time::timeout(
            wait,
            tokio::task::spawn_blocking(move || {
                shared.slow_disk(&checked);
                checked.is_dir()
            }),
        )
        .await;
        match present {
            Ok(Ok(true)) => Ok(path),
            Ok(Ok(false)) => Err(SessionError::Organization(format!(
                "{} is not on this computer any more.",
                path.display()
            ))),
            Ok(Err(_)) => Err(SessionError::Internal("Checking the folder failed.".into())),
            Err(_) => Err(SessionError::Organization(
                "This folder did not answer. Check that its drive or share is connected, then try again."
                    .into(),
            )),
        }
    }

    async fn prepare_vendor_terminal(
        &self,
        agent_id: &str,
        purpose: &str,
        command: impl FnOnce(&AgentInstallation) -> Result<MaintenanceCommand, MaintenanceError>,
    ) -> Result<SpawnSpec, SessionError> {
        if self.shared().is_shutting_down() {
            return Err(SessionError::ShuttingDown);
        }
        let detector = &self.deps().detector;
        if detector.agent(agent_id).is_none() {
            return Err(SessionError::UnknownAgent(agent_id.into()));
        }
        // Detected again, not read from the cache: a failed update or a settings change drops the
        // cached detection, and the terminal then refused to start until someone refreshed.
        let (name, installation) = detector
            .fresh_installation(agent_id)
            .await
            .map_err(SessionError::AgentUnavailable)?;
        let command = command(&installation)
            .map_err(|error| SessionError::AgentUnavailable(error.to_string()))?;
        let env = self.deps().env.get().await;
        let folder = home(&env)?;
        // This checks executable identity only, never credentials or vendor configuration.
        check_unchanged(&installation)
            .map_err(|error| SessionError::AgentUnavailable(error.to_string()))?;
        Ok(SpawnSpec {
            launch: LaunchSpec {
                label: format!("{name} {purpose}"),
                program: command.program,
                args: command.args,
                cwd: ProcessCwd::Fixed(folder.clone()),
                set_env: command.set_env,
                daemons: Vec::new(),
                startup_timeout: Duration::from_secs(15),
            },
            folder,
            env,
            max_line_bytes: ghost_process::MAX_LINE_BYTES,
        })
    }
}

/// The person's home folder, where an agent's own program starts.
fn home(env: &ghost_process::ResolvedEnv) -> Result<PathBuf, SessionError> {
    env.vars
        .get(&if cfg!(windows) { "USERPROFILE" } else { "HOME" }.into())
        .map(PathBuf::from)
        .filter(|path| path.is_absolute())
        .ok_or_else(|| SessionError::AgentUnavailable("The home folder is unavailable.".into()))
}
