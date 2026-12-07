//! The agent terminal (docs/agent-terminal.md): commands a chat's agent runs through Ghost's
//! `ghost_terminal` tools, each in a process of its own, shown to the person in the chat's
//! terminal panel while it runs.
//!
//! A command belongs to its chat, not to the agent's session: a dev server keeps running while
//! the agent starts again. At most [`MAX_RUNNING_PER_CHAT`] run per chat and [`MAX_RUNNING`] in
//! the app; the last [`KEPT_PER_CHAT`] stay listed after they end. Output is kept in a ring of
//! [`RING_BYTES`] per command, which every reader reads at its own offset: the agent through its
//! tools, and each window that shows the chat through its own reads.
//!
//! Plain pipes, not a pseudo-console: an agent reads text, not a screen being redrawn, and a
//! command that insists on a terminal of its own fails at once instead of waiting on a prompt
//! nobody sees. Each process runs in its own job (Windows) or process group (Unix), with the
//! scrubbed environment every agent gets ([`ghost_process::Spawner::spawn_raw`]); ending it ends
//! everything it started.

use std::collections::{HashMap, VecDeque};
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use ghost_process::{
    ByteSink, LaunchSpec, ProcessControl, ProcessCwd, ResolvedEnv, SpawnSpec, Spawner,
};
use ghost_protocol::Millis;
use serde::Serialize;
use tokio::io::AsyncReadExt;
use tokio::sync::watch;

/// Commands that run at once in one chat.
pub const MAX_RUNNING_PER_CHAT: usize = 4;
/// Commands that run at once in the app, apart from the person's own terminals.
pub const MAX_RUNNING: usize = 12;
/// Ended commands a chat still lists, the newest.
pub const KEPT_PER_CHAT: usize = 8;
/// Output kept per command; older output is dropped from the front.
pub const RING_BYTES: usize = 1024 * 1024;
/// The longest command, and the most input one write sends.
pub const MAX_COMMAND: usize = 16 * 1024;
pub const MAX_INPUT: usize = 16 * 1024;
/// The most one read of the panel returns.
const MAX_CHUNK: usize = 256 * 1024;
/// How long output is still read after the shell exited: something it started may hold the pipe.
const DRAIN_GRACE: Duration = Duration::from_secs(2);

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum AgentTerminalError {
    #[error(
        "This chat already runs four commands in the agent terminal. Stop one with terminal_stop, or wait for one to end."
    )]
    ChatFull,
    #[error(
        "Twelve commands run in agent terminals across Ghost. Stop one with terminal_stop, or wait for one to end."
    )]
    Full,
    #[error("This chat has no terminal {0}. terminal_list names its terminals.")]
    Unknown(String),
    #[error("Terminal {0} has ended, so it takes no input.")]
    Ended(String),
    #[error("A command is at most 16 KB.")]
    TooLong,
    #[error("Input is at most 16 KB per write.")]
    InputTooLarge,
    #[error("The terminal cannot take input now. Try again in a moment.")]
    InputBlocked,
    #[error("The command could not start: {0}")]
    Start(String),
    #[error("Ghost is quitting.")]
    Closed,
}

/// One command, as the panel and the agent list it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct AgentTerminalInfo {
    pub id: String,
    pub chat_id: String,
    /// How the agent names it in this chat: `t1`, `t2`, ...
    pub name: String,
    pub command: String,
    /// The shell it runs in: "Git Bash", "PowerShell", "WSL", "Bash".
    pub shell: String,
    pub folder: String,
    pub started_at: Millis,
    pub ended_at: Option<Millis>,
    pub exit_code: Option<i32>,
    pub running: bool,
    /// Stopped by the person or the agent rather than ended on its own.
    pub stopped: bool,
}

/// One read of a command's output, from `from`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct AgentTerminalChunk {
    pub bytes: Vec<u8>,
    pub from: u64,
    /// Where the next read starts.
    pub next: u64,
    /// Output before `from` was dropped from the ring.
    pub truncated: bool,
    /// The command ended and every byte of it was read.
    pub done: bool,
    pub exit_code: Option<i32>,
}

/// A command started or ended, for the windows that show its chat.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct AgentTerminalNews {
    pub terminal: AgentTerminalInfo,
    pub started: bool,
}

/// The shells a command can run in on this computer.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ShellKind {
    /// Bash: Git Bash on Windows.
    Bash,
    PowerShell,
    /// Bash in the default WSL distribution (Windows).
    Wsl,
    Zsh,
    Sh,
}

impl ShellKind {
    /// The name an agent gives for it.
    pub fn parse(name: &str) -> Option<ShellKind> {
        match name.trim().to_ascii_lowercase().as_str() {
            "bash" | "git bash" | "git-bash" => Some(ShellKind::Bash),
            "powershell" | "pwsh" => Some(ShellKind::PowerShell),
            "wsl" => Some(ShellKind::Wsl),
            "zsh" => Some(ShellKind::Zsh),
            "sh" => Some(ShellKind::Sh),
            _ => None,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            ShellKind::Bash => "bash",
            ShellKind::PowerShell => "powershell",
            ShellKind::Wsl => "wsl",
            ShellKind::Zsh => "zsh",
            ShellKind::Sh => "sh",
        }
    }
}

/// A shell found on this computer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Shell {
    pub kind: ShellKind,
    pub label: String,
    pub program: PathBuf,
}

