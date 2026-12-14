import { AGENT_BRANDS, type AgentBrandId } from "@ghost/ui";
import { TURNS, type Turn } from "./HeroWindow";
import { Actions, Composer, Fold, Header, SendDisc, Stat, Tool, TurnAgent } from "./Mock";
import { LimitSketch, PlanSketch } from "./Sketch";
import { AGENTS, SpriteMark } from "./Sprite";
import { Words } from "./Words";

/** What any other agent does in its turn: an agent with no designed brand. */
const ANY_TURN: Turn = {
  agent: "generic",
  prompt: "Log each frame that runs late.",
  thought: "1.4 s",
  tool: { icon: "edit", verb: "Edited", object: "src/pacing.ts", add: 9, del: 1 },
  reply: "Each late frame now logs how late it ran and what held it up.",
  time: "19 s",
};

interface Entry {
  readonly id: AgentBrandId;
  /** The agent's name in the selector. */
  readonly label: string;
  /** What the chat calls it. */
  readonly name: string;
  readonly turn: Turn;
}

/** The nine agents in brand order, each with its own turn from the opening's session, then any. */
const ENTRIES: readonly Entry[] = [
  ...AGENTS.map((id) => {
    const name = AGENT_BRANDS[id].name;
    return { id, label: name, name, turn: TURNS.find((each) => each.agent === id) ?? ANY_TURN };
  }),
  { id: "generic", label: "Any agent that speaks ACP", name: "Your agent", turn: ANY_TURN },
];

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

function Pane({ entry }: { entry: Entry }) {
  const { id, name, turn } = entry;
  const branded = id !== "generic";
  return (
    <div className="hw sw" aria-hidden="true">
      <div className="hw-main">
        <Header title="Ship the frame pacing fix" project="Ghost" />
        <div className="sw-transcript">
          <span className="from-agent">Handed to {name}</span>
          <p className="m-user">{turn.prompt}</p>
          <div className="m-turn">
            <TurnAgent agent={id} name={branded ? undefined : name} />
            <Fold>Thought for {turn.thought}</Fold>
            <Tool icon={turn.tool.icon} verb={turn.tool.verb} object={turn.tool.object}>
              {turn.tool.result ? (
                <span className="m-result">{turn.tool.result}</span>
              ) : (
                <Stat add={turn.tool.add} del={turn.tool.del} />
              )}
            </Tool>
            <p className="m-prose">{turn.reply}</p>
            <Actions time={turn.time} />
          </div>
        </div>
        <div className="sw-next">
          <Composer
            agent={id}
            name={branded ? undefined : name}
            placeholder={`Message ${branded ? name : name.toLowerCase()}`}
            send={<SendDisc />}
          />
        </div>
      </div>
    </div>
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
                <Pane entry={entry} />
                <p className="turn-summary">
                  {entry.name} · {entry.turn.reply}
                </p>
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
