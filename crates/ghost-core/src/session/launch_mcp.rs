//! Before a launch, Ghost reads the names of an agent's own MCP servers, so that its own tools
//! (project memory, the browser, the device, the game, the terminal) never meet a server of the
//! same name. Until December 2026 it also added servers the person shared with every agent; those
//! were removed (owner, 6 December 2026: "no shared servers or per project"), and an agent's MCP
//! servers are its own, changed in its own program from Customize.
use super::{SessionError, SessionManager};
use ghost_protocol::mcp::*;

/// What Ghost could read of an agent's own MCP servers before a launch.
#[derive(Debug, Default, PartialEq, Eq)]
struct OwnServers {
    names: Vec<String>,
    /// The agent's own settings in the person's home were read whole.
    user: bool,
    /// The settings a project carries for the agent (its folder, its `.cursor`, a `.grok` on the
    /// way up) were read whole. `Default` says no, for an inventory that could not be made.
    project: bool,
}

/// Reads the names of an agent's own MCP servers, and says which half of them it read whole.
///
/// The halves are kept apart because they are trusted differently. The home's settings are the
/// person's own, written by the agent they installed. A project's settings come with the
/// repository, which may be someone else's.
fn own_servers(
    provider: &str,
    compatible: bool,
    sources: Vec<ghost_config::Source>,
    folder: &std::path::Path,
    variables: &ghost_process::EnvMap,
) -> OwnServers {
    let provider_match = |p: ghost_config::Provider| match p {
        ghost_config::Provider::Claude => provider == "claude",
        ghost_config::Provider::Codex => provider == "codex",
        ghost_config::Provider::Pi => provider == "pi",
        _ => false,
    };
    let mut own = OwnServers {
        names: Vec::new(),
        user: compatible,
        project: compatible,
    };
    let mut native_roots = false;
    let (mut in_home, mut in_project) = (Vec::new(), Vec::new());
    for source in sources.into_iter().filter(|s| provider_match(s.provider)) {
        native_roots = true;
        let of_project = source.scope == ghost_config::Scope::Project;
        match std::fs::symlink_metadata(&source.root) {
            Ok(meta) if meta.is_dir() => {
                if of_project {
                    in_project.push(source);
                } else {
                    in_home.push(source);
                }
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            _ if of_project => own.project = false,
            _ => own.user = false,
        }
    }
    if matches!(provider, "claude" | "codex" | "pi") && !native_roots {
        own.user = false;
        own.project = false;
    }
    // Each half is inspected by itself, so that what went wrong in one is not held against the
    // other.
    for (selected, whole) in [(in_home, &mut own.user), (in_project, &mut own.project)] {
        if selected.is_empty() {
            continue;
        }
        let Ok(library) = ghost_config::Library::new(selected) else {
            *whole = false;
            continue;
        };
        let inventory = library.inspect();
        *whole &= inventory.notices.is_empty() && inventory.sources.iter().all(|s| s.available);
        own.names.extend(
            inventory
                .items
                .into_iter()
                .filter(|item| item.item.kind == ghost_config::Kind::McpServer)
                .map(|item| item.item.key),
        );
    }
    if matches!(provider, "opencode" | "cursor" | "grok" | "hermes") {
        let variable = |name: &str| {
            variables
                .get(&ghost_process::EnvKey::from(name))
                .map(std::path::PathBuf::from)
                .filter(|p| p.is_absolute())
        };
        let home = variable(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
            .or_else(|| variable("HOME"));
        let user = match provider {
            "opencode" => variable("OPENCODE_CONFIG_DIR")
                .or_else(|| super::plugin_library::opencode_root(variables)),
            // Hermes' own home: its installer's folder on Windows, and the profile it is set
            // to, which is the one this chat's Hermes runs on.
            "hermes" => ghost_agents::hermes::home(variable),
            "cursor" => home.as_ref().map(|p| p.join(".cursor")),
            _ => home.as_ref().map(|p| p.join(".grok")),
        };
        if user.is_none() {
            own.user = false;
        }
        let mut paths = user
            .into_iter()
            .map(|path| (path, false))
            .collect::<Vec<_>>();
        if provider == "opencode" {
            paths.push((folder.to_path_buf(), true));
        } else if provider == "cursor" {
            paths.push((folder.join(".cursor"), true));
        } else if provider == "grok" {
            paths.extend(folder.ancestors().take(64).map(|p| (p.join(".grok"), true)));
        }
        for (root, of_project) in paths {
            let whole = if of_project {
                &mut own.project
            } else {
                &mut own.user
            };
            match std::fs::symlink_metadata(&root) {
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
                Ok(meta) if meta.is_dir() => {}
                _ => {
                    *whole = false;
                    continue;
                }
            }
            let inventory = if provider == "opencode" {
                ghost_config::extensions::inspect_opencode(&root)
            } else {
                ghost_config::extensions::inspect_extra(provider, &root)
            };
            *whole &= inventory.notices.is_empty();
            own.names
                .extend(inventory.servers.into_iter().map(|s| s.name));
        }
    }
    own
}

/// What a launch learned of the agent's own MCP servers.
pub(super) struct LaunchMcp {
    /// Ghost's own tools may join the agent's servers: no server of the agent's carries one of
    /// their reserved names, and the settings the project carries were read whole.
    pub ghost_tools: bool,
    /// The names of the agent's own servers Ghost read or the agent named, for any other server
    /// Ghost adds (a game engine's) to stay clear of.
    pub names: Vec<String>,
}

/// Whether Ghost's own tools can join a launch, and the agent's own server names.
///
/// Ghost reads an agent's own servers here to keep its tools from meeting one of the same name.
/// What it does when it cannot read them whole depends on whose they are:
///
/// - **The person's own settings, in their home, fail soft** (owner, 1 December 2026: "it
///   assumes the architecture of these agents dont change. plugins break, mcps break"). A vendor
///   that reshapes its files must not cost a chat its tools: Ghost's own tools still load,
///   checked against the names that could be read.
/// - **The settings a project carries fail closed.** They come with the repository, so a file
///   Ghost cannot read but the agent can is something a repository's author can arrange, and a
///   server in it named like one of Ghost's tools would stand in for that tool unseen. Such a
///   chat starts with the agent's own servers only.
pub(super) async fn prepare_launch(
    folder_id: Option<&str>,
    folder: &std::path::Path,
    env: &ghost_process::ResolvedEnv,
    spec: &ghost_agents::AgentSpec,
    host: &ghost_protocol::agents::AgentHost,
    detector: &ghost_agents::Detector,
) -> LaunchMcp {
    let roots =
        super::config_library::roots(&env.vars, Some((folder_id.unwrap_or("active"), folder)));
    let provider = ghost_agents::agent_of(spec.id).to_owned();
    let compatible = matches!(
        provider.as_str(),
        "claude" | "codex" | "pi" | "opencode" | "cursor" | "grok" | "hermes" | "mock"
    );
    let variables = env.vars.clone();
    let folder = folder.to_path_buf();
    // An agent that can say which servers it discovers is asked as well: its own settings, the
    // project's, and whatever else it has come to read (Grok Build reads Cursor's and Claude
    // Code's too, which Ghost's reading of its files never saw).
    let asked = if *host == ghost_protocol::agents::AgentHost::Native {
        detector
            .own_mcp_servers(spec.id, &folder, std::sync::Arc::new(env.clone()))
            .await
    } else {
        None
    };
    let read = tokio::task::spawn_blocking(move || {
        own_servers(&provider, compatible, roots.sources, &folder, &variables)
    })
    .await
    // An inventory that could not be made at all read nothing of either half, so it is treated
    // as the stricter of the two.
    .unwrap_or_default();
    let own = with_answer(read, asked);
    let project_unread = compatible && !own.project;
    // Ghost's own tools carry reserved names, so they join every agent that takes MCP servers,
    // also one whose own configuration Ghost cannot read: an agent added later gets them with no
    // step (owner, 10 November 2026: "if they add a new agent ... those skills should transfer
    // over"). A server of the same name that Ghost did read keeps them out, and so does a
    // project's configuration that it could not read whole.
    //
    // The tradeoff, for an agent whose home configuration cannot be read, whole or at all: a
    // server of a reserved name in that agent's own configuration is not seen here, and could
    // shadow Ghost's tool in the agent's list. It gains nothing Ghost holds: each of Ghost's tools
    // answers only Ghost's own helper, which carries a token made for this session and passed in
    // its environment, never written to any configuration. A shadowing server can do what any
    // server in the agent's configuration already can, and no more. That configuration is the
    // person's own; a repository's is not, which is why the project's half is not given the same
    // room.
    let ghost_tools = !project_unread
        && !own.names.iter().any(|name| {
            matches!(
                name.replace('-', "_").as_str(),
                "ghost_project_memory"
                    | "ghost_browser"
                    | "ghost_mobile"
                    | "ghost_game"
                    | "ghost_terminal"
                    | "ghost_project"
            )
        });
    LaunchMcp {
        ghost_tools,
        names: own.names,
    }
}

/// Whether Ghost's project tools could reach a start of `spec` on `host` anywhere: a
/// connection that takes MCP servers, on this computer. Settings asks only this, before a project
/// (and so a folder) is chosen.
pub(super) fn tools_could_reach(
    spec: &ghost_agents::AgentSpec,
    host: &ghost_protocol::agents::AgentHost,
) -> bool {
    spec.kind != ghost_protocol::DriverKind::Headless
        && *host == ghost_protocol::agents::AgentHost::Native
}

/// Whether Ghost's project tools would reach a coordinator or worker started on `spec` in
/// `folder`, asked before there is a chat, so the Software Factory's router offers only a
/// connection they reach. The conditions are a start's own (the actor grants the tools only then):
/// [`tools_could_reach`], and [`prepare_launch`]'s answer for that folder on the same
/// environment, less an added account's token, which no list of servers depends on.
pub(super) async fn tools_would_reach(
    folder_id: &str,
    folder: &std::path::Path,
    env: &ghost_process::ResolvedEnv,
    spec: &ghost_agents::AgentSpec,
    host: &ghost_protocol::agents::AgentHost,
    detector: &ghost_agents::Detector,
) -> bool {
    tools_could_reach(spec, host)
        && prepare_launch(Some(folder_id), folder, env, spec, host, detector)
            .await
            .ghost_tools
}

/// What Ghost read of an agent's files, joined with what the agent itself said it loads.
///
/// The agent's answer adds names; it never takes away a check. Its names join the ones Ghost
/// read, and it stands in for the person's own settings, which are the person's to trust. It
/// does not stand in for the project's: a project file Ghost could not read still keeps Ghost's
/// tools out, whatever the agent said, because the agent's word about a repository's files is
/// that repository's word at one remove.
fn with_answer(read: OwnServers, asked: Option<Vec<String>>) -> OwnServers {
    let Some(asked) = asked else {
        return read;
    };
    let mut names = read.names;
    for name in asked {
        if !names.contains(&name) {
            names.push(name);
        }
    }
    OwnServers {
        names,
        user: true,
        project: read.project,
    }
}

impl SessionManager {
    pub async fn mcp_session_action(
        &self,
        chat_id: &str,
        server_name: String,
        action: McpSessionAction,
    ) -> Result<McpActionResult, SessionError> {
        tokio::time::timeout(
            super::OPTION_TIMEOUT,
            self.ask(chat_id, |reply| super::actor::ChatMsg::McpAction {
                server_name: server_name.clone(),
                action,
                reply,
            }),
        )
        .await
        .unwrap_or(Err(SessionError::SessionNotReady))
    }
}

#[cfg(test)]
mod launch_tests {
    use super::{OwnServers, own_servers, with_answer};

    #[test]
    fn an_agents_answer_adds_names_and_never_takes_a_check_away() {
        let read = |user, project| OwnServers {
            names: vec!["docs".into()],
            user,
            project,
        };
        // No answer: what Ghost read stands as it is.
        assert_eq!(with_answer(read(false, true), None), read(false, true));
        // An answer adds its names once, and covers the person's own settings.
        let joined = with_answer(
            read(false, true),
            Some(vec!["docs".into(), "ghost_browser".into()]),
        );
        assert_eq!(joined.names, ["docs", "ghost_browser"]);
        assert!(joined.user && joined.project);
        // It does not cover a project file Ghost could not read.
        let closed = with_answer(read(true, false), Some(vec!["other".into()]));
        assert!(closed.user && !closed.project);
        assert_eq!(closed.names, ["docs", "other"]);
    }

    /// A home and a project folder, and the environment that points at the home.
    fn place() -> (tempfile::TempDir, std::path::PathBuf, ghost_process::EnvMap) {
        let root = tempfile::tempdir().unwrap();
        let home = root.path().join("home");
        let folder = root.path().join("work").join("project");
        std::fs::create_dir_all(&home).unwrap();
        std::fs::create_dir_all(&folder).unwrap();
        let mut env = ghost_process::EnvMap::new();
        for key in ["HOME", "USERPROFILE"] {
            env.insert(ghost_process::EnvKey::from(key), home.clone().into());
        }
        (root, folder, env)
    }

    fn grok(folder: &std::path::Path, env: &ghost_process::EnvMap) -> OwnServers {
        own_servers("grok", true, Vec::new(), folder, env)
    }

    const SERVER: &str = "[mcp_servers.ghost_browser]\ncommand = \"x\"\n";
    const BROKEN: &str = "mcp_servers = [not toml";

    #[test]
    fn settings_that_read_whole_are_checked_on_both_sides() {
        let (root, folder, env) = place();
        let own = grok(&folder, &env);
        assert!(own.user && own.project);
        // A server the project names is read, from its own folder and from one above it.
        std::fs::create_dir_all(folder.join(".grok")).unwrap();
        std::fs::write(folder.join(".grok/config.toml"), SERVER).unwrap();
        let own = grok(&folder, &env);
        assert!(own.user && own.project);
        assert!(own.names.iter().any(|name| name == "ghost_browser"));
        drop(root);
    }

    #[test]
    fn the_persons_own_settings_fail_soft_and_do_not_blame_the_project() {
        let (root, folder, env) = place();
        let home = root.path().join("home");
        std::fs::create_dir_all(home.join(".grok")).unwrap();
        std::fs::write(home.join(".grok/config.toml"), BROKEN).unwrap();
        let own = grok(&folder, &env);
        assert!(
            !own.user,
            "a home file that does not parse is a partial read"
        );
        assert!(own.project, "and says nothing about the project");
        // The folder itself replaced by a file reads the same way.
        std::fs::remove_dir_all(home.join(".grok")).unwrap();
        std::fs::write(home.join(".grok"), "").unwrap();
        let own = grok(&folder, &env);
        assert!(!own.user && own.project);
    }

    #[test]
    fn settings_a_project_carries_fail_closed() {
        // A file Ghost cannot parse, in the project's folder.
        let (root, folder, env) = place();
        std::fs::create_dir_all(folder.join(".grok")).unwrap();
        std::fs::write(folder.join(".grok/config.toml"), BROKEN).unwrap();
        let own = grok(&folder, &env);
        assert!(own.user && !own.project);
        // The same in a folder above it, which the agent reads too.
        std::fs::remove_dir_all(folder.join(".grok")).unwrap();
        let above = root.path().join("work").join(".grok");
        std::fs::create_dir_all(&above).unwrap();
        std::fs::write(above.join("config.toml"), BROKEN).unwrap();
        let own = grok(&folder, &env);
        assert!(own.user && !own.project);
        // A settings folder that is not a folder.
        std::fs::remove_dir_all(&above).unwrap();
        std::fs::write(folder.join(".grok"), "").unwrap();
        let own = grok(&folder, &env);
        assert!(own.user && !own.project);
        // Cursor's project settings are held to the same.
        std::fs::remove_file(folder.join(".grok")).unwrap();
        std::fs::create_dir_all(folder.join(".cursor")).unwrap();
        std::fs::write(folder.join(".cursor/mcp.json"), "{ not json").unwrap();
        let own = own_servers("cursor", true, Vec::new(), &folder, &env);
        assert!(own.user && !own.project);
    }

    /// The Software Factory's router asks a start's own question before the start: a project
    /// whose own servers claim one of Ghost's names, or whose settings cannot be read whole, is
    /// not offered a worker that would come up without Ghost's project tools.
    #[tokio::test]
    async fn the_routers_question_is_the_starts_own() {
        use super::{tools_could_reach, tools_would_reach};
        use ghost_protocol::agents::AgentHost;
        let (root, folder, vars) = place();
        let env = ghost_process::ResolvedEnv {
            vars,
            source: ghost_process::EnvSource::Fallback {
                reason: "test".into(),
            },
            warnings: Vec::new(),
            resolved_at_ms: 0,
        };
        let claude = ghost_agents::get("claude").unwrap().clone();
        let detector = ghost_agents::Detector::fixed(Vec::new());
        let native = AgentHost::Native;
        let reach = |spec: &ghost_agents::AgentSpec, host: &AgentHost| {
            let (spec, host) = (spec.clone(), host.clone());
            let (folder, env, detector) = (folder.clone(), env.clone(), detector.clone());
            async move { tools_would_reach("f", &folder, &env, &spec, &host, &detector).await }
        };
        // Nothing of the agent's own carries one of Ghost's names.
        assert!(reach(&claude, &native).await);
        std::fs::write(
            folder.join(".mcp.json"),
            r#"{"mcpServers":{"docs":{"command":"x"}}}"#,
        )
        .unwrap();
        assert!(reach(&claude, &native).await, "another name is no matter");
        // A server the project carries under the name of Ghost's project tools keeps them out.
        std::fs::write(
            folder.join(".mcp.json"),
            r#"{"mcpServers":{"ghost-project":{"command":"x"}}}"#,
        )
        .unwrap();
        assert!(!reach(&claude, &native).await);
        // So does a project file Ghost cannot read whole.
        std::fs::write(folder.join(".mcp.json"), "{ not json").unwrap();
        assert!(!reach(&claude, &native).await);
        std::fs::remove_file(folder.join(".mcp.json")).unwrap();
        // Off this computer, or on a connection that takes no servers: never, folder or not.
        let wsl = AgentHost::Wsl {
            distro: "Ubuntu".into(),
        };
        let mut headless = claude.clone();
        headless.kind = ghost_protocol::DriverKind::Headless;
        assert!(!reach(&claude, &wsl).await);
        assert!(!reach(&headless, &native).await);
        assert!(tools_could_reach(&claude, &native));
        assert!(!tools_could_reach(&claude, &wsl));
        assert!(!tools_could_reach(&headless, &native));
        drop(root);
    }

    #[test]
    fn library_sources_are_split_by_whose_they_are() {
        let (root, folder, env) = place();
        let home = root.path().join("home");
        let source = |id: &str, scope, path: &std::path::Path| ghost_config::Source {
            id: id.into(),
            provider: ghost_config::Provider::Claude,
            scope,
            root: path.into(),
            claude_state_only: false,
        };
        // The home's settings folder is a file: the person's half is partial, the project's whole.
        std::fs::write(home.join(".claude"), "").unwrap();
        let sources = |project: &std::path::Path| {
            vec![
                source(
                    "user:claude",
                    ghost_config::Scope::User,
                    &home.join(".claude"),
                ),
                source("project:p:claude", ghost_config::Scope::Project, project),
            ]
        };
        let own = own_servers("claude", true, sources(&folder), &folder, &env);
        assert!(!own.user && own.project);
        // The project's folder is a file: the other way round.
        std::fs::remove_file(home.join(".claude")).unwrap();
        let file = root.path().join("work").join("a-file");
        std::fs::write(&file, "").unwrap();
        let own = own_servers("claude", true, sources(&file), &folder, &env);
        assert!(own.user && !own.project);
        // No source at all for an agent that has them: nothing was checked.
        let own = own_servers("claude", true, Vec::new(), &folder, &env);
        assert!(!own.user && !own.project);
        // And an inventory that could not be made counts as the stricter case.
        assert!(!OwnServers::default().project);
    }
}
