//! A project's environment (docs/project-environment.md): the variables and secrets its agents'
//! commands get, set on the project's page (owner, 5 December 2026: "add an env variable and live,
//! it will give it to it").
//!
//! Every value is sealed with AES-256-GCM before it reaches the database, bound to its project and
//! its name, under one random key per profile. The key lives in the system's secure storage
//! ([`TokenVault`]); the profile's `project-env.json` only names it. Calls that touch the key do
//! blocking I/O: run them on a blocking worker.
//!
//! Values reach agents three ways: the start of an agent's process (every agent but Claude Code
//! on this computer), a script Claude Code reads before each of its commands ([`env_script`]), and
//! Ghost's own agent terminal, which reads them at each command. The names agents sign in with
//! ([`AGENT_SIGN_IN`]) never reach an agent's own process, so a project's `ANTHROPIC_API_KEY` for
//! the person's app never turns Claude Code onto that key.

use crate::agent_accounts::TokenVault;
use crate::fsutil::{JsonFile, read_json, write_json_atomic};
use aes_gcm::{
    Aes256Gcm, Nonce,
    aead::{Aead, KeyInit, Payload},
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use ghost_protocol::Millis;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use std::ffi::{OsStr, OsString};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use zeroize::Zeroizing;

/// The most variables a project holds. Agents in WSL take at most 64 variables and 64 KiB from
/// Ghost in all, so a project's share leaves room for Ghost's own.
pub const MAX_VARS: usize = 48;
/// The most bytes a project's names and values hold together.
pub const MAX_BYTES: usize = 48 * 1024;
const MAX_NAME_BYTES: usize = 128;
/// A secret shorter than this is kept and given to agents, but hiding it in what a chat shows would
/// hide ordinary words too, so it is not hidden there. The page says so when one is saved.
pub const SHORT_SECRET_CHARS: usize = 6;

const KEY_FILE: &str = "project-env.json";
const KEY_VERSION: u32 = 1;
const KEY_BYTES: usize = 32;
const NONCE_BYTES: usize = 12;
const TAG_BYTES: usize = 16;
/// Bound into every seal with the project and the name.
const LABEL: &str = "ghost project env v1";

/// Names a project cannot set: the ones that decide where programs, homes and repositories are,
/// what a shell runs before a command, and Ghost's own. Compared ignoring ASCII case.
const REFUSED: &[&str] = &[
    "PATH",
    "PATHEXT",
    "HOME",
    "USERPROFILE",
    "SYSTEMROOT",
    "WINDIR",
    "COMSPEC",
    "SHELL",
    "PWD",
    "TEMP",
    "TMP",
    "TMPDIR",
    "WSLENV",
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "CLAUDE_CONFIG_DIR",
    "CODEX_HOME",
    "PI_CODING_AGENT_DIR",
    "GROK_HOME",
    "CLAUDE_ENV_FILE",
    "BASH_ENV",
    "ENV",
    "PROMPT_COMMAND",
    "NODE_OPTIONS",
];
const REFUSED_PREFIXES: &[&str] = &["LD_", "DYLD_", "GHOST_", "O7_", "AURACODE_", "AURA_"];

/// Names agents read to sign in or to choose their provider. A project may hold them, for the
/// person's own programs, but they reach only the agents' commands, never an agent itself.
pub const AGENT_SIGN_IN: &[&str] = &[
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_AUTH_TOKEN",
    "ANTHROPIC_BASE_URL",
    "CLAUDE_CODE_OAUTH_TOKEN",
    "CLAUDE_CODE_USE_BEDROCK",
    "CLAUDE_CODE_USE_VERTEX",
    "CLAUDE_CODE_USE_FOUNDRY",
    "OPENAI_API_KEY",
    "OPENAI_BASE_URL",
    "CODEX_API_KEY",
    "XAI_API_KEY",
    "GROK_API_KEY",
    "CURSOR_API_KEY",
    "GEMINI_API_KEY",
    "GOOGLE_API_KEY",
    "OPENROUTER_API_KEY",
];

/// Why a call failed. Messages are written to be shown as they are and never hold a value.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum EnvError {
    #[error("{0}")]
    Invalid(String),
    #[error("{0}")]
    Unavailable(String),
    #[error("{0}")]
    Vault(String),
    #[error(
        "The key that opens this profile's project variables is gone from this computer's secure storage. Delete the variables and add them again."
    )]
    KeyLost,
    #[error("The project variables could not be saved. {0}")]
    Storage(String),
}

/// Whether `name` can be a project's variable; the reason when it cannot.
pub fn check_name(name: &str) -> Result<(), String> {
    let mut chars = name.chars();
    let shaped = name.len() <= MAX_NAME_BYTES
        && chars
            .next()
            .is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_');
    if !shaped {
        let shown: String = name.chars().take(40).collect();
        return Err(if name.is_empty() {
            "A variable needs a name.".into()
        } else {
            format!(
                "“{shown}” is not a variable name. Use letters, digits and underscores, and begin with a letter or an underscore."
            )
        });
    }
    let upper = name.to_ascii_uppercase();
    if REFUSED.contains(&upper.as_str())
        || REFUSED_PREFIXES
            .iter()
            .any(|prefix| upper.starts_with(prefix))
        || ghost_process::deny_reason(OsStr::new(&upper), OsStr::new("")).is_some()
    {
        return Err(format!(
            "{name} is kept by Ghost or by the agents, so a project cannot set it."
        ));
    }
    Ok(())
}

