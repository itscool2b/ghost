// The project memory Ghost attaches to a message as reference context (`memoryContext.ts`).
//
// `visible_context` in `crates/ghost-core/src/chatstore/memory.rs` appends it after everything the
// person sent, on the first message of a session and after the memory changes:
//
//     \n\nProject memory (Aura reference context, revision <id>)\n
//     [Last edited by an agent in <place>, not by the user. …\n]
//     Use this as project background. …\n
//     \n
//     <Markdown>\n
//
// The saved message is that whole text, so the chat reads it back apart: the person's words stay
// the message, and the memory folds behind "Project memory".

public struct MemoryContext: Sendable, Hashable, Codable {
    /// The revision that was attached, or `empty` when the project had none.
    public var revision: String
    /// "Last edited by an agent in …." when an agent, not the person, wrote this revision.
    public var editedBy: String?
    /// The memory as the agent received it.
    public var markdown: String
}

public struct SentText: Sendable, Hashable, Codable {
    /// What the person sent, without the memory attached after it.
    public var text: String
    public var memory: MemoryContext?
}

private let mark = "\n\nProject memory (Aura reference context, revision ".units
/// The least of a cut heading that is still taken for one: up to "Project memory (Aura".
private let headingStart = JS.indexOf(mark, " reference".units)
private let guidance = "Use this as project background.".units
private let edited = "Last edited by an agent in ".units
private let editedEnd = ", not by the user.".units

/// Splits a sent message into the person's words and the memory attached after them. Only a block
/// with Ghost's exact header counts, so a message that merely mentions project memory stays whole.
public func splitMemoryContext(_ whole: String) -> SentText {
    let units = whole.units
    let (text, memory) = splitMemoryContext(units: units)
    // The person's own text exactly as sent when nothing came off it.
    return SentText(text: memory == nil && text.count == units.count ? whole : String(units: text), memory: memory)
}

func splitMemoryContext(units whole: Units) -> (Units, MemoryContext?) {
    let sent = withoutEnvNote(units: whole)
    var at = JS.indexOf(sent, mark)
    while at >= 0 {
        if let memory = parse(JS.slice(sent, at + mark.count)) {
            return (JS.slice(sent, 0, at), memory)
        }
        at = JS.indexOf(sent, mark, from: at + 1)
    }
    return (sent, nil)
}

/// The note on the project's variables Ghost adds last, after any memory (`env_block` in
/// `crates/ghost-core/src/chatstore/memory.rs`): their names, for the agent. The chat shows the
/// person's words without it.
private let envMark = "\n\nProject environment (Ghost reference context)\n".units
private let envNote = "This project's environment variables ".units

func withoutEnvNote(units sent: Units) -> Units {
    let at = JS.lastIndexOf(sent, envMark)
    if at < 0 || !JS.matches(sent, envNote, at: at + envMark.count) { return sent }
    return JS.slice(sent, 0, at)
}

/// A prompt as a handoff quotes it, without the memory Ghost had attached after it. A handoff cuts
/// each prompt to a budget, so the block may stop anywhere: its heading, at the place Ghost puts
/// it, is enough here. Reading a handoff is the only use; a message is split with
/// `splitMemoryContext`, which wants the whole block.
func withoutMemory(units whole: Units) -> Units {
    let prompt = withoutEnvNote(units: whole)
    let (text, memory) = splitMemoryContext(units: prompt)
    if memory != nil { return text }
    let at = JS.lastIndexOf(prompt, mark)
    if at < 0 {
        // Cut inside the heading itself: enough of it to be no one's own words.
        var length = mark.count - 1
        while length >= headingStart {
            if JS.endsWith(prompt, JS.slice(mark, 0, length)) { return JS.slice(prompt, 0, -length) }
            length -= 1
        }
        return prompt
    }
    let rest = JS.slice(prompt, at + mark.count)
    // "<revision>)" and then Ghost's own lines, or the cut end of them.
    let close = JS.indexOf(rest, ")\n".units)
    // Cut inside the revision, or right after it: one word, perhaps with its bracket.
    if close < 0 {
        let word = JS.endsWith(rest, [0x29]) ? JS.slice(rest, 0, -1) : rest
        return JS.hasSpace(word) ? prompt : JS.slice(prompt, 0, at)
    }
    let revision = JS.slice(rest, 0, close)
    if revision.isEmpty || JS.hasSpace(revision) { return prompt }
    let first = JS.split(JS.slice(rest, close + 2), [0x0A])[0]
    // The line after the heading is one of Ghost's two, whole or cut.
    func begins(_ line: Units) -> Bool { JS.startsWith(line, first) || JS.startsWith(first, line) }
    return begins(edited) || begins(guidance) ? JS.slice(prompt, 0, at) : prompt
}

private func parse(_ block: Units) -> MemoryContext? {
    let close = JS.indexOf(block, ")\n".units)
    if close <= 0 { return nil }
    let revision = JS.slice(block, 0, close)
    if JS.hasSpace(revision) { return nil }
    let rest = JS.slice(block, close + 2)
    let end = JS.indexOf(rest, "\n\n".units)
    if end < 0 { return nil }
    var header = JS.split(JS.slice(rest, 0, end), [0x0A])
    let last = header.removeLast()
    guard JS.startsWith(last, guidance), header.count <= 1 else { return nil }
    let editedLine = header.first
    if let editedLine, !JS.startsWith(editedLine, edited) { return nil }
    // Only its start names who edited it; the rest tells the agent how to weigh it.
    let named = editedLine.map { JS.lastIndexOf($0, editedEnd) } ?? -1
    let body = JS.slice(rest, end + 2)
    var editedBy: String?
    if let editedLine {
        editedBy = named < 0 ? String(units: editedLine) : String(units: JS.slice(editedLine, 0, named)) + "."
    }
    return MemoryContext(
        revision: String(units: revision),
        editedBy: editedBy,
        markdown: String(units: JS.endsWith(body, [0x0A]) ? JS.slice(body, 0, -1) : body))
}
