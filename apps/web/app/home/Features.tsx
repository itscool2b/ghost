import type { ReactNode } from "react";
import { type PictureName, Shot } from "./Shot";

/**
 * The parts of the app shown in real pictures, one to a row, the picture large and nothing cut
 * from it. `side` is where the picture stands from 1024px (the rows take turns); `wide` puts the
 * words over the picture across the whole column, for a picture wider than it is tall.
 */
const ROWS: readonly {
  picture: PictureName;
  title: string;
  text: string;
  points?: readonly string[];
  alt: string;
  side?: "left" | "right";
  wide?: boolean;
}[] = [
  {
    picture: "changes",
    title: "Every change in view",
    text: "See each file a turn changed, comment on any line, and take back what you do not want.",
    alt: "Changes beside a chat: the two files a turn changed, one open at its diff with a comment left on a line.",
    side: "right",
  },
  {
    picture: "browser",
    title: "A browser beside the chat",
    text: "Open what you are building next to the conversation, point at the part that should change, and send it to the agent.",
    alt: "The browser beside a chat, a pricing page open in it, one plan picked out with a note for the agent.",
    side: "left",
  },
  {
    picture: "terminal",
    title: "A terminal your agent can use",
    text: "Agents run tests, builds and dev servers in a terminal docked under the chat. It opens when the agent starts something, and you can watch it, type into it or stop it.",
    points: [
      "A dev server keeps running while the agent works on",
      "Ghost asks before each command unless the chat has full access",
    ],
    alt: "The message box over the terminal panel: the agent's test run has passed, and its dev server runs in the next tab.",
    wide: true,
  },
  {
    picture: "project",
    title: "A page for every project",
    text: "Every chat in the project, the agents you use most and what they got done: turns, time worked, lines changed and tokens, with the last 30 days at a glance.",
    alt: "A project's page: its chats, turns, time agents worked, lines changed and tokens, the agents used most, and its turns over the last 30 days.",
    side: "right",
  },
  {
    picture: "environment",
    title: "Variables and secrets, live",
    text: "Add a variable once and every chat in the project gets it, with nothing to restart. Claude Code and the agent terminal get a change at once; other agents before their next message.",
    points: [
      "Sealed on your computer, the key in your system's secure storage",
      "Secret values hidden in transcripts and on your phone",
      "Paste a whole .env at once",
    ],
    alt: "A project's Environment tab: three variables, one of them a secret shown as dots, and the form to add another.",
    side: "left",
  },
  {
    picture: "dashboard",
    title: "A dashboard over every chat",
    text: "One board shows which agents are working, which need you and which have finished, over a year of the lines they changed. It opens over the window you are in.",
    alt: "The Dashboard: chats that need you, that are working and that have finished, over a year of AI line edits.",
    side: "right",
  },
];