/// Whether `value` can be `name`'s value.
pub fn check_value(name: &str, value: &str) -> Result<(), String> {
    if value.contains('\0') {
        return Err(format!(
            "{name}'s value holds a null character, which no program's environment can hold."
        ));
    }
    if name.len() + value.len() > MAX_BYTES {
        return Err(format!(
            "{name}'s value is too long: a project's variables hold {} KB in all.",
            MAX_BYTES / 1024
        ));
    }
    Ok(())
}

/// Whether `name` is one agents sign in with ([`AGENT_SIGN_IN`]).
pub fn signs_in(name: &str) -> bool {
    AGENT_SIGN_IN
        .iter()
        .any(|known| known.eq_ignore_ascii_case(name))
}

/// One variable as the database keeps it.
#[derive(Clone, PartialEq, Eq)]
pub struct SealedVar {
    pub name: String,
    pub secret: bool,
    pub nonce: Vec<u8>,
    pub sealed: Vec<u8>,
    pub updated_at: Millis,
}

impl std::fmt::Debug for SealedVar {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("SealedVar")
            .field("name", &self.name)
            .field("secret", &self.secret)
            .finish_non_exhaustive()
    }
}

impl SealedVar {
    /// The bytes the variable counts against [`MAX_BYTES`]: its name and its value.
    pub fn size(&self) -> usize {
        self.name.len() + self.sealed.len().saturating_sub(TAG_BYTES)
    }
}

/// One variable opened. `value` is `None` when it could not be opened (its key is gone, or the
/// row was changed outside Ghost): such a variable is listed, and given to nobody.
#[derive(Clone)]
pub struct OpenVar {
    pub name: String,
    pub secret: bool,
    pub value: Option<Zeroizing<String>>,
    pub updated_at: Millis,
}

impl std::fmt::Debug for OpenVar {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("OpenVar")
            .field("name", &self.name)
            .field("secret", &self.secret)
            .field("readable", &self.value.is_some())
            .finish_non_exhaustive()
    }
}

#[derive(Serialize, Deserialize)]
struct KeyRecord {
    version: u32,
    /// The key's id in secure storage.
    key: String,
}

/// One profile's key for its projects' variables.
pub struct ProjectEnv {
    path: PathBuf,
    /// `Err`: why this device or profile cannot keep the key.
    vault: Result<Arc<dyn TokenVault>, String>,
    key: Mutex<Option<Zeroizing<[u8; KEY_BYTES]>>>,
    /// Claude Code's scripts ([`env_script`]), one per chat that runs it.
    scripts: PathBuf,
}

impl std::fmt::Debug for ProjectEnv {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ProjectEnv")
            .field("path", &self.path)
            .field("vault", &self.vault.as_ref().map(|_| "available"))
            .finish_non_exhaustive()
    }
}

impl ProjectEnv {
    /// The key of the profile in `profile_dir`. `vault` is `Err` with the reason when this device
    /// cannot keep it.
    pub fn open(profile_dir: &Path, vault: Result<Arc<dyn TokenVault>, String>) -> Self {
        Self {
            path: profile_dir.join(KEY_FILE),
            vault,
            key: Mutex::new(None),
            scripts: profile_dir.join("agent-env"),
        }
    }

    /// Why variables cannot be kept here, when they cannot.
    pub fn unavailable(&self) -> Option<String> {
        self.vault
            .as_ref()
            .err()
            .map(|reason| format!("{reason} Project variables need it to keep their key."))
    }

    /// The id of the key `profile_dir` names in secure storage, for removing it with the folder.
    pub fn stored_id(profile_dir: &Path) -> Option<String> {
        match read_json::<KeyRecord>(&profile_dir.join(KEY_FILE)) {
            JsonFile::Valid(record) => Some(entry_id(&record.key)),
            _ => None,
        }
    }

    /// The folder of Claude Code's scripts.
    pub fn scripts(&self) -> &Path {
        &self.scripts
    }

