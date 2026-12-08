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
import { Opener } from "../ui";
import { Icon, Loader, Typed } from "./Mock";
import type { PictureName } from "./Shot";
import { SpriteMark } from "./Sprite";
import { Words } from "./Words";

/**
 * Where a card looks into its picture: the picture shown at `zoom` times the card's width, its
 * corner at (`x`, `y`), each a fraction of the picture. The card's frame is always twice as wide
 * as it is tall, so the same part of the picture shows at every width.
 */
interface Crop {
  readonly zoom: number;
  readonly x: number;
  readonly y: number;
}

/**
 * `fade`: the crop has to cut through the chat beside what it shows, so its left edge comes in out
 * of the card's dark instead of stopping mid-sentence.
 */
type Art =
  | {
      readonly picture: PictureName;
      readonly alt: string;
      readonly crop: Crop;
      readonly fade?: boolean;
    }
  | { readonly drawing: "terminal" | "worktrees" | "memory" };

const CARDS: readonly { id: string; title: string; text: string; art: Art }[] = [
  {
    id: "browser",
    title: "A browser beside the chat",
    text: "Open what you are building next to the conversation, point at the part that should change, and send it to the agent.",
    art: {
      picture: "browser",
      alt: "The browser beside a chat, a pricing page open in it, one plan picked out with a note for the agent.",
      crop: { zoom: 2, x: 0.5, y: 0.5 },
    },
  },
  {
    id: "terminal",
    title: "A terminal your agent can use",
    text: "Tests, builds and dev servers run in a terminal docked under the chat. Watch it, type into it or stop it.",
    art: { drawing: "terminal" },
  },
  {
    id: "changes",
    title: "Every change in view",
    text: "See each file a turn changed, comment on any line, and take back what you do not want.",
    art: {
      picture: "changes",
      alt: "Changes beside a chat: the two files a turn changed, one open at its diff with a comment left on a line.",
      crop: { zoom: 1.5, x: 0.3333, y: 0 },
      fade: true,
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
      crop: { zoom: 1.4, x: 0.02, y: 0.19 },
    },
  },
  {
    id: "environment",
    title: "Variables and secrets, live",
    text: "Add a variable once and every chat in the project gets it, with nothing to restart. Secrets stay sealed on your computer.",
    art: {
      picture: "environment",
      alt: "A project's Environment tab: three variables, one of them a secret shown as dots, and the form to add another.",
      crop: { zoom: 1.22, x: 0.019, y: 0.181 },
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
      crop: { zoom: 1.5, x: 0, y: 0.08 },
    },
  },
];