impl Shell {
    /// The arguments that run `command` once and exit with its status.
    pub fn args(&self, command: &str) -> Vec<OsString> {
        match self.kind {
            ShellKind::Bash | ShellKind::Sh => {
                let mut args: Vec<OsString> = Vec::new();
                if self.kind == ShellKind::Bash {
                    args.extend(["--noprofile".into(), "--norc".into()]);
                }
                args.extend(["-c".into(), command.into()]);
                args
            }
            ShellKind::Zsh => vec!["-f".into(), "-c".into(), command.into()],
            // A login shell inside WSL, for the distribution's own PATH.
            ShellKind::Wsl => vec!["-e".into(), "bash".into(), "-lc".into(), command.into()],
            ShellKind::PowerShell => {
                use base64::Engine as _;
                let script = powershell_script(command);
                let utf16: Vec<u8> = script
                    .encode_utf16()
                    .flat_map(|unit| unit.to_le_bytes())
                    .collect();
                vec![
                    "-NoLogo".into(),
                    "-NoProfile".into(),
                    "-NonInteractive".into(),
                    "-ExecutionPolicy".into(),
                    "Bypass".into(),
                    "-EncodedCommand".into(),
                    base64::engine::general_purpose::STANDARD
                        .encode(utf16)
                        .into(),
                ]
            }
        }
    }
}

/// `command` as PowerShell runs it from a pipe: UTF-8 output, no progress records (which
/// PowerShell writes to a redirected stream as CLIXML), and the exit status of the last command,
/// as Bash gives. Passed encoded, so no quote in the command meets Windows' argument rules.
fn powershell_script(command: &str) -> String {
    format!(
        "$ProgressPreference = 'SilentlyContinue'\ntry {{ [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 }} catch {{ }}\n$OutputEncoding = [System.Text.Encoding]::UTF8\n{command}\nif (-not $?) {{ if ($LASTEXITCODE) {{ exit $LASTEXITCODE }} else {{ exit 1 }} }}\n"
    )
}

/// The shells this computer has for the agent terminal, the default first: Git Bash on Windows
/// when it is installed, else PowerShell; Bash elsewhere, else sh.
pub fn shells(env: &ResolvedEnv) -> Vec<Shell> {
    let mut found = Vec::new();
    #[cfg(windows)]
    {
        if let Some(bash) = git_bash(env) {
            found.push(Shell {
                kind: ShellKind::Bash,
                label: "Git Bash".into(),
                program: bash,
            });
        }
        let root = env
            .vars
            .get(&ghost_process::EnvKey::from("SystemRoot"))
            .map(PathBuf::from)
            .filter(|root| root.is_absolute());
        let pwsh = ghost_process::find_exe("pwsh.exe", &env.vars);
        let windows_powershell = root
            .as_ref()
            .map(|root| root.join("System32/WindowsPowerShell/v1.0/powershell.exe"))
            .filter(|path| path.is_file());
        if let Some((program, label)) = pwsh
            .map(|path| (path, "PowerShell 7"))
            .or_else(|| windows_powershell.map(|path| (path, "PowerShell")))
        {
            found.push(Shell {
                kind: ShellKind::PowerShell,
                label: label.into(),
                program,
            });
        }
        if let Some(wsl) = root
            .as_ref()
            .map(|root| root.join("System32/wsl.exe"))
            .filter(|path| path.is_file())
        {
            found.push(Shell {
                kind: ShellKind::Wsl,
                label: "WSL".into(),
                program: wsl,
            });
        }
    }
    #[cfg(unix)]
    {
        let _ = env;
        for (kind, label, places) in [
            (ShellKind::Bash, "Bash", ["/bin/bash", "/usr/bin/bash"]),
            (ShellKind::Zsh, "Zsh", ["/bin/zsh", "/usr/bin/zsh"]),
            (ShellKind::Sh, "sh", ["/bin/sh", "/usr/bin/sh"]),
        ] {
            if let Some(program) = places.iter().map(PathBuf::from).find(|path| path.is_file()) {
                found.push(Shell {
                    kind,
                    label: label.into(),
                    program,
                });
            }
        }
    }
    found
}

/// Git for Windows' Bash: the one Claude Code is told about, else beside the `git` on PATH, else
/// in the usual install folders. Never `System32\bash.exe`, which is WSL's.
#[cfg(windows)]
pub(crate) fn git_bash(env: &ResolvedEnv) -> Option<PathBuf> {
    let var = |name: &str| {
        env.vars
            .get(&ghost_process::EnvKey::from(name))
            .map(PathBuf::from)
    };
    let named = var("CLAUDE_CODE_GIT_BASH_PATH").filter(|path| path.is_absolute());
    let beside_git = ghost_process::find_exe("git.exe", &env.vars).and_then(|git| {
        // <root>\cmd\git.exe, <root>\bin\git.exe or <root>\mingw64\bin\git.exe.
        git.ancestors()
            .skip(1)
            .take(3)
            .map(|root| root.join("bin").join("bash.exe"))
            .find(|bash| bash.is_file())
    });
    let installed = ["ProgramFiles", "ProgramW6432", "ProgramFiles(x86)"]
        .into_iter()
        .filter_map(var)
        .map(|root| root.join("Git").join("bin").join("bash.exe"))
        .chain(var("LOCALAPPDATA").map(|root| {
            root.join("Programs")
                .join("Git")
                .join("bin")
                .join("bash.exe")
        }));
    named
        .into_iter()
        .chain(beside_git)
        .chain(installed)
        .find(|path| {
            path.is_file()
                && !path
                    .to_string_lossy()
                    .to_ascii_lowercase()
                    .contains("\\system32\\")
        })
}

/// The output kept of one command.
#[derive(Default)]
struct Output {
    ring: VecDeque<u8>,
    /// Where `ring[0]` stands in the whole output.
    start: u64,
}

impl Output {
    fn end(&self) -> u64 {
        self.start + self.ring.len() as u64
    }

    fn push(&mut self, bytes: &[u8]) {
        self.ring.extend(bytes);
        let over = self.ring.len().saturating_sub(RING_BYTES);
        if over > 0 {
            self.ring.drain(..over);
            self.start += over as u64;
        }
    }

    /// Up to `max` bytes from `offset`, where they start, and whether output before them is gone.
    fn from(&self, offset: u64, max: usize) -> (u64, Vec<u8>, bool) {
        let truncated = offset < self.start;
        let from = offset.clamp(self.start, self.end());
        let skip = (from - self.start) as usize;
        let take = (self.ring.len() - skip).min(max);
        (
            from,
            self.ring.range(skip..skip + take).copied().collect(),
            truncated,
        )
    }
}

