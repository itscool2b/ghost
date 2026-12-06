//! Explicit vendor maintenance. No credential files are opened and auth output is never retained.
use std::ffi::OsString;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use ghost_process::{
    EnvKey, EnvMap, HelperEnv, HelperOutput, HelperSpec, LeftoverRegistry, ResolvedEnv,
    find_program, run_helper,
};
use ghost_protocol::agents::{AgentAuthStatus, AgentHost, AgentInstallation, InstallChannel};

use crate::installation::provider_namespace;

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum MaintenanceError {
    /// This agent's own update is already running or waiting its turn. Updates of different
    /// agents run side by side ([`update_lane`]), so this is only ever about the same agent.
    #[error("This agent is already updating.")]
    AlreadyRunning,
    /// The update waited its turn, and by then it should not run (a chat of the agent started
    /// working meanwhile, say). The text says why.
    #[error("{0}")]
    Refused(String),
    #[error(
        "The vendor update exited successfully, but the installed binary did not pass its version check."
    )]
    VerificationFailed,
    #[error("This installation does not have a supported vendor maintenance command.")]
    Unsupported,
    #[error("This copy is managed by {0}; update that application instead.")]
    Bundled(String),
    #[error("The installation changed since detection. Refresh agents and try again.")]
    Changed,
    #[error("The installation channel is unknown. Use the vendor's installer.")]
    UnknownChannel,
    #[error("The required {0} command is unavailable.")]
    MissingProgram(&'static str),
    #[error("The vendor maintenance command failed to start.")]
    SpawnFailed,
    #[error("The vendor maintenance command timed out.")]
    TimedOut,
    /// The app offers to run the same command in its own terminal, where its output shows.
    #[error("The vendor's command failed{}.", exit_code(.0))]
    Failed(Option<i32>),
}

fn exit_code(code: &Option<i32>) -> String {
    code.map_or_else(String::new, |code| format!(" with exit code {code}"))
}

/// A reviewed program and argument vector. Never concatenate it into a shell command.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MaintenanceCommand {
    pub program: PathBuf,
    pub args: Vec<OsString>,
    /// What the vendor's own launcher would have set (Pi's install root). Paths, never
    /// credentials.
    pub set_env: Vec<(OsString, OsString)>,
}

fn native(installation: &AgentInstallation) -> Result<&str, MaintenanceError> {
    if installation.host != AgentHost::Native {
        return Err(MaintenanceError::Unsupported);
    }
    Ok(provider_namespace(&installation.agent_id))
}

fn vendor(installation: &AgentInstallation, args: &[&str]) -> MaintenanceCommand {
    MaintenanceCommand {
        program: installation.launch_path.clone().into(),
        args: args.iter().map(OsString::from).collect(),
        set_env: Vec::new(),
    }
}

/// Only the supported vendor CLI checks are run. Unknown agents do not get a guessed command.
///
/// Pi checks one provider at a time: `pi auth check --provider <provider> --json --no-refresh`
/// (Pi 1.0.2 to 1.8.0, `pi auth --help`) for the provider Pi starts with ([`pi_provider`]). It
/// prints `ready` or `not_ready`, never the credential (that takes `--credentials`), and
/// `--no-refresh` keeps a background check from rewriting a sign-in Pi would refresh by itself.
pub fn auth_command(
    installation: &AgentInstallation,
    env: &EnvMap,
) -> Result<MaintenanceCommand, MaintenanceError> {
    match native(installation)? {
        "claude" => Ok(vendor(installation, &["auth", "status", "--json"])),
        "codex" => Ok(vendor(installation, &["login", "status"])),
        "pi" => {
            let provider = pi_provider(env).ok_or(MaintenanceError::Unsupported)?;
            package_command(
                installation,
                env,
                &[
                    "auth",
                    "check",
                    "--provider",
                    &provider,
                    "--json",
                    "--no-refresh",
                ],
            )
        }
        // OpenCode 1.x only (1.19.4: `opencode auth list`, "list providers and credentials"; 2.x
        // is not checked). It reads OpenCode's own credential store and the provider variables in
        // the environment and prints how many of each, with provider names, never a key.
        "opencode" if installation.agent_id == "opencode" => {
            package_command(installation, env, &["auth", "list"])
        }
        // Grok Build (1.0.100) has `grok login` and `grok logout` and no status command; a session
        // without a sign-in fails with ACP's own "Authentication required" (-32000), which the
        // chat already shows as its sign-in card. Hermes' `hermes auth status <provider>` needs a
        // provider read from Hermes' own config, and is not read-only: for some providers it
        // repairs pooled sign-ins and retries pending handoffs (hermes_cli/auth_commands.py,
        // v0.23.6). Ghost runs neither in the background.
        _ => Err(MaintenanceError::Unsupported),
    }
}

/// A command of an npm-installed agent run as its own launcher runs it: the package's bin (through
/// Node for a script) when the launch path is a shim, and for Pi its managed launcher with the
/// install root it sets. Never through a shell, so no argument reaches `cmd.exe`.
fn package_command(
    installation: &AgentInstallation,
    env: &EnvMap,
    args: &[&str],
) -> Result<MaintenanceCommand, MaintenanceError> {
    let crate::npm_entry::Command {
        program,
        mut prefix,
        set_env,
    } = crate::npm_entry::command(
        &installation.agent_id,
        std::path::Path::new(&installation.launch_path),
        env,
    )
    .map_err(|_| MaintenanceError::Unsupported)?;
    prefix.extend(args.iter().map(OsString::from));
    Ok(MaintenanceCommand {
        program,
        args: prefix,
        set_env,
    })
}

/// A model provider id as Pi names them (`anthropic`, `openai-codex`, `google-vertex`): safe as
/// one argument.
pub fn pi_provider_id(provider: &str) -> bool {
    provider != "unknown"
        && (1..=64).contains(&provider.len())
        && provider.as_bytes()[0].is_ascii_alphanumeric()
        && provider
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
}

/// The provider Pi starts with, which its sign-in and status commands need outside a session:
/// `defaultProvider` in Pi's settings (`settings.json` in `PI_CODING_AGENT_DIR`, else in
/// `~/.pi/agent`). Only that file is read, never Pi's credentials. `None` when Pi has no default
/// provider; a chat that finds no key still names the provider it needed on its sign-in card.
pub fn pi_provider(env: &EnvMap) -> Option<String> {
    use std::io::Read;
    let variable = |name: &str| {
        env.get(&EnvKey::from(name))
            .filter(|value| !value.is_empty())
            .map(PathBuf::from)
            .filter(|path| path.is_absolute())
    };
    let folder = variable("PI_CODING_AGENT_DIR").or_else(|| {
        let home = if cfg!(windows) {
            variable("USERPROFILE").or_else(|| variable("HOME"))
        } else {
            variable("HOME")
        }?;
        Some(home.join(".pi").join("agent"))
    })?;
    let mut text = String::new();
    std::fs::File::open(folder.join("settings.json"))
        .ok()?
        .take(1024 * 1024)
        .read_to_string(&mut text)
        .ok()?;
    let settings: serde_json::Value = serde_json::from_str(&text).ok()?;
    let provider = settings.get("defaultProvider")?.as_str()?;
    pi_provider_id(provider).then(|| provider.to_owned())
}

