import { AGENT_BRANDS, type AgentBrandId } from "@ghost/ui";
import { Logo } from "@ghost/ui/graphite";
import { type CSSProperties, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useInView, usePageVisible, useReducedMotion } from "../motion";
import { Opener } from "../ui";
import { TURNS, type Turn } from "./HeroWindow";
import { Actions, Composer, Fold, Header, Icon, SendDisc, Stat, Tool, TurnAgent } from "./Mock";
import { AGENTS, SpriteMark } from "./Sprite";
import { Words } from "./Words";

/** What any other agent does in its turn on the stage: an agent with no designed brand. */
const ANY_TURN: Turn = {
  agent: "generic",
  prompt: "Log each frame that runs late.",
  thought: "1.4 s",
  tool: { icon: "edit", verb: "Edited", object: "src/pacing.ts", add: 9, del: 1 },
  reply: "Each late frame now logs how late it ran and what held it up.",
  time: "19 s",
};

interface Entry {
  readonly id: AgentBrandId;
  /** The pill's words. */
  readonly label: string;
  /** What the window calls it. */
  readonly name: string;
  readonly turn: Turn;
  /** The turn before this one in the same session, fading out at the top of the transcript. */
  readonly earlier?: Turn;
}

/** The turn before `turn` in the handoff's session, or its last for a turn from outside it. */
function earlier(turn: Turn): Turn | undefined {
  const at = TURNS.indexOf(turn);
  return at === -1 ? TURNS.at(-1) : TURNS[at - 1];
}

/** The nine agents in brand order, each with its own turn from the handoff, then any ACP agent. */
const ENTRIES: readonly Entry[] = [
  ...AGENTS.map((id) => {
    const turn = TURNS.find((each) => each.agent === id) ?? ANY_TURN;
    const name = AGENT_BRANDS[id].name;
    return { id, label: name, name, turn, earlier: earlier(turn) };
  }),
  {
    id: "generic",
    label: "Any agent that speaks ACP",
    name: "Your agent",
    turn: ANY_TURN,
    earlier: earlier(ANY_TURN),
  },
];

/** How long each agent holds the stage before the next one takes it, in ms (Wabi's pace). */
const ADVANCE = 3200;

/** The words a screen reader hears for the stage: what the drawing shows. */
function caption({ name, turn, id }: Entry): string {
  const done = turn.tool.result ? `: ${turn.tool.result}` : "";
  const theme = id === "generic" ? "Ghost's own colours" : `${name}'s colours`;
  return `Ghost in ${theme}. ${name} ${turn.tool.verb.toLowerCase()} ${turn.tool.object}${done}, then answered: ${turn.reply}`;
}

/**
 * The window on the stage, drawn in HTML in the desktop's own measures (mock.css): the sidebar, the
 * open chat with one finished turn by the agent, and the message box waiting for the next. Its
 * colours are the agent's theme, set on the stage (base.css, [data-stage]); it is keyed by agent,
 * so each one arrives afresh. Decorative: the stage's caption says what it shows.
 */
