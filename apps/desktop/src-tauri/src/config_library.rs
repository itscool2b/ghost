//! The configuration mutation gate. Instructions writes and profile switches take it, so a write
//! never lands in a profile that is being switched away from. The Library's own commands (copying
//! an item between agents, sharing an agent's MCP server) went with the Library page; Customize
//! opens each agent's own program instead (docs/plugin-library.md).

use std::sync::Arc;

#[derive(Default)]
pub struct LibraryService {
    pub(crate) mutation: Arc<tokio::sync::Mutex<()>>,
}
