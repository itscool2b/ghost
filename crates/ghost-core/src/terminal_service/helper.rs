//! `ghost --ghost-terminal-helper --mcp`: the stdio MCP server an agent starts for the agent
//! terminal. It never runs a command itself; each call goes to the running app over the
//! session's loopback grant (`GHOST_TERMINAL_ENDPOINT`, `GHOST_TERMINAL_HELPER_TOKEN`). Calls are
//! answered as they finish, not in order, so a long wait holds up no other call.

use std::io::{self, BufRead, Read, Write};
use std::sync::{Arc, Mutex};

use serde_json::{Value, json};

/// How the agent should use the terminal: the MCP server's instructions, which agents read with
/// the tools.
pub(crate) const INSTRUCTIONS: &str = "Ghost's agent terminal runs commands in this chat's folder, in a terminal the person watches beside the chat; they can type into it and stop it. Use terminal_start for anything that keeps running (dev servers, watchers, emulators), and terminal_run when the person asks you to run something where they can see it. Every command gets the project's environment variables as they are at that moment, including ones the person added after this chat began; terminal_env lists their names. Never print a secret's value: Ghost masks the project's secrets in what it shows and keeps, but you would still read it. Depending on the chat's access, the person may be asked before a command runs; if they decline, do not try another way around it.";

fn request(tool: &str, arguments: Value) -> Value {
    request_to(
        std::env::var("GHOST_TERMINAL_ENDPOINT").ok(),
        std::env::var("GHOST_TERMINAL_HELPER_TOKEN").ok(),
        tool,
        arguments,
    )
}

fn request_to(
    endpoint: Option<String>,
    token: Option<String>,
    tool: &str,
    arguments: Value,
) -> Value {
    let result = (|| -> Result<Value, Box<dyn std::error::Error>> {
        let endpoint = endpoint
            .ok_or("no endpoint")?
            .parse::<std::net::SocketAddr>()?;
        if !endpoint.ip().is_loopback() {
            return Err("The terminal service must be local to the Ghost app.".into());
        }
        let token = token.ok_or("no token")?;
        let mut stream =
            std::net::TcpStream::connect_timeout(&endpoint, std::time::Duration::from_secs(3))?;
        // Longer than the app allows one call, so the app's own answer is the one that arrives.
        stream.set_read_timeout(Some(std::time::Duration::from_secs(
            super::CALL_SECONDS + 30,
        )))?;
        stream.set_write_timeout(Some(std::time::Duration::from_secs(10)))?;
        let mut bytes = serde_json::to_vec(&json!({
            "token": token,
            "tool": tool,
            "arguments": arguments,
        }))?;
        if bytes.len() as u64 >= super::REQUEST_LIMIT {
            return Err("That terminal request is too large.".into());
        }
        bytes.push(b'\n');
        stream.write_all(&bytes)?;
        let mut line = String::new();
        io::BufReader::new(stream.take(super::REPLY_LIMIT)).read_line(&mut line)?;
        Ok(serde_json::from_str(&line)?)
    })();
    result.unwrap_or_else(|_| {
        json!({
            "text": "Ghost's agent terminal is unavailable: the app cannot be reached, or this session's access ended. Ask the person to restart the session in Ghost, or use your own shell.",
            "error": true,
        })
    })
}

/// The MCP result for a reply from the app.
fn content(reply: &Value) -> Value {
    json!({
        "content": [{ "type": "text", "text": reply["text"].as_str().unwrap_or("") }],
        "isError": reply["error"].as_bool().unwrap_or(false),
    })
}

fn terminal() -> Value {
    json!({ "type": "string", "description": "The terminal's name, as an earlier answer or terminal_list gives it (t1, t2, ...)." })
}

fn shell() -> Value {
    json!({
        "type": "string",
        "enum": ["bash", "powershell", "wsl", "zsh", "sh"],
        "description": "The shell that runs it. By default Git Bash on Windows (PowerShell when Git is not installed) and Bash elsewhere; terminal_env lists this computer's shells."
    })
}

