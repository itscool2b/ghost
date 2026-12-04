//! Extension dialogs are explicit user interactions, never permissions that Full auto can answer.
//! The exceptions are the questions of Ghost's own control extension (`ghost-control.ts`), which
//! carry the session's token in their title: those become Ghost's approval and plan cards.
use super::wire::text;
use ghost_protocol::{UiAnswer, UiPrompt};
use serde_json::{Value, json};

pub fn prompt(frame: &Value) -> Option<UiPrompt> {
    let title = text(frame, "title").unwrap_or("Pi extension");
    let prompt = match text(frame, "method")? {
        "confirm" => Some(UiPrompt::Confirm {
            message: match text(frame, "message") {
                Some(message) => format!("{title}\n\n{message}"),
                None => title.into(),
            },
        }),
        "select" => {
            let options = frame["options"].as_array()?;
            if options.is_empty() || options.len() > 1000 {
                return None;
            }
            let options: Option<Vec<_>> = options
                .iter()
                .map(|v| v.as_str().map(str::to_owned))
                .collect();
            Some(UiPrompt::Select {
                message: title.into(),
                options: options?,
            })
        }
        "input" => Some(UiPrompt::Input {
            message: title.into(),
            placeholder: frame["placeholder"].as_str().map(str::to_owned),
        }),
        // Ghost's answer box is one line with no prefill, so the editor's text is shown with the
        // question and an empty answer keeps it (`response`): nothing the extension wrote is lost.
        "editor" => Some(UiPrompt::Input {
            message: match text(frame, "prefill") {
                Some(prefill) => format!("{title}\n\n{prefill}\n\n{EDITOR_KEEP}"),
                None => title.into(),
            },
            placeholder: None,
        }),
        _ => None,
    }?;
    fits_display(&prompt).then_some(prompt)
}

/// Said under an editor's text: how to keep it.
const EDITOR_KEEP: &str = "Type the new text, or send an empty answer to keep the text above.";

/// The title Ghost's control extension gives a tool-call question, then the session's token.
pub const APPROVAL: &str = "ghost-approval:";
/// The title Ghost's control extension gives a plan review, then the session's token.
pub const PLAN_REVIEW: &str = "ghost-plan:";

/// Which of Ghost's own questions a dialog is: `Some(true)` with this session's token, `Some(false)`
/// with Ghost's title and another token (refused: something else is speaking for Ghost), `None`
/// for any other extension's dialog.
pub fn ghost_title(frame: &Value, prefix: &str, method: &str, token: &str) -> Option<bool> {
    let title = frame["title"].as_str()?.strip_prefix(prefix)?;
    Some(text(frame, "method") == Some(method) && title == token)
}

/// Ghost's approval card for a question from its control extension. `known` says whether a tool
/// block with that id is already in the transcript.
pub fn approval(
    id: &str,
    frame: &Value,
    known: impl Fn(&str) -> bool,
) -> Option<ghost_protocol::PermissionRequest> {
    use ghost_protocol::{PermissionOption, PermissionOptionKind, PermissionRequest, ToolLocation};
    let question: Value = serde_json::from_str(frame["message"].as_str()?).ok()?;
    let tool = text(&question, "toolName").filter(|name| name.chars().count() <= 128)?;
    let input = question.get("input").cloned().unwrap_or(Value::Null);
    let path = text(&input, "path").or_else(|| text(&input, "file_path"));
    // A command of several lines says so: its first line alone could look harmless.
    let command = text(&input, "command").map(|command| {
        let mut lines = command.lines().filter(|line| !line.trim().is_empty());
        let first = crate::acp::options::truncate(lines.next().unwrap_or("").trim(), 120);
        match lines.count() {
            0 => first,
            more => format!(
                "{first} (and {more} more line{})",
                if more == 1 { "" } else { "s" }
            ),
        }
    });
    let title = match (tool, path, command) {
        ("write", Some(path), _) => format!("Write {path}"),
        ("edit", Some(path), _) => format!("Edit {path}"),
        (_, _, Some(command)) if !command.is_empty() => format!("Run {command}"),
        _ => format!("Use {tool}"),
    };
    // The extension cut what it sent: the card says the call holds more than it shows.
    let title = if question["cut"] == true {
        format!("{title} (shortened; the call holds more)")
    } else {
        title
    };
    // A call another tool made (`parentToolCallId`) has an id of Pi's own that no block shows.
    let tool_call_id = text(&question, "toolCallId")
        .filter(|_| question["parentToolCallId"].is_null())
        .map(super::translate::id)
        .filter(|id| known(id));
    Some(PermissionRequest {
        request_id: id.into(),
        tool_call_id,
        title: crate::acp::options::truncate(&title, 200),
        kind: Some(super::translate::tool_kind(tool)),
        raw_input: Some(input.clone()),
        content: vec![],
        locations: path
            .map(|path| {
                vec![ToolLocation {
                    path: path.into(),
                    line: None,
                }]
            })
            .unwrap_or_default(),
        options: vec![
            PermissionOption {
                option_id: "allow".into(),
                kind: PermissionOptionKind::AllowOnce,
                label: "Allow once".into(),
            },
            PermissionOption {
                option_id: "deny".into(),
                kind: PermissionOptionKind::RejectOnce,
                label: "Deny".into(),
            },
        ],
        truncated: None,
    })
}

