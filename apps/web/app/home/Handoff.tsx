import { useRef } from "react";
import { HeroWindow, useHandoffLoop } from "./HeroWindow";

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
 * The handoff, shown live: the heading at left with its line at right, then the app drawn in HTML
 * (HeroWindow.tsx) replaying one session handed from agent to agent: a message typed, the agent
 * thinking, a tool, the reply, and the next message handed on. It runs while it is on screen, the
 * tab is visible and motion is welcome; otherwise it is the printed frame. Decorative: the words
 * around it say what it shows. Three plain facts stand under it.
 */
export function Handoff() {
  const frame = useRef<HTMLDivElement>(null);
  const state = useHandoffLoop(frame);
  return (
    <section className="section handoff" id="handoff" aria-labelledby="handoff-title" data-zone="">
      <div className="wrap split-head">
        <h2 id="handoff-title" className="title">
          Switch agents mid-chat. <span className="tone">The whole conversation goes along.</span>
        </h2>
        <p className="lead">
          Start with one agent, finish with another. Ghost keeps one chat across all of them, in one
          window.
        </p>
      </div>
      <div className="wrap">
        <div className="handoff-window" ref={frame} aria-hidden="true">
          <HeroWindow state={state} />
        </div>
        <ul className="points">
          {POINTS.map((point) => (
            <li key={point.title}>
              <h3>{point.title}</h3>
              <p>{point.text}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
