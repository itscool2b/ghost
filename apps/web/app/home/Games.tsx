import type { CSSProperties } from "react";
import { Boil, LineWing } from "../ui";
import { boxPath, ringPath } from "./lines";
import { Words } from "./Words";

const WAYS: readonly { title: string; text: string }[] = [
  {
    title: "Step through a jump",
    text: "Time stops while your agent thinks. Each step returns a strip of frames so it can see where the landing went wrong.",
  },
  {
    title: "Point at what is wrong",
    text: "Freeze the game, click the thing, write a note. Your agent gets that object with its scene and its script.",
  },
  {
    title: "Your run, played again",
    text: "Send the last 15 seconds. Your agent plays the same run frame for frame, finds the bug, and plays it again to check the fix.",
  },
];

/** The wing as the game's player, `width` wide. */
function Player({
  x,
  y,
  width,
  faded = false,
}: {
  x: number;
  y: number;
  width: number;
  faded?: boolean;
}) {
  return (
    <LineWing
      href="#skyhop-player"
      x={x}
      y={y}
      width={width}
      className={faded ? "faded" : undefined}
    />
  );
}

/** The strip's four frames, each a step of the jump: where the player stands in it. */
const FRAMES: readonly { dx: number; y: number }[] = [
  { dx: 14, y: 344 },
  { dx: 34, y: 329 },
  { dx: 52, y: 314 },
  { dx: 80, y: 322 },
];

/**
 * The Game pane, drawn by hand: Skyhop frozen while the agent plays, the player picked out
 * mid-jump with where it has been, and under it the strip of pictures an agent gets back from one
 * action, the jump in four frames. The words are set crisp over the boiling line; on a phone,
 * where they would be specks, they and the boxes that hold them (.label) are left out.
 */
function GameDrawing() {
  return (
    <Boil
      id="boil-game"
      className="scene-drawing"
      viewBox="0 0 560 412"
      wobble={4}
      grain={0.05}
      over={
        <>
          <text x="80" y="37.5" className="ink">
            Skyhop
          </text>
          <text x="354" y="37">
            Frozen while the agent plays
          </text>
          <text x="252" y="85.5" textAnchor="middle" className="ink">
            Player
          </text>
          <text x="16" y="402">
            Held Right for half a second, then Jump
          </text>
        </>
      }
    >
      <g style={{ "--i": 0 } as CSSProperties}>
        <path d={boxPath(16, 16, 528, 268, 14)} pathLength={1} />
        <path d="M16 50H544" pathLength={1} />
      </g>
      <g style={{ "--i": 1 } as CSSProperties}>
        <path d={ringPath(36, 33, 3.5)} pathLength={1} />
        <path d={ringPath(50, 33, 3.5)} pathLength={1} />
        <path d={ringPath(64, 33, 3.5)} pathLength={1} />
        <path className="label" d={boxPath(330, 23, 198, 20, 10)} pathLength={1} />
        <path className="label" d="M341 29.5v8M345.5 29.5v8" pathLength={1} />
      </g>
      <g style={{ "--i": 2 } as CSSProperties}>
        <path stroke="var(--c-lavender)" d="M468 69a28 28 0 1 1 -1 0Z" pathLength={1} />
        <path d="M118 84v10M113 89h10" pathLength={1} />
        <path d="M300 72v8M296 76h8" pathLength={1} />
        <path d="M398 138v8M394 142h8" pathLength={1} />
        <path d="M214 120v6M211 123h6" pathLength={1} />
      </g>
      <g style={{ "--i": 3 } as CSSProperties}>
        <g stroke="var(--c-lavender)" className="faded">
          <path
            d="M16 187L49 157 64 165 98 129 128 158 138 154 174 191 210 177 284 223 335 206 370 229 408 218 473 159 488 170 507 152 544 192"
            pathLength={1}
          />
          <path
            d="M16 207L50 172 65 180 98 142 127 173 139 168 175 205 212 192 284 237 336 222 370 240 410 230 473 173 488 185 507 166 544 206"
            pathLength={1}
          />
        </g>
        <path
          stroke="var(--s-green)"
          d="M325 113l5 9-5 9-5-9ZM363 138l5 9-5 9-5-9ZM334 180h118"
          pathLength={1}
        />
        <path d="M431 180v-43" pathLength={1} />
        <path className="fill" color="var(--c-pink)" d="M431 137h25l-6 6 6 6h-25Z" />
        <path d="M16 246H544" pathLength={1} />
        <path d="M58 246l4-7 3 7M70 246l3-5 3 5M188 246l3-5 3 5M486 246l4-7 3 7" pathLength={1} />
        <path d={boxPath(334, 180, 118, 14, 4)} pathLength={1} />
        <path
          d="M346 194l8-14M362 194l8-14M378 194l8-14M394 194l8-14M410 194l8-14M426 194l8-14"
          pathLength={1}
        />
      </g>
      <g style={{ "--i": 4 } as CSSProperties}>
        <path className="dash" d="M92 240Q210 30 392 178" />
        <Player x={93} y={183} width={56} faded />
        <Player x={135} y={138} width={56} faded />
        <Player x={183} y={111} width={56} faded />
      </g>
      <g style={{ "--i": 5 } as CSSProperties}>
        <Player x={235} y={105} width={56} />
        <path className="dash" d={boxPath(225, 96, 76, 42, 8)} />
        <path className="label" d={boxPath(225, 72, 54, 19, 9.5)} pathLength={1} />
      </g>
      {FRAMES.map((frame, index) => {
        const x = 16 + index * 135;
        return (
          <g key={x} style={{ "--i": 6 + index } as CSSProperties}>
            <path d={boxPath(x, 300, 123, 72, 8)} pathLength={1} />
            <path d={`M${x + 10} 356h103`} pathLength={1} />
            <path d={boxPath(x + 72, 334, 40, 7, 2.5)} pathLength={1} />
            <Player x={x + frame.dx} y={frame.y} width={26} />
          </g>
        );
      })}
    </Boil>
  );
}

/**
 * Games, a part of its own: the heading, a grey paragraph and three plain statements beside the
 * Game pane drawn by hand, standing on the page in its white line and boiling while it is on
 * screen. The drawing is an illustration of a supported state, hidden from assistive technology.
 */
export function Games() {
  return (
    <section className="section scene games" id="games" aria-labelledby="games-title">
      <div className="wrap scene-grid">
        <div className="scene-text">
          <h2 id="games-title" className="title" data-reveal="words">
            <Words text="Play it back." />{" "}
            <span className="title-line">
              <Words text="Frame by frame." from={3} />
            </span>
          </h2>
          <p className="lead" data-reveal="soft" style={{ "--delay": "240ms" } as CSSProperties}>
            Play a Godot or web game beside your chat. Let your agent run the same scene and inspect
            each frame. Unity, Unreal and Roblox connect through their own tools.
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
        <div className="scene-art" data-model="game">
          <GameDrawing />
        </div>
        <button
          type="button"
          className="btn btn-quiet replay"
          onClick={(event) =>
            event.currentTarget.previousElementSibling?.dispatchEvent(new Event("replay"))
          }
        >
          <svg
            viewBox="0 0 20 20"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M4 8a6.5 6.5 0 1 1 .5 5M4 3.5V8h4.5" />
          </svg>
          Replay jump
        </button>
      </div>
    </section>
  );
}
