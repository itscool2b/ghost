//! Where a new worktree chat starts.
//!
//! A project folder's own branches go stale when work is merged on the host and never pulled into
//! the folder, so the folder's checked-out branch is a poor start. As in Orca, a new chat starts
//! by default from the remote's default branch (`origin/HEAD`, else `main` or `master`). As in T3
//! Code, the starting branch is first fetched from the remote branch it tracks (its upstream, else
//! the same name on the primary remote), and the chat starts from that. Local commits are never
//! dropped: a local branch with commits its remote branch lacks starts from itself, and the plan
//! says why. When the remote cannot be reached, the copy fetched earlier is used and the plan says
//! that too; a branch the remote does not have starts from the local one. Bringing uncommitted
//! changes always starts from the folder's own branch, where the changes are.
//!
//! The fetch keeps the push's rules (`commit::remote_pins`): no program the repository's own
//! configuration names runs, no remote helper, no prompt. It fetches one branch, without tags,
//! submodules or automatic maintenance.

use std::collections::HashMap;
use std::ffi::OsString;
use std::path::PathBuf;
use std::time::{Duration, Instant};

use super::{
    GitError, GitWorkspaces, Result,
    commit::{REMOTE_PROGRAMS, remote_helper, remote_pins, repository_programs},
    git::{Extra, Git, args, resolve_commit, text},
    inspect::Inspection,
    publish::validate_branch,
};

/// How long one fetch may take. A first fetch in a while downloads everything since the last.
const FETCH_TIMEOUT: Duration = Duration::from_secs(60);
/// A fetch (or a failed one) this recent is reused, so reviewing one option after another does
/// not reach the remote each time.
const FETCH_REUSE: Duration = Duration::from_secs(30);
/// Bounds the reuse table; entries older than `FETCH_REUSE` are dropped first.
const FETCH_ENTRIES: usize = 64;

const DETACHED: &str = "HEAD is detached. Choose a local branch to start from.";

/// What a new worktree chat starts from.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct StartPoint {
    /// The starting branch's name, as it is chosen.
    pub(super) branch: String,
    /// The full reference whose commit the worktree starts from.
    pub(super) reference: String,
    pub(super) commit: String,
    /// The remote the branch is fetched from when starting from the latest; `None` when it has none.
    pub(super) remote: Option<String>,
    /// The remote branch (`origin/main`) when the commit is its, fetched now or earlier.
    pub(super) remote_branch: Option<String>,
    /// Why the start may not be the latest, for the line under the chip.
    pub(super) note: Option<String>,
    /// Further facts about the start, for the plan's details.
    pub(super) warnings: Vec<String>,
}

impl StartPoint {
    /// The start as shown: the remote branch when the commit is its, else the local branch.
    pub(super) fn label(&self) -> &str {
        self.remote_branch.as_deref().unwrap_or(&self.branch)
    }

    /// True when the start is a remote-tracking reference, which any fetch may move on.
    pub(super) fn is_remote(&self) -> bool {
        self.reference.starts_with("refs/remotes/")
    }
}

pub(super) struct StartRequest<'a> {
    /// The branch asked for; `None` is the default (or the folder's branch, bringing changes).
    pub(super) branch: Option<&'a str>,
    pub(super) from_remote: bool,
    pub(super) bring_changes: bool,
    /// The repository's local branch names.
    pub(super) local: &'a [String],
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Fetch {
    Fetched,
    /// The remote has no such branch.
    Missing,
    /// The remote could not be reached or refused.
    Failed,
    /// Ghost did not fetch; the reason is a sentence for the plan.
    Refused(String),
}

/// Recent fetches by repository (common directory), remote and branch.
pub(super) type FetchTable = HashMap<(PathBuf, String, String), (Instant, Fetch)>;

fn invalid(message: impl Into<String>) -> GitError {
    GitError::Message(message.into())
}

fn exit(output: &ghost_process::HelperOutput) -> Option<i32> {
    output.exit.as_ref().and_then(|exit| exit.code)
}

/// A remote name Ghost passes to Git: what `git remote add` accepts, without option or path
/// spellings.
fn remote_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 100
        && !name.starts_with(['-', '.', '/'])
        && !name.contains("..")
        && name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"/_-.".contains(&byte))
}