/// One command and its process.
pub struct Terminal {
    info: Mutex<AgentTerminalInfo>,
    output: Mutex<Output>,
    /// Counts up on every change of output or state, for waiting readers.
    changed: watch::Sender<u64>,
    input: Mutex<Option<ByteSink>>,
    /// Dropped when the command ends, which ends whatever it left behind.
    control: Mutex<Option<ProcessControl>>,
    /// Where the agent's next read starts.
    agent_offset: Mutex<u64>,
    /// The chat's folder, held until the command ends.
    guard: Mutex<Option<Box<dyn Send + Sync>>>,
}

impl Terminal {
    pub fn info(&self) -> AgentTerminalInfo {
        lock(&self.info).clone()
    }

    fn running(&self) -> bool {
        lock(&self.info).running
    }

    fn bump(&self) {
        self.changed
            .send_modify(|count| *count = count.wrapping_add(1));
    }

    fn append(&self, bytes: &[u8]) {
        lock(&self.output).push(bytes);
        self.bump();
    }

    /// The output the agent has not read yet, which it has read from now on. `skipped`: bytes
    /// it never saw because the ring dropped them first.
    pub fn take_for_agent(&self) -> (Vec<u8>, u64) {
        let output = lock(&self.output);
        let mut offset = lock(&self.agent_offset);
        let skipped = output.start.saturating_sub(*offset);
        let (_, bytes, _) = output.from(*offset, RING_BYTES);
        *offset = output.end();
        (bytes, skipped)
    }

    /// Whether the output after the agent's offset holds `needle`.
    pub fn agent_output_holds(&self, needle: &str) -> bool {
        let output = lock(&self.output);
        let offset = *lock(&self.agent_offset);
        let (_, bytes, _) = output.from(offset, RING_BYTES);
        String::from_utf8_lossy(&bytes).contains(needle)
    }

    /// Waits until `needle` shows in output the agent has not read, the command ends, or
    /// `deadline`, whichever comes first.
    pub async fn wait(&self, needle: Option<&str>, deadline: tokio::time::Instant) -> Waited {
        loop {
            // Subscribed before looking, so a change between the two is not missed.
            let mut changed = self.changed.subscribe();
            if let Some(needle) = needle.filter(|needle| !needle.is_empty())
                && self.agent_output_holds(needle)
            {
                return Waited::Found;
            }
            if !self.running() {
                return Waited::Ended;
            }
            match tokio::time::timeout_at(deadline, changed.changed()).await {
                Ok(Ok(())) => continue,
                _ if self.running() => return Waited::TimedOut,
                _ => return Waited::Ended,
            }
        }
    }
}

/// How a wait on a command ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Waited {
    Found,
    Ended,
    TimedOut,
}

impl std::fmt::Debug for Terminal {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Terminal")
            .field("info", &self.info())
            .finish_non_exhaustive()
    }
}

/// What a command starts with.
pub struct StartSpec {
    pub chat_id: String,
    pub command: String,
    pub shell: Shell,
    pub folder: PathBuf,
    pub env: Arc<ResolvedEnv>,
    /// Set after the scrub: the project's variables, the worktree's port, and what keeps
    /// programs from waiting on a pager or a prompt.
    pub set_env: Vec<(OsString, OsString)>,
    /// Holds the folder while the command runs.
    pub guard: Box<dyn Send + Sync>,
}

type Observer = Arc<dyn Fn(AgentTerminalNews) + Send + Sync>;

struct Inner {
    spawner: Arc<Spawner>,
    terminals: Mutex<Vec<Arc<Terminal>>>,
    /// The last number given in each chat, for `t1`, `t2`, ...
    numbers: Mutex<HashMap<String, u64>>,
    observer: Mutex<Option<Observer>>,
    closed: AtomicBool,
    rt: tokio::runtime::Handle,
}

/// Every chat's agent terminals. Clones share them.
#[derive(Clone)]
pub struct AgentTerminals {
    inner: Arc<Inner>,
}

impl std::fmt::Debug for AgentTerminals {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AgentTerminals")
            .field("terminals", &lock(&self.inner.terminals).len())
            .finish_non_exhaustive()
    }
}

impl AgentTerminals {
    pub fn new(spawner: Arc<Spawner>, rt: tokio::runtime::Handle) -> AgentTerminals {
        AgentTerminals {
            inner: Arc::new(Inner {
                spawner,
                terminals: Mutex::new(Vec::new()),
                numbers: Mutex::new(HashMap::new()),
                observer: Mutex::new(None),
                closed: AtomicBool::new(false),
                rt,
            }),
        }
    }

    /// Who hears that a command started or ended: the app, which tells its windows.
    pub fn set_observer(&self, observer: Option<Observer>) {
        *lock(&self.inner.observer) = observer;
    }

    fn tell(&self, terminal: &Terminal, started: bool) {
        let observer = lock(&self.inner.observer).clone();
        if let Some(observer) = observer {
            observer(AgentTerminalNews {
                terminal: terminal.info(),
                started,
            });
        }
    }

