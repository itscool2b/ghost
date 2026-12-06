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

/// The shared MCP servers a launch takes, whether Ghost's own tools can join them, and a notice
/// when shared servers were left out. Shared MCP applies to compatible agents: one whose own MCP
/// configuration Ghost cannot read (Antigravity, oh-my-pi), a restricted fallback connection
/// and an agent on another host start without shared servers, and their chat says so.
///
/// Ghost reads an agent's own servers here to keep a shared server, and its own tools, from
/// meeting one of the same name. What it does when it cannot read them whole depends on whose
/// they are:
///
/// - **The person's own settings, in their home, fail soft** (owner, 1 December 2026: "it
///   assumes the architecture of these agents dont change. plugins break, mcps break"). A vendor
///   that reshapes its files must not cost a chat its tools: the shared servers and Ghost's own
///   tools still load, checked against the names that could be read, and the chat says the check
///   was partial. Until then such a launch lost Ghost's own tools, or was refused outright.
/// - **The settings a project carries fail closed.** They come with the repository, so a file
///   Ghost cannot read but the agent can is something a repository's author can arrange, and a
///   server in it named like one of Ghost's tools would stand in for that tool unseen. Such a
///   chat starts with the agent's own servers only, and says why. It is not refused, as it was
///   before December 2026: nothing of Ghost's loads beside what was not checked, and that is
///   all the refusal bought.
pub(super) async fn prepare_launch(
    context: &super::workspace_folders::LaunchFolders,
    env: &ghost_process::ResolvedEnv,
    spec: &ghost_agents::AgentSpec,
    host: &ghost_protocol::agents::AgentHost,
    detector: &ghost_agents::Detector,
) -> Result<(Vec<ResolvedMcpServer>, bool, Option<String>), String> {
    let roots = super::config_library::roots(
        &env.vars,
        Some((
            context.chat.folder_id.as_deref().unwrap_or("active"),
            &context.chat.folder,
        )),
    );
    let provider = ghost_agents::agent_of(spec.id).to_owned();
    let compatible = matches!(
        provider.as_str(),
        "claude" | "codex" | "pi" | "opencode" | "cursor" | "grok" | "hermes" | "mock"
    );
    let variables = env.vars.clone();
    let folder = context.chat.folder.clone();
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
    let user_partial = compatible && !own.user;
    // Ghost's own tools (project memory, the browser, the device) carry reserved names, so they join every
    // agent that takes MCP servers, also one whose own configuration Ghost cannot read: an
    // agent added later gets them with no step (owner, 10 November 2026: "if they add a new agent
    // ... those skills should transfer over"). A server of the same name that Ghost did read
    // keeps them out, and so does a project's configuration that it could not read whole.
    //
    // The tradeoff, for an agent whose home configuration cannot be read, whole or at all: a server of a reserved
    // name in that agent's own configuration is not seen here, and could shadow Ghost's tool in
    // the agent's list. It gains nothing Ghost holds: the browser and project memory answer
    // only Ghost's own helper, which carries a token made for this session and passed in its
    // environment, never written to any configuration. A shadowing server can do what any server
    // in the agent's configuration already can, and no more. That configuration is the person's
    // own; a repository's is not, which is why the project's half is not given the same room.
    let memory_available = !project_unread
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
    match context
        .store
        .shared_mcp(crate::mcp::Command::ResolveChat {
            chat_id: context.chat.id.clone(),
            // The agent this launch starts, which may be a connection of the chat's agent.
            agent: Some(ghost_agents::agent_of(spec.id).to_owned()),
            native_names: own.names,
        })
        .await
        .map_err(|e| e.to_string())?
    {
        crate::mcp::Reply::Resolved(servers) => {
            let left_out = |reason: &str| {
                let names = servers
                    .iter()
                    .map(|server| server.definition.name.as_str())
                    .collect::<Vec<_>>()
                    .join(", ");
                Some(format!(
                    "Shared MCP servers were not loaded in this chat ({names}): {reason}. It runs with {}'s own MCP servers.",
                    spec.name
                ))
            };
            if servers.is_empty() {
                return Ok((servers, memory_available, None));
            }
            let native = *host == ghost_protocol::agents::AgentHost::Native;
            let headless = matches!(spec.kind, ghost_protocol::DriverKind::Headless);
            if let Some(reason) = left_out_because(native, headless, compatible) {
                return Ok((Vec::new(), memory_available, left_out(reason)));
            }
            if project_unread {
                return Ok((Vec::new(), memory_available, left_out(PROJECT_UNREAD)));
            }
            // The shared servers load. Rust already left out any whose name clashed with a
            // server it read (`native_names`); what it could not read in the person's own
            // settings it could not check, and the chat says so.
            let partial = user_partial.then(|| {
                format!(
                    "Ghost could not read all of {}'s own MCP settings, so it could not check the shared servers against them. If one of them has the same name as one of {}'s own, {} decides which it uses. Nothing in its settings was changed.",
                    spec.name, spec.name, spec.name
                )
            });
            Ok((servers, memory_available, partial))
        }
        _ => Err("Unexpected shared MCP resolution response.".into()),
    }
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

/// Why shared servers stay out of a chat whose project carries settings Ghost could not read.
const PROJECT_UNREAD: &str = "Ghost could not read the MCP settings this project carries for the agent, so it could not rule out a server of the same name";

/// Why a launch takes no shared MCP servers at all, or `None` when it can take them.
fn left_out_because(native: bool, headless: bool, compatible: bool) -> Option<&'static str> {
    if !native {
        Some("shared servers run only for agents on this device")
    } else if headless {
        Some("this restricted connection runs without MCP servers")
    } else if !compatible {
        Some(
            "Ghost cannot read this agent's own MCP configuration to rule out a server of the same name",
        )
    } else {
        None
    }
}