    /// The key; with `create`, made and stored when there is none, or none that opens anything
    /// (gone from secure storage, or damaged): the variables sealed under a lost key stay listed
    /// without their values until they are deleted. `None`: there is none yet.
    fn key(&self, create: bool) -> Result<Option<Zeroizing<[u8; KEY_BYTES]>>, EnvError> {
        let mut cached = lock(&self.key);
        if let Some(key) = cached.as_ref() {
            return Ok(Some(key.clone()));
        }
        let vault = self
            .vault
            .as_ref()
            .map_err(|_| EnvError::Unavailable(self.unavailable().unwrap_or_default()))?;
        let stored = match read_json::<KeyRecord>(&self.path) {
            JsonFile::Valid(record) => vault
                .load(&entry_id(&record.key))
                .map_err(EnvError::Vault)?
                .map(Zeroizing::new)
                .and_then(|stored| decode_key(&stored).ok()),
            JsonFile::Missing if !create => return Ok(None),
            JsonFile::Missing | JsonFile::Unusable(_) => None,
            // The file may be fine (a sharing violation, say): never replaced on a guess.
            JsonFile::Unreadable(error) => return Err(EnvError::Storage(error.to_string())),
        };
        if let Some(key) = stored {
            *cached = Some(key.clone());
            return Ok(Some(key));
        }
        if !create {
            return Err(EnvError::KeyLost);
        }
        let id = crate::ids::new_id();
        let mut key = Zeroizing::new([0u8; KEY_BYTES]);
        getrandom::fill(key.as_mut())
            .map_err(|_| EnvError::Vault("This computer could not make a random key.".into()))?;
        let encoded = Zeroizing::new(URL_SAFE_NO_PAD.encode(key.as_ref()));
        vault
            .save(&entry_id(&id), &encoded)
            .map_err(EnvError::Vault)?;
        let record = KeyRecord {
            version: KEY_VERSION,
            key: id.clone(),
        };
        if let Err(error) = write_json_atomic(&self.path, &record) {
            let _ = vault.remove(&entry_id(&id));
            return Err(EnvError::Storage(error.to_string()));
        }
        *cached = Some(key.clone());
        Ok(Some(key))
    }

    /// Seals `value` as `project_id`'s `name`, under a fresh nonce.
    pub fn seal(
        &self,
        project_id: &str,
        name: &str,
        secret: bool,
        value: &str,
        now: Millis,
    ) -> Result<SealedVar, EnvError> {
        let Some(key) = self.key(true)? else {
            return Err(EnvError::KeyLost);
        };
        let mut nonce = [0u8; NONCE_BYTES];
        getrandom::fill(&mut nonce)
            .map_err(|_| EnvError::Vault("This computer could not make a random nonce.".into()))?;
        let sealed = cipher(&key)?
            .encrypt(
                &Nonce::<aes_gcm::aes::cipher::typenum::U12>::from(nonce),
                Payload {
                    msg: value.as_bytes(),
                    aad: associated(project_id, name).as_bytes(),
                },
            )
            .map_err(|_| EnvError::Vault("The value could not be sealed.".into()))?;
        Ok(SealedVar {
            name: name.to_owned(),
            secret,
            nonce: nonce.to_vec(),
            sealed,
            updated_at: now,
        })
    }

    /// Opens `project_id`'s variables. One that does not open is listed without its value.
    pub fn open_vars(
        &self,
        project_id: &str,
        sealed: Vec<SealedVar>,
    ) -> Result<Vec<OpenVar>, EnvError> {
        if sealed.is_empty() {
            return Ok(Vec::new());
        }
        let key = match self.key(false) {
            Ok(key) => key,
            Err(EnvError::KeyLost) => None,
            Err(error) => return Err(error),
        };
        let cipher = key.as_ref().map(|key| cipher(key)).transpose()?;
        Ok(sealed
            .into_iter()
            .map(|var| {
                let value = cipher.as_ref().and_then(|cipher| {
                    let nonce: [u8; NONCE_BYTES] = var.nonce.as_slice().try_into().ok()?;
                    let bytes = cipher
                        .decrypt(
                            &Nonce::<aes_gcm::aes::cipher::typenum::U12>::from(nonce),
                            Payload {
                                msg: &var.sealed,
                                aad: associated(project_id, &var.name).as_bytes(),
                            },
                        )
                        .ok()?;
                    String::from_utf8(bytes).ok().map(Zeroizing::new)
                });
                OpenVar {
                    name: var.name,
                    secret: var.secret,
                    value,
                    updated_at: var.updated_at,
                }
            })
            .collect())
    }
}

fn entry_id(key: &str) -> String {
    format!("project-env-key:{key}")
}

fn associated(project_id: &str, name: &str) -> String {
    format!("{LABEL}|{project_id}|{name}")
}

fn cipher(key: &[u8; KEY_BYTES]) -> Result<Aes256Gcm, EnvError> {
    Aes256Gcm::new_from_slice(key).map_err(|_| EnvError::KeyLost)
}

fn decode_key(stored: &str) -> Result<Zeroizing<[u8; KEY_BYTES]>, EnvError> {
    let bytes = Zeroizing::new(
        URL_SAFE_NO_PAD
            .decode(stored.trim())
            .map_err(|_| EnvError::KeyLost)?,
    );
    let mut key = Zeroizing::new([0u8; KEY_BYTES]);
    if bytes.len() != KEY_BYTES {
        return Err(EnvError::KeyLost);
    }
    key.copy_from_slice(&bytes);
    Ok(key)
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    match mutex.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    }
}

/// The variables a chat's agent and its commands get, read for one start or one command.
#[derive(Clone, Default)]
pub struct ChatEnv {
    pub project_id: Option<String>,
    /// Readable variables only, by name.
    pub vars: Vec<OpenVar>,
}

impl std::fmt::Debug for ChatEnv {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ChatEnv")
            .field("project_id", &self.project_id)
            .field("vars", &self.vars)
            .finish()
    }
}

impl ChatEnv {
    pub fn new(project_id: Option<String>, vars: Vec<OpenVar>) -> Self {
        let vars = vars.into_iter().filter(|var| var.value.is_some()).collect();
        Self { project_id, vars }
    }