    /// Starts `spec.command`, or says why not. The command counts against the limits from here.
    pub async fn start(&self, spec: StartSpec) -> Result<Arc<Terminal>, AgentTerminalError> {
        if spec.command.len() > MAX_COMMAND {
            return Err(AgentTerminalError::TooLong);
        }
        if self.inner.closed.load(Ordering::Acquire) {
            return Err(AgentTerminalError::Closed);
        }
        let (changed, _) = watch::channel(0);
        let terminal = {
            let mut terminals = lock(&self.inner.terminals);
            let running: Vec<&Arc<Terminal>> = terminals.iter().filter(|t| t.running()).collect();
            if running.len() >= MAX_RUNNING {
                return Err(AgentTerminalError::Full);
            }
            if running
                .iter()
                .filter(|t| lock(&t.info).chat_id == spec.chat_id)
                .count()
                >= MAX_RUNNING_PER_CHAT
            {
                return Err(AgentTerminalError::ChatFull);
            }
            let number = {
                let mut numbers = lock(&self.inner.numbers);
                let number = numbers.entry(spec.chat_id.clone()).or_insert(0);
                *number += 1;
                *number
            };
            let terminal = Arc::new(Terminal {
                info: Mutex::new(AgentTerminalInfo {
                    id: crate::ids::new_id(),
                    chat_id: spec.chat_id.clone(),
                    name: format!("t{number}"),
                    command: spec.command.clone(),
                    shell: spec.shell.label.clone(),
                    folder: crate::fsutil::plain_path(&spec.folder)
                        .to_string_lossy()
                        .into_owned(),
                    started_at: crate::time::now_millis(),
                    ended_at: None,
                    exit_code: None,
                    running: true,
                    stopped: false,
                }),
                output: Mutex::new(Output::default()),
                changed,
                input: Mutex::new(None),
                control: Mutex::new(None),
                agent_offset: Mutex::new(0),
                guard: Mutex::new(Some(spec.guard)),
            });
            terminals.push(Arc::clone(&terminal));
            terminal
        };
        let launch = LaunchSpec {
            label: format!("Agent terminal ({})", spec.shell.label),
            program: crate::fsutil::plain_path(&spec.shell.program),
            args: spec.shell.args(&spec.command),
            cwd: ProcessCwd::Fixed(crate::fsutil::plain_path(&spec.folder)),
            set_env: spec.set_env,
            daemons: Vec::new(),
            startup_timeout: Duration::from_secs(15),
        };
        let started = tokio::time::timeout(
            Duration::from_secs(15),
            self.inner.spawner.spawn_raw(SpawnSpec {
                launch,
                folder: spec.folder,
                env: spec.env,
                max_line_bytes: ghost_process::MAX_LINE_BYTES,
            }),
        )
        .await;
        let process = match started {
            Ok(Ok(process)) => process,
            Ok(Err(error)) => {
                let message = error.to_string();
                self.failed(&terminal, &message);
                return Err(AgentTerminalError::Start(message));
            }
            Err(_) => {
                let message = "the shell did not start in 15 seconds".to_owned();
                self.failed(&terminal, &message);
                return Err(AgentTerminalError::Start(message));
            }
        };
        let ghost_process::RawProcess {
            stdin,
            stdout,
            stderr,
            control,
        } = process;
        *lock(&terminal.input) = Some(stdin);
        *lock(&terminal.control) = Some(control.clone());
        // A quit or a deleted chat may have come while the shell started.
        if self.inner.closed.load(Ordering::Acquire) || lock(&terminal.info).stopped {
            control.kill_tree();
        }
        // Told before anything can end it, so a window never hears of the end first.
        self.tell(&terminal, true);
        let pumps = [
            self.inner.rt.spawn(pump(stdout, Arc::downgrade(&terminal))),
            self.inner.rt.spawn(pump(stderr, Arc::downgrade(&terminal))),
        ];
        let terminals = self.clone();
        let watched = Arc::clone(&terminal);
        self.inner.rt.spawn(async move {
            let exit = control.exited().await;
            drop(control);
            let _ = tokio::time::timeout(DRAIN_GRACE, futures::future::join_all(pumps)).await;
            terminals.finish(&watched, exit.code);
        });
        Ok(terminal)
    }

    /// A command that never started: the panel shows why.
    fn failed(&self, terminal: &Arc<Terminal>, message: &str) {
        terminal.append(format!("Ghost could not start this command: {message}\r\n").as_bytes());
        self.finish(terminal, None);
    }

    /// Marks `terminal` ended: its folder is let go, and what it left running is ended. Runs
    /// once per command: from the exit watcher, or from [`Self::failed`] when there is none.
    fn finish(&self, terminal: &Arc<Terminal>, code: Option<i32>) {
        if !terminal.running() {
            return;
        }
        // Let go first: whoever sees the command ended counts on its folder being free.
        if let Some(input) = lock(&terminal.input).take() {
            input.close();
        }
        drop(lock(&terminal.control).take());
        drop(lock(&terminal.guard).take());
        let chat_id = {
            let mut info = lock(&terminal.info);
            info.running = false;
            info.exit_code = code;
            info.ended_at = Some(crate::time::now_millis());
            info.chat_id.clone()
        };
        self.prune(&chat_id);
        terminal.bump();
        self.tell(terminal, false);
    }

    /// Keeps the newest [`KEPT_PER_CHAT`] ended commands of a chat.
    fn prune(&self, chat_id: &str) {
        let mut terminals = lock(&self.inner.terminals);
        let ended: Vec<String> = terminals
            .iter()
            .filter(|t| {
                let info = lock(&t.info);
                info.chat_id == chat_id && !info.running
            })
            .map(|t| t.info().id)
            .collect();
        if ended.len() > KEPT_PER_CHAT {
            let drop_ids = &ended[..ended.len() - KEPT_PER_CHAT];
            terminals.retain(|t| !drop_ids.contains(&lock(&t.info).id));
        }
    }

    /// A chat's commands, oldest first.
    pub fn list(&self, chat_id: &str) -> Vec<AgentTerminalInfo> {
        lock(&self.inner.terminals)
            .iter()
            .map(|t| t.info())
            .filter(|info| info.chat_id == chat_id)
            .collect()
    }

    /// A chat's command by the name its agent knows (`t3`).
    pub fn named(&self, chat_id: &str, name: &str) -> Result<Arc<Terminal>, AgentTerminalError> {
        lock(&self.inner.terminals)
            .iter()
            .find(|t| {
                let info = lock(&t.info);
                info.chat_id == chat_id && info.name == name.trim()
            })
            .cloned()
            .ok_or_else(|| AgentTerminalError::Unknown(name.trim().to_owned()))
    }

    /// A command by its id, for the panel.
    pub fn by_id(&self, id: &str) -> Option<Arc<Terminal>> {
        lock(&self.inner.terminals)
            .iter()
            .find(|t| lock(&t.info).id == id)
            .cloned()
    }