function Glyph({ children }: { children: ReactNode }) {
  return (
    <svg
      className="more-glyph"
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/** The rest of the workspace, each a real part of the app (docs/design/visual-language.md). */
const MORE: readonly { id: string; glyph: ReactNode; title: string; text: string }[] = [
  {
    id: "queue",
    glyph: (
      <>
        <path d="M3.5 6h13M3.5 10h13M3.5 14h7" />
        <path d="m14 12.5 2.5 2-2.5 2" />
      </>
    ),
    title: "Queue and steer",
    text: "Type while a turn runs. Your next message waits in a queue, or steers the turn already under way.",
  },
  {
    id: "roles",
    glyph: (
      <>
        <path d="M3.5 5.5h7M3.5 10h4M3.5 14.5h7" />
        <path d="m13 8 3 2-3 2" />
      </>
    ),
    title: "Plan with one, build with another",
    text: "Let one model write the plan and hand the accepted plan to another to build it.",
  },
  {
    id: "tasks",
    glyph: (
      <>
        <rect x="3" y="4" width="14" height="5" rx="2.5" />
        <path d="M5.5 13.5h9M7.5 16.5h5" />
      </>
    ),
    title: "Background tasks in view",
    text: "Subagents and long commands wait in a tray over the message box, each with its time.",
  },
  {
    id: "accounts",
    glyph: (
      <>
        {/* Two arrows passing each other: one account out, the next one in. */}
        <path d="M3.5 7h12M12.5 4l3 3-3 3" />
        <path d="M16.5 13h-12M7.5 10l-3 3 3 3" />
      </>
    ),
    title: "Past a usage limit",
    text: "When an account runs out, switch to another and the conversation carries on.",
  },
  {
    id: "phone",
    glyph: (
      <>
        <rect x="6" y="2.5" width="8" height="15" rx="2" />
        <path d="M9 15h2" />
      </>
    ),
    title: "A phone beside the chat",
    text: "An Android emulator, or an iPhone simulator on a Mac, that you and the agent both use.",
  },
  {
    id: "tui",
    glyph: (
      <>
        <rect x="2.5" y="4" width="15" height="12" rx="2" />
        <path d="m6 8.5 2 1.5-2 1.5M10 12h4" />
      </>
    ),
    title: "Chat or terminal",
    text: "Open any chat in its agent's own interface, right inside Ghost. Back in Chat, the turns are already there.",
  },
  {
    id: "worktrees",
    glyph: (
      <>
        <circle cx="6" cy="4.5" r="1.75" />
        <circle cx="6" cy="15.5" r="1.75" />
        <circle cx="14" cy="8" r="1.75" />
        <path d="M6 6.25v7.5M14 9.75c0 2.5-2 3.25-4 3.75-1.5.4-2.6.9-3.4 1.6" />
      </>
    ),
    title: "A worktree for each chat",
    text: "A chat in a Git folder can start in a worktree of its own, so its work stays apart from the others'.",
  },
  {
    id: "memory",
    glyph: (
      <>
        <path d="M5 3.5h8.5A1.5 1.5 0 0 1 15 5v11.5H6.5A1.5 1.5 0 0 1 5 15V3.5Z" />
        <path d="M5 14.5A1.5 1.5 0 0 1 6.5 13H15M8 7h4" />
      </>
    ),
    title: "Memory every agent reads",
    text: "Project notes that follow the work from agent to agent. You can review or undo each edit.",
  },
  {
    id: "dictation",
    glyph: (
      <>
        <rect x="7.5" y="2.5" width="5" height="9" rx="2.5" />
        <path d="M4.5 9.5a5.5 5.5 0 0 0 11 0M10 15v2.5" />
      </>
    ),
    title: "Dictation on your device",
    text: "Talk instead of typing. Your words appear as you speak, and recognition runs on your computer.",
  },
  {
    id: "aloud",
    glyph: (
      <>
        <path d="M3.5 8v4h3l4 3.5v-11L6.5 8h-3Z" />
        <path d="M13.5 7.5a3.5 3.5 0 0 1 0 5M15.5 5.5a6.5 6.5 0 0 1 0 9" />
      </>
    ),
    title: "Replies read aloud",
    text: "Have any reply read to you, by a voice that runs on your computer.",
  },
  {
    id: "canvas",
    glyph: (
      <>
        <path d="M3.5 13.5 12 5l3 3-8.5 8.5H3.5v-3Z" />
        <path d="M10.5 6.5l3 3" />
      </>
    ),
    title: "A canvas to draw on",
    text: "Sketch the flow and say what you mean while you draw. The drawing goes with your message.",
  },
  {
    id: "themes",
    glyph: (
      <>
        <circle cx="10" cy="10" r="7" />
        <path d="M10 3v14M10 6.5a3.5 3.5 0 0 1 0 7" />
      </>
    ),
    title: "A theme for every agent",
    text: "Ten palettes, each in light and dark, with the system's appearance followed by default.",
  },
];

/**
 * What the app does: the heading, then the parts of it in real pictures, one to a row and taking
 * turns at either side, then the rest of the workspace as a grid of short entries. Everything is in
 * the markup, whole without scripts; once scripts are in, each picture rises into place as it
 * arrives.
 */
export function Features() {
  return (
    <section className="section features" id="features" aria-labelledby="features-title">
      <div className="wrap center-head">
        <h2 id="features-title" className="title">
          One app. <span className="tone">Everything the work needs.</span>
        </h2>
      </div>
      <div className="wrap">
        <div className="feature-rows">
          {ROWS.map((row) => (
            <article
              key={row.picture}
              className="feature"
              data-side={row.wide ? undefined : row.side}
              data-wide={row.wide ? "" : undefined}
              aria-labelledby={`feature-${row.picture}`}
            >
              <div className="feature-text">
                <h3 id={`feature-${row.picture}`}>{row.title}</h3>
                <div className="feature-body">
                  <p className="feature-lead">{row.text}</p>
                  {row.points ? (
                    <ul className="feature-points">
                      {row.points.map((point) => (
                        <li key={point}>{point}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </div>
              <div className="feature-picture" data-reveal="">
                <Shot name={row.picture} alt={row.alt} />
              </div>
            </article>
          ))}
        </div>
        <ul className="more" aria-label="The rest of the workspace">
          {MORE.map((item) => (
            <li key={item.id} className="more-item">
              <Glyph>{item.glyph}</Glyph>
              <strong>{item.title}</strong>
              <span>{item.text}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