fn command() -> Value {
    json!({ "type": "string", "description": "The command, as you would type it in that shell. At most 16 KB." })
}

pub(crate) fn tools() -> Value {
    json!([
        {
            "name": "terminal_run",
            "description": "Run a command in this chat's folder, in a terminal the person sees beside the chat, and get its output and exit code. It waits up to timeout_s for the command to end; one that still runs then keeps running, and the answer names its terminal (t3) to read on with terminal_read. Use terminal_start instead for something that never ends on its own, like a dev server.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "command": command(),
                    "shell": shell(),
                    "timeout_s": { "type": "number", "description": "How long to wait for it to end: 1 to 50 seconds, 50 by default." }
                },
                "required": ["command"],
                "additionalProperties": false
            }
        },
        {
            "name": "terminal_start",
            "description": "Start a command that keeps running, such as a dev server, a watcher or an emulator, in a terminal the person sees beside the chat. Answers once wait_for shows in its output, the command ends, or wait_s passes, with its output so far and its terminal's name (t3). Read more with terminal_read; stop it with terminal_stop.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "command": command(),
                    "shell": shell(),
                    "wait_for": { "type": "string", "description": "Text that shows once it is ready, like Local: or listening on." },
                    "wait_s": { "type": "number", "description": "The longest to wait: 0 to 50 seconds, 10 by default." }
                },
                "required": ["command"],
                "additionalProperties": false
            }
        },
        {
            "name": "terminal_read",
            "description": "A terminal's new output since you last read it, whether it still runs, and its exit code once it ended. Give wait_for to wait until that text shows, or wait_s alone to wait for the command to end, up to 50 seconds.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "terminal": terminal(),
                    "wait_for": { "type": "string", "description": "Text to wait for in the new output." },
                    "wait_s": { "type": "number", "description": "The longest to wait: 0 to 50 seconds; 0 by default without wait_for, 30 with it." }
                },
                "required": ["terminal"],
                "additionalProperties": false
            }
        },
        {
            "name": "terminal_write",
            "description": "Type into a running terminal, for a command that asks a question or reads its input. A newline follows unless enter is false. A program that needs a real terminal (a full-screen program, a password prompt) cannot be driven this way.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "terminal": terminal(),
                    "text": { "type": "string", "description": "What to type. At most 16 KB." },
                    "enter": { "type": "boolean", "description": "Press Enter after it (true by default)." }
                },
                "required": ["terminal", "text"],
                "additionalProperties": false
            }
        },
        {
            "name": "terminal_stop",
            "description": "Stop a terminal's command and everything it started.",
            "inputSchema": {
                "type": "object",
                "properties": { "terminal": terminal() },
                "required": ["terminal"],
                "additionalProperties": false
            }
        },
        {
            "name": "terminal_list",
            "description": "This chat's terminals: each one's name, its command, whether it runs, and its exit code.",
            "inputSchema": { "type": "object", "properties": {}, "additionalProperties": false }
        },
        {
            "name": "terminal_env",
            "description": "What the agent terminal gives your commands: the folder they run in, the shells this computer has, and the names of the project's environment variables, secret ones marked. Values are never shown here; commands read them from their environment ($NAME in Bash, $env:NAME in PowerShell).",
            "inputSchema": { "type": "object", "properties": {}, "additionalProperties": false }
        }
    ])
}

/// Every tool the helper offers.
pub fn tool_names() -> Vec<String> {
    tools()
        .as_array()
        .map(|tools| {
            tools
                .iter()
                .filter_map(|tool| tool["name"].as_str().map(str::to_owned))
                .collect()
        })
        .unwrap_or_default()
}

/// One answer, written whole: calls answered from several threads never interleave.
fn answer(out: &Mutex<io::Stdout>, message: &Value) {
    let mut out = out
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let _ = writeln!(out, "{message}");
    let _ = out.flush();
}