    /// Output from `offset`, waiting up to `wait` for some when there is none yet.
    pub async fn read(&self, id: &str, offset: u64, wait: Duration) -> Option<AgentTerminalChunk> {
        let terminal = self.by_id(id)?;
        let deadline = tokio::time::Instant::now() + wait;
        loop {
            let mut changed = terminal.changed.subscribe();
            let (chunk, waiting) = {
                let output = lock(&terminal.output);
                let info = lock(&terminal.info);
                let (from, bytes, truncated) = output.from(offset, MAX_CHUNK);
                let next = from + bytes.len() as u64;
                let done = !info.running && next >= output.end();
                let waiting = bytes.is_empty() && !done && !truncated;
                (
                    AgentTerminalChunk {
                        bytes,
                        from,
                        next,
                        truncated,
                        done,
                        exit_code: info.exit_code,
                    },
                    waiting,
                )
            };
            if !waiting {
                return Some(chunk);
            }
            match tokio::time::timeout_at(deadline, changed.changed()).await {
                Ok(Ok(())) => continue,
                _ => return Some(chunk),
            }
        }
    }

    /// Sends `bytes` to a running command's input.
    pub fn write(&self, terminal: &Terminal, bytes: Vec<u8>) -> Result<(), AgentTerminalError> {
        if bytes.len() > MAX_INPUT {
            return Err(AgentTerminalError::InputTooLarge);
        }
        let name = lock(&terminal.info).name.clone();
        let input = lock(&terminal.input).clone();
        let Some(input) = input.filter(|_| terminal.running()) else {
            return Err(AgentTerminalError::Ended(name));
        };
        input.try_write(bytes).map_err(|error| match error.kind() {
            std::io::ErrorKind::WouldBlock => AgentTerminalError::InputBlocked,
            _ => AgentTerminalError::Ended(name),
        })
    }

    /// Ends a command and everything it started.
    pub fn stop(&self, terminal: &Terminal) {
        lock(&terminal.info).stopped = true;
        if let Some(control) = lock(&terminal.control).as_ref() {
            control.kill_tree();
        }
        terminal.bump();
    }

    /// Ends and forgets a chat's commands (the chat was removed or archived), waiting up to five
    /// seconds for them to end and let go of its folder.
    pub async fn stop_chat(&self, chat_id: &str) {
        let gone: Vec<Arc<Terminal>> = {
            let mut terminals = lock(&self.inner.terminals);
            let (gone, kept): (Vec<Arc<Terminal>>, Vec<Arc<Terminal>>) = terminals
                .drain(..)
                .partition(|t| lock(&t.info).chat_id == chat_id);
            *terminals = kept;
            gone
        };
        for terminal in &gone {
            self.stop(terminal);
        }
        let deadline = tokio::time::Instant::now() + Duration::from_secs(5);
        for terminal in &gone {
            terminal.wait(None, deadline).await;
        }
    }

    /// Ends every command for good: Ghost is quitting, or the profile closes.
    pub fn stop_all(&self) {
        self.inner.closed.store(true, Ordering::Release);
        let all: Vec<Arc<Terminal>> = lock(&self.inner.terminals).clone();
        for terminal in all {
            self.stop(&terminal);
        }
    }

    /// Stops every command that runs, in every chat (the person turned the agent terminal off).
    /// Their output stays listed; new commands may start once it is on again.
    pub fn stop_running(&self) {
        let all: Vec<Arc<Terminal>> = lock(&self.inner.terminals).clone();
        for terminal in all.iter().filter(|terminal| terminal.running()) {
            self.stop(terminal);
        }
    }

    /// Commands that run now, in every chat.
    pub fn running(&self) -> usize {
        lock(&self.inner.terminals)
            .iter()
            .filter(|t| t.running())
            .count()
    }
}

/// Copies one of a command's streams into its output until the stream ends.
async fn pump(mut stream: impl tokio::io::AsyncRead + Unpin, terminal: std::sync::Weak<Terminal>) {
    let mut buffer = vec![0; 16 * 1024];
    loop {
        match stream.read(&mut buffer).await {
            Ok(0) | Err(_) => break,
            Ok(read) => match terminal.upgrade() {
                Some(terminal) => terminal.append(&buffer[..read]),
                None => break,
            },
        }
    }
}

/// The most an agent reads of one answer: its start and its end, the middle left out.
pub const AGENT_CHARS: usize = 30_000;
const AGENT_HEAD_CHARS: usize = 4_000;

/// Output as an agent reads it: UTF-8, without colour and cursor codes, each line as it was
/// left after any carriage returns (a progress bar's last state), and cut to [`AGENT_CHARS`]
/// with its start and end kept.
pub fn agent_text(bytes: &[u8]) -> String {
    let text = strip_codes(&String::from_utf8_lossy(bytes));
    let mut lines = Vec::new();
    for line in text.split('\n') {
        let line = line.strip_suffix('\r').unwrap_or(line);
        lines.push(match line.rfind('\r') {
            Some(at) => &line[at + 1..],
            None => line,
        });
    }
    cut(&lines.join("\n"))
}

fn cut(text: &str) -> String {
    let count = text.chars().count();
    if count <= AGENT_CHARS {
        return text.to_owned();
    }
    let tail = AGENT_CHARS - AGENT_HEAD_CHARS;
    let head: String = text.chars().take(AGENT_HEAD_CHARS).collect();
    let end: String = text.chars().skip(count - tail).collect();
    format!(
        "{head}\n[... {} characters left out ...]\n{end}",
        count - AGENT_HEAD_CHARS - tail
    )
}