    /// Every variable, for a command: the agent terminal and Claude Code's script.
    pub fn command_vars(&self) -> Vec<(OsString, OsString)> {
        self.vars
            .iter()
            .filter_map(|var| {
                let value = var.value.as_ref()?;
                Some((OsString::from(&var.name), OsString::from(value.as_str())))
            })
            .collect()
    }

    /// The variables an agent's own process starts with: all but the sign-in names.
    pub fn launch_vars(&self) -> Vec<(OsString, OsString)> {
        self.command_vars()
            .into_iter()
            .filter(|(name, _)| !name.to_str().is_some_and(signs_in))
            .collect()
    }

    /// Names, and whether each is secret, for the agent and the page. Never values.
    pub fn names(&self) -> BTreeMap<String, bool> {
        self.vars
            .iter()
            .map(|var| (var.name.clone(), var.secret))
            .collect()
    }

    /// Changes whenever a name, a value or a secret flag does. Holds no value.
    pub fn fingerprint(&self) -> String {
        let mut hash = Sha256::new();
        let mut sorted: Vec<&OpenVar> = self.vars.iter().collect();
        sorted.sort_by(|a, b| a.name.cmp(&b.name));
        for var in sorted {
            hash.update(var.name.as_bytes());
            hash.update([0, u8::from(var.secret), 0]);
            if let Some(value) = &var.value {
                hash.update(value.as_bytes());
            }
            hash.update([0xff]);
        }
        let digest = hash.finalize();
        digest[..16]
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect()
    }

    /// The values a chat must not show, with their names, longest first.
    pub fn secrets(&self) -> Vec<(String, Zeroizing<String>)> {
        let mut secrets: Vec<(String, Zeroizing<String>)> = self
            .vars
            .iter()
            .filter(|var| var.secret)
            .filter_map(|var| {
                let value = var.value.as_ref()?;
                (value.chars().count() >= SHORT_SECRET_CHARS)
                    .then(|| (var.name.clone(), value.clone()))
            })
            .collect();
        secrets.sort_by(|a, b| b.1.len().cmp(&a.1.len()).then_with(|| a.0.cmp(&b.0)));
        secrets
    }
}

/// What a chat's agent is told about its project's variables at its next message: their names,
/// never their values. `before`: the names it was last told, `None` when it was told nothing yet;
/// `values_changed`: a value changed under a name it knows.
pub fn note(
    before: Option<&BTreeMap<String, bool>>,
    now: &BTreeMap<String, bool>,
    values_changed: bool,
) -> Option<String> {
    let list = |names: &BTreeSet<&String>| {
        names
            .iter()
            .map(|name| {
                if now.get(*name).copied().unwrap_or(false) {
                    format!("{name} (secret)")
                } else {
                    (*name).clone()
                }
            })
            .collect::<Vec<_>>()
            .join(", ")
    };
    let Some(before) = before else {
        if now.is_empty() {
            return None;
        }
        let names: BTreeSet<&String> = now.keys().collect();
        return Some(format!(
            "This project's environment variables are set in your shell: {}. Use them by name; never print a secret's value.",
            list(&names)
        ));
    };
    let added: BTreeSet<&String> = now
        .keys()
        .filter(|name| !before.contains_key(*name))
        .collect();
    let removed: BTreeSet<&String> = before
        .keys()
        .filter(|name| !now.contains_key(*name))
        .collect();
    let mut parts = Vec::new();
    if !added.is_empty() {
        parts.push(format!("added {}", list(&added)));
    }
    if !removed.is_empty() {
        parts.push(format!(
            "removed {}",
            removed
                .iter()
                .map(|name| name.as_str())
                .collect::<Vec<_>>()
                .join(", ")
        ));
    }
    if parts.is_empty() && !values_changed {
        return None;
    }
    let what = if parts.is_empty() {
        "values changed".to_owned()
    } else {
        parts.join("; ")
    };
    Some(format!(
        "This project's environment variables changed ({what}). Your shell has the current values now; use them by name and never print a secret's value."
    ))
}

/// The bash script with a chat's values, which Claude Code's `CLAUDE_ENV_FILE` reads before each
/// of its commands ([`env_stub`]): the person's own script first, when they set one, then every
/// variable, and `unset` for the names `gone` (set when the agent started, removed since).
pub fn env_script(env: &ChatEnv, own: Option<&Path>, gone: &BTreeSet<String>) -> Zeroizing<String> {
    let mut script = Zeroizing::new(String::from(
        "# Written by Ghost: this project's variables, read before each command. Do not edit.\n",
    ));
    if let Some(own) = own {
        let own = quote(&own.to_string_lossy().replace('\\', "/"));
        script.push_str(&format!("[ -f {own} ] && . {own}\n"));
    }
    for (name, value) in env.command_vars() {
        let (Some(name), Some(value)) = (name.to_str(), value.to_str()) else {
            continue;
        };
        script.push_str("export ");
        script.push_str(name);
        script.push('=');
        script.push_str(&quote(value));
        script.push('\n');
    }
    let set: BTreeSet<String> = env.vars.iter().map(|var| var.name.clone()).collect();
    for name in gone.difference(&set) {
        script.push_str(&format!("unset {name}\n"));
    }
    script
}

