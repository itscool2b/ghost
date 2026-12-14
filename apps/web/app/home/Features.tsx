import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import { useInView, usePageVisible, useReducedMotion } from "../motion";
import pictures from "../product-images.json";
import { Boil } from "../ui";
import { boxPath, ringPath } from "./lines";
import { Icon, Loader, Typed } from "./Mock";
import type { PictureName } from "./Shot";
import { SpriteMark } from "./Sprite";
import { Words } from "./Words";

/**
 * Where the frame looks into a picture: the picture shown at `zoom` times the frame's width, the
 * frame's corner at (`x`, `y`) of it, each a fraction of the picture. The frame changes shape with
 * the window; where it is taller than the picture would reach, the picture grows to fill it from
 * the same corner (home.css, .feat-shot img).
 */
interface Crop {
  readonly zoom: number;
  readonly x: number;
  readonly y: number;
  readonly phone?: { zoom?: number; y?: number };
}

/**
 * `fade`: the side of the crop that cuts through the app. On the left the crop cuts through the
 * chat beside what it shows, on the right the app runs on past the frame; that edge comes in out of
 * the frame's dark instead of stopping mid-sentence.
 */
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
    title: "Point to the problem.",
    text: "Select an element in the built-in browser and send it to your agent with a note.",
    art: {
      picture: "browser",
      alt: "The browser beside a chat, a pricing page open in it, one plan picked out with a note for the agent.",
      crop: { zoom: 1.85, x: 0.46, y: 0.374 },
      fade: "left",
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

/** A real picture of the app (public/product), seen through the frame. */
function FramePicture({ name, alt, crop }: { name: PictureName; alt: string; crop: Crop }) {
  const { width, height } = pictures[name];
  return (
    <img
      src={`/product/${name}.webp`}
      width={width}
      height={height}
      alt={alt}
      loading="lazy"
      decoding="async"
      style={
        {
          "--zoom": crop.zoom,
          "--sx": crop.x,
          "--top": crop.y,
          "--phone-zoom": crop.phone?.zoom,
          "--phone-top": crop.phone?.y,
          "--ar": (width / height).toFixed(4),
        } as CSSProperties
      }
    />
  );
}

/** How many times a drawing plays through before it rests, whole. */
const LAPS = 2;

/**
 * Plays a drawing's beats while it is on screen, the tab is visible and motion is welcome: `beat`
 * counts up to `beats`, holds there for `rest` ms, then starts again, twice in all, and then rests
 * on the last beat. The printed page, and a page where motion is not welcome, shows the last beat:
 * the drawing whole.
 */
function useBeats(
  target: RefObject<Element | null>,
  beats: number,
  hold: (beat: number) => number,
  rest: number,
) {
  const [beat, setBeat] = useState(beats);
  const [lap, setLap] = useState(0);
  const reduced = useReducedMotion();
  const visible = usePageVisible();
  const inView = useInView(target, { threshold: 0.35 });
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  // With motion, the drawing waits empty until it comes into view, then plays from its start.
  useEffect(() => {
    if (hydrated && !reduced) setBeat(0);
    if (reduced) setBeat(beats);
  }, [hydrated, reduced, beats]);
  const done = lap >= LAPS - 1 && beat >= beats;
  const live = hydrated && !reduced && visible && inView && !done;
  useEffect(() => {
    if (!live) return;
    const timer = window.setTimeout(
      () => {
        if (beat >= beats) {
          setLap((value) => value + 1);
          setBeat(0);
        } else setBeat((value) => value + 1);
      },
      beat >= beats ? rest : hold(beat),
    );
    return () => window.clearTimeout(timer);
  }, [live, beat, beats, hold, rest]);
  return { beat, lap, still: !hydrated || reduced };
}

const WORKTREES: readonly {
  branch: string;
  chat: string;
  state: string;
  working?: boolean;
}[] = [
  { branch: "frame-pacing", chat: "Ship the frame pacing fix", state: "Working", working: true },
  { branch: "hero-spacing", chat: "Tighten the hero spacing", state: "2 files changed" },
  { branch: "changelog", chat: "Update the changelog", state: "Merged" },
];

/** Three chats, each in its own worktree, one still at work. */
function WorktreesArt() {
  return (
    <ul className="trees">
      {WORKTREES.map((tree, index) => (
        <li key={tree.branch} className="tree" style={{ "--i": index } as CSSProperties}>
          <span className="tree-branch">
            <Icon name="fork" size={14} />
            <span className="tree-name">{tree.branch}</span>
          </span>
          <span className="tree-chat">{tree.chat}</span>
          <span className="tree-state" data-working={tree.working ? "" : undefined}>
            {tree.working ? <Loader /> : null}
            {tree.state}
          </span>
        </li>
      ))}
    </ul>
  );
}

const NOTES = [
  "Run pnpm test before committing.",
  "Keep each change small enough to review.",
  "The slow machine profile is the one that counts.",
] as const;

const ADDED = "Frames over 16.7 ms turn the overlay red.";

/** The new line types in, then its author and Undo appear under the note. */
const memoryHold = (beat: number) => (beat === 0 ? 700 : 1500);

/** A project note as agents keep it: three lines, and one just added by an agent, with Undo. */
function MemoryArt() {
  const box = useRef<HTMLDivElement>(null);
  const { beat, lap, still } = useBeats(box, 2, memoryHold, 4200);
  return (
    <div className="memo" ref={box}>
      <p className="memo-head">
        <Icon name="file" size={14} />
        <span className="memo-title">How we work</span>
        <span className="memo-meta">Project memory</span>
      </p>
      <ul className="memo-lines">
        {NOTES.map((line) => (
          <li key={line}>{line}</li>
        ))}
        {beat >= 1 ? (
          <li key={lap} className="memo-new">
            {still ? ADDED : <Typed text={ADDED} />}
          </li>
        ) : null}
      </ul>
      <p className="memo-by" data-shown={beat >= 2 ? "" : undefined}>
        <SpriteMark agent="antigravity" size={14} />
        Added by Antigravity
        <span className="memo-undo">Undo</span>
      </p>
    </div>
  );
}

const DRAWINGS: Record<"worktrees" | "memory", () => ReactNode> = {
  worktrees: () => <WorktreesArt />,
  memory: () => <MemoryArt />,
};

/**
 * The rest of the workspace, each a real part of the app (docs/design/visual-language.md), with
 * its glyph drawn by hand: the lines of a 20-unit glyph, each its own path.
 */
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
    text: "Six colorways, from Void's black to Bone's cream, and a theme for each agent, all in light and dark.",
  },
];

function Picture({ art }: { art: Art }) {
  return (
    <div
      className="feat-shot"
      data-fade={"picture" in art ? art.fade : undefined}
      data-drawn={"drawing" in art ? "" : undefined}
    >
      {"picture" in art ? (
        <FramePicture name={art.picture} alt={art.alt} crop={art.crop} />
      ) : (
        <div className="feat-drawn" aria-hidden="true">
          {DRAWINGS[art.drawing]()}
        </div>
      )}
    </div>
  );
}

// Notes track the annotated element, running server, reviewer comment and project chart.
const ANNOTATIONS: Record<string, string> = {
  browser: "M310 71 C196 47 171 94 196 158 S337 202 337 142 Q342 65 282 69",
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
            <Words text="See what changed." />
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
        <div className="index">
          <details>
            <summary>Projects and memory</summary>
            <div className="project-index">
              {FEATURES.filter((f) => !Object.hasOwn(ANNOTATIONS, f.id)).map(
                ({ id, title, text, art }) => (
                  <article key={id} data-id={id}>
                    <h3>{title}</h3>
                    <p>{text}</p>
                    <div className="example">
                      <Picture art={art} />
                    </div>
                  </article>
                ),
              )}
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
