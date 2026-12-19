import type { AgentBrandId } from "@ghost/ui";
import { Disclosure, SectionLink } from "../ui";
import { Shot, ShotDetail } from "./Shot";
import { LimitSketch, PlanSketch } from "./Sketch";
import { AGENT_OPTIONS, AgentGlyph } from "./Sprite";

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
        <Disclosure className="expand" summary="Explore all agents">
          <div id="all-agents" className="roster" role="radiogroup" aria-label="Agents Ghost runs">
            {AGENT_OPTIONS.map((entry, i) => (
              <div key={entry.id} className="candidate" data-stage={entry.id}>
                <label className="choice">
                  <input type="radio" name="agent" value={entry.id} defaultChecked={i === 0} />
                  <span className="die">
                    <AgentGlyph agent={entry.id} />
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
        </Disclosure>
      </div>
    </section>
  );
}