/// What `CLAUDE_ENV_FILE` itself holds: one line that reads `values`, the script [`env_script`]
/// writes. Claude Code keeps this file's text from its first command and runs that text before
/// each one, so a change written here would never reach it; written to `values`, which the shell
/// reads anew every time, it reaches the next command.
pub fn env_stub(values: &Path) -> String {
    let values = quote(&values.to_string_lossy().replace('\\', "/"));
    format!(
        "# Written by Ghost: reads this project's variables before each command. Do not edit.\nif [ -r {values} ]; then . {values}; fi\n"
    )
}

/// `value` in single quotes for a POSIX shell.
fn quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', r"'\''"))
}

/// Hides a project's secret values in what a chat shows and keeps: each becomes `[secret NAME]`.
#[derive(Clone, Default)]
pub struct Masker {
    finder: Option<Arc<aho_corasick::AhoCorasick>>,
    names: Arc<Vec<String>>,
    /// The values themselves: text that streams in pieces looks for their beginnings
    /// ([`Masker::split_stream`]).
    values: Arc<Vec<Zeroizing<String>>>,
}

impl std::fmt::Debug for Masker {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Masker")
            .field("secrets", &self.names.len())
            .finish()
    }
}

impl Masker {
    pub fn new(env: &ChatEnv) -> Self {
        Self::of(env.secrets())
    }

    /// This masker, hiding what `earlier` hid as well. An agent keeps the values it was given (its
    /// process started with them, a command still running has them, they are in what it read),
    /// so a secret replaced, removed or left behind in another project stays hidden in the chat.
    pub fn keeping(&self, earlier: &Masker) -> Self {
        let mut secrets: Vec<(String, Zeroizing<String>)> = self
            .names
            .iter()
            .cloned()
            .zip(self.values.iter().cloned())
            .collect();
        for (name, value) in earlier.names.iter().zip(earlier.values.iter()) {
            if !secrets
                .iter()
                .any(|(_, kept)| kept.as_str() == value.as_str())
            {
                secrets.push((name.clone(), value.clone()));
            }
        }
        if secrets.len() == self.values.len() {
            return self.clone();
        }
        secrets.sort_by(|a, b| b.1.len().cmp(&a.1.len()).then_with(|| a.0.cmp(&b.0)));
        Self::of(secrets)
    }

    fn of(secrets: Vec<(String, Zeroizing<String>)>) -> Self {
        if secrets.is_empty() {
            return Self::default();
        }
        let finder = aho_corasick::AhoCorasick::builder()
            .match_kind(aho_corasick::MatchKind::LeftmostLongest)
            .build(secrets.iter().map(|(_, value)| value.as_bytes()))
            .ok();
        let (names, values): (Vec<String>, Vec<Zeroizing<String>>) = secrets.into_iter().unzip();
        Self {
            finder: finder.map(Arc::new),
            names: Arc::new(names),
            values: Arc::new(values),
        }
    }

    pub fn is_empty(&self) -> bool {
        self.finder.is_none()
    }

    /// `text` with every secret value replaced, or `None` when it holds none.
    pub fn mask(&self, text: &str) -> Option<String> {
        let finder = self.finder.as_ref()?;
        if !finder.is_match(text) {
            return None;
        }
        let mut masked = String::with_capacity(text.len());
        let mut last = 0;
        for found in finder.find_iter(text) {
            masked.push_str(&text[last..found.start()]);
            let name = self
                .names
                .get(found.pattern().as_usize())
                .map_or("value", String::as_str);
            masked.push_str(&format!("[secret {name}]"));
            last = found.end();
        }
        masked.push_str(&text[last..]);
        Some(masked)
    }

    /// Text an agent streams in pieces (its messages and thoughts), where a secret can arrive
    /// split between two pieces: what can be shown now, every whole secret in it replaced, and
    /// the end that could begin a secret, held back to be read again with the next piece.
    pub fn split_stream(&self, text: &str) -> (String, Zeroizing<String>) {
        let Some(finder) = self.finder.as_ref() else {
            return (text.to_owned(), Zeroizing::default());
        };
        // What waits: the end after the last whole secret, or that secret too when a longer one
        // could begin with it.
        let held = match finder.find_iter(text).last() {
            Some(found) if self.begins_longer(&text[found.start()..]) => found.start(),
            Some(found) => found.end() + self.held_from(&text[found.end()..]),
            None => self.held_from(text),
        };
        let shown = &text[..held];
        let shown = self.mask(shown).unwrap_or_else(|| shown.to_owned());
        (shown, Zeroizing::new(text[held..].to_owned()))
    }

    /// Whether `text` begins a secret longer than itself.
    fn begins_longer(&self, text: &str) -> bool {
        self.values
            .iter()
            .any(|value| value.len() > text.len() && value.as_bytes().starts_with(text.as_bytes()))
    }