/// Removes terminal control sequences: CSI (colours, cursor moves), OSC (titles, links) and the
/// other escapes, and control characters but tab, newline and carriage return.
fn strip_codes(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '\u{1b}' => match chars.next() {
                Some('[') => {
                    // Parameters and intermediates, then one final byte.
                    for c in chars.by_ref() {
                        if ('\u{40}'..='\u{7e}').contains(&c) {
                            break;
                        }
                    }
                }
                Some(']') => {
                    // Until BEL or ESC \.
                    while let Some(c) = chars.next() {
                        if c == '\u{7}' {
                            break;
                        }
                        if c == '\u{1b}' && chars.peek() == Some(&'\\') {
                            chars.next();
                            break;
                        }
                    }
                }
                Some('(' | ')' | '*' | '+') => {
                    chars.next();
                }
                _ => {}
            },
            '\t' | '\n' | '\r' => out.push(c),
            c if c.is_control() => {}
            c => out.push(c),
        }
    }
    out
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// What every command gets after the scrub, so it neither waits on a pager nor on a prompt
/// nobody sees, and prints as it goes.
pub fn quiet_env() -> Vec<(OsString, OsString)> {
    [
        ("PAGER", "cat"),
        ("GIT_PAGER", "cat"),
        ("GIT_TERMINAL_PROMPT", "0"),
        ("PYTHONUNBUFFERED", "1"),
    ]
    .into_iter()
    .map(|(name, value)| (name.into(), value.into()))
    .collect()
}

/// `WSLENV` naming `names` as well as what it named, so WSL passes them on.
pub fn wsl_env(env: &ResolvedEnv, names: &[String]) -> Option<(OsString, OsString)> {
    if names.is_empty() {
        return None;
    }
    let mut listed: Vec<String> = env
        .vars
        .get(&ghost_process::EnvKey::from("WSLENV"))
        .map(|value| value.to_string_lossy().into_owned())
        .unwrap_or_default()
        .split(':')
        .filter(|name| !name.is_empty())
        .map(str::to_owned)
        .collect();
    for name in names {
        if !listed.iter().any(|entry| {
            entry
                .split('/')
                .next()
                .unwrap_or(entry)
                .eq_ignore_ascii_case(name)
        }) {
            listed.push(name.clone());
        }
    }
    Some(("WSLENV".into(), listed.join(":").into()))
}

