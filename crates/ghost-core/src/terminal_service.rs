//! The agent terminal's tools for a native Chat session's agent (docs/agent-terminal.md).
//!
//! As with the browser, the device and the game, the app's own executable runs as a stdio MCP
//! server (`--ghost-terminal-helper --mcp`) that the agent starts. It reaches the running app over
//! a loopback listener with a random per-session token. The grant belongs to one session
//! generation: stopping, failing or replacing the session drops it, and the listener goes with
//! it; the commands it started belong to the chat and keep running.
//!
//! Calls are served side by side, so a `terminal_read` waiting for a dev server holds up no other
//! call. The folder commands run in is the one the session started in, kept here: no tool names a
//! chat or a folder. The terminal's switch is read on every call.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Weak};

use ghost_protocol::mcp::{McpCredentials, McpDefinition, McpTransport, ResolvedMcpServer};
use serde::Deserialize;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream};
use tokio::task::AbortHandle;

use crate::session::Shared;

/// The MCP server's id and name: reserved, so no user definition can take them.
pub const SERVER_ID: &str = "ghost-terminal";
pub const SERVER_NAME: &str = "ghost_terminal";

/// The largest request a helper may send (a command and its input) and the largest reply.
const REQUEST_LIMIT: u64 = 256 * 1024;
const REPLY_LIMIT: u64 = 4 * 1024 * 1024;

/// How long one call may take: the person's answer to Ghost's card, then up to 50 seconds of the
/// command.
pub(crate) const CALL_SECONDS: u64 = 15 * 60;

/// What one tool call answers.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct TerminalToolReply {
    pub text: String,
    pub error: bool,
}

impl TerminalToolReply {
    pub(crate) fn ok(text: impl Into<String>) -> Self {
        TerminalToolReply {
            text: text.into(),
            error: false,
        }
    }

    pub(crate) fn failed(text: impl Into<String>) -> Self {
        TerminalToolReply {
            text: text.into(),
            error: true,
        }
    }
}

/// What an agent reads when the person turned the agent terminal off.
pub(crate) const TURNED_OFF: &str = "The agent terminal is turned off in Ghost (Settings > Terminal). Ask the person to turn it on, or use your own shell.";

pub struct TerminalGrant {
    endpoint: String,
    token: String,
    abort: AbortHandle,
}

impl std::fmt::Debug for TerminalGrant {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("TerminalGrant").finish_non_exhaustive()
    }
}