    /// Where the longest end of `text` that begins a secret, without being all of one, starts:
    /// `text.len()` when no end does.
    fn held_from(&self, text: &str) -> usize {
        let bytes = text.as_bytes();
        let mut held = 0;
        for value in self.values.iter() {
            let value = value.as_bytes();
            // Longest first, and only ends longer than one already found.
            for len in (held + 1..value.len().min(bytes.len() + 1)).rev() {
                if bytes.ends_with(&value[..len]) && text.is_char_boundary(bytes.len() - len) {
                    held = len;
                    break;
                }
            }
        }
        bytes.len() - held
    }

    /// Masks every string in a JSON value in place; whether anything changed.
    pub fn mask_json(&self, value: &mut serde_json::Value) -> bool {
        if self.finder.is_none() {
            return false;
        }
        match value {
            serde_json::Value::String(text) => match self.mask(text) {
                Some(masked) => {
                    *text = masked;
                    true
                }
                None => false,
            },
            // Every item is masked: stopping at the first that held a secret would leave the rest.
            serde_json::Value::Array(items) => {
                let mut changed = false;
                for item in items {
                    changed |= self.mask_json(item);
                }
                changed
            }
            serde_json::Value::Object(fields) => {
                let mut changed = false;
                for item in fields.values_mut() {
                    changed |= self.mask_json(item);
                }
                changed
            }
            _ => false,
        }
    }
}

/// Secure storage in memory, for tests.
#[cfg(test)]
#[derive(Default)]
pub(crate) struct MemoryVault(Mutex<BTreeMap<String, String>>);

