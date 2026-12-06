import { AGENT_BRANDS } from "@ghost/ui";
import type { CSSProperties } from "react";
import { AGENTS, SpriteMark } from "./Sprite";

/**
 * Every agent Ghost runs, as a row of pills under the heading: each agent's own mark beside its
 * name, and one more for any agent that speaks ACP. The list is the page's list of the agents; the
 * marks are decorative. Once scripts are in, the pills rise into place one after another when the
 * row arrives (enhance.tsx); without them, or where motion is not welcome, they are simply there.
 */
export function Agents() {
  return (
    <section className="section agents" id="agents" aria-labelledby="agents-title">
      <div className="wrap center-head">
        <h2 id="agents-title" className="title">
          Your agents. <span className="tone">Each one as it is.</span>
        </h2>
        <p className="lead">
          Every agent runs through its own harness and your own sign-in. Ghost never reads, stores
          or proxies its credentials, so what you pay for and what you are signed in to stay between
          you and it.
        </p>
      </div>
      <div className="wrap">
        <ul className="agent-chips" aria-label="Agents Ghost runs" data-reveal="">
          {AGENTS.map((agent, index) => (
            <li key={agent} className="agent-chip" style={{ "--i": index } as CSSProperties}>
              <SpriteMark agent={agent} size={24} />
              <span className="agent-name">{AGENT_BRANDS[agent].name}</span>
            </li>
          ))}
          <li
            className="agent-chip agent-chip-more"
            style={{ "--i": AGENTS.length } as CSSProperties}
          >
            <span className="agent-plus" aria-hidden="true">
              <svg
                width="12"
                height="12"
                viewBox="0 0 12 12"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                aria-hidden="true"
                focusable="false"
              >
                <path d="M6 1.5v9M1.5 6h9" />
              </svg>
            </span>
            <span className="agent-name">Any agent that speaks ACP</span>
          </li>
        </ul>
      </div>
    </section>
  );
}
