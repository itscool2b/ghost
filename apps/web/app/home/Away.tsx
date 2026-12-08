import { AGENT_BRANDS, type AgentBrandId } from "@ghost/ui";
import type { CSSProperties } from "react";
import { SpriteMark } from "./Sprite";

const WAYS: readonly { title: string; text: string }[] = [
  {
    title: "Pair your phone with a code",
    text: "Scan it with the camera, or open the link in any browser. The link opens once, within ten minutes.",
  },
  {
    title: "Nothing listens on your computer",
    text: "Ghost connects out to its relay. A paired phone's session is encrypted end to end: the relay passes it along and cannot read it.",
  },
  {
    title: "Hand your assistant whole tasks",
    text: "Link Grok Bot, Muse, Hermes or OpenClaw. Each task runs on its own branch, gets a second agent's review, and your assistant hears when it is done.",
  },
];

const CHATS: readonly {
  agent: AgentBrandId;
  title: string;
  state: "needs" | "working" | "done";
}[] = [
  { agent: "claude-code", title: "Ship the frame pacing fix", state: "needs" },
  { agent: "codex", title: "Tighten the hero spacing", state: "working" },
  { agent: "pi", title: "Update the changelog", state: "done" },
  { agent: "grok", title: "Find what blocks a frame", state: "done" },
];

const STATE_WORDS = { needs: "Needs you", working: "Working", done: "Finished" } as const;

/**
 * Ghost from somewhere else, the other card of the pair: the heading, a grey paragraph that says
 * what remote access needs, and three plain statements, then a phone close up, running off the
 * card's foot, showing this computer's chats as the remote page lists them. The phone is drawn in
 * CSS, an illustration of a supported state, hidden from assistive technology.
 */
export function Away() {
  return (
    <article
      className="pair-card away"
      data-reveal="card"
      aria-labelledby="away-title"
      style={{ "--delay": "90ms" } as CSSProperties}
    >
      <div className="pair-text">
        <h2 id="away-title" className="title">
          From anywhere. <span className="tone">Your phone, or your own assistant.</span>
        </h2>
        <p className="lead">
          The work happens on your computer. See how it is going, answer a question or start the
          next thing from wherever you are. Remote access needs a free Ghost account, made in the
          app.
        </p>
        <ul className="pair-list">
          {WAYS.map((way) => (
            <li key={way.title}>
              <h3>{way.title}</h3>
              <p>{way.text}</p>
            </li>
          ))}
        </ul>
      </div>
      <div className="pair-art">
        <div className="phone" aria-hidden="true">
          <div className="phone-screen">
            <p className="phone-bar">
              <span className="phone-title">This computer</span>
              <span className="phone-live">
                <i className="phone-live-dot" />
                Connected
              </span>
            </p>
            <ul className="phone-chats">
              {CHATS.map((chat) => (
                <li key={chat.title} data-state={chat.state}>
                  <SpriteMark agent={chat.agent} size={22} />
                  <span className="phone-chat">
                    <strong>{chat.title}</strong>
                    <span>
                      {AGENT_BRANDS[chat.agent].name} · {STATE_WORDS[chat.state]}
                    </span>
                  </span>
                  <i className="phone-dot" />
                </li>
              ))}
            </ul>
            <p className="phone-box">
              <span>Message Claude Code</span>
              <i className="phone-send" />
            </p>
          </div>
        </div>
      </div>
    </article>
  );
}
