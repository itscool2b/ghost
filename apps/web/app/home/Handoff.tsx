import { AGENT_BRANDS, type AgentBrandId } from "@ghost/ui";
import type { CSSProperties, ReactNode } from "react";
import { Icon, Stat, Tool } from "./Mock";
import { LimitSketch, PlanSketch } from "./Sketch";
import { SpriteMark } from "./Sprite";
import { Words } from "./Words";

const POINTS: readonly { title: string; text: string }[] = [
  {
    title: "At any turn",
    text: "Pick another agent in the message box. Your next message hands the chat to it.",
  },
  {
    title: "Nothing to explain again",
    text: "The next agent gets your messages, the other agents' answers, the commands they ran and the files they changed.",
  },
  {
    title: "Nothing hidden",
    text: "You can read the handoff before it goes, and it stays on the message that carried it.",
  },
];

/**
 * One step of the conversation on the thread. `holder` is the agent the chat is with at that step:
 * the thread's line takes its colour (base.css, [data-stage]). The step's mark sits on the line:
 * the agent's own for its turns, a ring for yours and for a pause.
 */
function Beat({
  holder,
  mark,
  children,
}: {
  holder: AgentBrandId;
  mark?: AgentBrandId;
  children: ReactNode;
}) {
  return (
    <li className="beat" data-stage={holder} data-reveal="soft">
      <span className="beat-node" aria-hidden="true">
        {mark ? <SpriteMark agent={mark} size={22} /> : <i className="beat-ring" />}
      </span>
      <div className="beat-body">{children}</div>
    </li>
  );
}

/** An agent's turn: its name, then what it did and said. */
function Turn({ agent, children }: { agent: AgentBrandId; children: ReactNode }) {
  return (
    <div className="m-turn">
      <p className="m-turn-agent">{AGENT_BRANDS[agent].name}</p>
      {children}
    </div>
  );
}

/** Where the chat changed hands, as the app marks it between turns. */
function Handed({ to }: { to: AgentBrandId }) {
  return (
    <p className="hw-handed">
      <span className="hw-handed-rule" />
      Handed to {AGENT_BRANDS[to].name}
      <span className="hw-handed-rule" />
    </p>
  );
}

/**
 * Codex writes the plan, the chat is handed to Claude Code, and Claude Code builds it; then Claude
 * Code reaches its usage limit, the app's own card offers another account in one click
 * (UsageLimitCard.tsx in the desktop app, its words), Ghost sends the short carry-on, which the chat
 * folds to one quiet line, and the same conversation goes on there.
 */
const PARTS: readonly {
  id: string;
  title: string;
  text: string;
  /** The same thing in a few lines drawn by hand, under the words. */
  sketch: ReactNode;
  beats: ReactNode;
}[] = [
  {
    id: "plan",
    sketch: <PlanSketch />,
    title: "Plan with one, build with another.",
    text: "Let one agent write the plan and hand the chat to another to build it. The next one starts with everything the last one did.",
    beats: (
      <>
        <Beat holder="codex">
          <p className="m-user">Plan the sidebar change before anything is built.</p>
        </Beat>
        <Beat holder="codex" mark="codex">
          <Turn agent="codex">
            <p className="m-prose">
              Plan ready: split the sidebar into project groups and chat rows, and keep keyboard
              focus on new activity.
            </p>
          </Turn>
        </Beat>
        <Beat holder="claude-code" mark="claude-code">
          <Handed to="claude-code" />
        </Beat>
        <Beat holder="claude-code">
          <p className="m-user">Build it.</p>
        </Beat>
        <Beat holder="claude-code" mark="claude-code">
          <Turn agent="claude-code">
            <Tool icon="edit" verb="Edited" object="src/Sidebar.tsx">
              <Stat add={42} del={17} />
            </Tool>
            <p className="m-prose">Built as planned. Focus stays on the open chat.</p>
          </Turn>
        </Beat>
      </>
    ),
  },
  {
    id: "limit",
    sketch: <LimitSketch />,
    title: "Past a usage limit, keep going.",
    text: "When an account runs out, one click moves the chat to another and Claude Code picks up where it stopped. Nothing to type again.",
    beats: (
      <>
        <Beat holder="claude-code" mark="claude-code">
          <Turn agent="claude-code">
            <Tool icon="edit" verb="Edited" object="src/Sidebar.test.tsx">
              <Stat add={18} />
            </Tool>
          </Turn>
        </Beat>
        <Beat holder="claude-code">
          <div className="limit">
            <p className="limit-title">{"You've hit your 5-hour limit · resets 5:30pm"}</p>
            <p className="limit-text">
              Continue on another account and Claude Code picks up where it stopped.
            </p>
            <p className="limit-actions">
              <span className="limit-button is-primary">Continue on Work</span>
              <span className="limit-button">Continue with Codex</span>
              <span className="limit-button is-quiet">Add account…</span>
            </p>
          </div>
        </Beat>
        <Beat holder="claude-code">
          <p className="m-sent">
            Carry on after the usage limit
            <Icon name="chevron" size={12} />
          </p>
        </Beat>
        <Beat holder="claude-code" mark="claude-code">
          <Turn agent="claude-code">
            <p className="m-prose">
              Picked up where the last turn stopped. Both sidebar tests pass.
            </p>
          </Turn>
        </Beat>
      </>
    ),
  },
];

/**
 * The handoff as one conversation, read down a thread: each step on a line that takes the colour
 * of the agent the chat is with, the agent's mark where it speaks. Each part of it is the app's
 * chat, a piece of the window standing on the page. Beside each part, what it shows, in the serif,
 * and under the words the same thing drawn by hand (Sketch.tsx), staying in view while its part
 * scrolls by. The steps arrive as
 * they come into view (Venice's arrivals) and the line draws down to each; without scripts, or
 * where motion is not welcome, the whole thread is simply there. The chat is drawn in the app's
 * measures and hidden from assistive technology: the words beside it say what it shows. Three
 * plain facts follow.
 */
export function Handoff() {
  return (
    <section className="section handoff" id="handoff" aria-labelledby="handoff-title">
      <div className="wrap">
        <div className="section-head">
          <h2 id="handoff-title" className="title" data-reveal="words">
            <Words text="Switch agents mid-chat." />{" "}
            <span className="title-line">
              <Words text="The whole conversation goes along." from={3} />
            </span>
          </h2>
          <p className="lead" data-reveal="soft" style={{ "--delay": "240ms" } as CSSProperties}>
            Start with one agent, finish with another. Ghost keeps one chat across all of them, in
            one window.
          </p>
        </div>
        <div className="thread">
          {PARTS.map((part) => (
            <article key={part.id} className="thread-part" aria-labelledby={`thread-${part.id}`}>
              <div className="thread-note" data-reveal="soft">
                <h3 id={`thread-${part.id}`} className="serif">
                  {part.title}
                </h3>
                <p>{part.text}</p>
                {part.sketch}
              </div>
              <div className="thread-stage" data-reveal="card">
                <ol className="beats mini" aria-hidden="true">
                  {part.beats}
                </ol>
              </div>
            </article>
          ))}
        </div>
        <ul className="points">
          {POINTS.map((point, index) => (
            <li
              key={point.title}
              data-reveal="soft"
              style={{ "--delay": `${index * 90}ms` } as CSSProperties}
            >
              <h3>{point.title}</h3>
              <p>{point.text}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
