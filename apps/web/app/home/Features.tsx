import type { CSSProperties } from "react";
import { Boil } from "../ui";
import { boxPath, ringPath } from "./lines";
import { Detail, Sheet } from "./Paper";
import { type PictureName, Shot } from "./Shot";

type Art =
  | {
      readonly picture: PictureName;
      readonly alt: string;
    }
  | { readonly drawing: "worktrees" | "memory" };

const FEATURES: readonly { id: string; title: string; text: string; art: Art }[] = [
  {
    id: "browser",
    title: "Point to the change.",
    text: "Select a button in the browser and describe the interaction.",
    art: {
      picture: "browser",
      alt: "Ghost’s Annotate tool on Skyhop, a pixel-art game page. The Play now button is selected with a note asking for a bounce on hover.",
    },
  },
  {
    id: "terminal",
    title: "Run the fix.",
    text: "Run tests and servers in the terminal below your chat.",
    art: {
      picture: "terminal",
      alt: "The agent terminal docked under a chat: a test run and a dev server in two tabs, the server ready at its local address.",
    },
  },
  {
    id: "changes",
    title: "Check the diff.",
    text: "Comment on any line. Undo the changes you don’t want.",
    art: {
      picture: "changes",
      alt: "A comment on the changed line of Sidebar.tsx asks to keep the active chat in view when the list scrolls.",
    },
  },
  {
    id: "worktrees",
    title: "A worktree for each chat",
    text: "Give each chat a separate Git worktree so edits stay apart.",
    art: { drawing: "worktrees" },
  },
  {
    id: "project",
    title: "See the whole project.",
    text: "Compare time, tokens and lines changed across chats.",
    art: {
      picture: "project",
      alt: "A project's page: its chats, turns, time agents worked, lines changed and tokens, the agents used most, and its turns over the last 30 days.",
    },
  },
  {
    id: "environment",
    title: "Variables and secrets, live",
    text: "Add a variable once and every chat in the project gets it, with nothing to restart. Secrets stay sealed on your computer.",
    art: {
      picture: "environment",
      alt: "A project's page on its Variables tab: three variables, one of them a secret shown as dots.",
    },
  },
  {
    id: "memory",
    title: "Shared memory",
    text: "Agents share project notes. Review or undo any edit.",
    art: { drawing: "memory" },
  },
  {
    id: "dashboard",
    title: "All chats at a glance",
    text: "See which agents need you, who’s working and a year of changes.",
    art: {
      picture: "dashboard",
      alt: "The Dashboard: chats that need you, that are working and that have finished, over a year of AI line edits.",
    },
  },
];

const MORE: readonly { id: string; glyph: readonly string[]; title: string; text: string }[] = [
  {
    id: "queue",
    glyph: ["M3.5 6h13", "M3.5 10h13", "M3.5 14h7", "m14 12.5 2.5 2-2.5 2"],
    title: "Queue and steer",
    text: "Send a follow-up now or queue it for the next turn.",
  },
  {
    id: "tasks",
    glyph: [boxPath(3, 4, 14, 5, 2.5), "M5.5 13.5h9", "M7.5 16.5h5"],
    title: "Background tasks in view",
    text: "Subagents and long commands wait in a tray over the message box, each with its time.",
  },
  {
    id: "phone",
    glyph: [boxPath(6, 2.5, 8, 15, 2), "M9 15h2"],
    title: "A phone beside the chat",
    text: "Share an Android emulator or, on a Mac, an iPhone simulator with your agent.",
  },
  {
    id: "tui",
    glyph: [boxPath(2.5, 4, 15, 12, 2), "m6 8.5 2 1.5-2 1.5", "M10 12h4"],
    title: "Chat or terminal",
    text: "Open the agent’s own terminal. Return to Chat with the same history.",
  },
  {
    id: "dictation",
    glyph: [boxPath(7.5, 2.5, 5, 9, 2.5), "M4.5 9.5a5.5 5.5 0 0 0 11 0", "M10 15v2.5"],
    title: "Dictation on your device",
    text: "Dictate as you work. Speech recognition runs locally.",
  },
  {
    id: "aloud",
    glyph: [
      "M3.5 8v4h3l4 3.5v-11L6.5 8h-3Z",
      "M13.5 7.5a3.5 3.5 0 0 1 0 5",
      "M15.5 5.5a6.5 6.5 0 0 1 0 9",
    ],
    title: "Replies read aloud",
    text: "Listen to a reply in a voice that runs on your computer.",
  },
  {
    id: "canvas",
    glyph: ["M3.5 13.5 12 5l3 3-8.5 8.5H3.5v-3Z", "M10.5 6.5l3 3"],
    title: "A canvas to draw on",
    text: "Draw as you talk. Send the sketch with your message.",
  },
  {
    id: "themes",
    glyph: [ringPath(10, 10, 7), "M10 3v14", "M10 6.5a3.5 3.5 0 0 1 0 7"],
    title: "Ghost's own theme",
    text: "Choose a Ghost colorway, Gruvbox or an agent theme in light or dark.",
  },
];