#[cfg(test)]
mod launch_tests {
    use super::{OwnServers, left_out_because, own_servers, with_answer};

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

    #[test]
    fn only_compatible_native_full_connections_take_shared_servers() {
        assert_eq!(left_out_because(true, false, true), None);
        // Antigravity and oh-my-pi start without them instead of failing to start.
        assert!(
            left_out_because(true, false, false)
                .unwrap()
                .contains("cannot read")
        );
        assert!(
            left_out_because(true, true, true)
                .unwrap()
                .contains("restricted")
        );
        assert!(
            left_out_because(false, false, true)
                .unwrap()
                .contains("this device")
        );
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
    pub async fn test_shared_mcp(
        &self,
        expected: u32,
        id: String,
        project_id: Option<String>,
        chat_id: Option<String>,
    ) -> Result<McpTestResult, SessionError> {
        let _owner = self
            .shared()
            .live
            .try_maintenance()
            .ok_or(SessionError::ShuttingDown)?;
        let snapshot = self.shared_mcp(crate::mcp::Command::Snapshot).await?;
        if snapshot.revision != expected {
            return Err(SessionError::Organization(
                "Shared MCP changed. Refresh before testing.".into(),
            ));
        }
        let servers = self
            .resolve_shared_mcp(project_id.clone(), Vec::new())
            .await?;
        let server = servers
            .into_iter()
            .find(|s| s.definition.id == id)
            .ok_or_else(|| {
                SessionError::Organization(
                    "Enable this server and supply its required local credentials before testing."
                        .into(),
                )
            })?;
        let test_folder = if matches!(server.definition.transport, McpTransport::Stdio { .. }) {
            if let Some(chat_id) = chat_id {
                let (chat, _, _) = self
                    .ask(&chat_id, |reply| super::actor::ChatMsg::FolderContext {
                        reply,
                    })
                    .await?;
                if chat.agent_host != ghost_protocol::agents::AgentHost::Native {
                    return Err(SessionError::Organization(
                        "Select a native chat before testing a stdio server.".into(),
                    ));
                }
                if !crate::mcp::for_agent(&server.definition, &chat.agent_id) {
                    return Err(SessionError::Organization(
                        "This server is not enabled for the selected chat's agent. Add the agent to the server's agents, or test it from a chat with one of its agents.".into(),
                    ));
                }
                let effective = self
                    .deps()
                    .store
                    .shared_mcp(crate::mcp::Command::ResolveChat {
                        chat_id,
                        agent: None,
                        native_names: Vec::new(),
                    })
                    .await
                    .map_err(|e| SessionError::Organization(e.to_string()))?;
                if !matches!(effective,crate::mcp::Reply::Resolved(ref servers) if servers.iter().any(|s|s.definition==server.definition))
                {
                    return Err(SessionError::Organization("This definition is not effective in the selected chat's project. Select a chat in the matching scope.".into()));
                }
                Some(chat.folder)
            } else if let Some(project_id) = project_id {
                match self
                    .deps()
                    .store
                    .shared_mcp(crate::mcp::Command::TestFolder {
                        project_id,
                        device_id: self.deps().device_id.clone(),
                    })
                    .await
                    .map_err(|e| SessionError::Organization(e.to_string()))?
                {
                    crate::mcp::Reply::Folder(folder) => Some(std::path::PathBuf::from(folder)),
                    _ => {
                        return Err(SessionError::Internal(
                            "Unexpected MCP test-folder response.".into(),
                        ));
                    }
                }
            } else {
                return Err(SessionError::Organization("Select an active native chat before testing an all-projects stdio server. Its working directory must be explicit.".into()));
            }
        } else {
            None
        };
        let initialize = serde_json::json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"ghost","version":self.deps().app_version}}});
        let work = async {
            match &server.definition.transport {
                McpTransport::Stdio{command,args}=>{
                    use ghost_process::{LaunchSpec,ProcessCwd,SpawnSpec,ProtocolLog,StdoutItem};
                    let env=self.deps().env.get().await;
                    let folder=test_folder.clone().filter(|p|p.is_absolute()&&p.is_dir()).ok_or_else(||"The selected project folder is unavailable.".to_owned())?;
                    let program=test_program(command,&folder,&env.vars).ok_or_else(||"The MCP executable is unavailable in the selected project folder or this device's PATH.".to_owned())?;
                    let launch=LaunchSpec{label:"Shared MCP connection test".into(),program,args:args.iter().map(Into::into).collect(),cwd:ProcessCwd::ChatFolder,set_env:server.credentials.env.iter().map(|(k,v)|(k.into(),v.into())).collect(),daemons:Vec::new(),startup_timeout:std::time::Duration::from_secs(5)};
                    let mut process=self.deps().spawner.spawn(SpawnSpec{launch,folder,env,max_line_bytes:64*1024},ProtocolLog::disabled_with_id(crate::ids::new_id())).await.map_err(|_|"The MCP test process could not start.".to_owned())?;
                    process.io.stdin.send(initialize.to_string()).map_err(|_|"The MCP server closed its input.".to_owned())?;
                    let result=loop {
                        let Some(item)=process.io.stdout.next().await else{break Err("The MCP server exited before initialization.".to_owned());};
                        let StdoutItem::Line(line)=item else{break Err("The MCP server exceeded the response size limit.".to_owned());};
                        let value:serde_json::Value=serde_json::from_str(&line).map_err(|_|"The MCP server sent an invalid JSON response.".to_owned())?;
                        if value["id"]==1 {break inspect_test_response(&value);}
                    };
                    process.io.stdin.close();
                    process.control.kill_tree();
                    result
                },
                McpTransport::Http{url}=>{
                    let client=reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).timeout(std::time::Duration::from_secs(10)).build().map_err(|_|"The HTTP client is unavailable.".to_owned())?;
                    let mut request=client.post(url).header("Content-Type","application/json").header("Accept","application/json, text/event-stream").body(initialize.to_string());
                    for(name,value)in &server.credentials.headers{request=request.header(name,value);}
                    let mut response=request.send().await.map_err(|_|"The MCP endpoint could not be reached.".to_owned())?;
                    if response.status().as_u16()==401||response.status().as_u16()==403{return Ok(McpTestResult{state:"auth_required".into(),message:"The endpoint requires local authentication. Supply a header credential or use the agent's native OAuth flow.".into()});}
                    if !response.status().is_success(){return Err(format!("The MCP endpoint returned HTTP {}.",response.status().as_u16()));}
                    let mut bytes=Vec::new();
                    while let Some(chunk)=response.chunk().await.map_err(|_|"The MCP response could not be read.".to_owned())? {
                        if bytes.len()+chunk.len()>64*1024{return Err("The MCP response exceeded 64 KB.".into());} bytes.extend_from_slice(&chunk);
                        if let Ok(value)=serde_json::from_slice::<serde_json::Value>(&bytes){return inspect_test_response(&value);}
                        if let Ok(text)=std::str::from_utf8(&bytes){for line in text.lines(){if let Some(data)=line.strip_prefix("data: ") && let Ok(value)=serde_json::from_str::<serde_json::Value>(data) && value["id"]==1{return inspect_test_response(&value);}}}
                    }
                    Err("The endpoint did not return an MCP initialization result.".into())
                },
                McpTransport::Sse{..}=>Ok(McpTestResult{state:"unsupported".into(),message:"Direct testing of legacy SSE requires the agent's native MCP panel. Use a compatible session to inspect this server.".into()}),
            }
        };
        match tokio::time::timeout(std::time::Duration::from_secs(12),work).await {Ok(Ok(result))=>Ok(result),Ok(Err(message))=>Ok(McpTestResult{state:"failed".into(),message}),Err(_)=>Ok(McpTestResult{state:"failed".into(),message:"The MCP initialization test timed out after 12 seconds. Its owned process was stopped.".into()})}
    }
    pub async fn shared_mcp(
        &self,
        command: crate::mcp::Command,
    ) -> Result<McpSnapshot, SessionError> {
        if self.shared().is_shutting_down() {
            return Err(SessionError::ShuttingDown);
        }
        match self
            .deps()
            .store
            .shared_mcp(command)
            .await
            .map_err(|e| SessionError::Organization(e.to_string()))?
        {
            crate::mcp::Reply::Snapshot(snapshot) => Ok(snapshot),
            _ => Err(SessionError::Internal(
                "Unexpected MCP storage response.".into(),
            )),
        }
    }
    pub async fn resolve_shared_mcp(
        &self,
        project_id: Option<String>,
        native_names: Vec<String>,
    ) -> Result<Vec<ResolvedMcpServer>, SessionError> {
        match self
            .deps()
            .store
            .shared_mcp(crate::mcp::Command::Resolve {
                project_id,
                // Ghost's own test connects to the server itself, for whichever agent.
                agent: None,
                native_names,
            })
            .await
            .map_err(|e| SessionError::Organization(e.to_string()))?
        {
            crate::mcp::Reply::Resolved(servers) => {
                self.deps().redactor.set_secrets(
                    servers
                        .iter()
                        .flat_map(|s| {
                            s.credentials
                                .env
                                .values()
                                .chain(s.credentials.headers.values())
                        })
                        .cloned()
                        .collect(),
                );
                Ok(servers)
            }
            _ => Err(SessionError::Internal(
                "Unexpected MCP resolution response.".into(),
            )),
        }
    }
}
fn inspect_test_response(value: &serde_json::Value) -> Result<McpTestResult, String> {
    if value["jsonrpc"] != "2.0" || value["id"] != 1 {
        return Err(
            "The endpoint did not return the matching MCP initialization acknowledgement.".into(),
        );
    }
    if value["error"].is_object() {
        return Err(
            "The MCP server rejected initialization. Inspect its native diagnostics for details."
                .into(),
        );
    }
    if value["result"]["protocolVersion"].as_str().is_none()
        || !value["result"]["capabilities"].is_object()
    {
        return Err("The endpoint returned an invalid MCP initialization result.".into());
    }
    Ok(McpTestResult{state:"connected".into(),message:"MCP initialization succeeded. This direct test does not establish an agent session connection; restart a compatible idle chat to apply its current definition.".into()})
}
fn test_program(
    command: &str,
    folder: &std::path::Path,
    env: &ghost_process::EnvMap,
) -> Option<std::path::PathBuf> {
    let path = std::path::Path::new(command);
    if path.is_absolute() {
        return path.is_file().then(|| path.to_path_buf());
    }
    if command.contains(['/', '\\']) {
        let path = folder.join(command);
        return path.is_file().then_some(path);
    }
    ghost_process::find_program(command, env)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn relative_test_executable_is_resolved_from_selected_project() {
        let temp = tempfile::tempdir().unwrap();
        let bin = temp.path().join("bin");
        std::fs::create_dir(&bin).unwrap();
        std::fs::write(bin.join("mcp"), b"synthetic fixture").unwrap();
        assert_eq!(
            test_program("./bin/mcp", temp.path(), &ghost_process::EnvMap::new()),
            Some(temp.path().join("./bin/mcp"))
        );
        assert!(test_program("./missing", temp.path(), &ghost_process::EnvMap::new()).is_none());
    }
    #[test]
    fn direct_test_requires_matching_jsonrpc_initialize_acknowledgement() {
        let valid = serde_json::json!({"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2025-11-25","capabilities":{}}});
        assert!(inspect_test_response(&valid).is_ok());
        for (mut value, field, replacement) in [
            (valid.clone(), "id", serde_json::json!(2)),
            (valid.clone(), "jsonrpc", serde_json::json!("1.0")),
            (valid.clone(), "id", serde_json::Value::Null),
        ] {
            value[field] = replacement;
            assert!(inspect_test_response(&value).is_err());
        }
    }
}
