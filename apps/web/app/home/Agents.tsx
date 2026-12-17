import { AGENT_BRANDS, type AgentBrandId } from "@ghost/ui";
import { DisclosureSummary, SectionLink } from "../ui";
import { Shot, ShotDetail } from "./Shot";
import { LimitSketch, PlanSketch } from "./Sketch";
import { AGENTS, SpriteMark } from "./Sprite";

/** Illustrative prompts, separate from the photograph and authored in the visitor's voice. */
const prompts: Record<AgentBrandId, string> = {
  codex: "Check the layout, then run the tests.",
  "claude-code": "Keep the active chat in view.",
  pi: "Try the sidebar on a smaller screen.",
  antigravity: "Show me where new messages land.",
  cursor: "Keep the keyboard focus on this chat.",
  grok: "Check how long project names wrap.",
  opencode: "Make the headings easier to scan.",
  "oh-my-pi": "Review the changes to the sidebar.",
  hermes: "Open a pull request with the fix.",
  generic: "Test the project list with the keyboard.",
};
const ENTRIES = [...AGENTS, "generic" as const].map((id) => ({
  id,
  label: id === "generic" ? "Any agent that speaks ACP" : AGENT_BRANDS[id].name,
}));

/** The agent's mark, or a plus for any agent that speaks ACP. */
function Mark({ agent }: { agent: AgentBrandId }) {
  if (agent !== "generic") return <SpriteMark agent={agent} size={28} />;
  return (
    <span aria-hidden="true">
      <svg width="24" height="24" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
        <path d="M6 1.5v9M1.5 6h9" fill="none" stroke="currentColor" strokeWidth="1.4" />
      </svg>
    </span>
  );
}

/** Radios work before hydration and keep the selection stable while the visitor reads. */
export function Agents() {
  return (
    <section className="story agents" id="agents" aria-labelledby="agents-title">
      <div className="wrap">
        <h2 id="agents-title" className="title">
          Switch agents without starting over.
        </h2>
        <div className="story-grid">
          <div className="handoff-window story-media" id="handoff">
            <Shot
              name="handoff"
              detail="handoff-detail"
              alt="Switch a Ghost chat from Claude Code to Codex. Preview the handoff or undo it before sending."
              eager
            />
            <ShotDetail name="picker" />
          </div>
          <div className="story-copy">
            <p>
              <strong>Choose who takes the next turn.</strong> Your messages, commands and edits go
              with you.
            </p>
            <ul>
              <li>
                <SectionLink href="#switching">Chat handoff</SectionLink>
              </li>
              <li>
                <SectionLink href="#memory">Shared project memory</SectionLink>
              </li>
              <li>
                <SectionLink href="#switching">Account switching</SectionLink>
              </li>
              <li>
                <SectionLink href="#all-agents">Agent Client Protocol</SectionLink>
              </li>
            </ul>
          </div>
        </div>
        <details className="expand">
          <DisclosureSummary>Explore all agents</DisclosureSummary>
          <div id="all-agents" className="roster" role="radiogroup" aria-label="Agents Ghost runs">
            {ENTRIES.map((entry, i) => (
              <div key={entry.id} className="candidate" data-stage={entry.id}>
                <label className="choice">
                  <input type="radio" name="agent" value={entry.id} defaultChecked={i === 0} />
                  <span className="die">
                    <Mark agent={entry.id} />
                  </span>
                  <span>{entry.label}</span>
                  <svg
                    className="stroke"
                    viewBox="0 0 180 11"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    <path d="M3 8Q74 0 177 5 M152 7Q82 5 48 9" pathLength={1} />
                  </svg>
                </label>
                <div className="sample">
                  <blockquote>
                    <p>“{prompts[entry.id]}”</p>
                    <footer className="turn-summary">
                      Your next message to {entry.id === "generic" ? "your agent" : entry.label}
                    </footer>
                  </blockquote>
                </div>
              </div>
            ))}
          </div>
          <div className="transfer" id="switching">
            <article>
              <PlanSketch />
              <div>
                <h3>Plan with Codex. Build with Claude.</h3>
                <p>Preview the handoff before it goes with your next message.</p>
              </div>
            </article>
            <article>
              <LimitSketch />
              <div>
                <h3>Reached a usage limit?</h3>
                <p>Switch accounts and pick up where Claude Code stopped.</p>
              </div>
            </article>
          </div>
        </details>
      </div>
    </section>
  );
}
