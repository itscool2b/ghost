//! Maintenance uses owned fake binaries. No native login, account, installer or paid prompt runs.
#![cfg(test)]
mod common;
use common::Machine;
use ghost_agents::maintenance::MaintenanceError;
use ghost_protocol::agents::{AgentAuthStatus, AgentUpdateState};

fn vendor_machine() -> (Machine, std::path::PathBuf) {
    let machine = Machine::with_tools(&[]);
    let bin = machine.home.join(".local/share/claude/versions/fixture");
    machine.install_tool(&bin, "claude");
    (machine, bin)
}

#[tokio::test]
async fn capabilities_do_not_run_authentication_or_updates() {
    let (machine, bin) = vendor_machine();
    let detector = machine.detector(machine.env_with_path(&[&bin], &[]));
    let available = detector.maintenance("claude").await;
    assert!(available.auth_status);
    assert_eq!(available.update_unavailable, None);
    assert!(
        machine
            .runs("claude")
            .iter()
            .all(|run| run["argv"] == serde_json::json!(["--version"]))
    );
    let missing = detector.maintenance("not-installed").await;
    assert!(!missing.auth_status);
    assert!(missing.update_unavailable.is_some());
}

#[tokio::test]
async fn update_ownership_includes_post_update_verification() {
    let (machine, bin) = vendor_machine();
    std::fs::write(machine.fake.join("claude.maintenance"), "verify-gated").unwrap();
    let detector = machine.detector(machine.env_with_path(&[&bin], &[]));
    let worker = detector.clone();
    let update = tokio::spawn(async move { worker.update("claude").await });
    tokio::time::timeout(std::time::Duration::from_secs(5), async {
        while !machine.fake.join("verification-ready").exists() {
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
    assert_eq!(
        detector.update("claude-acp").await,
        Err(MaintenanceError::AlreadyRunning)
    );
    std::fs::write(machine.fake.join("verification-release"), "continue").unwrap();
    assert_eq!(update.await.unwrap(), Ok(()));
    assert!(
        detector
            .cached()
            .into_iter()
            .find(|entry| entry.id == "claude")
            .unwrap()
            .installation
            .is_some()
    );
}

/// Run in terminal after a failed update: the terminal needs an installation, and the failed update
/// dropped the cached one. It used to refuse until someone pressed Refresh, so it never started.
#[tokio::test]
async fn a_failed_update_detects_again_and_a_terminal_starts_without_a_refresh() {
    let (machine, bin) = vendor_machine();
    let detector = machine.detector(machine.env_with_path(&[&bin], &[]));
    detector.detect(ghost_agents::get("claude").unwrap()).await;
    std::fs::write(machine.fake.join("claude.maintenance"), "fail").unwrap();
    assert_eq!(
        detector.update("claude").await,
        Err(MaintenanceError::Failed(Some(1)))
    );
    tokio::time::timeout(std::time::Duration::from_secs(5), async {
        while !detector
            .cached()
            .iter()
            .any(|entry| entry.id == "claude" && entry.installation.is_some())
        {
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    })
    .await
    .expect("the failed update detects the agent again");
    let (name, installation) = detector.fresh_installation("claude").await.unwrap();
    assert_eq!(name, "Claude Code");
    assert_eq!(installation.version, "2.1.310");
}

#[tokio::test]
async fn a_vendor_terminal_waits_for_a_running_update() {
    let (machine, bin) = vendor_machine();
    std::fs::write(machine.fake.join("claude.maintenance"), "slow").unwrap();
    let detector = machine.detector(machine.env_with_path(&[&bin], &[]));
    let worker = std::sync::Arc::clone(&detector);
    let update = tokio::spawn(async move { worker.update("claude").await });
    tokio::time::timeout(std::time::Duration::from_secs(5), async {
        while !machine
            .runs("claude")
            .iter()
            .any(|run| run["argv"] == serde_json::json!(["update"]))
        {
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
    let refused = detector.fresh_installation("claude-acp").await.unwrap_err();
    assert!(refused.contains("is updating"), "{refused}");
    assert_eq!(update.await.unwrap(), Ok(()));
    assert!(detector.fresh_installation("claude").await.is_ok());
}

#[tokio::test]
async fn status_runs_the_exact_vendor_command_and_drops_account_details() {
    let (machine, bin) = vendor_machine();
    let detector = machine.detector(machine.env_with_path(&[&bin], &[]));
    assert_eq!(
        detector.auth_status("claude").await,
        AgentAuthStatus::CredentialsPresent
    );
    assert!(
        machine
            .runs("claude")
            .iter()
            .any(|run| run["argv"] == serde_json::json!(["auth", "status", "--json"]))
    );
    std::fs::write(machine.fake.join("claude.maintenance"), "fail").unwrap();
    let status = detector.auth_status("claude").await;
    assert!(matches!(status, AgentAuthStatus::Unknown { .. }));
    assert!(!format!("{status:?}").contains("private"));
}

#[tokio::test]
async fn vendor_update_serializes_aliases_and_rechecks_the_resulting_installation() {
    let (machine, bin) = vendor_machine();
    machine.install_tool(&machine.bin, "node");
    machine.install_tool(&machine.bin, "npm");
    std::fs::write(machine.fake.join("claude.maintenance"), "slow").unwrap();
    let detector = machine.detector(machine.env_with_path(&[&bin, &machine.bin], &[]));
    let alias = ghost_agents::get("claude-acp").unwrap();
    detector.detect(alias).await;
    let worker = std::sync::Arc::clone(&detector);
    let update = tokio::spawn(async move { worker.update("claude").await });
    tokio::time::timeout(std::time::Duration::from_secs(5), async {
        while !machine
            .runs("claude")
            .iter()
            .any(|run| run["argv"] == serde_json::json!(["update"]))
        {
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
    assert_eq!(
        detector.update("claude-acp").await,
        Err(MaintenanceError::AlreadyRunning)
    );
    assert_eq!(update.await.unwrap(), Ok(()));
    let entry = detector
        .cached()
        .into_iter()
        .find(|entry| entry.id == "claude")
        .unwrap();
    assert_eq!(entry.installation.unwrap().version, "2.1.310");
    assert!(
        matches!(&entry.update, Some(AgentUpdateState::Unchanged { version, .. }) if version == "2.1.310"),
        "{:?}",
        entry.update
    );
    // An alias's completed probe must not survive the update: it runs the same installation, so
    // the update detected it again itself, after the vendor's command (the update's own version
    // check is the other run).
    let runs = machine.runs("claude");
    let updated = runs
        .iter()
        .rposition(|run| run["argv"] == serde_json::json!(["update"]))
        .unwrap();
    assert!(
        runs[updated + 1..]
            .iter()
            .filter(|run| run["argv"] == serde_json::json!(["--version"]))
            .count()
            >= 2,
        "{runs:?}"
    );
    std::fs::write(machine.fake.join("claude.maintenance"), "break-version").unwrap();
    assert_eq!(
        detector.update("claude").await,
        Err(MaintenanceError::VerificationFailed)
    );
    let failed = detector
        .cached()
        .into_iter()
        .find(|entry| entry.id == "claude")
        .unwrap()
        .update;
    assert!(
        matches!(&failed, Some(AgentUpdateState::Failed { message, .. }) if message.contains("version check")),
        "{failed:?}"
    );
}

async fn until(what: &str, done: impl Fn() -> bool) {
    tokio::time::timeout(std::time::Duration::from_secs(10), async {
        while !done() {
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap_or_else(|_| panic!("{what}"));
}

fn update_of(detector: &ghost_agents::Detector, id: &str) -> Option<AgentUpdateState> {
    detector
        .cached()
        .into_iter()
        .find(|entry| entry.id == id)
        .and_then(|entry| entry.update)
}

/// Owner, 5 December 2026: Update on Grok Build and then on Claude Code, while the first runs,
/// threw an error. Two agents' own updaters now run at the same time, and nothing runs either
/// binary while its updater replaces it.
#[tokio::test(flavor = "multi_thread")]
async fn two_agents_update_at_the_same_time_and_nothing_runs_them_meanwhile() {
    let machine = Machine::with_tools(&[]);
    let claude = machine.home.join(".local/share/claude/versions/fixture");
    machine.install_tool(&claude, "claude");
    let codex = machine.home.join(".codex/packages/standalone/fixture");
    machine.install_tool(&codex, "codex");
    for name in ["claude", "codex"] {
        std::fs::write(
            machine.fake.join(format!("{name}.maintenance")),
            "gated bump",
        )
        .unwrap();
    }
    let detector = machine.detector(machine.env_with_path(&[&claude, &codex], &[]));
    let mut changes = detector
        .changes()
        .expect("a live detector says when entries change");
    detector.detect_all(true).await;
    let first = tokio::spawn({
        let detector = std::sync::Arc::clone(&detector);
        async move { detector.update("claude").await }
    });
    let second = tokio::spawn({
        let detector = std::sync::Arc::clone(&detector);
        async move { detector.update("codex").await }
    });
    until("both updaters run at once", || {
        machine.fake.join("claude.update-running").exists()
            && machine.fake.join("codex.update-running").exists()
    })
    .await;
    assert!(changes.has_changed().unwrap());
    for id in ["claude", "codex"] {
        let entry = detector
            .cached()
            .into_iter()
            .find(|entry| entry.id == id)
            .unwrap();
        assert!(
            matches!(entry.update, Some(AgentUpdateState::Updating { .. })),
            "{id}: {:?}",
            entry.update
        );
        assert!(
            entry.installation.is_some() && entry.harness.is_some(),
            "{id}'s row keeps its last detection while it updates"
        );
    }
    // A refresh and the Settings row answer at once, and neither runs a binary mid-update.
    let before = (machine.runs("claude").len(), machine.runs("codex").len());
    tokio::time::timeout(std::time::Duration::from_secs(5), detector.detect_all(true))
        .await
        .expect("a refresh does not wait for updates");
    let row = tokio::time::timeout(
        std::time::Duration::from_secs(5),
        detector.maintenance("claude"),
    )
    .await
    .expect("the row's actions answer at once");
    assert_eq!(
        row.update_unavailable.as_deref(),
        Some("This agent is already updating.")
    );
    assert_eq!(
        (machine.runs("claude").len(), machine.runs("codex").len()),
        before
    );
    // The same agent twice is still refused, through another of its connections too.
    assert_eq!(
        detector.update("claude-acp").await,
        Err(MaintenanceError::AlreadyRunning)
    );
    for name in ["claude", "codex"] {
        std::fs::write(machine.fake.join(format!("{name}.update-release")), "go").unwrap();
    }
    assert_eq!(first.await.unwrap(), Ok(()));
    assert_eq!(second.await.unwrap(), Ok(()));
    assert!(
        matches!(update_of(&detector, "claude"), Some(AgentUpdateState::Updated { from: Some(from), to, .. }) if from == "2.1.310" && to == "2.1.312")
    );
    assert!(
        matches!(update_of(&detector, "codex"), Some(AgentUpdateState::Updated { from: Some(from), to, .. }) if from == "0.164.0" && to == "0.165.0")
    );
    let codex_entry = detector
        .cached()
        .into_iter()
        .find(|entry| entry.id == "codex")
        .unwrap();
    assert_eq!(codex_entry.installation.unwrap().version, "0.165.0");
}

/// Two npm installs into one global folder would both rewrite it: the second update waits its
/// turn, and says whose.
#[cfg(unix)]
#[tokio::test(flavor = "multi_thread")]
async fn two_npm_updates_into_one_folder_take_turns() {
    let machine = Machine::with_tools(&["node", "npm"]);
    let prefix = machine.root.path().join("npm-global");
    let bin = prefix.join("bin");
    std::fs::create_dir_all(&bin).unwrap();
    for (name, package) in [
        ("claude", "@anthropic-ai/claude-code"),
        ("codex", "@openai/codex"),
    ] {
        let program = machine.install_tool(&prefix.join("lib/node_modules").join(package), name);
        std::os::unix::fs::symlink(program, bin.join(name)).unwrap();
    }
    std::fs::write(machine.fake.join("npm.maintenance"), "gated").unwrap();
    let detector = machine.detector(machine.env_with_path(&[&bin, &machine.bin], &[]));
    detector.detect_all(true).await;
    for id in ["claude", "codex"] {
        let entry = detector
            .cached()
            .into_iter()
            .find(|entry| entry.id == id)
            .unwrap();
        assert!(
            matches!(
                entry
                    .installation
                    .as_ref()
                    .map(|installation| &installation.channel),
                Some(ghost_protocol::agents::InstallChannel::Npm { .. })
            ),
            "{id}: {:?}",
            entry.installation
        );
    }
    let installs = || {
        machine
            .runs("npm")
            .iter()
            .filter(|run| run["argv"][0] == "install")
            .count()
    };
    let first = tokio::spawn({
        let detector = std::sync::Arc::clone(&detector);
        async move { detector.update("claude").await }
    });
    until("the first npm install runs", || {
        machine.fake.join("npm.update-running").exists()
    })
    .await;
    let second = tokio::spawn({
        let detector = std::sync::Arc::clone(&detector);
        async move { detector.update("codex").await }
    });
    until("the second waits behind the first", || {
        matches!(update_of(&detector, "codex"), Some(AgentUpdateState::Queued { behind, .. }) if behind == "Claude Code")
    })
    .await;
    assert_eq!(installs(), 1, "the second npm install has not started");
    std::fs::write(machine.fake.join("npm.update-release"), "go").unwrap();
    assert_eq!(first.await.unwrap(), Ok(()));
    assert_eq!(second.await.unwrap(), Ok(()));
    assert_eq!(installs(), 2);
    assert!(
        !machine.fake.join("npm.overlap").exists(),
        "the two installs never ran at once"
    );
    for id in ["claude", "codex"] {
        assert!(
            matches!(
                update_of(&detector, id),
                Some(AgentUpdateState::Unchanged { .. })
            ),
            "{id}"
        );
    }
}
