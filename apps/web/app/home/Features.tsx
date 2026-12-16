import type { CSSProperties } from "react";
import { Boil } from "../ui";
import { boxPath, ringPath } from "./lines";
import { Detail, Sheet } from "./Paper";
import { type Crop, type PictureName, Shot } from "./Shot";
import { Words } from "./Words";

type Art =
  | {
      readonly picture: PictureName;
      readonly alt: string;
      readonly crop: Crop;
      readonly fade?: "left" | "right";
    }
  | { readonly drawing: "worktrees" | "memory" };

const FEATURES: readonly { id: string; title: string; text: string; art: Art }[] = [
  {
    id: "browser",
    title: "Point to the change.",
    text: "Select a button in Ghost’s browser and tell your agent how it should behave.",
    art: {
      picture: "browser",
      alt: "Ghost’s Annotate tool on Skyhop, a pixel-art game page. The Play now button is selected with a note asking for a bounce on hover.",
      crop: { zoom: 1, x: 0, y: 0 },
    },
  },
  {
    id: "terminal",
    title: "Run the fix.",
    text: "Run tests and dev servers in the terminal under the chat. Take over whenever you need to.",
    art: {
      picture: "window",
      alt: "The agent terminal docked under a chat: a test run and a dev server in two tabs, the server ready at its local address.",
      crop: { zoom: 2.35, x: 0.17, y: 0.55 },
      fade: "right",
    },
  },
  {
    id: "changes",
    title: "Check the diff.",
    text: "See each file a turn changed, comment on any line, and take back what you do not want.",
    art: {
      picture: "changes",
      alt: "Changes beside a chat: the two files a turn changed, one open at its diff with a comment left on a line.",
      crop: { zoom: 2.6, x: 0.615, y: 0.2 },
      fade: "left",
    },
  },
  {
    id: "worktrees",
    title: "A worktree for each chat",
    text: "A chat in a Git folder can start in a worktree of its own, so its work stays apart from the others'.",
    art: { drawing: "worktrees" },
  },
  {
    id: "project",
    title: "See the whole project.",
    text: "See the chats, time spent, tokens used and lines changed across a project.",
    art: {
      picture: "project",
      alt: "A project's page: its chats, turns, time agents worked, lines changed and tokens, the agents used most, and its turns over the last 30 days.",
      crop: { zoom: 1.76, x: 0.02, y: 0.14 },
      fade: "right",
    },
  },
  {
    id: "environment",
    title: "Variables and secrets, live",
    text: "Add a variable once and every chat in the project gets it, with nothing to restart. Secrets stay sealed on your computer.",
    art: {
      picture: "environment",
      alt: "A project's page on its Variables tab: three variables, one of them a secret shown as dots.",
      crop: { zoom: 2.11, x: 0.02, y: 0.03 },
      fade: "right",
    },
  },
  {
    id: "memory",
    title: "Memory every agent reads",
    text: "Project notes that follow the work from agent to agent. You can review or undo each edit.",
    art: { drawing: "memory" },
  },
  {
    id: "dashboard",
    title: "A dashboard over every chat",
    text: "Which agents are working, which need you and which have finished, over a year of the lines they changed.",
    art: {
      picture: "dashboard",
      alt: "The Dashboard: chats that need you, that are working and that have finished, over a year of AI line edits.",
      crop: { zoom: 1.3, x: 0, y: 0.088, phone: { zoom: 1.8 } },
      fade: "right",
    },
  },
];