/// Whether a Pi of this detected version has `pi auth login <provider>`: Pi 1.5.1 added it (its
/// changelog; 1.0.2's `pi auth` answers `Unknown auth command "login"`). A version is all there is
/// to go by without running Pi, and a version Ghost cannot read gets no command.
fn pi_has_auth_login(version: &str) -> bool {
    let Some(numbers) = version
        .split(|c: char| c.is_whitespace() || c == 'v')
        .find(|word| word.starts_with(|c: char| c.is_ascii_digit()) && word.contains('.'))
    else {
        return false;
    };
    let mut parts = numbers.split('.').map(|part| {
        part.chars()
            .take_while(char::is_ascii_digit)
            .collect::<String>()
            .parse::<u64>()
            .ok()
    });
    let (Some(Some(major)), Some(Some(minor))) = (parts.next(), parts.next()) else {
        return false;
    };
    let patch = parts.next().flatten().unwrap_or(0);
    (major, minor, patch) >= (1, 5, 1)
}

/// The command that makes an agent say which MCP servers it discovers for a folder, without
/// starting a session. Only an agent whose CLI has one, seen working, is listed: Grok Build's
/// `grok inspect --json` (1.0.97, 1 December 2026), which names every server it would load and
/// where each comes from: its own settings, the project's, Cursor's, Claude Code's and plugins'.
/// Asking the agent is the only list that stays right when the agent starts reading a new place,
/// as Grok Build did when it took in Cursor's settings (docs/harness-watch.md).
///
/// The folder is an argument (`--cwd`), never the command's working directory: the command
/// runs in the home folder, like every maintenance command, so nothing in a repository can be
/// found and run in its place. And an installation that starts through a shell shim on Windows
/// is not asked at all, since a shim hands its arguments to `cmd.exe`.
pub fn own_servers_command(
    installation: &AgentInstallation,
    folder: &std::path::Path,
) -> Result<MaintenanceCommand, MaintenanceError> {
    if cfg!(windows) && crate::npm_entry::is_shim(std::path::Path::new(&installation.launch_path)) {
        return Err(MaintenanceError::Unsupported);
    }
    if !folder.is_absolute() {
        return Err(MaintenanceError::Unsupported);
    }
    match native(installation)? {
        "grok" => Ok(MaintenanceCommand {
            program: installation.launch_path.clone().into(),
            args: vec![
                "--cwd".into(),
                folder.as_os_str().to_owned(),
                "inspect".into(),
                "--json".into(),
            ],
            set_env: Vec::new(),
        }),
        _ => Err(MaintenanceError::Unsupported),
    }
}

/// The most servers an agent's answer is read for, and the longest name kept.
const OWN_SERVERS_MAX: usize = 512;
const OWN_SERVER_NAME_MAX: usize = 256;

/// The server names in an agent's answer to [`own_servers_command`], or `None` when the answer
/// is not one Ghost can rely on (it failed, ran out of time, was cut short, or has no server
/// list): the caller then reads the agent's files itself. Only names are kept: addresses, paths
/// and headers never enter Ghost's model.
pub fn own_servers(output: &HelperOutput) -> Option<Vec<String>> {
    if output.timed_out || output.stdout_truncated {
        return None;
    }
    if output.exit.and_then(|exit| exit.code) != Some(0) {
        return None;
    }
    let value = serde_json::from_slice::<serde_json::Value>(&output.stdout).ok()?;
    let servers = value.get("mcpServers")?.as_array()?;
    if servers.len() > OWN_SERVERS_MAX {
        return None;
    }
    let mut names = Vec::with_capacity(servers.len());
    for server in servers {
        // A server with no name is not one Ghost understands: the whole answer is set aside.
        let name = server.get("name")?.as_str()?;
        if name.is_empty() || name.len() > OWN_SERVER_NAME_MAX || name.chars().any(char::is_control)
        {
            return None;
        }
        names.push(name.to_owned());
    }
    Some(names)
}

/// The terminal sheet may launch this command when the user asks to sign in. It cannot run as a
/// background status probe: login owns the vendor's browser/terminal flow and may change auth state.
///
/// Only commands the vendor documents as its CLI's sign-in (checked 2026-10-27, sources in
/// docs/setup-actions.md). oh-my-pi and Antigravity sign in inside their own interface, so they
/// have none here.
///
/// Pi's is `pi auth login <provider>` (Pi 1.5.1 and newer, `pi auth --help`): it signs in in the
/// browser or saves an API key, then exits. It needs a provider, so it is offered for the one Pi
/// starts with ([`pi_provider`]); without one, or on an older Pi, there is none here, and a chat
/// that finds no key shows a sign-in card naming the provider it needed.
pub fn login_command(
    installation: &AgentInstallation,
    env: &EnvMap,
) -> Result<MaintenanceCommand, MaintenanceError> {
    match native(installation)? {
        "pi" => {
            if !pi_has_auth_login(&installation.version) {
                return Err(MaintenanceError::Unsupported);
            }
            let provider = pi_provider(env).ok_or(MaintenanceError::Unsupported)?;
            package_command(installation, env, &["auth", "login", &provider])
        }
        "claude" => Ok(vendor(installation, &["auth", "login"])),
        "codex" => Ok(vendor(installation, &["login"])),
        // `cursor-agent login` opens the browser (Cursor CLI authentication reference).
        "cursor" => Ok(vendor(installation, &["login"])),
        // `grok login` signs in to Grok Build (xAI CLI reference).
        "grok" => Ok(vendor(installation, &["login"])),
        // `opencode auth login` chooses a provider and signs in or takes its key.
        "opencode" => Ok(vendor(installation, &["auth", "login"])),
        // `hermes auth` is Hermes' interactive sign-in for its providers.
        "hermes" => Ok(vendor(installation, &["auth"])),
        _ => Err(MaintenanceError::Unsupported),
    }
}

/// The vendor command that prints a long-lived sign-in token for an account added in Ghost
/// (docs/agent-accounts.md). Only Claude Code has one: `claude setup-token` runs the same browser
/// sign-in as `/login`, prints a one-year token and saves nothing (Claude Code authentication
/// docs, "Generate a long-lived token", checked 2026-11-01).
pub fn token_command(
    installation: &AgentInstallation,
) -> Result<MaintenanceCommand, MaintenanceError> {
    match native(installation)? {
        "claude" => Ok(vendor(installation, &["setup-token"])),
        _ => Err(MaintenanceError::Unsupported),
    }
}

