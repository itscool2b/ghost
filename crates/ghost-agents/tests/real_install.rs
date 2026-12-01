//! The reviewed installation, for real: npm puts each one-click agent into a prefix of its own,
//! and detection must then find it there and read its version.
//!
//! It downloads the agents' packages, so it runs only when asked:
//! `cargo test -p ghost-agents --test real_install -- --ignored`, with `GHOST_REAL_INSTALL`
//! naming some agents (`pi,grok`) to run fewer than all.
//!
//! Every fixture check passed while this path was broken on Windows (found 1 December 2026):
//! Node was handed a `\\?\C:\...` main script it cannot start, and the shims npm leaves for
//! Claude Code, Codex and Grok Build were not recognised, so a finished installation still read
//! "Not installed".

use std::path::{Path, PathBuf};

use ghost_agents::{Detector, installer};
use ghost_process::{EnvKey, EnvMap, EnvResolver, EnvSource, LeftoverRegistry, ResolvedEnv};
use ghost_protocol::session::Availability;
use tokio::runtime::Handle;

const ONE_CLICK: [&str; 5] = ["claude", "codex", "pi", "opencode", "grok"];

/// The runner's environment, with a home, an npm prefix and a `PATH` of this run's own: no agent
/// the machine already has, and no executable override, can answer for the installation.
fn environment(root: &Path) -> Result<(EnvMap, PathBuf), String> {
    let mut vars = ghost_process::process_env();
    let node = ghost_process::find_exe("node", &vars).ok_or("Node.js is not on PATH")?;
    let home = root.join("home");
    let prefix = root.join("prefix");
    let cache = root.join("cache");
    for folder in [&home, &prefix, &cache] {
        std::fs::create_dir_all(folder).map_err(|error| error.to_string())?;
    }
    // Where npm links a global package's commands.
    let commands = if cfg!(windows) {
        prefix.clone()
    } else {
        prefix.join("bin")
    };
    let mut path = vec![
        commands.clone(),
        node.parent().ok_or("Node has no folder")?.to_owned(),
    ];
    if cfg!(windows) {
        let system = vars
            .get(&EnvKey::from("SystemRoot"))
            .map(PathBuf::from)
            .ok_or("SystemRoot is not set")?;
        path.push(system.join("System32"));
        path.push(system);
    } else {
        path.extend(["/usr/bin", "/bin", "/usr/sbin", "/sbin"].map(PathBuf::from));
    }
    vars.insert(
        EnvKey::from("PATH"),
        std::env::join_paths(path).map_err(|error| error.to_string())?,
    );
    for name in ["HOME", "USERPROFILE"] {
        vars.insert(EnvKey::from(name), home.clone().into_os_string());
    }
    vars.insert(
        EnvKey::from("npm_config_prefix"),
        prefix.clone().into_os_string(),
    );
    vars.insert(EnvKey::from("npm_config_cache"), cache.into_os_string());
    for name in ["npm_config_update_notifier", "npm_config_fund"] {
        vars.insert(EnvKey::from(name), "false".into());
    }
    for name in [
        "CLAUDE_CODE_EXECUTABLE",
        "CODEX_PATH",
        "GROK_EXECUTABLE",
        "CLAUDE_CONFIG_DIR",
        "CODEX_HOME",
        "PI_CODING_AGENT_DIR",
        "GROK_HOME",
    ] {
        vars.remove(&EnvKey::from(name));
    }
    Ok((vars, commands))
}

#[tokio::test]
#[ignore = "downloads the agents' npm packages"]
async fn every_one_click_agent_installs_and_is_then_detected() {
    if !cfg!(any(windows, target_os = "macos")) {
        // The reviewed installer is offered on Windows and macOS only.
        return;
    }
    let asked = std::env::var("GHOST_REAL_INSTALL").unwrap_or_default();
    let agents: Vec<&str> = ONE_CLICK
        .into_iter()
        .filter(|agent| {
            asked.is_empty() || asked == "1" || asked.split(',').any(|name| name.trim() == *agent)
        })
        .collect();
    assert!(!agents.is_empty(), "GHOST_REAL_INSTALL names no agent");
    let root = tempfile::tempdir().expect("tempdir");
    let (vars, commands) = environment(root.path()).expect("this run's environment");
    let mut failures = Vec::new();
    for agent in agents {
        if let Err(reason) = install_and_detect(agent, &vars, &commands, root.path()).await {
            eprintln!("{agent}: {reason}");
            failures.push(format!("{agent}: {reason}"));
        } else {
            eprintln!("{agent}: installed and detected");
        }
    }
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}

async fn install_and_detect(
    agent: &str,
    vars: &EnvMap,
    commands: &Path,
    root: &Path,
) -> Result<(), String> {
    let detector = |vars: &EnvMap| {
        Detector::new(
            EnvResolver::fixed(ResolvedEnv {
                vars: vars.clone(),
                source: EnvSource::Fallback {
                    reason: "test".into(),
                },
                warnings: Vec::new(),
                resolved_at_ms: 0,
            }),
            LeftoverRegistry::disabled(),
            root.join("adapters"),
            Handle::current(),
        )
    };
    let spec = detector(vars)
        .spec(agent)
        .ok_or_else(|| "not in the catalog".to_owned())?;
    // The installer is only offered for an agent that is missing.
    match detector(vars).detect(&spec).await {
        Availability::Missing { .. } => {}
        other => {
            return Err(format!(
                "expected missing before installing, found {other:?}"
            ));
        }
    }
    let plan = installer::prepare(agent, vars).map_err(|error| error.to_string())?;
    for shown in [
        &plan.review.program,
        &plan.review.arguments[0],
        &plan.review.working_directory,
    ] {
        if shown.starts_with(r"\\?\") {
            return Err(format!("a verbatim path reached the command: {shown}"));
        }
    }
    let (program, arguments, folder, env) = (
        plan.program.clone(),
        plan.arguments.clone(),
        plan.folder.clone(),
        vars.clone(),
    );
    let output = tokio::task::spawn_blocking(move || {
        std::process::Command::new(program)
            .args(arguments)
            .current_dir(folder)
            .env_clear()
            .envs(
                env.iter()
                    .map(|(name, value)| (name.as_os_str().to_owned(), value.clone())),
            )
            .stdin(std::process::Stdio::null())
            .output()
    })
    .await
    .map_err(|_| "the installation could not be awaited".to_owned())?
    .map_err(|error| format!("the installation did not start: {error}"))?;
    if !output.status.success() {
        return Err(format!(
            "npm ended with {}:\n{}\n{}",
            output.status,
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        ));
    }
    match detector(vars).detect(&spec).await {
        Availability::Ready {
            version: Some(version),
            path,
        } => {
            if !Path::new(&path).starts_with(commands) {
                return Err(format!(
                    "detected {version} at {path}, outside this run's npm prefix"
                ));
            }
            if !version.contains(&plan.review.version) {
                return Err(format!(
                    "installed {} but detection read {version}",
                    plan.review.version
                ));
            }
            Ok(())
        }
        other => Err(format!("installed, but detection answered {other:?}")),
    }
}