pub fn run_helper() {
    if !std::env::args().any(|value| value == "--mcp") {
        println!(
            "Usage: ghost --ghost-terminal-helper --mcp (an MCP server for the agent terminal)"
        );
        return;
    }
    let names = Arc::new(tool_names());
    let out = Arc::new(Mutex::new(io::stdout()));
    for line in io::stdin().lock().lines() {
        let Ok(line) = line else {
            break;
        };
        if line.len() as u64 > super::REQUEST_LIMIT {
            continue;
        }
        let Ok(input) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        // Notifications (no id) need no answer.
        let Some(id) = input.get("id").cloned() else {
            continue;
        };
        let result = match input["method"].as_str() {
            Some("initialize") => json!({
                "protocolVersion": "2024-11-05",
                "capabilities": { "tools": {} },
                "serverInfo": { "name": "ghost-terminal", "version": "1.0.0" },
                "instructions": INSTRUCTIONS,
            }),
            Some("ping") => json!({}),
            Some("tools/list") => json!({ "tools": tools() }),
            Some("tools/call") => {
                let name = input["params"]["name"].as_str().unwrap_or("").to_owned();
                let mut arguments = input["params"]["arguments"].clone();
                if !arguments.is_object() {
                    arguments = json!({});
                }
                let (names, out) = (Arc::clone(&names), Arc::clone(&out));
                // On a thread of its own: a command that runs for a while holds up no other call.
                std::thread::spawn(move || {
                    let reply = if names.contains(&name) {
                        content(&request(&name, arguments))
                    } else {
                        content(&json!({
                            "text": format!("{name} is not one of Ghost's terminal tools."),
                            "error": true,
                        }))
                    };
                    answer(
                        &out,
                        &json!({ "jsonrpc": "2.0", "id": id, "result": reply }),
                    );
                });
                continue;
            }
            _ => {
                answer(
                    &out,
                    &json!({"jsonrpc":"2.0","id":id,"error":{"code":-32601,"message":"Method not found"}}),
                );
                continue;
            }
        };
        answer(
            &out,
            &json!({ "jsonrpc": "2.0", "id": id, "result": result }),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_tool_has_a_strict_schema_and_a_description() {
        let tools = tools();
        let tools = tools.as_array().unwrap();
        assert_eq!(tools.len(), 7);
        for tool in tools {
            let name = tool["name"].as_str().unwrap();
            assert!(name.starts_with("terminal_"), "{name}");
            assert!(tool["description"].as_str().unwrap().len() > 40, "{name}");
            assert_eq!(tool["inputSchema"]["type"], "object", "{name}");
            assert_eq!(tool["inputSchema"]["additionalProperties"], false, "{name}");
            // No tool names a chat or a folder: the session's own are the only ones reached.
            for argument in ["chat", "chat_id", "folder", "cwd", "path", "project", "env"] {
                assert!(
                    tool["inputSchema"]["properties"].get(argument).is_none(),
                    "{name} takes {argument}"
                );
            }
        }
    }

    #[test]
    fn replies_become_mcp_content() {
        let ok = content(&json!({ "text": "Terminal t1 ended with exit code 0.", "error": false }));
        assert_eq!(
            ok["content"][0]["text"],
            "Terminal t1 ended with exit code 0."
        );
        assert_eq!(ok["isError"], false);
        let failed = content(&json!({ "text": "No.", "error": true }));
        assert_eq!(failed["isError"], true);
    }

    #[test]
    fn a_helper_without_its_grant_says_so() {
        let reply = request_to(None, None, "terminal_list", json!({}));
        assert_eq!(reply["error"], true);
        let remote = request_to(
            Some("192.0.2.1:9".into()),
            Some("token".into()),
            "terminal_list",
            json!({}),
        );
        assert_eq!(remote["error"], true);
    }
}