fn plural(count: u64, one: &str, many: &str) -> String {
    format!("{count} {}", if count == 1 { one } else { many })
}

impl GitWorkspaces {
    /// Resolves, and when asked fetches, where a new worktree chat starts. Fetching writes only
    /// the remote-tracking reference of the one branch; nothing the person works on changes.
    pub(super) async fn start_point(
        &self,
        git: &Git,
        source: &Inspection,
        request: StartRequest<'_>,
    ) -> Result<StartPoint> {
        let root = &source.root;
        let remotes = remotes(git, root).await?;
        let primary = primary_remote(&remotes);
        let chosen = request
            .branch
            .map(str::trim)
            .filter(|name| !name.is_empty());
        let branch = match chosen {
            Some(name) => {
                let tracked = match &primary {
                    Some(remote) if validate_branch(name).is_ok() => {
                        resolve_commit(git, root, &format!("refs/remotes/{remote}/{name}"))
                            .await
                            .is_ok()
                    }
                    _ => false,
                };
                // A branch only the remote has can start a chat from the latest, never locally.
                if !request.local.iter().any(|branch| branch == name)
                    && (!tracked || request.bring_changes)
                {
                    return Err(invalid("Choose an existing local branch to start from."));
                }
                name.to_owned()
            }
            None if request.bring_changes => source
                .view
                .branch
                .clone()
                .ok_or_else(|| invalid(DETACHED))?,
            None => match default_branch(git, root, primary.as_deref()).await? {
                Some(name) => name,
                None => source
                    .view
                    .branch
                    .clone()
                    .ok_or_else(|| invalid(DETACHED))?,
            },
        };
        let local_ref = format!("refs/heads/{branch}");
        let local = if request.local.iter().any(|name| *name == branch) {
            resolve_commit(git, root, &local_ref).await.ok()
        } else {
            None
        };
        let target = remote_target(git, root, &branch, &remotes, primary.as_deref()).await?;
        let mut start = StartPoint {
            branch: branch.clone(),
            reference: local_ref.clone(),
            commit: String::new(),
            remote: target.as_ref().map(|(remote, _)| remote.clone()),
            remote_branch: None,
            note: None,
            warnings: Vec::new(),
        };
        // Brought changes start where they are, so nothing is fetched for them.
        if let Some((remote, name)) = target.as_ref().filter(|_| !request.bring_changes) {
            let tracking = format!("refs/remotes/{remote}/{name}");
            let shown = format!("{remote}/{name}");
            let outcome = if request.from_remote {
                Some(self.fetch_branch(git, source, remote, name).await)
            } else {
                None
            };
            let fallback = match &outcome {
                None | Some(Fetch::Fetched) => None,
                Some(Fetch::Missing) => {
                    if local.is_some() {
                        start.warnings.push(format!(
                            "{remote} has no {name} branch, so this starts from your local {branch}."
                        ));
                    }
                    None
                }
                Some(Fetch::Failed) => Some(format!("Could not fetch the latest {shown}.")),
                Some(Fetch::Refused(reason)) => Some(reason.clone()),
            };
            let remote_commit = match outcome {
                Some(Fetch::Missing) => None,
                // Without a fetch the earlier copy stands in only for a branch with no local one.
                None if local.is_some() => None,
                _ => resolve_commit(git, root, &tracking).await.ok(),
            };
            if let Some(remote_commit) = remote_commit {
                // Commits only the local branch has, which starting from the remote would drop.
                let extra = match &local {
                    Some(local) => {
                        let extra = count(git, root, &format!("{remote_commit}..{local}")).await?;
                        (extra > 0).then_some((local.clone(), extra))
                    }
                    None => None,
                };
                let Some((local_commit, extra)) = extra else {
                    // The local branch is behind or level: the remote branch has all of it.
                    start.reference = tracking;
                    start.commit = remote_commit;
                    start.remote_branch = Some(shown.clone());
                    start.note = fallback.map(|reason| {
                        format!("{reason} Starting from {shown} as fetched earlier, which may miss recent changes.")
                    });
                    return Ok(start);
                };
                let missing = count(git, root, &format!("{local_commit}..{remote_commit}")).await?;
                if missing == 0 {
                    start.warnings.push(format!(
                        "Your local {branch} has {} that {shown} does not, so this starts from it.",
                        plural(extra, "commit", "commits")
                    ));
                } else {
                    start.note = Some(format!(
                        "Your local {branch} and {shown} have both moved on. Starting from your local {branch}, which lacks {} from {shown}.",
                        plural(missing, "commit", "commits")
                    ));
                }
            } else if let Some(reason) = fallback.filter(|_| local.is_some()) {
                start.note = Some(format!(
                    "{reason} Starting from your local {branch}, which may be behind {shown}."
                ));
            }
        }
        start.commit = match local {
            Some(commit) => commit,
            None if chosen.is_some() => {
                return Err(invalid("Choose an existing local branch to start from."));
            }
            None => {
                return Err(invalid(
                    "The starting branch has no commit yet. Create a first commit before starting a worktree chat.",
                ));
            }
        };
        Ok(start)
    }

