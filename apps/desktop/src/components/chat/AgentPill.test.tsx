import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AgentEntry } from "../../bindings";
import { AgentPill, agentPillState } from "./AgentPill";

const entry = (id: string, name: string, availability: AgentEntry["availability"]): AgentEntry => ({
  id,
  name,
  description: "",
  availability,
  launch: id,
  needs_download: false,
  last_verified: "2026-12-01",
});
const claude = entry("claude", "Claude Code", { state: "ready", version: "2.1.310", path: "x" });
const codex = entry("codex", "Codex", { state: "ready", version: "0.170.0", path: "y" });
const missing = entry("claude", "Claude Code", { state: "missing", reason: "Not found." });

describe("the agent pill", () => {
  it("reads missing and broken from detection, signed out from the session, else ready", () => {
    expect(agentPillState(claude, false)).toBe("ready");
    expect(agentPillState(claude, true)).toBe("signin");
    expect(agentPillState(missing, true)).toBe("missing");
    expect(agentPillState(entry("x", "X", { state: "broken", reason: "r" }), false)).toBe("broken");
    // An agent the list does not have yet is never shown as broken on a guess.
    expect(agentPillState(null, false)).toBe("ready");
  });

  it("names the agent and its state, with a dot only when it cannot answer", () => {
    const pill = (agent: AgentEntry, signedOut: boolean) =>
      renderToStaticMarkup(
        <AgentPill
          agentId={agent.id}
          agentName={agent.name}
          agent={agent}
          agents={[claude, codex]}
          signedOut={signedOut}
          onChoose={() => {}}
        />,
      );
    const ready = pill(claude, false);
    expect(ready).toContain('data-testid="agent-pill-words">, ready. Agent</span>');
    expect(ready).toContain('data-tour="chat-agent"');
    expect(ready).not.toContain("chat-agent-dot");
    // The menu lists the agents to switch to, the chat's own pressed.
    expect(ready).toMatch(/data-picker-value="claude"[^>]*data-agent-key="c"/);
    expect(ready).toMatch(/aria-pressed="false"[^>]*data-picker-value="codex"/);
    const signin = pill(claude, true);
    expect(signin).toContain('data-testid="agent-pill-words">, needs sign-in. Agent</span>');
    expect(signin).toContain('class="chat-agent-dot" data-state="signin"');
    const gone = pill(missing, false);
    expect(gone).toContain('data-testid="agent-pill-words">, not installed. Agent</span>');
    expect(gone).toContain("Claude Code is not installed on this computer.");
  });
});