/// The agent's own interactive program, as a person starts it from a terminal: what Customize
/// opens to change its MCP servers and plugins (owner, 2 December 2026: "just open a terminal and
/// run the command for the harness"). Hermes' interactive program is `hermes chat`.
///
/// Nothing here reviews or hashes the program. Those checks guard installs and updates, which
/// replace files; this runs the program the person already has, as typing its name would, and an
/// agent that updates itself (Claude Code, Codex) or ships a program over Ghost's hashing limit
/// opens all the same. An npm shim is run through Node, never through its shell script.
pub fn customize_command(
    installation: &AgentInstallation,
    env: &EnvMap,
) -> Result<CustomizeCommand, MaintenanceError> {
    let agent = native(installation)?;
    let crate::npm_entry::Command {
        program,
        mut prefix,
        set_env,
    } = crate::npm_entry::command(
        &installation.agent_id,
        std::path::Path::new(&installation.launch_path),
        env,
    )
    .map_err(|_| MaintenanceError::Unsupported)?;
    if agent == "hermes" {
        prefix.push("chat".into());
    }
    Ok(CustomizeCommand {
        program,
        args: prefix,
        set_env,
    })
}

/// [`customize_command`]: the program, its arguments, and what its own launcher sets (Pi's
/// install root). Paths only, never credentials.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CustomizeCommand {
    pub program: PathBuf,
    pub args: Vec<OsString>,
    pub set_env: Vec<(OsString, OsString)>,
}

/// Preserve channel ownership. A local package dependency is never converted to a global update.
pub fn update_command(
    installation: &AgentInstallation,
    env: &EnvMap,
) -> Result<MaintenanceCommand, MaintenanceError> {
    let provider = native(installation)?;
    match &installation.channel {
        InstallChannel::Bundled { application } => {
            Err(MaintenanceError::Bundled(application.clone()))
        }
        InstallChannel::Unknown => Err(MaintenanceError::UnknownChannel),
        // Each vendor's own installer updates through its CLI: `claude update`, `codex update`,
        // `grok update`, `cursor-agent update` and `hermes update` (Hermes CLI reference, checked
        // 29 November 2026: it moves the install to the newest release of its channel).
        InstallChannel::VendorStandalone
            if matches!(provider, "claude" | "codex" | "grok" | "cursor" | "hermes") =>
        {
            Ok(vendor(installation, &["update"]))
        }
        // Pi's own installer: `pi update` moves its managed install to the newest release
        // (`pi update --help`, 1.0.2 to 1.8.0: with no target it updates Pi only). It must run as
        // Pi's launcher runs it, with the install root set, or Pi does not know its own install.
        InstallChannel::VendorStandalone if provider == "pi" => {
            package_command(installation, env, &["update"])
                .map_err(|_| MaintenanceError::UnknownChannel)
        }
        InstallChannel::VendorStandalone => Err(MaintenanceError::Unsupported),
        InstallChannel::Npm { package } => {
            let expected = match provider {
                "claude" => "@anthropic-ai/claude-code",
                "codex" => "@openai/codex",
                "pi" => "@earendil-works/pi-coding-agent",
                "omp" => "@oh-my-pi/pi-coding-agent",
                "grok" => "@xai-official/grok",
                _ => return Err(MaintenanceError::Unsupported),
            };
            if package != expected {
                return Err(MaintenanceError::UnknownChannel);
            }
            let prefix = npm_global_prefix(installation).ok_or(MaintenanceError::UnknownChannel)?;
            let program =
                find_program("npm", env).ok_or(MaintenanceError::MissingProgram("npm"))?;
            Ok(MaintenanceCommand {
                program,
                args: vec![
                    "install".into(),
                    "--global".into(),
                    "--prefix".into(),
                    prefix.into(),
                    format!("{package}@latest").into(),
                ],
                set_env: Vec::new(),
            })
        }
        InstallChannel::Homebrew { formula } => {
            let expected = if provider == "claude" {
                "claude-code"
            } else {
                provider
            };
            if formula != expected && formula != &format!("{expected}@latest") {
                return Err(MaintenanceError::UnknownChannel);
            }
            let program =
                find_program("brew", env).ok_or(MaintenanceError::MissingProgram("brew"))?;
            let resolved = normalized(
                installation
                    .resolved_path
                    .as_deref()
                    .ok_or(MaintenanceError::Changed)?,
            )
            .to_ascii_lowercase();
            let mut args = vec![OsString::from("upgrade")];
            if resolved.contains("/caskroom/") {
                args.push("--cask".into());
            } else if !resolved.contains("/cellar/") {
                return Err(MaintenanceError::UnknownChannel);
            }
            args.push(formula.into());
            Ok(MaintenanceCommand {
                program,
                args,
                set_env: Vec::new(),
            })
        }
    }
}

fn normalized(path: &str) -> String {
    let path = path.replace('\\', "/");
    let path = path.strip_prefix("//?/").unwrap_or(&path);
    if cfg!(windows) {
        path.to_lowercase()
    } else {
        path.to_owned()
    }
}

fn npm_global_prefix(installation: &AgentInstallation) -> Option<String> {
    let resolved = installation.resolved_path.as_deref()?.replace('\\', "/");
    let (root, _) = resolved.split_once("/node_modules/")?;
    let root = root.strip_suffix("/lib").unwrap_or(root);
    // Detection canonicalizes the package entry, while PATH can retain a short Windows directory
    // name (hosted runners use RUNNER~1), a junction, or a lexical alias. Compare the same directory
    // identity before deciding that a reviewed global package is a project-local dependency.
    let launch_parent = std::path::Path::new(&installation.launch_path)
        .parent()
        .and_then(|parent| std::fs::canonicalize(parent).ok())
        .and_then(|parent| parent.into_os_string().into_string().ok());
    let launch = installation.launch_path.replace('\\', "/");
    let (parent, _) = launch.rsplit_once('/')?;
    let parent = normalized(launch_parent.as_deref().unwrap_or(parent));
    (parent == normalized(root) || parent == normalized(&format!("{root}/bin")))
        .then(|| root.into())
}

/// Which updates must take turns. Two npm installs into one global folder would both rewrite its
/// `node_modules` and its launchers, and Homebrew holds one lock for every upgrade, so the updates
/// in one of those lanes run one after another. A vendor's own updater touches only its own
/// install, so each has a lane of its own. Updates in different lanes run at the same time.
pub fn update_lane(installation: &AgentInstallation) -> String {
    match &installation.channel {
        InstallChannel::Npm { .. } => npm_global_prefix(installation).map_or_else(
            || "npm".to_owned(),
            |prefix| format!("npm:{}", normalized(&prefix)),
        ),
        InstallChannel::Homebrew { .. } => "brew".to_owned(),
        _ => format!("vendor:{}", provider_namespace(&installation.agent_id)),
    }
}

/// Before any helper runs, reject a launch symlink that now points at a different installation.
pub fn check_unchanged(installation: &AgentInstallation) -> Result<(), MaintenanceError> {
    let path = std::path::Path::new(&installation.launch_path);
    let actual = if cfg!(windows) && crate::npm_entry::is_shim(path) {
        crate::npm_entry::entry(&installation.agent_id, path).ok_or(MaintenanceError::Changed)?
    } else {
        std::fs::canonicalize(path).map_err(|_| MaintenanceError::Changed)?
    };
    let expected = installation
        .resolved_path
        .as_deref()
        .ok_or(MaintenanceError::Changed)?;
    if actual != std::path::Path::new(expected) {
        return Err(MaintenanceError::Changed);
    }
    Ok(())
}

