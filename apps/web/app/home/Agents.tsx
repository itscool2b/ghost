import { AGENT_BRANDS, type AgentBrandId } from "@ghost/ui";
import { Feed } from "./Paper";
import { LimitSketch, PlanSketch } from "./Sketch";
import { AGENTS, SpriteMark } from "./Sprite";
import { Words } from "./Words";

/** Illustrative prompts, separate from the photograph and authored in the visitor's voice. */
const prompts: Record<AgentBrandId, string> = {
  codex: "Check the pacing change for edge cases before we ship.",
  "claude-code": "Check what a late frame does.",
  pi: "Measure it on the slow machine profile.",
  antigravity: "Show the frame budget in the debug overlay.",
  cursor: "Tidy the pacing module before review.",
  grok: "Look for anything else that blocks a frame.",
  opencode: "Fix those two awaits.",
  "oh-my-pi": "Write the changelog entry.",
  hermes: "Open a pull request with all of it.",
  generic: "Log each frame that runs late.",
};
const ENTRIES = [...AGENTS, "generic" as const].map((id) => ({
  id,
  label: id === "generic" ? "Any agent that speaks ACP" : AGENT_BRANDS[id].name,
}));

/** The agent's mark, or a plus for any agent that speaks ACP. */
function Mark({ agent }: { agent: AgentBrandId }) {
  if (agent !== "generic") return <SpriteMark agent={agent} size={36} />;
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
    <section className="section agents" id="agents" aria-labelledby="agents-title">
      <div className="wrap">
        <div className="section-head">
          <h2 id="agents-title" className="title" data-reveal="words">
            <Words text="Change the agent." />{" "}
            <span className="title-line">
              <Words text="Keep the chat." from={3} />
            </span>
          </h2>
          <p className="lead">
            Choose who takes the next turn. Each agent uses its own harness and your account. The
            messages, commands and edits go with you.
          </p>
        </div>
        <div className="roster" role="radiogroup" aria-label="Agents Ghost runs" data-scroll="">
          <Feed />
          {ENTRIES.map((entry, i) => (
            <div key={entry.id} className="candidate" data-stage={entry.id}>
              <label className="choice">
                <input
                  type="radio"
                  name="agent"
                  value={entry.id}
                  onChange={(event) =>
                    event.currentTarget
                      .closest<HTMLElement>(".roster")
                      ?.style.setProperty("--choice", String(i))
                  }
                  defaultChecked={i === 0}
                />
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
        <div className="transfer" id="handoff">
          <article data-reveal="soft">
            <PlanSketch />
            <div>
              <h3>Plan with Codex. Build with Claude.</h3>
              <p>Review the handoff before you send it. It stays attached to your message.</p>
            </div>
          </article>
          <article data-reveal="soft">
            <LimitSketch />
            <div>
              <h3>Reached a usage limit?</h3>
              <p>Switch accounts and let Claude Code pick up where it stopped.</p>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
