//! The MCP servers Ghost adds to an agent's launch: its own tools, and a game engine's. Credential
//! values exist only in the local runtime type.
use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::BTreeMap;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum McpTransport {
    Stdio { command: String, args: Vec<String> },
    Http { url: String },
    Sse { url: String },
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(deny_unknown_fields)]
pub struct McpDefinition {
    /// Stable Ghost ID.
    pub id: String,
    pub name: String,
    pub enabled: bool,
    pub transport: McpTransport,
    pub env_keys: Vec<String>,
    pub header_keys: Vec<String>,
}
/// This type never enters UI snapshots or protocol logs.
#[derive(Clone, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct McpCredentials {
    pub env: BTreeMap<String, String>,
    pub headers: BTreeMap<String, String>,
}
impl std::fmt::Debug for McpCredentials {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("McpCredentials")
            .field("env_keys", &self.env.keys())
            .field("header_keys", &self.headers.keys())
            .finish()
    }
}
#[derive(Clone, PartialEq, Eq)]
pub struct ResolvedMcpServer {
    pub definition: McpDefinition,
    pub revision: u32,
    pub credentials: McpCredentials,
}
impl std::fmt::Debug for ResolvedMcpServer {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ResolvedMcpServer")
            .field("id", &self.definition.id)
            .field("revision", &self.revision)
            .finish_non_exhaustive()
    }
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum McpSessionAction {
    Status,
    Login,
    Restart,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct McpActionResult {
    pub state: String,
    pub message: String,
    pub authorization_url: Option<String>,
    pub servers: Vec<McpRuntimeServer>,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct McpRuntimeServer {
    pub name: String,
    pub state: String,
    pub authentication: String,
    pub tool_count: u32,
}