/** A real picture of the app (public/product), seen through the card's frame. */
function CardPicture({ name, alt, crop }: { name: PictureName; alt: string; crop: Crop }) {
  const { width, height } = pictures[name];
  return (
    <img
      src={`/product/${name}.webp`}
      width={width}
      height={height}
      alt={alt}
      loading="lazy"
      decoding="async"
      style={{ "--z": crop.zoom, "--sx": crop.x, "--sy": crop.y } as CSSProperties}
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

/** What the terminal prints, a line at a time; a command is typed, its output follows. */
const TERMINAL: readonly { text: string; kind: "command" | "pass" | "sum" | "out" }[] = [
  { text: "pnpm test", kind: "command" },
  { text: "src/pacing.test.ts (14 tests) 38 ms", kind: "pass" },
  { text: "src/render/loop.test.ts (9 tests) 21 ms", kind: "pass" },
  { text: "src/overlay.test.tsx (6 tests) 64 ms", kind: "pass" },
  { text: "Tests  29 passed (29)", kind: "sum" },
  { text: "pnpm dev --port 5173", kind: "command" },
  { text: "ready in 214 ms   ➜  Local: http://localhost:5173/", kind: "out" },
];

const terminalHold = (beat: number) =>
  TERMINAL[beat - 1]?.kind === "command" ? 380 + (TERMINAL[beat - 1]?.text.length ?? 0) * 26 : 360;

/**
 * The agent terminal docked under a chat: its tabs, then a test run and a dev server, printing. The
 * cursor follows a command as it is typed, sits under output while a command runs, and waits at a
 * prompt once the tests are done.
 */
function TerminalArt() {
  const box = useRef<HTMLDivElement>(null);
  const { beat, lap, still } = useBeats(box, TERMINAL.length, terminalHold, 3400);
  const last = TERMINAL[beat - 1];
  const prompt = !last || last.kind === "sum";
  return (
    <div className="term" ref={box}>
      <p className="term-tabs">
        <span className="term-tab is-open">
          <SpriteMark agent="claude-code" size={14} />
          pnpm test
        </span>
        <span className="term-tab">
          <SpriteMark agent="claude-code" size={14} />
          pnpm dev
        </span>
        <span className="term-path">~/ghost/worktrees/frame-pacing</span>
      </p>
      <div className="term-body">
        {TERMINAL.slice(0, beat).map((line, index) => (
          <p key={`${lap}-${line.text}`} className="term-line" data-kind={line.kind}>
            {line.kind === "command" ? <span className="term-prompt">&gt;</span> : null}
            {line.kind === "pass" ? <span className="term-ok">✓</span> : null}
            {line.kind === "command" && !still && index === beat - 1 ? (
              <Typed text={line.text} />
            ) : (
              line.text
            )}
            {line.kind === "command" && index === beat - 1 ? (
              <span className="term-cursor" />
            ) : null}
          </p>
        ))}
        {last?.kind === "command" ? null : (
          <p className="term-line" data-kind={prompt ? "command" : "out"}>
            {prompt ? <span className="term-prompt">&gt;</span> : null}
            <span className="term-cursor" />
          </p>
        )}
      </div>
    </div>
  );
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

const DRAWINGS: Record<"terminal" | "worktrees" | "memory", () => ReactNode> = {
  terminal: () => <TerminalArt />,
  worktrees: () => <WorktreesArt />,
  memory: () => <MemoryArt />,
};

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
 * What the app does, as Grok lays out a product: the heading and its line, then cards two to a
 * row, each its name and a sentence over a frame that rises into the card as it arrives and lifts
 * under the pointer. Five frames look into real pictures of the app; three are drawn and play
 * while they are on screen (a terminal printing a test run, worktrees, a note an agent adds to).
 * Then the rest of the workspace in a grid. Everything is in the markup, whole without scripts.
 */
export function Features() {
  return (
    <section className="section features" id="features" aria-labelledby="features-title">
      <div className="wrap">
        <Opener />
        <div className="section-head">
          <h2 id="features-title" className="heading" data-reveal="words">
            <Words text="Everything around the chat." />
          </h2>
          <p className="lead" data-reveal="soft" style={{ "--delay": "200ms" } as CSSProperties}>
            A browser, a terminal, your changes and your project, in the same window as the agent.
          </p>
        </div>
        <div className="cards">
          {CARDS.map((card, index) => (
            <article
              key={card.id}
              className="card"
              data-reveal="card"
              data-art={"picture" in card.art ? "picture" : card.art.drawing}
              aria-labelledby={`card-${card.id}`}
              style={{ "--delay": `${(index % 2) * 90}ms` } as CSSProperties}
            >
              <h3 id={`card-${card.id}`}>{card.title}</h3>
              <p>{card.text}</p>
              <div className="card-art">
                <div
                  className="vignette"
                  data-zone=""
                  data-fade={"picture" in card.art && card.art.fade ? "" : undefined}
                  aria-hidden={"picture" in card.art ? undefined : true}
                >
                  {"picture" in card.art ? (
                    <CardPicture name={card.art.picture} alt={card.art.alt} crop={card.art.crop} />
                  ) : (
                    DRAWINGS[card.art.drawing]()
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
        <ul className="more" aria-label="The rest of the workspace">
          {MORE.map((item, index) => (
            <li
              key={item.id}
              className="more-item"
              data-reveal="soft"
              style={{ "--delay": `${(index % 4) * 70}ms` } as CSSProperties}
            >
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