/// Parse only the status. Email addresses, account identities and tokens never enter our model.
pub fn auth_status(provider: &str, output: &HelperOutput) -> AgentAuthStatus {
    let unknown = |reason: &str| AgentAuthStatus::Unknown {
        reason: reason.into(),
    };
    if output.timed_out {
        return unknown("The vendor authentication check timed out.");
    }
    if output.stdout_truncated {
        return unknown("The vendor authentication response was too large.");
    }
    let code = output.exit.and_then(|exit| exit.code);
    match provider {
        "claude" => {
            let value = serde_json::from_slice::<serde_json::Value>(&output.stdout).ok();
            match (
                code,
                value
                    .as_ref()
                    .and_then(|value| value.get("loggedIn"))
                    .and_then(serde_json::Value::as_bool),
            ) {
                (Some(0), Some(true)) => AgentAuthStatus::CredentialsPresent,
                (Some(1), Some(false)) => AgentAuthStatus::SignInRequired,
                _ => unknown("Claude did not return a recognized authentication status."),
            }
        }
        "codex" => match code {
            Some(0) => AgentAuthStatus::CredentialsPresent,
            Some(1)
                if output
                    .stderr_tail
                    .lines()
                    .any(|line| line.trim() == "Not logged in") =>
            {
                AgentAuthStatus::SignInRequired
            }
            _ => unknown("Codex could not determine its authentication status."),
        },
        // `{"status":"ready",...}` with exit 0, `{"status":"not_ready",...}` with exit 1 (Pi 1.0.2
        // to 1.8.0). `invalid` (exit 2) is a sign-in Pi holds but could not use as it is, such as
        // an expired one it refreshes when a chat starts: not a reason to say "Sign in".
        // A provider Pi does not know (`provider_not_found`) is not fixed by signing in either.
        "pi" => {
            let value =
                serde_json::from_slice::<serde_json::Value>(&output.stdout).unwrap_or_default();
            match (code, value["status"].as_str(), value["reason"].as_str()) {
                (Some(0), Some("ready"), _) => AgentAuthStatus::CredentialsPresent,
                (Some(1), Some("not_ready"), None | Some("credentials_not_configured")) => {
                    AgentAuthStatus::SignInRequired
                }
                _ => unknown("Pi could not confirm its sign-in."),
            }
        }
        "opencode" => match (code, opencode_sign_ins(output)) {
            (Some(0), Some(0)) => unknown(
                "OpenCode has no saved sign-in or provider key. Its free models work without one; Sign in adds a provider.",
            ),
            (Some(0), Some(_)) => AgentAuthStatus::CredentialsPresent,
            _ => unknown("OpenCode could not list its sign-ins."),
        },
        _ => AgentAuthStatus::Unsupported,
    }
}

/// How many sign-ins `opencode auth list` reports: its saved credentials (`N credentials`) plus
/// the provider keys it finds in the environment (`N environment variable(s)`), or `None` when it
/// printed no count of credentials. Only those two counts are read: the provider names beside
/// them are not kept.
///
/// No sign-in at all is not "signed out": OpenCode 1.19.4 opens a session without one and offers
/// its free models (`opencode` provider, `apiKey: "public"`), so Ghost never asks for a sign-in
/// on that alone.
fn opencode_sign_ins(output: &HelperOutput) -> Option<u64> {
    let text = String::from_utf8_lossy(&output.stdout);
    let mut credentials = None;
    let mut environment = 0u64;
    for line in text.lines() {
        let line = without_escapes(line);
        let words: Vec<&str> = line.split_whitespace().collect();
        let count = |at: usize| words.get(at).and_then(|word| word.parse::<u64>().ok());
        match words.as_slice() {
            [.., _, "credentials"] => {
                if let Some(found) = count(words.len() - 2) {
                    credentials = Some(found);
                }
            }
            [.., _, "environment", "variable" | "variables"] => {
                environment += count(words.len() - 3).unwrap_or(0);
            }
            _ => {}
        }
    }
    credentials.map(|found| found + environment)
}

/// The most of an updater's output that is kept to show: its last lines, not a log.
const OUTPUT_LINES: usize = 40;
const OUTPUT_BYTES: usize = 4 * 1024;

/// What a vendor's command printed, as plain text a person can read: standard output then standard
/// error, without terminal escapes or control characters, a redrawn progress line reduced to what
/// it last showed, and only the last lines. It is shown to the person who ran the update and
/// nowhere else: it is not written to disk, logged or sent anywhere.
pub fn readable_output(output: &HelperOutput) -> String {
    let mut raw = String::from_utf8_lossy(&output.stdout).into_owned();
    if !raw.is_empty() && !raw.ends_with('\n') {
        raw.push('\n');
    }
    raw.push_str(&output.stderr_tail);
    let mut lines: Vec<String> = Vec::new();
    for line in raw.lines() {
        // A carriage return redraws the line: what follows the last one is what stayed on screen.
        let shown = line
            .trim_end_matches('\r')
            .rsplit('\r')
            .next()
            .unwrap_or_default();
        let clean = without_escapes(shown);
        let clean = clean.trim_end();
        // One blank line between paragraphs is kept; runs of them are not.
        if clean.is_empty() && lines.last().is_none_or(|last| last.is_empty()) {
            continue;
        }
        lines.push(clean.to_owned());
    }
    while lines.last().is_some_and(|last| last.is_empty()) {
        lines.pop();
    }
    let mut kept: Vec<&str> = Vec::new();
    let mut bytes = 0;
    for line in lines.iter().rev().take(OUTPUT_LINES) {
        bytes += line.len() + 1;
        if bytes > OUTPUT_BYTES && !kept.is_empty() {
            break;
        }
        kept.push(line);
    }
    kept.reverse();
    let mut text = kept.join("\n");
    if text.len() > OUTPUT_BYTES {
        // One very long line: keep its end, cut on a character boundary.
        let mut start = text.len() - OUTPUT_BYTES;
        while !text.is_char_boundary(start) {
            start += 1;
        }
        text = text[start..].to_owned();
    }
    text
}

/// `line` without ANSI escape sequences (colours, cursor moves, window titles) and without any
/// other control character but a tab.
fn without_escapes(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        if c != '\u{1b}' {
            if c == '\t' || !c.is_control() {
                out.push(c);
            }
            continue;
        }
        match chars.next() {
            // CSI: parameters and intermediates, ended by a byte from @ to ~.
            Some('[') => {
                for c in chars.by_ref() {
                    if ('@'..='~').contains(&c) {
                        break;
                    }
                }
            }
            // OSC (a window title, a hyperlink): ended by BEL or by ESC \.
            Some(']') => {
                while let Some(c) = chars.next() {
                    if c == '\u{7}' {
                        break;
                    }
                    if c == '\u{1b}' {
                        if chars.peek() == Some(&'\\') {
                            chars.next();
                        }
                        break;
                    }
                }
            }
            // A two-character escape, or the end of the line.
            _ => {}
        }
    }
    out
}