impl Drop for TerminalGrant {
    fn drop(&mut self) {
        self.abort.abort();
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    token: String,
    tool: String,
    #[serde(default)]
    arguments: serde_json::Value,
}

/// What one call needs to be served.
#[derive(Clone)]
struct Call {
    shared: Weak<Shared>,
    chat_id: String,
    folder: PathBuf,
    token: String,
    enabled: Arc<AtomicBool>,
}

impl TerminalGrant {
    /// Listens for the session's helper. `folder` is where the session runs: the only folder its
    /// commands run in. `enabled` is the terminal's switch.
    pub(crate) fn start(
        shared: Weak<Shared>,
        chat_id: String,
        folder: PathBuf,
        enabled: Arc<AtomicBool>,
        rt: &tokio::runtime::Handle,
    ) -> std::io::Result<Self> {
        let socket = std::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0))?;
        socket.set_nonblocking(true)?;
        let endpoint = socket.local_addr()?.to_string();
        let token = format!("{}{}", crate::ids::new_id(), crate::ids::new_id());
        let call = Call {
            shared,
            chat_id,
            folder,
            token: token.clone(),
            enabled,
        };
        let task = rt.spawn(async move {
            let Ok(listener) = TcpListener::from_std(socket) else {
                return;
            };
            // Each call on a task of its own, all of them ended with the grant.
            let mut calls = tokio::task::JoinSet::new();
            loop {
                tokio::select! {
                    accepted = listener.accept() => match accepted {
                        Ok((stream, _)) => {
                            calls.spawn(serve(stream, call.clone()));
                        }
                        Err(_) => break,
                    },
                    Some(_) = calls.join_next(), if !calls.is_empty() => {}
                }
            }
        });
        Ok(Self {
            endpoint,
            token,
            abort: task.abort_handle(),
        })
    }

    /// The MCP server the session's agent starts: the app's own executable as the helper
    /// ([`crate::paths::helper_program`]).
    pub(crate) fn mcp(&self) -> Option<ResolvedMcpServer> {
        let exe = crate::paths::helper_program()?;
        Some(ResolvedMcpServer {
            definition: McpDefinition {
                id: SERVER_ID.into(),
                name: SERVER_NAME.into(),
                project_id: None,
                enabled: true,
                transport: McpTransport::Stdio {
                    command: exe.to_string_lossy().into_owned(),
                    args: vec!["--ghost-terminal-helper".into(), "--mcp".into()],
                },
                env_keys: vec![
                    "GHOST_TERMINAL_ENDPOINT".into(),
                    "GHOST_TERMINAL_HELPER_TOKEN".into(),
                ],
                header_keys: vec![],
                agents: None,
            },
            revision: 1,
            credentials: McpCredentials {
                env: BTreeMap::from([
                    ("GHOST_TERMINAL_ENDPOINT".into(), self.endpoint.clone()),
                    ("GHOST_TERMINAL_HELPER_TOKEN".into(), self.token.clone()),
                ]),
                headers: BTreeMap::new(),
            },
        })
    }
}

/// Serves one call: reads its request, runs it, answers on the same connection.
async fn serve(mut stream: TcpStream, call: Call) {
    use tokio::io::AsyncReadExt;
    let request = tokio::time::timeout(std::time::Duration::from_secs(5), async {
        let mut input = Vec::new();
        let mut reader = BufReader::new((&mut stream).take(REQUEST_LIMIT));
        reader.read_until(b'\n', &mut input).await.ok()?;
        if input.last() != Some(&b'\n') {
            return None;
        }
        serde_json::from_slice::<Request>(&input).ok()
    })
    .await
    .ok()
    .flatten();
    let reply = match request {
        None => TerminalToolReply::failed("Invalid terminal request."),
        Some(request) if !same_token(&call.token, &request.token) => {
            TerminalToolReply::failed("Terminal access expired. Restart the Ghost session.")
        }
        Some(_) if !call.enabled.load(Ordering::Acquire) => TerminalToolReply::failed(TURNED_OFF),
        Some(request) => match call.shared.upgrade().and_then(|shared| shared.manager()) {
            Some(manager) => {
                let run = manager.agent_terminal_call(
                    &call.chat_id,
                    &call.folder,
                    &request.tool,
                    request.arguments,
                );
                match tokio::time::timeout(std::time::Duration::from_secs(CALL_SECONDS), run).await
                {
                    Ok(reply) => reply,
                    Err(_) => TerminalToolReply::failed(
                        "Nobody answered in fifteen minutes, so the command did not run.",
                    ),
                }
            }
            None => TerminalToolReply::failed("Ghost is closing."),
        },
    };
    let body = serde_json::json!({ "text": reply.text, "error": reply.error });
    if let Ok(mut bytes) = serde_json::to_vec(&body) {
        bytes.push(b'\n');
        let _ = tokio::time::timeout(
            std::time::Duration::from_secs(10),
            stream.write_all(&bytes),
        )
        .await;
    }
}

fn same_token(a: &str, b: &str) -> bool {
    let mut diff = a.len() ^ b.len();
    for (i, x) in a.bytes().enumerate() {
        diff |= usize::from(x ^ b.as_bytes().get(i).copied().unwrap_or(0));
    }
    diff == 0
}

mod helper;
pub use helper::{run_helper, tool_names};