    /// Fetches `remote`'s `branch` into its remote-tracking reference, or reuses a recent outcome.
    async fn fetch_branch(
        &self,
        git: &Git,
        source: &Inspection,
        remote: &str,
        branch: &str,
    ) -> Fetch {
        let key = (source.common.clone(), remote.to_owned(), branch.to_owned());
        {
            let fetched = self
                .fetched
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            if let Some((at, outcome)) = fetched.get(&key)
                && at.elapsed() < FETCH_REUSE
            {
                return outcome.clone();
            }
        }
        let outcome = fetch(git, source, remote, branch).await;
        let mut fetched = self
            .fetched
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        fetched.retain(|_, (at, _)| at.elapsed() < FETCH_REUSE);
        if fetched.len() < FETCH_ENTRIES {
            fetched.insert(key, (Instant::now(), outcome.clone()));
        }
        outcome
    }
}

async fn fetch(git: &Git, source: &Inspection, remote: &str, branch: &str) -> Fetch {
    let root = &source.root;
    // Before Git reaches the remote, which runs any program the settings name.
    match repository_programs(git, root, REMOTE_PROGRAMS).await {
        Ok(found) if found.is_empty() => {}
        Ok(found) => {
            return Fetch::Refused(format!(
                "This repository's own Git settings choose a program Git would run to fetch ({}), so Ghost did not fetch {remote}.",
                found.join(", ")
            ));
        }
        Err(_) => return Fetch::Failed,
    }
    let urls = match git
        .output(root, args(&["remote", "get-url", "--all", remote]), 8192)
        .await
    {
        Ok(output) if exit(&output) == Some(0) => {
            String::from_utf8_lossy(&output.stdout).into_owned()
        }
        _ => return Fetch::Failed,
    };
    if let Some(helper) = urls.lines().find_map(remote_helper) {
        return Fetch::Refused(format!(
            "The {remote} remote is reached through a Git remote helper ({helper}::), a program Ghost does not run, so Ghost did not fetch it."
        ));
    }
    let Ok(mut command) = remote_pins(git, root, Some(remote)).await else {
        return Fetch::Failed;
    };
    command.extend(args(&[
        "-c",
        "maintenance.auto=false",
        "-c",
        "gc.auto=0",
        "fetch",
        "--quiet",
        "--no-tags",
        "--no-prune",
        "--no-recurse-submodules",
        "--",
        remote,
        &format!("+refs/heads/{branch}:refs/remotes/{remote}/{branch}"),
    ]));
    for attempt in 0..2 {
        let output = git
            .output_with(
                root,
                command.clone(),
                64 * 1024,
                Extra {
                    timeout: Some(FETCH_TIMEOUT),
                    ..Extra::default()
                },
            )
            .await;
        let Ok(output) = output else {
            return Fetch::Failed;
        };
        if exit(&output) == Some(0) {
            return Fetch::Fetched;
        }
        // Read for its kind only: Git's own words may hold addresses and are never shown.
        let stderr = output.stderr_tail.to_ascii_lowercase();
        if stderr.contains("couldn't find remote ref") {
            return Fetch::Missing;
        }
        // Another fetch in this repository held the reference; it is free again by now.
        if attempt == 0 && stderr.contains("cannot lock ref") {
            continue;
        }
        return Fetch::Failed;
    }
    Fetch::Failed
}

