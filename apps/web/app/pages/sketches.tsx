import type { CSSProperties } from "react";
import { boxPath, ringPath } from "../home/lines";
import { Boil, LineWing } from "../ui";

/*
 * The inner pages' drawings made by hand (ui.tsx, Boil), standing beside a page's title in the
 * page's white line, as the home page's stand beside its words. Each needs the wing's symbol on
 * its page (home/Sprite.tsx, WingSprite). Decorative: the title says what the page is.
 */

const step = (index: number) => ({ "--i": index }) as CSSProperties;

/** Ghost on its way down to your computer: the wing over an arrow into a tray. */
export function DownloadSketch() {
  return (
    <div className="install-art">
      <span data-model="download" />
      <Boil
        id="boil-download"
        className="sketch download-sketch"
        viewBox="0 0 208 148"
        wobble={3}
        grain={0.06}
      >
        <g className="drawn-mark" style={step(0)}>
          <LineWing x={44} y={4} width={120} />
        </g>
        <g style={step(2)}>
          <path
            pathLength={1}
            d="M61 63Q58 107 71 127H141Q131 92 144 63M69 73l-1 8m0 9 1 9m1 9 3 11M134 74v8m-3 9v9m2 9 2 9"
          />
          <path className="dash" d="M104 64v34" />
          <path d="M93 91l11 11 11-11" pathLength={1} />
        </g>
        <g style={step(3)}>
          <path d="M44 112v18a10 10 0 0 0 10 10h100a10 10 0 0 0 10-10v-18" pathLength={1} />
        </g>
      </Boil>
    </div>
  );
}

/** A new leaf lifted out of the open book, the wing just turning it over the spine. */
export function ChangelogSketch() {
  return (
    <Boil
      id="boil-changelog"
      className="sketch changelog-sketch"
      viewBox="0 0 208 148"
      wobble={3}
      grain={0.06}
    >
      <g style={step(0)}>
        <path
          d="M104 74Q70 54 25 66L16 126Q63 116 104 135Q146 115 192 126L183 66Q159 60 139 64"
          pathLength={1}
        />
        <path d="M16 78 8 133Q58 124 104 142Q150 124 200 133L192 78" pathLength={1} />
      </g>
      <g style={step(1)}>
        <path d="M39 80Q56 76 78 82M37 91Q63 86 87 96M35 102Q47 99 61 101" pathLength={1} />
        <path d="M143 80Q156 77 169 80M143 91Q157 88 171 91M142 102L155 101" pathLength={1} />
      </g>
      <g className="leaf" style={step(2)}>
        <path d="M104 135V74Q119 52 119 37Q146 77 133 111Q116 120 104 135Z" pathLength={1} />
        <path className="dash" d="M177 52Q165 29 139 30" />
      </g>
      <g style={step(3)}>
        <LineWing x={42} y={5} width={92} />
      </g>
    </Boil>
  );
}

/** Where each connection comes down from the relay, and the spot that lights where it lands. */
const LINKS: readonly { d: string; cx: number; cy: number }[] = [
  { d: "M132 44C100 60 50 72 34 104", cx: 34, cy: 108 },
  { d: "M142 46C128 66 100 86 92 108", cx: 92, cy: 112 },
  { d: "M150 48v62", cx: 150, cy: 115 },
  { d: "M158 46C172 66 200 86 208 104", cx: 208, cy: 108 },
  { d: "M168 44C200 60 250 72 266 110", cx: 266, cy: 114 },
];

/**
 * More remote connections: the relay, which is the wing, with a line down to each thing connected
 * through it, a phone, an assistant, an automation on its clock, another phone and a computer,
 * each lit where its line lands.
 */
export function ConnectionsSketch() {
  return (
    <div className="connect-art">
      <span data-model="relay" />
      <Boil
        id="boil-plus"
        className="sketch plus-sketch"
        viewBox="0 0 300 168"
        wobble={3}
        grain={0.06}
      >
        <g className="drawn-mark" style={step(0)}>
          <LineWing x={106} y={4} width={88} />
        </g>
        <g className="routes">
          {LINKS.map(({ cx, cy }, i) =>
            [-2, -1, 0, 1, 2].map((k) => (
              <path
                key={cx * 10 + k}
                style={step(k === 0 && i < 2 ? 0 : 2 + i)}
                pathLength={1}
                d={`M${148 + k * 3} 44 Q${cx + k * 7} 75 ${cx + k * 2} ${cy - 5}`}
              />
            )),
          )}
        </g>
        <g style={step(3)}>
          <path d={boxPath(23, 116, 22, 40, 5.5)} pathLength={1} />
          <path d="M30.5 149h7" pathLength={1} />
          <path d={boxPath(78, 122, 28, 24, 8)} pathLength={1} />
          <path d="M87 132v4M97 132v4" pathLength={1} />
        </g>
        <g style={step(4)}>
          <path d={ringPath(150, 138, 15)} pathLength={1} />
          <path d="M150 129v9l6 4" pathLength={1} />
        </g>
        <g style={step(5)}>
          <path d={boxPath(197, 116, 22, 40, 5.5)} pathLength={1} />
          <path d="M204.5 149h7" pathLength={1} />
          <path d={boxPath(250, 122, 32, 22, 3.5)} pathLength={1} />
          <path d="M244 150h44" pathLength={1} />
        </g>
        {LINKS.map((link, index) => (
          <path
            key={link.d}
            className="dot live"
            d={ringPath(link.cx, link.cy, 3.5)}
            style={step(6 + index)}
          />
        ))}
      </Boil>
    </div>
  );
}