const MORE: readonly { id: string; glyph: readonly string[]; title: string; text: string }[] = [
  {
    id: "queue",
    glyph: ["M3.5 6h13", "M3.5 10h13", "M3.5 14h7", "m14 12.5 2.5 2-2.5 2"],
    title: "Queue and steer",
    text: "Type while a turn runs. Your next message waits in a queue, or steers the turn already under way.",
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
    text: "An Android emulator, or an iPhone simulator on a Mac, that you and the agent both use.",
  },
  {
    id: "tui",
    glyph: [boxPath(2.5, 4, 15, 12, 2), "m6 8.5 2 1.5-2 1.5", "M10 12h4"],
    title: "Chat or terminal",
    text: "Open any chat in its agent's own interface, right inside Ghost. Back in Chat, the turns are already there.",
  },
  {
    id: "dictation",
    glyph: [boxPath(7.5, 2.5, 5, 9, 2.5), "M4.5 9.5a5.5 5.5 0 0 0 11 0", "M10 15v2.5"],
    title: "Dictation on your device",
    text: "Talk instead of typing. Your words appear as you speak, and recognition runs on your computer.",
  },
  {
    id: "aloud",
    glyph: [
      "M3.5 8v4h3l4 3.5v-11L6.5 8h-3Z",
      "M13.5 7.5a3.5 3.5 0 0 1 0 5",
      "M15.5 5.5a6.5 6.5 0 0 1 0 9",
    ],
    title: "Replies read aloud",
    text: "Have any reply read to you, by a voice that runs on your computer.",
  },
  {
    id: "canvas",
    glyph: ["M3.5 13.5 12 5l3 3-8.5 8.5H3.5v-3Z", "M10.5 6.5l3 3"],
    title: "A canvas to draw on",
    text: "Sketch the flow and say what you mean while you draw. The drawing goes with your message.",
  },
  {
    id: "themes",
    glyph: [ringPath(10, 10, 7), "M10 3v14", "M10 6.5a3.5 3.5 0 0 1 0 7"],
    title: "Ghost's own theme",
    text: "Six colorways, Gruvbox worn whole, and a theme for each agent, all in light and dark.",
  },
];

function Picture({ art }: { art: Art }) {
  return "picture" in art ? (
    <Shot {...art} name={art.picture} />
  ) : (
    <Detail name={art.drawing === "worktrees" ? "fork" : "ledger"} />
  );
}

// Notes track the annotated element, running server, reviewer comment and project chart.
const ANNOTATIONS: Record<string, string> = {
  browser: "M211 126 Q202 159 149 159 L162 150 M149 159 L163 167",
  terminal: "M114 284 Q218 277 317 283 M283 288 Q211 284 154 289",
  changes: "M35 149 Q39 200 102 206 L83 193 M102 206 L79 213",
  project: "M275 183 Q242 233 176 256 L189 239 M176 256 L197 257",
};

export function Features() {
  return (
    <section className="section features" id="features" aria-labelledby="features-title">
      <div className="wrap">
        <div className="section-head">
          <h2 className="title" id="features-title" data-reveal="words">
            <Words text="Look closer." />
          </h2>
          <p className="lead" data-reveal="soft">
            Open the page, run the code and review the diff alongside the conversation.
          </p>
        </div>
        <div className="chapters">
          {FEATURES.filter((f) => Object.hasOwn(ANNOTATIONS, f.id)).map(
            ({ id, title, text, art }) => (
              <article className="chapter" data-id={id} data-scroll="" key={id}>
                <div className="caption" data-reveal="soft">
                  <h3>{title}</h3>
                  <p className="lead">{text}</p>
                </div>
                <div className="stack">
                  <div className="sheets">
                    <Picture art={art} />
                    <svg className="notation" viewBox="0 0 500 320" aria-hidden="true">
                      <path pathLength={1} d={ANNOTATIONS[id]} />
                    </svg>
                  </div>
                </div>
              </article>
            ),
          )}
        </div>
        <section className="project-spread">
          <div className="caption">
            <h2 className="title" data-reveal="words">
              <Words text="One project. Every chat." />
            </h2>
            <p>
              Add an environment variable once. Every chat in the project gets it immediately.
              Secrets stay sealed on your computer until a project chat needs them.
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
              <Words text="Make it yours." />
            </h2>
            <p>
              Ghost comes in six colorways. Try them in light or dark, alongside Gruvbox and the
              agents’ own themes.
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
                    style={{ "--i": index } as CSSProperties}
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
