public import GhostWire

// A prompt Ghost itself sent to a chat (`projectEvent.ts`): a Software Factory event (the task that
// starts a coordinator, a worker's assignment, a worker's report, a routine) or the continuation
// after a usage limit. `EVENT_PREFIX` in `crates/ghost-core/src/session/coordinator.rs` begins each
// event:
//
//     [auracode project event] <title>\n
//     \n
//     <what the agent was sent>
//
// The person did not type it, so the chat shows it as one quiet line that opens what was sent.

public struct ProjectEvent: Sendable, Hashable, Codable {
    /// What happened, in a few words: "Worker report", "Routine: Watch pull requests".
    public var title: String
    /// Everything the agent was sent after the title.
    public var body: String

    public init(title: String, body: String) {
        self.title = title
        self.body = body
    }
}

private let eventPrefix = "[auracode project event] ".units
private let newline = "\n".units

/// The event a sent message is, or nil for a message the person wrote.
public func projectEvent(_ sent: String) -> ProjectEvent? {
    let units = sent.units
    guard JS.startsWith(units, eventPrefix) else { return nil }
    let rest = JS.slice(units, eventPrefix.count)
    let end = JS.indexOf(rest, newline)
    let title = JS.trim(end < 0 ? rest : JS.slice(rest, 0, end))
    guard !title.isEmpty else { return nil }
    guard end >= 0 else { return ProjectEvent(title: String(units: title), body: "") }
    // The blank lines after the title go; the body is the rest as sent.
    var body = JS.slice(rest, end + 1)
    while body.first == newline[0] { body.removeFirst() }
    return ProjectEvent(title: String(units: title), body: String(units: body))
}

/// How a sent prompt reads in a chat.
public enum SentPrompt: Sendable, Hashable {
    case event(ProjectEvent)
    case continuation
    case person
}

/// What a sent prompt is. Its origin decides when its turn named one (from December 2026): only
/// what Ghost sent folds, so a message the person typed with the marker stays theirs. Without one
/// (an older turn, a message typed while a turn ran) the marker decides, as it always did.
public func sentPrompt(_ text: String, origin: PromptOrigin?) -> SentPrompt {
    if origin == .continuation { return .continuation }
    if origin == .person { return .person }
    if let event = projectEvent(text) { return .event(event) }
    // Ghost's own without the marker: still not the person's words.
    if origin == .project { return .event(ProjectEvent(title: "Software Factory", body: text)) }
    return .person
}

/// The words a queued prompt is listed by when Ghost queued it (a Software Factory event, the
/// continuation after a usage limit), or nil for the person's own, listed by what they wrote.
public func queuedWords(_ preview: String, origin: PromptOrigin?) -> String? {
    if origin == .continuation { return "Carry on after the usage limit" }
    guard origin == .project else { return nil }
    guard let event = projectEvent(preview) else { return "Software Factory" }
    return "Software Factory: \(event.title)"
}
