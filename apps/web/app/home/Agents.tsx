import { AGENT_BRANDS, type AgentBrandId } from "@ghost/ui";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { useInView, usePageVisible, useReducedMotion } from "../motion";
import { TURNS, type Turn } from "./HeroWindow";
import { Actions, Composer, Fold, Header, SendDisc, Stat, Tool, TurnAgent } from "./Mock";
import { AGENTS, SpriteMark } from "./Sprite";
import { Words } from "./Words";

/** What any other agent does in its turn: an agent with no designed brand. */
const ANY_TURN: Turn = {
  agent: "generic",
  prompt: "Log each frame that runs late.",
  thought: "1.4 s",
  tool: { icon: "edit", verb: "Edited", object: "src/pacing.ts", add: 9, del: 1 },
  reply: "Each late frame now logs how late it ran and what held it up.",
  time: "19 s",
};

/** Each theme's colours in words, as its swatch in the app's settings would be described. */
const COLOURS: Record<AgentBrandId, string> = {
  "claude-code": "Warm graphite and terracotta",
  codex: "Cool slate and ice",
  pi: "Charcoal and amber",
  antigravity: "Indigo night and lavender",
  cursor: "Ink and periwinkle",
  grok: "Graphite and bone",
  opencode: "Green black and phosphor",
  "oh-my-pi": "Plum and hot pink",
  hermes: "Warm black and gold",
  generic: "Ghost's own black and white",
};

interface Entry {
  readonly id: AgentBrandId;
  /** The band's words. */
  readonly label: string;
  /** What the chat calls it. */
  readonly name: string;
  readonly turn: Turn;
}

/** The nine agents in brand order, each with its own turn from the opening's session, then any. */
const ENTRIES: readonly Entry[] = [
  ...AGENTS.map((id) => {
    const name = AGENT_BRANDS[id].name;
    return { id, label: name, name, turn: TURNS.find((each) => each.agent === id) ?? ANY_TURN };
  }),
  { id: "generic", label: "Any agent that speaks ACP", name: "Your agent", turn: ANY_TURN },
];

/** How long each agent's band stays open before the next one opens, in ms (Wabi's pace). */
const ADVANCE = 3400;

const WIDE = "(min-width: 1024px)";

/** A band's mark: the agent's own, or a plus for any agent that speaks ACP. */
function Mark({ agent }: { agent: AgentBrandId }) {
  if (agent !== "generic") return <SpriteMark agent={agent} size={24} />;
  return (
    <span className="hue-plus" aria-hidden="true">
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
        <path d="M6 1.5v9M1.5 6h9" fill="none" stroke="currentColor" strokeWidth="1.4" />
      </svg>
    </span>
  );
}

/**
 * The open chat as the app draws it (mock.css), in the agent's own theme (the band sets it): the
 * chat's bar, one finished turn by the agent, and the message box waiting for the next. Decorative:
 * the band's words say whose colours they are.
 */
function Pane({ entry }: { entry: Entry }) {
  const { id, name, turn } = entry;
  const branded = id !== "generic";
  return (
    <div className="hw sw" aria-hidden="true">
      <div className="hw-main">
        <Header title="Ship the frame pacing fix" project="Ghost" />
        <div className="sw-transcript">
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
  );
}

/**
 * Every agent Ghost runs, as a spectrum: ten bands side by side, each a card in its agent's own
 * theme as the app wears it (the desktop's palettes, themes.css), with the agent's mark and name
 * on it and a spot of the theme's one colour. One band is open, and shows the app's chat in that
 * theme; the rest stand closed beside it like the spines of books. The bands are disclosures that keep one open, so the strip works without
 * scripts. Once they are in, on a wide screen, the band under the pointer opens, and while nobody
 * is choosing the strip opens the next one by itself every few seconds, as long as it is on screen,
 * the tab is visible and motion is welcome. On narrow screens the bands lie one over another, an
 * accordion.
 */
export function Agents() {
  const [at, setAt] = useState(0);
  const [wide, setWide] = useState(false);
  /** The visitor chose: the strip stops opening bands by itself. */
  const [chosen, setChosen] = useState(false);
  /** The pointer is on the strip: it holds while they look. */
  const [over, setOver] = useState(false);
  /** Focus is in the strip: it holds for the keyboard too, wherever the pointer was left. */
  const [within, setWithin] = useState(false);
  const held = over || within;
  const strip = useRef<HTMLUListElement>(null);
  const reduced = useReducedMotion();
  const visible = usePageVisible();
  const inView = useInView(strip, { threshold: 0.4 });

  useEffect(() => {
    const media = window.matchMedia(WIDE);
    const update = () => setWide(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  // Side by side, the strip always has a band open: one closed on a narrow screen opens again.
  useEffect(() => {
    if (wide) setAt((index) => Math.max(index, 0));
  }, [wide]);

  useEffect(() => {
    if (!wide || chosen || held || reduced || !visible || !inView) return;
    const timer = window.setInterval(() => setAt((index) => (index + 1) % ENTRIES.length), ADVANCE);
    return () => window.clearInterval(timer);
  }, [wide, chosen, held, reduced, visible, inView]);

  return (
    <section className="section agents" id="agents" aria-labelledby="agents-title">
      <div className="wrap">
        <div className="section-head">
          <h2 id="agents-title" className="title" data-reveal="words">
            <Words text="Your agents." />{" "}
            <span className="title-line">
              <Words text="Each one as it is." from={2} />
            </span>
          </h2>
          <p className="lead" data-reveal="soft" style={{ "--delay": "240ms" } as CSSProperties}>
            Each one runs through its own harness, with its own models and features, and Ghost has a
            theme in each one's colours.
          </p>
        </div>
        <ul
          className="spectrum"
          aria-label="Agents Ghost runs"
          ref={strip}
          onPointerEnter={() => setOver(true)}
          onPointerLeave={() => setOver(false)}
          onFocus={() => setWithin(true)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setWithin(false);
          }}
        >
          {ENTRIES.map((entry, index) => (
            <li
              key={entry.id}
              className="hue themed"
              data-stage={entry.id}
              data-reveal="card"
              style={{ "--delay": `${index * 55}ms` } as CSSProperties}
              onPointerEnter={(event) => {
                if (wide && event.pointerType === "mouse") setAt(index);
              }}
            >
              <details
                name="agent"
                open={index === at}
                onToggle={(event) => {
                  if (event.currentTarget.open) setAt(index);
                  else setAt((open) => (open === index ? -1 : open));
                }}
              >
                {/* biome-ignore lint/a11y/noStaticElementInteractions: a summary is its disclosure's own button. */}
                <summary
                  className="hue-head"
                  onClick={(event) => {
                    setChosen(true);
                    // Side by side, the strip always has a band open: the open one stays open.
                    if (event.currentTarget.parentElement?.hasAttribute("open") && wide)
                      event.preventDefault();
                  }}
                >
                  <Mark agent={entry.id} />
                  <span className="hue-name">{entry.label}</span>
                  <i className="spot" aria-hidden="true" />
                </summary>
                <div className="hue-body">
                  <p className="hue-colours">
                    <i className="spot" aria-hidden="true" />
                    {COLOURS[entry.id]}
                  </p>
                  <div className="hue-art">
                    <Pane entry={entry} />
                  </div>
                </div>
              </details>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