function StageWindow({ entry }: { entry: Entry }) {
  const { id, name, turn, earlier } = entry;
  const branded = id !== "generic";
  return (
    <div className="hw sw" aria-hidden="true">
      <div className="hw-body">
        <div className="hw-side">
          <div className="hw-bar">
            <span className="hw-dots">
              <i />
              <i />
              <i />
            </span>
          </div>
          <p className="m-nav m-search">
            <Icon name="search" />
            Search
          </p>
          <p className="m-nav">
            <Icon name="new" />
            New chat
          </p>
          <p className="m-nav">
            <Icon name="sliders" />
            Customize
          </p>
          <p className="m-section">Projects</p>
          <p className="m-row m-project-name">
            <Icon name="folder" size={14} />
            Ghost
          </p>
          <p className="m-row m-chat is-open">
            <span className="m-row-title">Ship the frame pacing fix</span>
            <SpriteMark agent={id} size={14} />
          </p>
          <p className="m-row m-chat">
            <span className="m-row-title">Tighten the hero spacing</span>
            <span className="m-time">Tue</span>
          </p>
          <p className="m-row m-chat">
            <span className="m-row-title">Update the changelog</span>
            <span className="m-time">4m</span>
          </p>
          <div className="m-foot">
            <Logo size={28} />
            <span className="m-icon-button">
              <Icon name="settings" />
            </span>
          </div>
        </div>
        <div className="hw-main">
          <Header title="Ship the frame pacing fix" project="Ghost" />
          <div className="sw-transcript">
            {earlier ? (
              <>
                <p className="m-user sw-earlier">{earlier.prompt}</p>
                <p className="m-prose sw-earlier">{earlier.reply}</p>
              </>
            ) : null}
            <p className="m-user">{turn.prompt}</p>
            <div className="m-turn">
              <TurnAgent agent={id} name={branded ? undefined : name} />
              <Fold>Thought for {turn.thought}</Fold>
              <Tool icon={turn.tool.icon} verb={turn.tool.verb} object={turn.tool.object}>
                {turn.tool.result ? (
                  <span className="m-result">{turn.tool.result}</span>
                ) : (
                  <Stat add={turn.tool.add} del={turn.tool.del} />
                )}
              </Tool>
              <p className="m-prose">{turn.reply}</p>
              <Actions time={turn.time} />
            </div>
          </div>
          <div className="sw-next">
            <Composer
              agent={id}
              name={branded ? undefined : name}
              placeholder={`Message ${branded ? name : name.toLowerCase()}`}
              send={<SendDisc />}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Every agent Ghost runs, as Wabi shows its apps: a rail of tactile pills, each agent's mark beside
 * its name, over a stage that wears the chosen agent's own theme (the desktop's palettes,
 * themes.css) with the window inside it. Once scripts are in, the rail is a row of tabs that keeps
 * the chosen pill centred and the stage crossfades from one theme to the next; it moves on by
 * itself every few seconds while it is on screen, the tab is visible and motion is welcome, until
 * the visitor picks one. Without scripts the pills are a list of the agents and the stage shows
 * the first.
 */
export function Agents() {
  const [at, setAt] = useState(0);
  const [ready, setReady] = useState(false);
  /** The visitor chose: the rail stops moving on by itself. */
  const [chosen, setChosen] = useState(false);
  /** The pointer is on the rail or focus is in the section: the rail holds while they read. */
  const [holding, setHolding] = useState(false);
  const section = useRef<HTMLElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const centred = useRef(false);
  const reduced = useReducedMotion();
  const visible = usePageVisible();
  const inView = useInView(section, { threshold: 0.3 });

  useEffect(() => setReady(true), []);

  useEffect(() => {
    if (!ready || chosen || holding || reduced || !visible || !inView) return;
    const timer = window.setInterval(() => setAt((index) => (index + 1) % ENTRIES.length), ADVANCE);
    return () => window.clearInterval(timer);
  }, [ready, chosen, holding, reduced, visible, inView]);

  // The chosen pill stands in the rail's middle. The rail scrolls, never the page; the first
  // placing and a resize jump there, a new choice glides.
  useEffect(() => {
    if (!ready) return;
    const track = rail.current;
    if (!track) return;
    const place = (smooth: boolean) => {
      const pill = track.querySelector<HTMLElement>(`[data-index="${at}"]`);
      if (!pill) return;
      const left = pill.offsetLeft + pill.offsetWidth / 2 - track.clientWidth / 2;
      track.scrollTo({ left, behavior: smooth && !reduced ? "smooth" : "auto" });
    };
    place(centred.current);
    centred.current = true;
    const onResize = () => place(false);
    window.addEventListener("resize", onResize, { passive: true });
    return () => window.removeEventListener("resize", onResize);
  }, [at, ready, reduced]);

  const choose = (index: number, focus = false) => {
    setChosen(true);
    setAt(index);
    if (focus)
      rail.current?.querySelector<HTMLElement>(`[data-index="${index}"]`)?.focus({
        preventScroll: true,
      });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = ENTRIES.length - 1;
    const next =
      event.key === "ArrowRight"
        ? at === last
          ? 0
          : at + 1
        : event.key === "ArrowLeft"
          ? at === 0
            ? last
            : at - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    choose(next, true);
  };

  const entry = ENTRIES[at] ?? (ENTRIES[0] as Entry);

  return (
    <section
      className="section agents"
      id="agents"
      aria-labelledby="agents-title"
      ref={section}
      onFocus={() => setHolding(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHolding(false);
      }}
    >
      <div className="wrap">
        <Opener />
        <div className="center-head">
          <h2 id="agents-title" className="title" data-reveal="words">
            <Words text="Your agents." />{" "}
            <span className="tone">
              <Words text="Each one as it is." from={2} />
            </span>
          </h2>
          <p className="lead" data-reveal="soft" style={{ "--delay": "240ms" } as CSSProperties}>
            Each one runs through its own harness, with its own models and features, and Ghost has a
            theme in each one's colours.
          </p>
        </div>
      </div>
      {ready ? (
        <div
          className="rail"
          role="tablist"
          aria-label="Agents Ghost runs"
          ref={rail}
          onKeyDown={onKeyDown}
          onPointerEnter={() => setHolding(true)}
          onPointerLeave={() => setHolding(false)}
          onPointerDown={() => setChosen(true)}
          onWheel={() => setChosen(true)}
        >
          {ENTRIES.map((item, index) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`agent-tab-${item.id}`}
              className="rail-pill"
              data-index={index}
              aria-selected={index === at}
              aria-controls="agent-stage"
              tabIndex={index === at ? 0 : -1}
              onClick={() => choose(index)}
            >
              <RailMark entry={item} />
              <span className="rail-name">{item.label}</span>
            </button>
          ))}
        </div>
      ) : (
        <ul className="rail" aria-label="Agents Ghost runs">
          {ENTRIES.map((item, index) => (
            <li key={item.id} className="rail-pill" data-selected={index === at ? "" : undefined}>
              <RailMark entry={item} />
              <span className="rail-name">{item.label}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="wrap">
        <div className="stage" data-stage={entry.id} data-zone="" data-reveal="card">
          {ready ? (
            <div
              className="stage-panel"
              id="agent-stage"
              role="tabpanel"
              aria-labelledby={`agent-tab-${entry.id}`}
              // biome-ignore lint/a11y/noNoninteractiveTabindex: a tab panel with nothing focusable in it takes focus itself (WAI-ARIA tabs)
              tabIndex={0}
            >
              <p className="sr-only">{caption(entry)}</p>
              <StageWindow key={entry.id} entry={entry} />
            </div>
          ) : (
            <div className="stage-panel" id="agent-stage">
              <p className="sr-only">{caption(entry)}</p>
              <StageWindow key={entry.id} entry={entry} />
            </div>
          )}
          <span className="grain" aria-hidden="true" />
        </div>
      </div>
    </section>
  );
}

/** A pill's mark: the agent's own, or a plus for any agent that speaks ACP. */
function RailMark({ entry }: { entry: Entry }) {
  if (entry.id !== "generic") return <SpriteMark agent={entry.id} size={24} />;
  return (
    <span className="rail-plus" aria-hidden="true">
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
  );
}