pub(crate) async fn run(
    command: MaintenanceCommand,
    env: Arc<ResolvedEnv>,
    registry: &LeftoverRegistry,
    timeout: Duration,
) -> Result<HelperOutput, MaintenanceError> {
    run_keeping(command, env, registry, timeout, 64 * 1024).await
}

/// [`run`], keeping up to `max_stdout` bytes of output. Like it, the command runs in the home
/// folder and never in a project's.
pub(crate) async fn run_keeping(
    command: MaintenanceCommand,
    env: Arc<ResolvedEnv>,
    registry: &LeftoverRegistry,
    timeout: Duration,
    max_stdout: usize,
) -> Result<HelperOutput, MaintenanceError> {
    let home = env
        .vars
        .get(&EnvKey::from(if cfg!(windows) {
            "USERPROFILE"
        } else {
            "HOME"
        }))
        .map(PathBuf::from)
        .filter(|path| path.is_absolute() && path.is_dir())
        .unwrap_or_else(std::env::temp_dir);
    run_helper(
        registry,
        HelperSpec {
            program: command.program,
            args: command.args,
            cwd: home,
            env: HelperEnv::Resolved(env),
            set: command.set_env,
            new_session: false,
            timeout,
            max_stdout,
        },
    )
    .await
    .map_err(|_| MaintenanceError::SpawnFailed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use ghost_process::ExitInfo;
    use ghost_protocol::agents::VersionVerification;

    fn installation(channel: InstallChannel) -> AgentInstallation {
        AgentInstallation {
            agent_id: "codex".into(),
            provider: "codex".into(),
            host: AgentHost::Native,
            launch_path: "/opt/npm/bin/codex".into(),
            resolved_path: Some("/opt/npm/lib/node_modules/@openai/codex/bin/codex.js".into()),
            version: "0.162.1".into(),
            channel,
            verification: VersionVerification::Unknown,
        }
    }

    #[test]
    fn customize_opens_the_agents_own_program_without_checking_its_files() {
        // A program that is not there now, as after a self-update moved it, still gets its
        // command: what opens is what typing its name would start, and the terminal shows the
        // rest. No file is read or hashed here.
        let folder = tempfile::tempdir().unwrap();
        for (agent, args) in [
            ("claude", vec![]),
            ("grok", vec![]),
            ("hermes", vec!["chat"]),
        ] {
            let mut installed = installation(InstallChannel::VendorStandalone);
            installed.agent_id = agent.into();
            let program = folder.path().join(if cfg!(windows) {
                format!("{agent}.exe")
            } else {
                agent.to_owned()
            });
            installed.launch_path = program.to_string_lossy().into_owned();
            installed.resolved_path = Some("somewhere it no longer is".into());
            let command = customize_command(&installed, &EnvMap::new()).unwrap();
            assert_eq!(command.program, program, "{agent}");
            let expected: Vec<OsString> = args.into_iter().map(OsString::from).collect();
            assert_eq!(command.args, expected, "{agent}");
        }
        // An agent that runs in WSL is not opened from here.
        let mut elsewhere = installation(InstallChannel::VendorStandalone);
        elsewhere.host = AgentHost::Wsl {
            distro: "Ubuntu".into(),
        };
        assert_eq!(
            customize_command(&elsewhere, &EnvMap::new()),
            Err(MaintenanceError::Unsupported)
        );
    }

    #[test]
    fn grok_and_cursor_from_their_own_installers_update_through_their_cli() {
        for (agent, launch) in [
            ("grok", "/home/me/.grok/bin/grok"),
            ("cursor", "/home/me/.local/share/cursor-agent/cursor-agent"),
            ("hermes", "/home/me/.local/bin/hermes"),
        ] {
            let mut installed = installation(InstallChannel::VendorStandalone);
            installed.agent_id = agent.into();
            installed.launch_path = launch.into();
            let command = update_command(&installed, &EnvMap::new()).unwrap();
            assert_eq!(command.program, std::path::PathBuf::from(launch));
            assert_eq!(command.args, vec![OsString::from("update")]);
        }
        // Pi's own installer updates through `pi update`, run as its launcher runs it. Outside
        // Windows the launcher itself is run, and it sets Pi's install root.
        if !cfg!(windows) {
            let mut pi = installation(InstallChannel::VendorStandalone);
            pi.agent_id = "pi".into();
            pi.provider = "pi".into();
            pi.launch_path = "/home/me/.pi/agent/bin/pi".into();
            let command = update_command(&pi, &EnvMap::new()).unwrap();
            assert_eq!(
                command.program,
                std::path::PathBuf::from("/home/me/.pi/agent/bin/pi")
            );
            assert_eq!(command.args, vec![OsString::from("update")]);
            assert!(command.set_env.is_empty());
        }
        // An npm install of Pi keeps npm.
        let mut npm = installation(InstallChannel::Npm {
            package: "@earendil-works/pi-coding-agent".into(),
        });
        npm.agent_id = "pi".into();
        npm.provider = "pi".into();
        if let Ok(command) = update_command(&npm, &EnvMap::new()) {
            assert!(command.args.contains(&OsString::from("install")));
            assert!(!command.args.contains(&OsString::from("update")));
        }
        // An agent whose own installer has no reviewed update command still gets none.
        let mut other = installation(InstallChannel::VendorStandalone);
        other.agent_id = "opencode".into();
        assert_eq!(
            update_command(&other, &EnvMap::new()),
            Err(MaintenanceError::Unsupported)
        );
    }

    #[test]
    fn unknown_and_bundled_copies_are_not_updated_and_unsupported_hosts_never_launch_locally() {
        assert_eq!(
            update_command(&installation(InstallChannel::Unknown), &EnvMap::new()),
            Err(MaintenanceError::UnknownChannel)
        );
        assert!(matches!(
            update_command(
                &installation(InstallChannel::Bundled {
                    application: "Editor".into()
                }),
                &EnvMap::new()
            ),
            Err(MaintenanceError::Bundled(_))
        ));
        let mut wsl = installation(InstallChannel::VendorStandalone);
        wsl.host = AgentHost::Wsl {
            distro: "Ubuntu".into(),
        };
        assert_eq!(
            auth_command(&wsl, &EnvMap::new()),
            Err(MaintenanceError::Unsupported)
        );
        assert_eq!(
            update_command(&wsl, &EnvMap::new()),
            Err(MaintenanceError::Unsupported)
        );
    }

    #[test]
    fn sign_in_runs_only_the_vendors_documented_login_of_the_detected_executable() {
        for (agent, args) in [
            ("claude", &["auth", "login"][..]),
            ("codex", &["login"]),
            ("cursor", &["login"]),
            ("grok", &["login"]),
            ("grok-stream", &["login"]),
            ("opencode", &["auth", "login"]),
            ("opencode-v2", &["auth", "login"]),
            ("hermes", &["auth"]),
        ] {
            let mut installed = installation(InstallChannel::Unknown);
            installed.agent_id = agent.into();
            installed.launch_path = format!("/opt/bin/{agent}");
            let command = login_command(&installed, &EnvMap::new()).unwrap();
            assert_eq!(command.program, PathBuf::from(format!("/opt/bin/{agent}")));
            assert_eq!(
                command.args,
                args.iter().map(OsString::from).collect::<Vec<_>>()
            );
        }
        // These sign in inside their own interface; no command is guessed for them. Pi without a
        // default provider has none either.
        for agent in ["pi", "omp", "antigravity", "agy-stream", "mock"] {
            let mut installed = installation(InstallChannel::Unknown);
            installed.agent_id = agent.into();
            assert_eq!(
                login_command(&installed, &EnvMap::new()),
                Err(MaintenanceError::Unsupported),
                "{agent}"
            );
        }
        let mut wsl = installation(InstallChannel::Unknown);
        wsl.agent_id = "cursor".into();
        wsl.host = AgentHost::Wsl {
            distro: "Ubuntu".into(),
        };
        assert_eq!(
            login_command(&wsl, &EnvMap::new()),
            Err(MaintenanceError::Unsupported)
        );
    }

    /// Pi's settings folder with `settings`, as `PI_CODING_AGENT_DIR` names it.
    fn pi_settings(settings: &str) -> (tempfile::TempDir, EnvMap) {
        let folder = tempfile::tempdir().unwrap();
        std::fs::write(folder.path().join("settings.json"), settings).unwrap();
        let mut env = EnvMap::new();
        env.insert(
            EnvKey::from("PI_CODING_AGENT_DIR"),
            folder.path().as_os_str().to_owned(),
        );
        (folder, env)
    }

    fn pi(version: &str) -> AgentInstallation {
        let mut pi = installation(InstallChannel::VendorStandalone);
        pi.agent_id = "pi".into();
        pi.provider = "pi".into();
        pi.launch_path = if cfg!(windows) {
            r"C:\pi\pi.exe".into()
        } else {
            "/home/me/.local/bin/pi".into()
        };
        pi.version = version.into();
        pi
    }

    #[test]
    fn pi_signs_in_and_checks_the_provider_it_starts_with() {
        let (_folder, env) = pi_settings(r#"{"defaultProvider":"anthropic","defaultModel":"x"}"#);
        assert_eq!(pi_provider(&env).as_deref(), Some("anthropic"));
        let login = login_command(&pi("1.7.0"), &env).unwrap();
        assert_eq!(login.program, PathBuf::from(pi("1.7.0").launch_path));
        assert_eq!(login.args, ["auth", "login", "anthropic"]);
        // `pi auth login` came with Pi 1.5.1; older Pi and an unreadable version get none.
        assert!(login_command(&pi("1.5.1"), &env).is_ok());
        for version in ["1.5.0", "1.0.2", "0.84.1", "unknown", ""] {
            assert_eq!(
                login_command(&pi(version), &env),
                Err(MaintenanceError::Unsupported),
                "{version}"
            );
        }
        // The check exists on every Pi Ghost runs, prints no credential and refreshes nothing.
        let check = auth_command(&pi("1.0.2"), &env).unwrap();
        assert_eq!(
            check.args,
            [
                "auth",
                "check",
                "--provider",
                "anthropic",
                "--json",
                "--no-refresh"
            ]
        );
        assert!(!check.args.contains(&OsString::from("--credentials")));
        // No default provider, an unsafe one, or no settings: nothing to sign in to here.
        for settings in [
            r#"{"defaultModel":"x"}"#,
            r#"{"defaultProvider":"a b"}"#,
            r#"{"defaultProvider":"--api-key"}"#,
            r#"{"defaultProvider":"unknown"}"#,
            "not json",
        ] {
            let (_folder, env) = pi_settings(settings);
            assert_eq!(pi_provider(&env), None, "{settings}");
            assert_eq!(
                login_command(&pi("1.7.0"), &env),
                Err(MaintenanceError::Unsupported)
            );
            assert_eq!(
                auth_command(&pi("1.7.0"), &env),
                Err(MaintenanceError::Unsupported)
            );
        }
        assert_eq!(pi_provider(&EnvMap::new()), None);
    }

    #[test]
    fn pi_auth_check_reads_ready_and_not_ready_only() {
        let says = |code, stdout: &str| {
            auth_status(
                "pi",
                &HelperOutput {
                    exit: Some(ExitInfo {
                        code: Some(code),
                        signal: None,
                        at_ms: 0,
                    }),
                    stdout: stdout.as_bytes().to_vec(),
                    ..Default::default()
                },
            )
        };
        assert_eq!(
            says(
                0,
                r#"{"status":"ready","provider":"anthropic","authType":"api_key"}"#
            ),
            AgentAuthStatus::CredentialsPresent
        );
        assert_eq!(
            says(
                1,
                r#"{"status":"not_ready","provider":"anthropic","reason":"credentials_not_configured"}"#
            ),
            AgentAuthStatus::SignInRequired
        );
        for (code, stdout) in [
            (
                1,
                r#"{"status":"not_ready","provider":"x","reason":"provider_not_found"}"#,
            ),
            (2, r#"{"status":"invalid","provider":"anthropic"}"#),
            (0, "ready"),
            (1, ""),
        ] {
            assert!(
                matches!(says(code, stdout), AgentAuthStatus::Unknown { .. }),
                "{stdout}"
            );
        }
    }

    #[test]
    fn local_npm_packages_never_become_global_updates() {
        let mut installed = installation(InstallChannel::Npm {
            package: "@openai/codex".into(),
        });
        assert_eq!(npm_global_prefix(&installed), Some("/opt/npm".into()));
        installed.launch_path = "/repo/node_modules/.bin/codex".into();
        installed.resolved_path = Some("/repo/node_modules/@openai/codex/bin/codex.js".into());
        assert_eq!(npm_global_prefix(&installed), None);
        assert_eq!(
            update_command(&installed, &EnvMap::new()),
            Err(MaintenanceError::UnknownChannel)
        );
        installed.agent_id = "pi".into();
        installed.provider = "pi".into();
        installed.channel = InstallChannel::Npm {
            package: "@earendil-works/pi-coding-agent".into(),
        };
        installed.launch_path = "/home/user/.bun/bin/pi".into();
        installed.resolved_path = Some("/home/user/.bun/install/global/node_modules/@earendil-works/pi-coding-agent/dist/cli.js".into());
        assert_eq!(
            update_command(&installed, &EnvMap::new()),
            Err(MaintenanceError::UnknownChannel),
            "a Bun global package must not be handed to npm"
        );
    }

    #[test]
    fn global_npm_prefix_compares_canonical_directory_identity() {
        let fixture = tempfile::tempdir().unwrap();
        let prefix = fixture.path().join("prefix");
        let package = prefix.join("node_modules/@openai/codex/bin");
        std::fs::create_dir_all(&package).unwrap();
        std::fs::write(package.join("codex.js"), "synthetic package").unwrap();
        let mut installed = installation(InstallChannel::Npm {
            package: "@openai/codex".into(),
        });
        installed.launch_path = prefix
            .join("../prefix/codex.cmd")
            .to_string_lossy()
            .into_owned();
        installed.resolved_path = Some(
            std::fs::canonicalize(package.join("codex.js"))
                .unwrap()
                .to_string_lossy()
                .into_owned(),
        );
        let expected = std::fs::canonicalize(&prefix).unwrap();
        assert_eq!(
            npm_global_prefix(&installed).map(|prefix| normalized(&prefix)),
            Some(normalized(&expected.to_string_lossy())),
        );
        // A canonicalized local .bin still cannot acquire permission for a global npm update.
        std::fs::create_dir_all(prefix.join("node_modules/.bin")).unwrap();
        installed.launch_path = prefix
            .join("node_modules/.bin/codex.cmd")
            .to_string_lossy()
            .into_owned();
        assert_eq!(npm_global_prefix(&installed), None);
    }

    #[test]
    fn an_agents_own_server_list_keeps_names_only_and_refuses_what_it_cannot_rely_on() {
        let output = |code: i32, text: &str| HelperOutput {
            exit: Some(ExitInfo {
                code: Some(code),
                signal: None,
                at_ms: 0,
            }),
            stdout: text.as_bytes().to_vec(),
            ..Default::default()
        };
        // The shape Grok Build 1.0.97 printed: each server with its name, address and source.
        let said = r#"{"grokVersion":"1.0.97","mcpServers":[
            {"name":"docs","transport":"http","target":"https://example.test/mcp?key=private",
             "source":{"type":"configToml","path":"/home/a/.grok/config.toml"}},
            {"name":"ghost_browser","transport":"stdio","target":"node server.js",
             "source":{"type":"mcpJson","path":"/work/.cursor/mcp.json"},"vendor":"cursor"}]}"#;
        assert_eq!(
            own_servers(&output(0, said)),
            Some(vec!["docs".to_owned(), "ghost_browser".to_owned()])
        );
        // No servers is an answer too.
        assert_eq!(
            own_servers(&output(0, r#"{"mcpServers":[]}"#)),
            Some(Vec::new())
        );
        // An older agent with no such list, a failure, and anything cut short: no answer.
        assert_eq!(own_servers(&output(0, r#"{"grokVersion":"1.0.70"}"#)), None);
        assert_eq!(own_servers(&output(1, said)), None);
        assert_eq!(own_servers(&output(0, "error: unknown command")), None);
        assert_eq!(
            own_servers(&output(0, r#"{"mcpServers":{"docs":{}}}"#)),
            None
        );
        let mut cut = output(0, said);
        cut.stdout_truncated = true;
        assert_eq!(own_servers(&cut), None);
        let mut late = output(0, said);
        late.timed_out = true;
        assert_eq!(own_servers(&late), None);
        // A server Ghost cannot name sets the whole answer aside: a partial list would pass for
        // a whole one.
        assert_eq!(
            own_servers(&output(
                0,
                r#"{"mcpServers":[{"name":"docs"},{"target":"x"}]}"#
            )),
            None
        );
        assert_eq!(
            own_servers(&output(0, r#"{"mcpServers":[{"name":"a\u0007b"}]}"#)),
            None
        );
        assert_eq!(
            own_servers(&output(0, r#"{"mcpServers":[{"name":""}]}"#)),
            None
        );
    }

    #[test]
    fn only_an_agent_seen_to_answer_is_asked_for_its_servers() {
        let installation = |provider: &str, host: AgentHost| AgentInstallation {
            agent_id: provider.into(),
            provider: provider.into(),
            host,
            ..installation(InstallChannel::Npm {
                package: "synthetic".into(),
            })
        };
        let folder = tempfile::tempdir().unwrap();
        let grok =
            own_servers_command(&installation("grok", AgentHost::Native), folder.path()).unwrap();
        // The folder is an argument: the command itself never runs inside a project.
        assert_eq!(
            grok.args,
            [
                std::ffi::OsString::from("--cwd"),
                folder.path().as_os_str().to_owned(),
                "inspect".into(),
                "--json".into(),
            ]
        );
        for provider in [
            "claude", "codex", "cursor", "pi", "opencode", "hermes", "omp",
        ] {
            assert!(
                own_servers_command(&installation(provider, AgentHost::Native), folder.path())
                    .is_err(),
                "{provider}"
            );
        }
        // A folder that is not a whole path is not passed on.
        assert!(
            own_servers_command(
                &installation("grok", AgentHost::Native),
                std::path::Path::new("relative")
            )
            .is_err()
        );
        // On Windows a shell shim is never asked: it would hand the folder to cmd.exe.
        let mut shim = installation("grok", AgentHost::Native);
        shim.launch_path = "C:\\Users\\a\\AppData\\Roaming\\npm\\grok.cmd".into();
        assert_eq!(
            own_servers_command(&shim, folder.path()).is_err(),
            cfg!(windows)
        );
    }

    #[test]
    fn authentication_errors_do_not_masquerade_as_logged_out_or_retain_output() {
        let output = |code, text: &str, stderr: &str| HelperOutput {
            exit: Some(ExitInfo {
                code: Some(code),
                signal: None,
                at_ms: 0,
            }),
            stdout: text.as_bytes().to_vec(),
            stderr_tail: stderr.into(),
            ..Default::default()
        };
        assert_eq!(
            auth_status(
                "claude",
                &output(
                    0,
                    r#"{"loggedIn":true,"email":"private@example.test","token":"discard"}"#,
                    ""
                )
            ),
            AgentAuthStatus::CredentialsPresent
        );
        assert_eq!(
            auth_status("claude", &output(1, r#"{"loggedIn":false}"#, "")),
            AgentAuthStatus::SignInRequired
        );
        assert!(matches!(
            auth_status("claude", &output(1, "error", "private details")),
            AgentAuthStatus::Unknown { .. }
        ));
        assert_eq!(
            auth_status("codex", &output(1, "", "Not logged in\n")),
            AgentAuthStatus::SignInRequired
        );
        assert!(matches!(
            auth_status(
                "codex",
                &output(1, "", "Error checking login status: private details")
            ),
            AgentAuthStatus::Unknown { .. }
        ));
    }

    fn printed(stdout: &str, stderr: &str) -> HelperOutput {
        HelperOutput {
            stdout: stdout.as_bytes().to_vec(),
            stderr_tail: stderr.into(),
            ..Default::default()
        }
    }

    #[test]
    fn an_updaters_output_reads_as_plain_text() {
        // Colours, a window title, a hyperlink and a redrawn progress line: what stays is what a
        // terminal would have left on screen, with standard error after standard output.
        let output = printed(
            "\u{1b}[32mDownloading\u{1b}[0m 1.0.80\r\n10%\r50%\r100% done\n\n\n\u{1b}]0;updater\u{7}Installed\n",
            "\u{1b}]8;;https://example.test\u{1b}\\warning\u{1b}]8;;\u{1b}\\: restart to finish \u{7}\n",
        );
        assert_eq!(
            readable_output(&output),
            "Downloading 1.0.80\n100% done\n\nInstalled\nwarning: restart to finish"
        );
        assert_eq!(readable_output(&printed("", "")), "");
        assert_eq!(readable_output(&printed("\n \n", "\r\n")), "");
    }

    #[test]
    fn only_the_end_of_a_long_output_is_kept() {
        let many: String = (1..=500).map(|line| format!("line {line}\n")).collect();
        let kept = readable_output(&printed(&many, "the error\n"));
        assert_eq!(kept.lines().count(), OUTPUT_LINES);
        assert!(kept.ends_with("line 500\nthe error"), "{kept}");
        assert!(!kept.contains("line 1\n"));
        // One enormous line is cut to the limit on a character boundary, keeping its end.
        let wide = format!("{}é end", "é".repeat(OUTPUT_BYTES));
        let kept = readable_output(&printed(&wide, ""));
        assert!(kept.len() <= OUTPUT_BYTES);
        assert!(kept.ends_with("é end"));
        // Bytes that are not text do not break it.
        let binary = HelperOutput {
            stdout: vec![0xff, 0xfe, b'o', b'k', b'\n'],
            ..Default::default()
        };
        assert!(readable_output(&binary).ends_with("ok"));
    }

    #[test]
    fn a_failed_command_names_its_exit_code_and_nothing_else() {
        assert_eq!(
            MaintenanceError::Failed(Some(1)).to_string(),
            "The vendor's command failed with exit code 1."
        );
        assert_eq!(
            MaintenanceError::Failed(None).to_string(),
            "The vendor's command failed."
        );
    }

    /// Which agents get a status check, and with which command. OpenCode 1.x lists its sign-ins;
    /// OpenCode 2.x, Grok Build and Hermes get none (see `auth_command`).
    #[test]
    fn opencode_1_lists_its_sign_ins_and_grok_hermes_and_opencode_2_are_not_checked() {
        let mut opencode = installation(InstallChannel::Unknown);
        opencode.agent_id = "opencode".into();
        opencode.provider = "opencode".into();
        opencode.launch_path = "/opt/bin/opencode".into();
        let command = auth_command(&opencode, &EnvMap::new()).unwrap();
        assert_eq!(command.program, PathBuf::from("/opt/bin/opencode"));
        assert_eq!(command.args, ["auth", "list"].map(OsString::from).to_vec());
        assert!(command.set_env.is_empty());
        for agent in ["opencode-v2", "grok", "grok-stream", "hermes"] {
            let mut other = installation(InstallChannel::Unknown);
            other.agent_id = agent.into();
            other.launch_path = format!("/opt/bin/{agent}");
            assert_eq!(
                auth_command(&other, &EnvMap::new()),
                Err(MaintenanceError::Unsupported),
                "{agent}"
            );
        }
    }

    /// `opencode auth list` as OpenCode 1.19.4 printed it on Windows, from a scratch home: with
    /// nothing, then with two saved credentials and one provider key in the environment.
    #[test]
    fn opencode_sign_ins_are_counted_and_none_is_never_signed_out() {
        let says = |code, stdout: &str| {
            auth_status(
                "opencode",
                &HelperOutput {
                    exit: Some(ExitInfo {
                        code: Some(code),
                        signal: None,
                        at_ms: 0,
                    }),
                    stdout: stdout.as_bytes().to_vec(),
                    stderr_tail: "\u{1b}[0m\r".into(),
                    ..Default::default()
                },
            )
        };
        let none =
            "T  Credentials \u{1b}[90m~\\data\\opencode\\auth.json\n|\n\u{2014}  0 credentials\n\n";
        let some = "T  Credentials \u{1b}[90m~\\data\\opencode\\auth.json\n|\n\u{25cf}  Anthropic \u{1b}[90mapi\n|\n\u{25cf}  OpenAI \u{1b}[90moauth\n|\n\u{2014}  2 credentials\n\nT  Environment\n|\n\u{25cf}  Groq \u{1b}[90mGROQ_API_KEY\n|\n\u{2014}  1 environment variable\n\n";
        let key_only = "T  Credentials \u{1b}[90m~/.local/share/opencode/auth.json\n|\n\u{2014}  0 credentials\n\nT  Environment\n|\n\u{25cf}  Anthropic \u{1b}[90mANTHROPIC_API_KEY\n|\n\u{25cf}  OpenAI \u{1b}[90mOPENAI_API_KEY\n|\n\u{2014}  2 environment variables\n";
        assert_eq!(says(0, some), AgentAuthStatus::CredentialsPresent);
        assert_eq!(says(0, key_only), AgentAuthStatus::CredentialsPresent);
        // Free models work without a sign-in: not a reason to say "Sign in".
        match says(0, none) {
            AgentAuthStatus::Unknown { reason } => {
                assert!(reason.contains("free models"), "{reason}");
            }
            other => panic!("{other:?}"),
        }
        for (code, stdout) in [
            (1, some),
            (0, ""),
            (0, "Error: something else\n"),
            (2, none),
        ] {
            assert_eq!(
                says(code, stdout),
                AgentAuthStatus::Unknown {
                    reason: "OpenCode could not list its sign-ins.".into()
                },
                "{code} {stdout:?}"
            );
        }
        // Nothing of what it printed is kept, provider names included.
        let printed = format!("{:?}", says(0, some));
        assert!(!printed.contains("Anthropic") && !printed.contains("GROQ"));
    }

    /// Two npm installs into one global folder take turns; npm into another folder, Homebrew and
    /// each vendor's own updater do not wait for them.
    #[test]
    fn updates_take_turns_only_where_they_touch_the_same_files() {
        let npm = installation(InstallChannel::Npm {
            package: "@openai/codex".into(),
        });
        let lane = update_lane(&npm);
        assert_eq!(lane, "npm:/opt/npm");
        let mut claude = AgentInstallation {
            agent_id: "claude".into(),
            provider: "claude".into(),
            launch_path: "/opt/npm/bin/claude".into(),
            resolved_path: Some(
                "/opt/npm/lib/node_modules/@anthropic-ai/claude-code/cli.js".into(),
            ),
            channel: InstallChannel::Npm {
                package: "@anthropic-ai/claude-code".into(),
            },
            ..npm.clone()
        };
        assert_eq!(update_lane(&claude), lane, "the same global folder");
        claude.launch_path = "/home/me/.npm-global/bin/claude".into();
        claude.resolved_path =
            Some("/home/me/.npm-global/lib/node_modules/@anthropic-ai/claude-code/cli.js".into());
        assert_ne!(update_lane(&claude), lane, "another global folder");
        let vendor = |agent: &str| AgentInstallation {
            agent_id: agent.into(),
            provider: agent.into(),
            channel: InstallChannel::VendorStandalone,
            ..npm.clone()
        };
        assert_eq!(update_lane(&vendor("grok")), "vendor:grok");
        assert_ne!(update_lane(&vendor("grok")), update_lane(&vendor("claude")));
        let brew = |formula: &str| AgentInstallation {
            channel: InstallChannel::Homebrew {
                formula: formula.into(),
            },
            ..npm.clone()
        };
        assert_eq!(
            update_lane(&brew("codex")),
            update_lane(&brew("claude-code"))
        );
    }
}