/// The folder a command runs in as the agent reads it.
pub fn shown_folder(folder: &Path) -> String {
    crate::fsutil::plain_path(folder)
        .to_string_lossy()
        .into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_ring_keeps_the_newest_bytes_and_says_what_it_dropped() {
        let mut output = Output::default();
        output.push(&vec![b'a'; RING_BYTES]);
        output.push(b"bc");
        assert_eq!(output.start, 2);
        assert_eq!(output.end(), RING_BYTES as u64 + 2);
        let (from, bytes, truncated) = output.from(0, 4);
        assert!(truncated);
        assert_eq!(from, 2);
        assert_eq!(bytes, b"aaaa");
        let (from, bytes, truncated) = output.from(RING_BYTES as u64, 10);
        assert!(!truncated);
        assert_eq!(from, RING_BYTES as u64);
        assert_eq!(bytes, b"bc");
        let (_, bytes, _) = output.from(u64::MAX, 10);
        assert!(bytes.is_empty());
    }

    #[test]
    fn an_agent_reads_plain_lines() {
        let raw = b"\x1b[32mok\x1b[0m 3 tests\r\n10%\r50%\r100%\ndone\x1b]0;title\x07!\n";
        assert_eq!(agent_text(raw), "ok 3 tests\n100%\ndone!\n");
    }

    #[test]
    fn long_output_keeps_its_start_and_end() {
        let text = format!(
            "{}{}",
            "a".repeat(AGENT_HEAD_CHARS),
            "b".repeat(AGENT_CHARS * 2)
        );
        let cut = agent_text(text.as_bytes());
        assert!(cut.starts_with(&"a".repeat(AGENT_HEAD_CHARS)));
        assert!(cut.ends_with(&"b".repeat(100)));
        assert!(cut.contains("characters left out"));
        assert!(cut.chars().count() < AGENT_CHARS + 100);
    }

    #[test]
    fn powershell_gets_the_command_encoded_and_its_status_back() {
        let shell = Shell {
            kind: ShellKind::PowerShell,
            label: "PowerShell".into(),
            program: PathBuf::from("powershell.exe"),
        };
        let args = shell.args("Write-Output \"it's\"");
        let encoded = args.last().unwrap().to_string_lossy().into_owned();
        use base64::Engine as _;
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(encoded)
            .unwrap();
        let units: Vec<u16> = bytes
            .chunks(2)
            .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
            .collect();
        let script = String::from_utf16(&units).unwrap();
        assert!(script.contains("Write-Output \"it's\""));
        assert!(script.contains("$ProgressPreference = 'SilentlyContinue'"));
        assert!(script.ends_with("exit 1 } }\n"));
    }

    #[test]
    fn shells_are_named_as_agents_name_them() {
        assert_eq!(ShellKind::parse("Git Bash"), Some(ShellKind::Bash));
        assert_eq!(ShellKind::parse("pwsh"), Some(ShellKind::PowerShell));
        assert_eq!(ShellKind::parse("WSL"), Some(ShellKind::Wsl));
        assert_eq!(ShellKind::parse("fish"), None);
    }

    #[test]
    fn wsl_is_told_the_names_once() {
        let env = ResolvedEnv {
            vars: [(
                ghost_process::EnvKey::from("WSLENV"),
                OsString::from("USERPROFILE/p:API_URL"),
            )]
            .into_iter()
            .collect(),
            source: ghost_process::EnvSource::WindowsRegistry,
            warnings: Vec::new(),
            resolved_at_ms: 0,
        };
        let (_, value) = wsl_env(&env, &["api_url".into(), "TOKEN".into()]).unwrap();
        assert_eq!(value, OsString::from("USERPROFILE/p:API_URL:TOKEN"));
        assert!(wsl_env(&env, &[]).is_none());
    }

    // Real processes, in this computer's default shell: Bash on Linux and macOS, Git Bash (or
    // PowerShell without it) on Windows.

    fn real_env() -> Arc<ResolvedEnv> {
        Arc::new(ResolvedEnv {
            vars: ghost_process::process_env(),
            source: ghost_process::EnvSource::Fallback {
                reason: "test".into(),
            },
            warnings: Vec::new(),
            resolved_at_ms: 0,
        })
    }

    fn default_shell(env: &ResolvedEnv) -> Shell {
        shells(env)
            .into_iter()
            .next()
            .expect("this computer has a shell for the agent terminal")
    }

    /// Prints `text`, then exits with `code`.
    fn says(shell: &Shell, text: &str, code: i32) -> String {
        match shell.kind {
            ShellKind::PowerShell => format!("Write-Output '{text}'; exit {code}"),
            _ => format!("echo {text}; exit {code}"),
        }
    }

    /// Prints `text`, then runs until stopped.
    fn keeps_running(shell: &Shell, text: &str) -> String {
        match shell.kind {
            ShellKind::PowerShell => format!("Write-Output '{text}'; Start-Sleep -Seconds 120"),
            _ => format!("echo {text}; sleep 120"),
        }
    }

    /// Reads a line, then prints it back.
    fn answers(shell: &Shell) -> String {
        match shell.kind {
            ShellKind::PowerShell => {
                "$line = [Console]::In.ReadLine(); Write-Output \"got:$line\"".into()
            }
            _ => "read line; echo \"got:$line\"".into(),
        }
    }

    fn spec(chat: &str, command: String, shell: &Shell, folder: &Path) -> StartSpec {
        StartSpec {
            chat_id: chat.into(),
            command,
            shell: shell.clone(),
            folder: folder.into(),
            env: real_env(),
            set_env: quiet_env(),
            guard: Box::new(()),
        }
    }

    fn registry() -> AgentTerminals {
        AgentTerminals::new(
            Spawner::new(
                ghost_process::LeftoverRegistry::disabled(),
                tokio::runtime::Handle::current(),
            ),
            tokio::runtime::Handle::current(),
        )
    }

    /// A window's reads from `offset` until the command ended: its bytes and exit code.
    async fn read_to_end(
        terminals: &AgentTerminals,
        id: &str,
        from: u64,
    ) -> (Vec<u8>, Option<i32>) {
        let mut bytes = Vec::new();
        let mut offset = from;
        let code = tokio::time::timeout(Duration::from_secs(60), async {
            loop {
                let chunk = terminals
                    .read(id, offset, Duration::from_secs(5))
                    .await
                    .expect("the command is listed");
                assert_eq!(chunk.from, offset);
                bytes.extend(&chunk.bytes);
                offset = chunk.next;
                if chunk.done {
                    return chunk.exit_code;
                }
            }
        })
        .await
        .expect("the command ended within a minute");
        (bytes, code)
    }

    async fn ended(terminal: &Terminal) {
        let deadline = tokio::time::Instant::now() + Duration::from_secs(30);
        assert_eq!(terminal.wait(None, deadline).await, Waited::Ended);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_command_runs_and_every_reader_reads_all_of_it() {
        let folder = tempfile::tempdir().unwrap();
        let shell = default_shell(&real_env());
        let terminals = registry();
        let heard = Arc::new(Mutex::new(Vec::new()));
        let told = Arc::clone(&heard);
        terminals.set_observer(Some(Arc::new(move |news: AgentTerminalNews| {
            lock(&told).push((news.started, news.terminal.running));
        })));
        let terminal = terminals
            .start(spec(
                "chat",
                says(&shell, "hello-from-the-agent", 3),
                &shell,
                folder.path(),
            ))
            .await
            .unwrap();
        let id = terminal.info().id;
        let (first, code) = read_to_end(&terminals, &id, 0).await;
        assert_eq!(code, Some(3));
        assert!(String::from_utf8_lossy(&first).contains("hello-from-the-agent"));
        // A window that opens later reads all of it again, from the start.
        let (again, code) = read_to_end(&terminals, &id, 0).await;
        assert_eq!((again, code), (first, Some(3)));
        let info = terminal.info();
        assert_eq!(info.name, "t1");
        assert_eq!(info.shell, shell.label);
        assert!(!info.running && !info.stopped);
        assert!(info.ended_at.is_some());
        // The agent reads at an offset of its own, which the windows' reads do not move.
        let (bytes, skipped) = terminal.take_for_agent();
        assert_eq!(skipped, 0);
        assert!(agent_text(&bytes).contains("hello-from-the-agent"));
        assert!(terminal.take_for_agent().0.is_empty());
        // Started, then ended, in that order, however fast the command was. The end is told
        // just after readers can see it (its folder is let go first), so it may come a moment
        // after the last read.
        let deadline = tokio::time::Instant::now() + Duration::from_secs(10);
        loop {
            let told = lock(&heard).len();
            if told >= 2 || tokio::time::Instant::now() >= deadline {
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        assert_eq!(*lock(&heard), vec![(true, true), (false, false)]);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn input_reaches_a_running_command_and_not_an_ended_one() {
        let folder = tempfile::tempdir().unwrap();
        let shell = default_shell(&real_env());
        let terminals = registry();
        let terminal = terminals
            .start(spec("chat", answers(&shell), &shell, folder.path()))
            .await
            .unwrap();
        terminals.write(&terminal, b"typed\n".to_vec()).unwrap();
        let (output, code) = read_to_end(&terminals, &terminal.info().id, 0).await;
        assert_eq!(code, Some(0));
        assert!(String::from_utf8_lossy(&output).contains("got:typed"));
        assert_eq!(
            terminals.write(&terminal, b"late\n".to_vec()),
            Err(AgentTerminalError::Ended("t1".into()))
        );
        assert_eq!(
            terminals.write(&terminal, vec![b'a'; MAX_INPUT + 1]),
            Err(AgentTerminalError::InputTooLarge)
        );
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_chat_runs_four_at_once_and_stopping_one_frees_its_place() {
        let folder = tempfile::tempdir().unwrap();
        let shell = default_shell(&real_env());
        let terminals = registry();
        let start = |chat: &str| {
            terminals.start(spec(
                chat,
                keeps_running(&shell, "up"),
                &shell,
                folder.path(),
            ))
        };
        let mut running = Vec::new();
        for _ in 0..MAX_RUNNING_PER_CHAT {
            running.push(start("chat").await.unwrap());
        }
        assert_eq!(
            start("chat").await.unwrap_err(),
            AgentTerminalError::ChatFull
        );
        // The limit is per chat: another chat still starts, and numbers its own.
        let other = start("other").await.unwrap();
        assert_eq!(other.info().name, "t1");
        assert_eq!(terminals.running(), MAX_RUNNING_PER_CHAT + 1);
        // A command that waits for text finds it.
        let deadline = tokio::time::Instant::now() + Duration::from_secs(30);
        assert_eq!(running[0].wait(Some("up"), deadline).await, Waited::Found);

        terminals.stop(&running[0]);
        ended(&running[0]).await;
        let info = running[0].info();
        assert!(info.stopped && !info.running);
        let fifth = start("chat").await.unwrap();
        assert_eq!(fifth.info().name, "t5");

        // Turning the agent terminal off stops what runs and keeps it listed.
        terminals.stop_running();
        for terminal in running.iter().chain([&other, &fifth]) {
            ended(terminal).await;
        }
        assert_eq!(terminals.running(), 0);
        assert_eq!(terminals.list("chat").len(), 5);
        assert!(terminals.list("chat").iter().all(|info| info.stopped));
        // Turned on again, a command starts.
        let after = terminals
            .start(spec(
                "chat",
                says(&shell, "again", 0),
                &shell,
                folder.path(),
            ))
            .await
            .unwrap();
        let (_, code) = read_to_end(&terminals, &after.info().id, 0).await;
        assert_eq!(code, Some(0));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_chat_keeps_its_newest_ended_commands() {
        let folder = tempfile::tempdir().unwrap();
        let shell = default_shell(&real_env());
        let terminals = registry();
        for number in 1..=KEPT_PER_CHAT + 2 {
            let terminal = terminals
                .start(spec(
                    "chat",
                    says(&shell, &format!("n{number}"), 0),
                    &shell,
                    folder.path(),
                ))
                .await
                .unwrap();
            ended(&terminal).await;
        }
        // The last one is pruned a moment after it reads as ended.
        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let names = loop {
            let names: Vec<String> = terminals
                .list("chat")
                .into_iter()
                .map(|info| info.name)
                .collect();
            if names.len() <= KEPT_PER_CHAT || std::time::Instant::now() > deadline {
                break names;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        };
        let newest: Vec<String> = (3..=KEPT_PER_CHAT + 2).map(|n| format!("t{n}")).collect();
        assert_eq!(names, newest);
        assert!(terminals.named("chat", "t1").is_err());
        assert!(terminals.named("chat", " t3 ").is_ok());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_removed_chat_ends_its_commands_and_lets_go_of_its_folder() {
        struct Guard(Arc<AtomicBool>);
        impl Drop for Guard {
            fn drop(&mut self) {
                self.0.store(true, Ordering::Release);
            }
        }
        let folder = tempfile::tempdir().unwrap();
        let shell = default_shell(&real_env());
        let terminals = registry();
        let released = Arc::new(AtomicBool::new(false));
        let mut held = spec("chat", keeps_running(&shell, "up"), &shell, folder.path());
        held.guard = Box::new(Guard(Arc::clone(&released)));
        let terminal = terminals.start(held).await.unwrap();
        let kept = terminals
            .start(spec(
                "other",
                keeps_running(&shell, "up"),
                &shell,
                folder.path(),
            ))
            .await
            .unwrap();
        assert!(!released.load(Ordering::Acquire));
        terminals.stop_chat("chat").await;
        assert!(released.load(Ordering::Acquire));
        assert!(!terminal.info().running);
        assert!(terminals.list("chat").is_empty());
        assert!(terminals.by_id(&terminal.info().id).is_none());
        assert!(
            terminals
                .read(&terminal.info().id, 0, Duration::ZERO)
                .await
                .is_none()
        );
        // Another chat's command runs on.
        assert!(kept.info().running);

        // Quitting ends the rest and starts nothing new.
        terminals.stop_all();
        ended(&kept).await;
        assert_eq!(
            terminals
                .start(spec(
                    "other",
                    says(&shell, "late", 0),
                    &shell,
                    folder.path()
                ))
                .await
                .unwrap_err(),
            AgentTerminalError::Closed
        );
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_command_that_cannot_start_says_why_in_its_tab() {
        let folder = tempfile::tempdir().unwrap();
        let terminals = registry();
        let heard = Arc::new(Mutex::new(Vec::new()));
        let told = Arc::clone(&heard);
        terminals.set_observer(Some(Arc::new(move |news: AgentTerminalNews| {
            lock(&told).push(news.started);
        })));
        let missing = Shell {
            kind: ShellKind::Bash,
            label: "Bash".into(),
            program: folder.path().join("no-such-shell"),
        };
        let error = terminals
            .start(spec("chat", "echo hi".into(), &missing, folder.path()))
            .await
            .unwrap_err();
        assert!(matches!(error, AgentTerminalError::Start(_)), "{error:?}");
        let listed = terminals.list("chat");
        assert_eq!(listed.len(), 1);
        assert!(!listed[0].running);
        let (output, code) = read_to_end(&terminals, &listed[0].id, 0).await;
        assert_eq!(code, None);
        assert!(String::from_utf8_lossy(&output).contains("Ghost could not start this command"));
        assert_eq!(*lock(&heard), vec![false]);
        assert_eq!(terminals.running(), 0);

        let long = "x".repeat(MAX_COMMAND + 1);
        assert_eq!(
            terminals
                .start(spec("chat", long, &missing, folder.path()))
                .await
                .unwrap_err(),
            AgentTerminalError::TooLong
        );
    }
}