/// Ghost's plan approval card for the plan Pi submitted in Plan mode.
pub fn plan_review(id: &str, plan: &str) -> ghost_protocol::PermissionRequest {
    use ghost_protocol::{
        PermissionOption, PermissionOptionKind, PermissionRequest, ToolContent, ToolKind,
    };
    PermissionRequest {
        request_id: id.into(),
        tool_call_id: None,
        title: "Carry out this plan?".into(),
        kind: Some(ToolKind::SwitchMode),
        raw_input: Some(json!({ "plan": plan })),
        content: vec![ToolContent::Text {
            text: plan.into(),
            truncated: None,
        }],
        locations: vec![],
        options: vec![
            PermissionOption {
                option_id: "allow".into(),
                kind: PermissionOptionKind::AllowOnce,
                label: "Approve plan".into(),
            },
            PermissionOption {
                option_id: "deny".into(),
                kind: PermissionOptionKind::RejectOnce,
                label: "Keep planning".into(),
            },
        ],
        truncated: None,
    }
}

/// The answer to a tool-call question: only Allow runs the call; anything else blocks it.
pub fn approval_response(frame: &Value, allowed: Option<bool>) -> Value {
    match allowed {
        Some(yes) => json!({"type":"extension_ui_response","id":frame["id"],"confirmed":yes}),
        None => json!({"type":"extension_ui_response","id":frame["id"],"cancelled":true}),
    }
}

/// What the person decided about a plan, as Ghost's control extension reads it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PlanAnswer {
    /// Carry it out: the plan as the person left it.
    Approve(String),
    /// Keep planning with the person's words.
    Revise(String),
    /// Stop and wait for the person.
    Decline,
}

pub fn plan_response(frame: &Value, answer: Option<PlanAnswer>) -> Value {
    let value = match answer {
        Some(PlanAnswer::Approve(plan)) => json!({"decision":"approve","plan":plan}),
        Some(PlanAnswer::Revise(note)) => json!({"decision":"revise","note":note}),
        Some(PlanAnswer::Decline) => json!({"decision":"decline"}),
        None => {
            return json!({"type":"extension_ui_response","id":frame["id"],"cancelled":true});
        }
    };
    json!({"type":"extension_ui_response","id":frame["id"],"value":value.to_string()})
}

/// Status and widget text as one short line: escapes and control characters removed, at most
/// `max` characters.
pub fn status_line(parts: impl Iterator<Item = String>, max: usize) -> Option<String> {
    static ESCAPES: std::sync::LazyLock<Option<regex::Regex>> = std::sync::LazyLock::new(|| {
        regex::Regex::new(r"\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)").ok()
    });
    let escapes = ESCAPES.as_ref()?;
    let line = parts
        .map(|part| {
            escapes
                .replace_all(&part, "")
                .chars()
                .map(|c| if c.is_control() { ' ' } else { c })
                .collect::<String>()
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ")
        })
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" · ");
    if line.is_empty() {
        return None;
    }
    Some(match line.char_indices().nth(max) {
        Some((at, _)) => format!("{}…", &line[..at]),
        None => line,
    })
}

