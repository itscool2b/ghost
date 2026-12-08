import type { AgentBrandId } from "@ghost/ui";
import type { CSSProperties, ReactNode } from "react";
import { Opener } from "../ui";
import { Stat, Tool, TurnAgent } from "./Mock";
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

/** One step of a story's chat, arriving `--i` beats after the card does. */
function Beat({ index, children }: { index: number; children: ReactNode }) {
  return (
    <div className="story-beat" style={{ "--i": index } as CSSProperties}>
      {children}
    </div>
  );
}

function Handed({ agent, name }: { agent: AgentBrandId; name: string }) {
  return (
    <p className="hw-handed">
      <span className="hw-handed-rule" />
      <SpriteMark agent={agent} size={14} />
      Handed to {name}
      <span className="hw-handed-rule" />
    </p>
  );
}

/**
 * Codex writes the plan; the chat is handed to Claude Code, which builds it. Drawn from the app's
 * own handoff (the line between turns, as the live window draws it).
 */
function PlanStory() {
  return (
    <div className="mini story-chat" aria-hidden="true">
      <Beat index={0}>
        <p className="m-user">Plan the sidebar change before anything is built.</p>
      </Beat>
      <Beat index={1}>
        <div className="m-turn">
          <TurnAgent agent="codex" />
          <p className="m-prose">
            Plan ready: split the sidebar into project groups and chat rows, and keep keyboard focus
            on new activity.
          </p>
        </div>
      </Beat>
      <Beat index={2}>
        <Handed agent="claude-code" name="Claude Code" />
      </Beat>
      <Beat index={3}>
        <p className="m-user">Build it.</p>
      </Beat>
      <Beat index={4}>
        <div className="m-turn">
          <TurnAgent agent="claude-code" />
          <Tool icon="edit" verb="Edited" object="src/Sidebar.tsx">
            <Stat add={42} del={17} />
          </Tool>
          <p className="m-prose">Built as planned. Focus stays on the open chat.</p>
        </div>
      </Beat>
    </div>
  );
}

/**
 * Claude Code reaches its usage limit; the app's own card offers another account, and the same
 * conversation goes on there (UsageLimitCard.tsx in the desktop app, its words).
 */
function LimitStory() {
  return (
    <div className="mini story-chat" aria-hidden="true">
      <Beat index={0}>
        <div className="m-turn">
          <TurnAgent agent="claude-code" />
          <Tool icon="edit" verb="Edited" object="src/Sidebar.test.tsx">
            <Stat add={18} />
          </Tool>
        </div>
      </Beat>
      <Beat index={1}>
        <div className="limit">
          <p className="limit-title">Usage limit reached.</p>
          <p className="limit-text">
            Your message waits in the queue. Continue on another account and Claude Code picks up
            the same conversation.
          </p>
          <p className="limit-actions">
            <span className="limit-button is-primary">Continue with Work</span>
            <span className="limit-button">Add account…</span>
          </p>
        </div>
      </Beat>
      <Beat index={3}>
        <div className="m-turn">
          <TurnAgent agent="claude-code" />
          <p className="m-prose">Picked up where the last turn stopped. Both sidebar tests pass.</p>
        </div>
      </Beat>
    </div>
  );
}

const STORIES: readonly {
  id: string;
  marks: readonly AgentBrandId[];
  title: string;
  text: string;
  art: () => ReactNode;
}[] = [
  {
    id: "plan",
    marks: ["codex", "claude-code"],
    title: "Plan with one, build with another.",
    text: "Let one agent write the plan and hand the chat to another to build it. The next one starts with everything the last one did.",
    art: () => <PlanStory />,
  },
  {
    id: "limit",
    marks: ["claude-code"],
    title: "Past a usage limit, keep going.",
    text: "When an account runs out, continue on another and the conversation carries on. Your message waits in the queue until it does.",
    art: () => <LimitStory />,
  },
];

/**
 * The handoff, as two stories: each its agents' marks, a heading and a sentence, beside the chat
 * it describes, drawn in the app's measures. Once scripts are in, the chat plays out step by step
 * as its card arrives (Venice's arrivals); without them, or where motion is not welcome, it is
 * simply there. Decorative: the words beside each say what it shows. Three plain facts follow.
 */
export function Handoff() {
  return (
    <section className="section handoff" id="handoff" aria-labelledby="handoff-title">
      <div className="wrap">
        <Opener />
        <div className="section-head">
          <h2 id="handoff-title" className="title" data-reveal="words">
            <Words text="Switch agents mid-chat." />{" "}
            <span className="tone">
              <Words text="The whole conversation goes along." from={3} />
            </span>
          </h2>
          <p className="lead" data-reveal="soft" style={{ "--delay": "240ms" } as CSSProperties}>
            Start with one agent, finish with another. Ghost keeps one chat across all of them, in
            one window.
          </p>
        </div>
        <div className="stories">
          {STORIES.map((story) => (
            <article
              key={story.id}
              className="story"
              data-reveal="card"
              aria-labelledby={`story-${story.id}`}
            >
              <div className="story-text">
                <p className="story-marks" aria-hidden="true">
                  {story.marks.map((agent) => (
                    <SpriteMark key={agent} agent={agent} size={36} />
                  ))}
                </p>
                <h3 id={`story-${story.id}`}>{story.title}</h3>
                <p>{story.text}</p>
              </div>
              <div className="story-art">{story.art()}</div>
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