function Picture({ art }: { art: Art }) {
  return "picture" in art ? (
    <Shot name={art.picture} alt={art.alt} />
  ) : (
    <Detail name={art.drawing === "worktrees" ? "fork" : "ledger"} />
  );
}

// Notes track the annotated element, running server, reviewer comment and project chart.
const ANNOTATIONS: Record<string, { box: string; path: string }> = {
  browser: { box: "0 0 500 320", path: "M211 126 Q202 159 149 159 L162 150 M149 159 L163 167" },
  terminal: { box: "0 0 674 904", path: "M102 862 Q167 855 267 862 M244 868 Q184 864 137 868" },
  changes: { box: "0 0 428 244", path: "M390 215 Q351 222 313 167 L314 180 M313 167 L326 172" },
  project: { box: "0 0 728 869", path: "M541 376 Q492 390 477 461 L472 444 M477 461 L491 449" },
};

export function Features() {
  return (
    <section className="section features" id="features" aria-labelledby="features-title">
      <div className="wrap">
        <div className="section-head">
          <h2 className="title" id="features-title">
            Look closer.
          </h2>
          <p className="lead">
            Test a change and review the diff beside your chat.
          </p>
        </div>
        <div className="chapters">
          {FEATURES.filter((f) => Object.hasOwn(ANNOTATIONS, f.id)).map(
            ({ id, title, text, art }) => (
              <article className="chapter" data-id={id} data-scroll="" key={id}>
                <div className="caption">
                  <h3>{title}</h3>
                  <p className="lead">{text}</p>
                </div>
                <div className="stack">
                  <div className="sheets">
                    <Picture art={art} />
                    <svg className="notation" viewBox={ANNOTATIONS[id]?.box} aria-hidden="true">
                      <path pathLength={1} d={ANNOTATIONS[id]?.path} />
                    </svg>
                  </div>
                </div>
              </article>
            ),
          )}
        </div>
        <section className="project-spread">
          <div className="caption">
            <h2 className="title">
              Project settings.
            </h2>
            <p>
              Set a variable once for every chat in the project. Secrets stay sealed on your
              computer until a chat needs them.
            </p>
          </div>
          <article data-id="environment" className="project-photo">
            <Shot name="environment" alt="Project variables in Ghost, including a masked secret." />
          </article>
          <div className="project-drawings">
            {FEATURES.filter(({ id }) => id === "worktrees" || id === "memory").map(
              ({ id, art, title, text }) => (
                <article key={id} data-id={id}>
                  <Picture art={art} />
                  <div>
                    <h3>{title}</h3>
                    <p>{text}</p>
                  </div>
                </article>
              ),
            )}
          </div>
        </section>
        <section className="appearance-story">
          <Shot
            name="appearance"
            alt="Settings shows a live preview of Ghost and its six colorways."
          />
          <div className="caption">
            <h2 className="title">
              Make it yours.
            </h2>
            <p>
              Six colorways, each in light and dark. Or choose Gruvbox or your agent’s theme.
            </p>
            <div className="palette">
              <Sheet name="swatches" size="336 64">
                <path d="M4 38Q92 33 156 37T332 35" className="trace" pathLength={1} />
                {["Ghost", "Void", "Bone", "Obsidian", "Moss", "Orchid"].map((name, index) => (
                  <circle
                    key={name}
                    cx={28 + 56 * index}
                    cy={36}
                    r={5}
                    className="swatch"
                  />
                ))}
              </Sheet>
              <p>Ghost, Void, Bone, Obsidian, Moss and Orchid.</p>
            </div>
          </div>
        </section>
        <div className="index">
          <details>
            <summary>Project activity and memory</summary>
            <div className="project-index">
              {FEATURES.filter(
                ({ id }) =>
                  id === "dashboard" ||
                  id === "environment" ||
                  id === "memory" ||
                  id === "worktrees",
              ).map(({ id, title, text, art }) => (
                <article key={id} data-id={id === "dashboard" ? id : undefined}>
                  <h3>{title}</h3>
                  <p>
                    {id === "environment"
                      ? "Chats receive the secrets you add. Only share what the project needs."
                      : text}
                  </p>
                  {id === "dashboard" && (
                    <div className="example">
                      <Picture art={art} />
                    </div>
                  )}
                </article>
              ))}
            </div>
          </details>
          {["Working with agents", "Voice, drawing and appearance"].map((title, i) => (
            <details key={title}>
              <summary>{title}</summary>
              <ul className="more">
                {MORE.slice(i * 4, i * 4 + 4).map((item) => (
                  <li key={item.id} className="more-item" data-boil-host="">
                    <span className="more-mark">
                      <Boil
                        id={`more-${item.id}`}
                        className="more-glyph"
                        viewBox="0 0 20 20"
                        wobble={2}
                        grain={0.09}
                        boil="hover"
                      >
                        {item.glyph.map((d, line) => (
                          <path
                            key={d}
                            d={d}
                            pathLength={1}
                            style={{ "--i": line } as CSSProperties}
                          />
                        ))}
                      </Boil>
                    </span>
                    <h3>{item.title}</h3>
                    <p>{item.text}</p>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
