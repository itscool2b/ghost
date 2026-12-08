import type { AgentBrandId } from "@ghost/ui";
import type { CSSProperties } from "react";
import { Boil } from "../ui";
import { boxPath, ringPath } from "./lines";
import { Words } from "./Words";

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

/** The pairing code's modules outside its three corner squares: [column, row] on a 7 by 7 grid. */
const MODULES: readonly (readonly [number, number])[] = [
  [3, 0],
  [3, 2],
  [0, 3],
  [2, 3],
  [3, 3],
  [5, 3],
  [6, 3],
  [4, 4],
  [6, 4],
  [3, 5],
  [5, 5],
  [3, 6],
  [4, 6],
  [6, 6],
];

/** The code's corner, a step of the grid and where it stands on the laptop's screen. */
const CODE = { x: 88, y: 214, step: 11 };

/** The phone's chats, as the remote page lists them: whose, how long its lines run, and how it is. */
const CHATS: readonly {
  agent: AgentBrandId;
  title: number;
  under: number;
  state: "needs" | "working" | "done";
}[] = [
  { agent: "claude-code", title: 76, under: 46, state: "needs" },
  { agent: "codex", title: 62, under: 52, state: "working" },
  { agent: "pi", title: 70, under: 40, state: "done" },
  { agent: "grok", title: 58, under: 48, state: "done" },
];

/** The way out from this computer to the relay, and on from the relay to the phone. */
const LEGS = ["M150 180C162 118 206 74 244 58", "M332 58C362 68 372 104 372 148"] as const;

/**
 * Remote access, drawn by hand: this computer showing the pairing code, the way out to the relay
 * (the wing) and on to the phone, which lists this computer's chats; a lock on the way, since the
 * relay passes the session along without reading it. While it is on screen a message runs the way
 * out and on, crisp over the boiling line. On a phone, where its words would be specks, they are
 * left out (home.css).
 */
function RemoteDrawing() {
  return (
    <Boil
      id="boil-remote"
      className="scene-drawing"
      viewBox="0 0 560 412"
      wobble={4}
      grain={0.05}
      over={
        <>
          {LEGS.map((d) => (
            <path key={d} className="packet-run" d={d} pathLength={1} />
          ))}
          <text x="396" y="96" className="ink">
            This computer
          </text>
          <text x="406" y="113">
            Connected
          </text>
          <path className="live label" d={ringPath(399, 109, 3)} />
          {CHATS.map((chat, index) => (
            <path
              key={chat.agent}
              className="accent"
              data-stage={chat.agent}
              d={ringPath(404, 146 + index * 44, 4.5)}
            />
          ))}
          <path className="needs" d={ringPath(520, 146, 3.5)} />
          <text x="126" y="370" textAnchor="middle">
            Your computer
          </text>
          <text x="288" y="92" textAnchor="middle">
            Relay
          </text>
          <text x="458" y="380" textAnchor="middle">
            Your phone
          </text>
        </>
      }
    >
      <g style={{ "--i": 0 } as CSSProperties}>
        <path d={boxPath(24, 184, 204, 136, 10)} pathLength={1} />
        <path d="M8 326h236l-12 14H20Z" pathLength={1} />
        <path d="M104 326v3h44v-3" pathLength={1} />
      </g>
      <g style={{ "--i": 1 } as CSSProperties}>
        {[
          [0, 0],
          [4, 0],
          [0, 4],
        ].map(([column = 0, row = 0]) => {
          const x = CODE.x + column * CODE.step;
          const y = CODE.y + row * CODE.step;
          return (
            <g key={`${column}-${row}`}>
              <path d={boxPath(x, y, CODE.step * 3, CODE.step * 3, 4)} pathLength={1} />
              <path
                className="fill"
                d={boxPath(x + CODE.step, y + CODE.step, CODE.step, CODE.step, 2)}
                pathLength={1}
              />
            </g>
          );
        })}
        {MODULES.map(([column, row]) => (
          <path
            key={`${column}-${row}`}
            className="fill"
            d={boxPath(
              CODE.x + column * CODE.step + 1.5,
              CODE.y + row * CODE.step + 1.5,
              CODE.step - 3,
              CODE.step - 3,
              1.5,
            )}
            pathLength={1}
          />
        ))}
      </g>
      <g style={{ "--i": 2 } as CSSProperties}>
        {LEGS.map((d) => (
          <path key={d} className="dash" d={d} />
        ))}
        <path d={boxPath(352, 96, 16, 12, 3)} pathLength={1} />
        <path d="M355 96v-3.5a5 5 0 0 1 10 0V96" pathLength={1} />
      </g>
      <g style={{ "--i": 3 } as CSSProperties}>
        <use
          href="#wing-line"
          x={250}
          y={36}
          width={76}
          height={(76 * 440) / 1044}
          style={
            { strokeWidth: `calc(var(--line) * ${(1044 / 76).toFixed(2)}px)` } as CSSProperties
          }
        />
      </g>
      <g style={{ "--i": 4 } as CSSProperties}>
        <path d={boxPath(380, 52, 156, 300, 26)} pathLength={1} />
        <path d="M438 68h40" pathLength={1} />
      </g>
      {CHATS.map((chat, index) => {
        const y = 132 + index * 44;
        return (
          <g key={chat.agent} style={{ "--i": 5 + index } as CSSProperties}>
            <path d={ringPath(404, y + 14, 10)} pathLength={1} />
            <path d={`M422 ${y + 9}h${chat.title}`} pathLength={1} />
            <path className="soft" d={`M422 ${y + 20}h${chat.under}`} pathLength={1} />
            {chat.state === "working" ? (
              <path d={ringPath(520, y + 14, 4.5)} pathLength={1} />
            ) : chat.state === "done" ? (
              <path d={`M515 ${y + 14}l3.5 3.5 6.5-7`} pathLength={1} />
            ) : null}
          </g>
        );
      })}
      <g style={{ "--i": 9 } as CSSProperties}>
        <path d={boxPath(394, 310, 128, 28, 14)} pathLength={1} />
        <path d={ringPath(507, 324, 9)} pathLength={1} />
        <path d="M507 328v-8M503.5 323.5 507 320l3.5 3.5" pathLength={1} />
      </g>
    </Boil>
  );
}

/**
 * Ghost from somewhere else, a part of its own: the drawing first, in black on a plate of green,
 * then the heading, a grey
 * paragraph that says what remote access needs, and three plain statements. The drawing is an
 * illustration of a supported state, hidden from assistive technology.
 */
export function Away() {
  return (
    <section className="section scene away" id="remote" aria-labelledby="away-title">
      <div className="wrap scene-grid" data-flip="">
        <div className="scene-text">
          <h2 id="away-title" className="title" data-reveal="words">
            <Words text="From anywhere." />{" "}
            <span className="title-line">
              <Words text="Your phone, or your own assistant." from={2} />
            </span>
          </h2>
          <p className="lead" data-reveal="soft" style={{ "--delay": "240ms" } as CSSProperties}>
            The work happens on your computer. See how it is going, answer a question or start the
            next thing from wherever you are. Remote access needs a free Ghost account, made in the
            app.
          </p>
          <ul className="spec">
            {WAYS.map((way, index) => (
              <li
                key={way.title}
                data-reveal="soft"
                style={{ "--delay": `${320 + index * 90}ms` } as CSSProperties}
              >
                <h3>{way.title}</h3>
                <p>{way.text}</p>
              </li>
            ))}
          </ul>
        </div>
        <div className="scene-art plate" data-stage="opencode" data-reveal="card" data-scroll="">
          <RemoteDrawing />
        </div>
      </div>
    </section>
  );
}
