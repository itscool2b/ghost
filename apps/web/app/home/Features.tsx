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
    title: "A browser beside the chat",
    text: "Open what you are building next to the conversation, point at the part that should change, and send it to the agent.",
    art: {
      picture: "browser",
      alt: "The browser beside a chat, a pricing page open in it, one plan picked out with a note for the agent.",
      crop: { zoom: 1.6, x: 0.375, y: 0.012, phone: { y: 0.12 } },
      fade: "left",
    },
  },
  {
    id: "terminal",
    title: "A terminal your agent can use",
    text: "Tests, builds and dev servers run in a terminal docked under the chat. Watch it, type into it or stop it.",
    art: {
      picture: "window",
      alt: "The agent terminal docked under a chat: a test run and a dev server in two tabs, the server ready at its local address.",
      crop: { zoom: 2.5, x: 0.18, y: 0.46 },
      fade: "right",
    },
  },
  {
    id: "changes",
    title: "Every change in view",
    text: "See each file a turn changed, comment on any line, and take back what you do not want.",
    art: {
      picture: "changes",
      alt: "Changes beside a chat: the two files a turn changed, one open at its diff with a comment left on a line.",
      crop: { zoom: 2.6, x: 0.615, y: 0 },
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
    title: "A page for every project",
    text: "Every chat in the project and what the agents got done: turns, time worked, lines changed and tokens.",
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

/** Where the list and its frame stand side by side, and the list moves on by itself. */
const WIDE = "(min-width: 1024px)";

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

/**
 * What the app does, as a viewer: the parts of the app listed at left, the open one's sentence
 * under its name, and at right a frame that opens on it, a real picture of the app or, for two
 * parts, a drawing that plays, in a card a step off the page. The list
 * is a set of disclosures that keep one open, so it works
 * without scripts; once they are in, on a wide screen where motion is welcome, it moves on by
 * itself every few seconds (a line under the open part runs out the time) until the visitor picks
 * one. It holds while the pointer or focus is on it, and (as a zone, enhance.tsx) while it is
 * scrolled out of the window, so it is found as it was left. On narrow screens the frame opens under the
 * part, an accordion. Then the rest of the workspace, eight tiles, each with a glyph drawn by
 * hand in the page's white line, boiling under the pointer.
 */
export function Features() {
  const [at, setAt] = useState(0);
  const [wide, setWide] = useState(false);
  /** The visitor chose: the list stops moving on by itself. */
  const [chosen, setChosen] = useState(false);
  /** The pointer is on the viewer: the list holds while they look. */
  const [over, setOver] = useState(false);
  /** Focus is in the viewer: it holds for the keyboard too, wherever the pointer was left. */
  const [within, setWithin] = useState(false);
  const viewer = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    const media = window.matchMedia(WIDE);
    const update = () => setWide(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  // Side by side, the frame is never left empty: a part closed on a narrow screen opens again.
  useEffect(() => {
    if (wide) setAt((index) => Math.max(index, 0));
  }, [wide]);

  // A closed part's picture is not drawn, so it would wait to load until it is opened: as the
  // viewer nears the window, every picture in it loads.
  useEffect(() => {
    const node = viewer.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        for (const image of node.querySelectorAll("img")) image.loading = "eager";
        observer.disconnect();
      },
      { rootMargin: "800px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const auto = wide && !chosen && !reduced;
  const held = over || within;

  return (
    <section className="section features" id="features" aria-labelledby="features-title">
      <div className="wrap">
        <div className="section-head">
          <h2 id="features-title" className="heading" data-reveal="words">
            <Words text="Everything around the chat." />
          </h2>
          <p className="lead" data-reveal="soft" style={{ "--delay": "200ms" } as CSSProperties}>
            A browser, a terminal, your changes and your project, in the same window as the agent.
          </p>
        </div>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: nothing to press: the viewer holds its turn while the pointer or focus is on it. */}
        <div
          className="viewer"
          ref={viewer}
          data-zone=""
          data-reveal="card"
          data-auto={auto ? "" : undefined}
          data-held={held ? "" : undefined}
          onPointerEnter={() => setOver(true)}
          onPointerLeave={() => setOver(false)}
          onFocus={() => setWithin(true)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setWithin(false);
          }}
        >
          <div className="viewer-frame" aria-hidden="true" />
          {FEATURES.map((feature, index) => (
            <details
              key={feature.id}
              className="feat"
              data-id={feature.id}
              name="feature"
              open={index === at}
              onToggle={(event) => {
                if (event.currentTarget.open) setAt(index);
                else setAt((open) => (open === index ? -1 : open));
              }}
            >
              {/* biome-ignore lint/a11y/noStaticElementInteractions: a summary is its disclosure's own button. */}
              <summary
                className="feat-title"
                onClick={(event) => {
                  setChosen(true);
                  // Side by side, the frame is never left empty: the open part stays open.
                  if (event.currentTarget.parentElement?.hasAttribute("open") && wide)
                    event.preventDefault();
                }}
              >
                <span>{feature.title}</span>
                <span className="feat-icon" aria-hidden="true">
                  <span />
                  <span />
                </span>
              </summary>
              <div className="feat-body">
                <p className="feat-text">{feature.text}</p>
                <i
                  className="feat-progress"
                  aria-hidden="true"
                  onAnimationEnd={() => setAt((value) => (value + 1) % FEATURES.length)}
                />
                <div className="feat-art" aria-hidden={"picture" in feature.art ? undefined : true}>
                  <div
                    className="feat-shot"
                    data-fade={"picture" in feature.art ? feature.art.fade : undefined}
                    data-drawn={"picture" in feature.art ? undefined : ""}
                  >
                    {"picture" in feature.art ? (
                      <FramePicture
                        name={feature.art.picture}
                        alt={feature.art.alt}
                        crop={feature.art.crop}
                      />
                    ) : (
                      <div className="feat-drawn">{DRAWINGS[feature.art.drawing]()}</div>
                    )}
                  </div>
                </div>
              </div>
            </details>
          ))}
        </div>
        <ul className="more" aria-label="The rest of the workspace">
          {MORE.map((item, index) => (
            <li
              key={item.id}
              className="more-item"
              data-boil-host=""
              data-reveal="card"
              style={{ "--delay": `${(index % 4) * 70}ms` } as CSSProperties}
            >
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
                    <path key={d} d={d} pathLength={1} style={{ "--i": line } as CSSProperties} />
                  ))}
                </Boil>
              </span>
              <h3>{item.title}</h3>
              <p>{item.text}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