fn fits_display(prompt: &UiPrompt) -> bool {
    // Core caps question messages and labels before display. Never ask for an answer to a
    // shortened dialog; leave room for the request id and event envelope within its 7 KiB cap.
    let message_fits =
        |message: &str| serde_json::to_string(message).is_ok_and(|json| json.len() <= 2048);
    if !serde_json::to_vec(prompt).is_ok_and(|json| json.len() <= 6000) {
        return false;
    }
    match prompt {
        UiPrompt::Confirm { message } => message_fits(message),
        UiPrompt::Select { message, options } => {
            message_fits(message) && options.iter().all(|option| option.chars().count() <= 64)
        }
        UiPrompt::Input {
            message,
            placeholder,
        } => {
            message_fits(message)
                && placeholder
                    .as_ref()
                    .is_none_or(|text| text.chars().count() <= 256)
        }
        _ => false,
    }
}
pub fn response(frame: &Value, answer: Option<UiAnswer>) -> Value {
    let mut response = json!({"type":"extension_ui_response","id":frame["id"],"cancelled":true});
    let field = match (text(frame, "method"), answer) {
        (Some("confirm"), Some(UiAnswer::Confirm { yes })) => Some(("confirmed", json!(yes))),
        (Some("input"), Some(UiAnswer::Input { text })) => Some(("value", json!(text))),
        // An empty answer keeps the text the editor opened with.
        (Some("editor"), Some(UiAnswer::Input { text: answer })) => Some((
            "value",
            json!(if answer.is_empty() {
                frame["prefill"].as_str().unwrap_or_default()
            } else {
                answer.as_str()
            }),
        )),
        (Some("select"), Some(UiAnswer::Select { index })) => frame["options"]
            .get(index as usize)
            .and_then(Value::as_str)
            .map(|s| ("value", json!(s))),
        _ => None,
    };
    if let Some((key, value)) = field {
        if let Some(object) = response.as_object_mut() {
            object.remove("cancelled");
        }
        response[key] = value;
    }
    response
}
pub fn blocking(method: &str) -> bool {
    matches!(method, "select" | "confirm" | "input" | "editor")
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn selection_returns_the_original_value_and_bad_answers_cancel() {
        let frame = json!({"type":"extension_ui_request","id":"q1","method":"select","title":"Choose","options":["A","B"]});
        assert_eq!(
            response(&frame, Some(UiAnswer::Select { index: 1 }))["value"],
            "B"
        );
        assert_eq!(
            response(&frame, Some(UiAnswer::Select { index: 10 }))["cancelled"],
            true
        );
        assert_eq!(
            response(&frame, Some(UiAnswer::Confirm { yes: true }))["cancelled"],
            true
        );
        // An editor is a question with its text shown; an empty answer keeps that text.
        let editor = json!({"id":"e","method":"editor","title":"Edit","prefill":"important"});
        assert!(
            matches!(prompt(&editor), Some(UiPrompt::Input { message, .. }) if message.contains("important"))
        );
        assert_eq!(
            response(
                &editor,
                Some(UiAnswer::Input {
                    text: String::new()
                })
            )["value"],
            "important"
        );
        assert_eq!(
            response(
                &editor,
                Some(UiAnswer::Input {
                    text: "changed".into()
                })
            )["value"],
            "changed"
        );
        assert_eq!(response(&editor, None)["cancelled"], true);
    }

    #[test]
    fn only_this_sessions_token_makes_a_dialog_ghosts_own() {
        let frame = json!({"method":"confirm","title":"ghost-approval:tok"});
        assert_eq!(ghost_title(&frame, APPROVAL, "confirm", "tok"), Some(true));
        assert_eq!(
            ghost_title(&frame, APPROVAL, "confirm", "other"),
            Some(false)
        );
        // Ghost's title on the wrong kind of dialog is refused too.
        assert_eq!(ghost_title(&frame, APPROVAL, "editor", "tok"), Some(false));
        assert_eq!(
            ghost_title(
                &json!({"method":"confirm","title":"Allow?"}),
                APPROVAL,
                "confirm",
                "tok"
            ),
            None
        );
    }

    #[test]
    fn an_approval_names_the_call_and_answers_only_allow_with_yes() {
        let frame = json!({"id":"q","method":"confirm","title":"ghost-approval:tok",
            "message":"{\"toolCallId\":\"call_1\",\"parentToolCallId\":null,\"toolName\":\"bash\",\"input\":{\"command\":\"rm -rf build\\necho done\"},\"plan\":false}"});
        let card = approval("q", &frame, |id| id == "call_1").unwrap();
        assert_eq!(card.title, "Run rm -rf build (and 1 more line)");
        assert_eq!(card.kind, Some(ghost_protocol::ToolKind::Execute));
        assert_eq!(card.tool_call_id.as_deref(), Some("call_1"));
        assert_eq!(
            card.options[0].kind,
            ghost_protocol::PermissionOptionKind::AllowOnce
        );
        // A block Ghost never showed is not named.
        assert!(
            approval("q", &frame, |_| false)
                .unwrap()
                .tool_call_id
                .is_none()
        );
        let write = json!({"id":"w","method":"confirm","title":"ghost-approval:tok",
            "message":"{\"toolCallId\":\"c/1\",\"parentToolCallId\":\"c\",\"toolName\":\"write\",\"input\":{\"path\":\"a.txt\",\"content\":\"x\"}}"});
        let card = approval("w", &write, |_| true).unwrap();
        assert_eq!(card.title, "Write a.txt");
        // What the extension cut is said on the card.
        let cut = json!({"id":"c","method":"confirm","title":"ghost-approval:tok",
            "message":"{\"toolCallId\":\"c\",\"toolName\":\"write\",\"input\":{\"path\":\"a.txt\",\"content\":\"x [cut]\"},\"cut\":true}"});
        assert_eq!(
            approval("c", &cut, |_| true).unwrap().title,
            "Write a.txt (shortened; the call holds more)"
        );
        assert_eq!(card.kind, Some(ghost_protocol::ToolKind::Edit));
        assert!(
            card.tool_call_id.is_none(),
            "a nested call has no block of its own"
        );
        assert_eq!(card.locations[0].path, "a.txt");
        assert!(approval("x", &json!({"message":"not json"}), |_| true).is_none());
        assert_eq!(approval_response(&frame, Some(true))["confirmed"], true);
        assert_eq!(approval_response(&frame, Some(false))["confirmed"], false);
        assert_eq!(approval_response(&frame, None)["cancelled"], true);
    }

    #[test]
    fn a_plan_review_is_a_plan_approval_and_its_answers_are_what_the_extension_reads() {
        let card = plan_review("p", "1. Build\n2. Test");
        assert_eq!(card.kind, Some(ghost_protocol::ToolKind::SwitchMode));
        assert_eq!(
            card.raw_input.as_ref().unwrap()["plan"],
            "1. Build\n2. Test"
        );
        let frame = json!({"id":"p","method":"editor"});
        let read = |answer| {
            let response = plan_response(&frame, answer);
            serde_json::from_str::<Value>(response["value"].as_str().unwrap()).unwrap()
        };
        assert_eq!(
            read(Some(PlanAnswer::Approve("edited".into()))),
            json!({"decision":"approve","plan":"edited"})
        );
        assert_eq!(
            read(Some(PlanAnswer::Revise("add tests".into()))),
            json!({"decision":"revise","note":"add tests"})
        );
        assert_eq!(
            read(Some(PlanAnswer::Decline)),
            json!({"decision":"decline"})
        );
        assert_eq!(plan_response(&frame, None)["cancelled"], true);
    }

    #[test]
    fn status_lines_are_one_plain_bounded_line() {
        let line = status_line(
            [
                "\x1b[33mplan\x1b[0m".to_owned(),
                "  ".into(),
                "step\n2 of 3".into(),
            ]
            .into_iter(),
            100,
        );
        assert_eq!(line.as_deref(), Some("plan · step 2 of 3"));
        assert_eq!(
            status_line(std::iter::once("界".repeat(10)), 4).as_deref(),
            Some("界界界界…")
        );
        assert!(status_line(std::iter::empty(), 10).is_none());
    }

    #[test]
    fn dialogs_that_core_would_truncate_are_rejected_before_display() {
        for frame in [
            json!({"method":"confirm","title":"Approve","message":"x".repeat(2048)}),
            json!({"method":"confirm","title":"\\\"".repeat(600)}),
            json!({"method":"select","title":"Choose","options":["x".repeat(65)]}),
            json!({"method":"input","title":"Name","placeholder":"x".repeat(257)}),
            json!({"method":"select","title":"Choose","options":vec!["x".repeat(64); 100]}),
        ] {
            assert!(prompt(&frame).is_none(), "oversized dialog was accepted");
        }
    }

    #[test]
    fn display_limits_preserve_unicode_labels_and_native_answers() {
        let label = "界".repeat(64);
        let frame = json!({"method":"select","title":"Choose","options":[label]});
        let Some(UiPrompt::Select { options, .. }) = prompt(&frame) else {
            panic!("a complete 64-character label fits");
        };
        assert_eq!(options, vec![label.clone()]);
        assert_eq!(
            response(&frame, Some(UiAnswer::Select { index: 0 }))["value"],
            label
        );
        assert!(
            prompt(&json!({"method":"input","title":"Name","placeholder":"界".repeat(256)}))
                .is_some()
        );
    }
}