#[cfg(test)]
impl TokenVault for MemoryVault {
    fn load(&self, account: &str) -> Result<Option<String>, String> {
        Ok(lock(&self.0).get(account).cloned())
    }
    fn save(&self, account: &str, token: &str) -> Result<(), String> {
        lock(&self.0).insert(account.into(), token.into());
        Ok(())
    }
    fn remove(&self, account: &str) -> Result<(), String> {
        lock(&self.0).remove(account);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn keys(dir: &Path) -> (ProjectEnv, Arc<MemoryVault>) {
        let vault = Arc::new(MemoryVault::default());
        let shared: Arc<dyn TokenVault> = vault.clone();
        (ProjectEnv::open(dir, Ok(shared)), vault)
    }

    fn value() -> String {
        // Built at run time, so no scanner takes it for a real credential.
        ["test", "only", "value", "0123456789"].join("-")
    }

    #[test]
    fn a_value_seals_opens_and_is_bound_to_its_project_and_name() {
        let dir = tempfile::tempdir().expect("tempdir");
        let (env, vault) = keys(dir.path());
        let sealed = env
            .seal("p", "STRIPE_KEY", true, &value(), 7)
            .expect("seal");
        assert!(
            !sealed
                .sealed
                .windows(value().len())
                .any(|window| window == value().as_bytes()),
            "the sealed bytes do not hold the value"
        );
        let opened = env.open_vars("p", vec![sealed.clone()]).expect("open");
        assert_eq!(
            opened[0].value.as_deref().map(String::as_str),
            Some(value().as_str())
        );
        // Moved to another project or name, it does not open.
        let other = env.open_vars("q", vec![sealed.clone()]).expect("open");
        assert!(other[0].value.is_none());
        let renamed = SealedVar {
            name: "OTHER".into(),
            ..sealed.clone()
        };
        assert!(
            env.open_vars("p", vec![renamed]).expect("open")[0]
                .value
                .is_none()
        );
        // The key is in the vault, and the file only names it.
        let file = std::fs::read_to_string(dir.path().join(KEY_FILE)).expect("key file");
        let id = ProjectEnv::stored_id(dir.path()).expect("stored id");
        let stored = lock(&vault.0).get(&id).cloned().expect("key in the vault");
        assert!(!file.contains(&stored));
        // A second handle on the same profile opens it too.
        let (again, _) = (
            ProjectEnv::open(dir.path(), Ok(vault.clone() as Arc<dyn TokenVault>)),
            (),
        );
        assert!(
            again.open_vars("p", vec![sealed]).expect("open")[0]
                .value
                .is_some()
        );
    }

    #[test]
    fn a_lost_key_lists_the_variables_without_values() {
        let dir = tempfile::tempdir().expect("tempdir");
        let (env, vault) = keys(dir.path());
        let sealed = env.seal("p", "A", false, "one", 1).expect("seal");
        lock(&vault.0).clear();
        let fresh = ProjectEnv::open(dir.path(), Ok(vault as Arc<dyn TokenVault>));
        let opened = fresh.open_vars("p", vec![sealed.clone()]).expect("listed");
        assert_eq!(opened[0].name, "A");
        assert!(opened[0].value.is_none());
        // A new value takes a new key; the old one still does not open.
        let added = fresh.seal("p", "B", false, "two", 1).expect("a new key");
        let opened = fresh.open_vars("p", vec![sealed, added]).expect("listed");
        assert!(opened[0].value.is_none());
        assert_eq!(opened[1].value.as_deref().map(String::as_str), Some("two"));
    }

    #[test]
    fn no_secure_storage_says_why() {
        let dir = tempfile::tempdir().expect("tempdir");
        let env = ProjectEnv::open(dir.path(), Err("No secure storage here.".into()));
        assert!(
            env.unavailable()
                .is_some_and(|why| why.starts_with("No secure storage"))
        );
        assert!(matches!(
            env.seal("p", "A", false, "one", 1),
            Err(EnvError::Unavailable(_))
        ));
    }

    #[test]
    fn names_follow_the_rules() {
        for good in ["STRIPE_KEY", "_private", "a1", "DATABASE_URL"] {
            assert_eq!(check_name(good), Ok(()), "{good}");
        }
        for bad in [
            "",
            "1ABC",
            "A-B",
            "A B",
            "Ä",
            "PATH",
            "path",
            "Path",
            "HOME",
            "USERPROFILE",
            "SystemRoot",
            "ComSpec",
            "LD_PRELOAD",
            "DYLD_INSERT_LIBRARIES",
            "GIT_DIR",
            "CLAUDE_CONFIG_DIR",
            "CODEX_HOME",
            "CLAUDE_ENV_FILE",
            "BASH_ENV",
            "GHOST_PORT",
            "o7_x",
            "AURACODE_DATA_DIR",
            "CLAUDECODE",
            "CLAUDE_CODE_SESSION_ID",
            "NODE_OPTIONS",
            "CODEX_SANDBOX",
        ] {
            assert!(check_name(bad).is_err(), "{bad} is refused");
        }
        assert!(check_name(&"A".repeat(129)).is_err());
        assert!(check_value("A", "x\0y").is_err());
        assert!(check_value("A", &"x".repeat(MAX_BYTES)).is_err());
    }

    fn chat_env(vars: &[(&str, bool, &str)]) -> ChatEnv {
        ChatEnv::new(
            Some("p".into()),
            vars.iter()
                .map(|(name, secret, value)| OpenVar {
                    name: (*name).into(),
                    secret: *secret,
                    value: Some(Zeroizing::new((*value).into())),
                    updated_at: 0,
                })
                .collect(),
        )
    }

    #[test]
    fn sign_in_names_reach_commands_but_never_the_agent() {
        let env = chat_env(&[
            ("ANTHROPIC_API_KEY", true, "x"),
            ("DATABASE_URL", false, "y"),
        ]);
        let launch: Vec<_> = env
            .launch_vars()
            .into_iter()
            .map(|(name, _)| name)
            .collect();
        assert_eq!(launch, ["DATABASE_URL"]);
        assert_eq!(env.command_vars().len(), 2);
    }

    #[test]
    fn the_fingerprint_changes_with_any_value_and_holds_none() {
        let a = chat_env(&[("A", false, "one")]);
        let b = chat_env(&[("A", false, "two")]);
        let c = chat_env(&[("A", true, "one")]);
        assert_ne!(a.fingerprint(), b.fingerprint());
        assert_ne!(a.fingerprint(), c.fingerprint());
        assert_eq!(
            a.fingerprint(),
            chat_env(&[("A", false, "one")]).fingerprint()
        );
        assert!(!a.fingerprint().contains("one"));
    }

    #[test]
    fn the_script_exports_quotes_and_unsets() {
        let env = chat_env(&[("A", false, "it's $HOME"), ("B", true, "x")]);
        let gone: BTreeSet<String> = ["A".into(), "OLD".into()].into();
        let script = env_script(&env, Some(Path::new(r"C:\Users\me\own.sh")), &gone);
        assert!(script.contains("[ -f 'C:/Users/me/own.sh' ] && . 'C:/Users/me/own.sh'\n"));
        assert!(script.contains("export A='it'\\''s $HOME'\n"));
        assert!(script.contains("export B='x'\n"));
        assert!(script.contains("unset OLD\n"));
        assert!(!script.contains("unset A"));
    }

    #[test]
    fn the_stub_only_reads_the_values_and_quotes_their_path() {
        let stub = env_stub(Path::new(r"C:\Users\it's me\agent-env\chat.values.sh"));
        let path = "'C:/Users/it'\\''s me/agent-env/chat.values.sh'";
        assert!(stub.contains(&format!("if [ -r {path} ]; then . {path}; fi\n")));
        assert!(!stub.contains("export"));
    }

    /// Claude Code keeps `CLAUDE_ENV_FILE`'s text from its first command and runs that same text
    /// before each later one (seen with Claude Code on Windows, 6 December 2026): a change written
    /// into the values file still reaches the next command, and a values file gone reads nothing.
    #[cfg(unix)]
    #[test]
    fn a_kept_stub_reads_changed_values_at_each_command() {
        let dir = tempfile::tempdir().expect("tempdir");
        let values = dir.path().join("chat.values.sh");
        let stub = env_stub(&values);
        let run = || {
            let out = std::process::Command::new("bash")
                .arg("-c")
                .arg(format!("{stub}printf '%s' \"${{CHECK:-none}}\""))
                .output()
                .expect("bash");
            String::from_utf8(out.stdout).expect("utf-8")
        };
        std::fs::write(
            &values,
            env_script(
                &chat_env(&[("CHECK", false, "one")]),
                None,
                &BTreeSet::new(),
            )
            .as_bytes(),
        )
        .expect("write");
        assert_eq!(run(), "one");
        std::fs::write(
            &values,
            env_script(
                &chat_env(&[("CHECK", false, "two")]),
                None,
                &BTreeSet::new(),
            )
            .as_bytes(),
        )
        .expect("write");
        assert_eq!(run(), "two");
        std::fs::remove_file(&values).expect("remove");
        assert_eq!(run(), "none");
    }

    #[test]
    fn the_note_names_changes_never_values() {
        let before: BTreeMap<String, bool> = [("A".into(), false), ("B".into(), true)].into();
        let now: BTreeMap<String, bool> = [("B".into(), true), ("C".into(), true)].into();
        let note = note(Some(&before), &now, false).expect("a change");
        assert!(note.contains("added C (secret)"));
        assert!(note.contains("removed A"));
        let first = super::note(None, &now, false).expect("first note");
        assert!(first.contains("B (secret), C (secret)"));
        assert_eq!(super::note(None, &BTreeMap::new(), false), None);
        assert_eq!(super::note(Some(&now), &now, false), None);
        assert!(
            super::note(Some(&now), &now, true).is_some_and(|note| note.contains("values changed"))
        );
    }

    #[test]
    fn secrets_are_masked_by_name_and_short_ones_are_not() {
        let secret = value();
        let env = chat_env(&[
            ("TOKEN", true, &secret),
            ("PIN", true, "1234"),
            ("URL", false, "plain-value"),
        ]);
        let masker = Masker::new(&env);
        assert_eq!(
            masker.mask(&format!("echo {secret} done")).as_deref(),
            Some("echo [secret TOKEN] done")
        );
        assert_eq!(masker.mask("1234 plain-value"), None);
        let mut json = serde_json::json!({"output": [format!("a{secret}b")], "n": 1});
        assert!(masker.mask_json(&mut json));
        assert_eq!(json["output"][0], "a[secret TOKEN]b");
    }

    /// A secret replaced or removed stays hidden: the running agent still has it until it starts
    /// again, and has read it either way.
    #[test]
    fn a_replaced_or_removed_secret_stays_hidden() {
        let old = value();
        let new = format!("{}-new", value());
        let gone = format!("gone-{}", value());
        let before = Masker::new(&chat_env(&[("TOKEN", true, &old), ("GONE", true, &gone)]));
        let now = Masker::new(&chat_env(&[("TOKEN", true, &new)])).keeping(&before);
        assert_eq!(
            now.mask(&format!("{old} {new} {gone}")).as_deref(),
            Some("[secret TOKEN] [secret TOKEN] [secret GONE]")
        );
        assert_eq!(
            now.keeping(&before).mask(&gone).as_deref(),
            Some("[secret GONE]"),
            "keeping what it keeps already changes nothing"
        );
        let (shown, held) = now.split_stream(&format!("say {}", &gone[..4]));
        assert_eq!(
            (shown.as_str(), held.as_str()),
            ("say ", &gone[..4]),
            "a kept secret is looked for in streamed pieces too"
        );
        assert!(Masker::default().keeping(&Masker::default()).is_empty());
    }

    /// An agent's reply streams in pieces, and a secret can arrive split between them: Claude Code
    /// sent `TOKEN=` and a secret as three pieces (seen 6 December 2026). However the text is cut,
    /// what is shown hides each secret whole, and nothing of the text is lost.
    #[test]
    fn a_secret_split_between_streamed_pieces_is_hidden() {
        let secret = value();
        let other = format!("{secret}-longer");
        let env = chat_env(&[("TOKEN", true, &secret), ("OTHER", true, &other)]);
        let masker = Masker::new(&env);
        let text = format!("Café TOKEN={secret}, then {other} and {secret}.");
        let expected = "Café TOKEN=[secret TOKEN], then [secret OTHER] and [secret TOKEN].";
        let chars: Vec<char> = text.chars().collect();
        let mut cuts: Vec<Vec<String>> = (0..=chars.len())
            .map(|at| vec![chars[..at].iter().collect(), chars[at..].iter().collect()])
            .collect();
        for size in 1..=9 {
            cuts.push(
                chars
                    .chunks(size)
                    .map(|piece| piece.iter().collect())
                    .collect(),
            );
        }
        for pieces in cuts {
            let mut shown = String::new();
            let mut held = Zeroizing::new(String::new());
            for piece in &pieces {
                let mut whole = std::mem::take(&mut *held);
                whole.push_str(piece);
                let (now, rest) = masker.split_stream(&whole);
                assert!(!now.contains(&secret), "{pieces:?}");
                shown.push_str(&now);
                held = rest;
            }
            // The text ended: what it held back shows.
            shown.push_str(&held);
            assert_eq!(shown, expected, "{pieces:?}");
        }
    }

    #[test]
    fn only_an_end_that_could_begin_a_secret_waits() {
        let secret = value();
        let masker = Masker::new(&chat_env(&[("TOKEN", true, &secret)]));
        let (shown, held) = masker.split_stream("Running the te");
        assert_eq!((shown.as_str(), held.as_str()), ("Running the ", "te"));
        let (shown, held) = masker.split_stream("Nothing like one");
        assert_eq!((shown.as_str(), held.as_str()), ("Nothing like one", ""));
        let (shown, held) = Masker::default().split_stream("Running the te");
        assert_eq!((shown.as_str(), held.as_str()), ("Running the te", ""));
    }
}