/// The repository's remotes, by name.
async fn remotes(git: &Git, root: &std::path::Path) -> Result<Vec<String>> {
    let output = git.output(root, args(&["remote"]), 64 * 1024).await?;
    if exit(&output) != Some(0) {
        return Err(invalid("Git could not list this repository's remotes."));
    }
    Ok(text(&output.stdout)?
        .lines()
        .map(str::trim)
        .filter(|name| remote_name(name))
        .map(str::to_owned)
        .collect())
}

/// `origin`, else the only remote.
pub(super) fn primary_remote(remotes: &[String]) -> Option<String> {
    if remotes.iter().any(|name| name == "origin") {
        return Some("origin".into());
    }
    match remotes {
        [only] => Some(only.clone()),
        _ => None,
    }
}

/// The repository's default branch, as Orca reads it: what `<remote>/HEAD` names, else
/// `<remote>/main` or `<remote>/master`, else a local `main` or `master`.
async fn default_branch(
    git: &Git,
    root: &std::path::Path,
    remote: Option<&str>,
) -> Result<Option<String>> {
    let mut probes = Vec::new();
    if let Some(remote) = remote {
        for name in ["HEAD", "main", "master"] {
            probes.push(format!("refs/remotes/{remote}/{name}"));
        }
    }
    probes.push("refs/heads/main".into());
    probes.push("refs/heads/master".into());
    let mut command = args(&["for-each-ref", "--format=%(refname)%00%(symref)"]);
    command.extend(probes.iter().map(OsString::from));
    let output = git.run(root, command, 1024 * 1024).await?;
    // A pattern also matches references below it (`main/topic`): only exact names count.
    let present = String::from_utf8_lossy(&output)
        .lines()
        .filter_map(|line| line.split_once('\0'))
        .map(|(name, target)| (name.to_owned(), target.to_owned()))
        .collect::<HashMap<_, _>>();
    if let Some(remote) = remote {
        let prefix = format!("refs/remotes/{remote}/");
        if let Some(name) = present
            .get(&format!("{prefix}HEAD"))
            .and_then(|target| target.strip_prefix(&prefix))
            .filter(|name| *name != "HEAD" && validate_branch(name).is_ok())
        {
            return Ok(Some(name.to_owned()));
        }
        for name in ["main", "master"] {
            if present.contains_key(&format!("{prefix}{name}")) {
                return Ok(Some(name.into()));
            }
        }
    }
    for name in ["main", "master"] {
        if present.contains_key(&format!("refs/heads/{name}")) {
            return Ok(Some(name.into()));
        }
    }
    Ok(None)
}

/// The remote branch `branch` is fetched from, as T3 Code finds it: its upstream (even under
/// another name), else the same name on the primary remote.
async fn remote_target(
    git: &Git,
    root: &std::path::Path,
    branch: &str,
    remotes: &[String],
    primary: Option<&str>,
) -> Result<Option<(String, String)>> {
    let setting = |key: String| async move {
        let output = git
            .output(root, args(&["config", "--get", &key]), 4096)
            .await?;
        Ok::<_, GitError>(
            text(&output.stdout)
                .ok()
                .filter(|value| exit(&output) == Some(0) && !value.is_empty()),
        )
    };
    let upstream = (
        setting(format!("branch.{branch}.remote")).await?,
        setting(format!("branch.{branch}.merge")).await?,
    );
    // A remote of "." tracks another local branch; it is not a remote.
    if let (Some(remote), Some(merge)) = upstream
        && remotes.contains(&remote)
        && let Some(name) = merge.strip_prefix("refs/heads/")
        && validate_branch(name).is_ok()
    {
        return Ok(Some((remote, name.to_owned())));
    }
    Ok(primary
        .filter(|_| validate_branch(branch).is_ok())
        .map(|remote| (remote.to_owned(), branch.to_owned())))
}

/// `git rev-list --count <range>`.
async fn count(git: &Git, root: &std::path::Path, range: &str) -> Result<u64> {
    let output = git
        .run(root, args(&["rev-list", "--count", range, "--"]), 256)
        .await?;
    text(&output)?
        .trim()
        .parse()
        .map_err(|_| invalid("Git returned an unsupported commit count."))
}
