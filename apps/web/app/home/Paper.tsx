import type { ReactNode } from "react";
import { Boil } from "../ui";
import { ringPath } from "./lines";

/** The feeder's holes are two strokes on one path. Keeping the holes in a single stroke
 * lets the rollers move the whole run of paper by one pitch without redrawing its shape. */
export function Punches({ d }: { d: string }) {
  return (
    <g className="punches">
      <path d={d} />
      <path d={d} />
    </g>
  );
}

/** Large drawings keep the moving ink separate from the held Boil takes.
 * Only a small detail needs the displacement filter. */
export function Sheet({
  name,
  size,
  children,
}: {
  name: string;
  size: string;
  children: ReactNode;
}) {
  return (
    <svg
      className={`sheet ${name}`}
      viewBox={`0 0 ${size}`}
      aria-hidden="true"
      focusable="false"
      data-reveal=""
      data-zone=""
    >
      {children}
    </svg>
  );
}

export function Trace({ d }: { d: string }) {
  return <path d={d} className="trace" pathLength={1} />;
}

export function Hatch({
  x,
  y,
  n,
  dx = 5,
  dy = 0,
  length = 16,
}: {
  x: number;
  y: number;
  n: number;
  dx?: number;
  dy?: number;
  length?: number;
}) {
  let lines = "";
  for (let i = 0; i < n; i++)
    lines += `M${x + dx * i} ${y + dy * i}l${length} ${-length / 2 + (i % 3)}`;
  return <path d={lines} className="hatch" />;
}

const details = {
  fork: [
    "M20 100C102 98 109 103 142 100S199 24 237 32H325M143 101L320 99M137 102C182 102 190 166 236 168H325",
    "M23 110q126 14 165-3M145 109q33 62 95 65M145 91q27-75 88-65",
    "M248 18h49m-49 5h20m-38 61h47m-47 6h63m-37 60h32m-32 6h49",
  ],
  ledger: [
    "M53 39L285 9L306 160L75 183ZM66 53L298 25L313 174L81 189Z",
    "M87 67l118-14m-115 34 166-19m-162 39 87-10m-83 30 145-17m-140 33 46-6",
    "M227 31l4 26 13-13 13 10-4-27M251 179l19-45 38-8M270 134l38 18",
  ],
  keys: [
    "M-8 73L79 74C102 69 93 34 135 34C181 34 188 86 150 101Q122 109 107 92L2 93M24 96v15h13V95m14-2v11h13V91",
    "M126 64c-2 17 18 18 23 8s-4-22-15-19q-9 3-8 11M184 70h138M185 89h134",
    "M213 62l38-24 42 2 6 46-41 5-44-19zM270 51l3 23m8-24 2 23",
  ],
  gate: [
    "M0 70H85M1 89H90M229 69l96-1M225 88h97M88 134L86 36L108 34L106 132ZM207 132V34H230L228 134Z",
    "M111 46L180 9L178 91L108 118M114 54l58-33-2 64-56 23ZM147 77l17-7M199 66l-9 0m11 14-12 1",
    "M71 141h47m76-2 48 1M161 62v17",
  ],
  sealed: [
    "M0 69H98M0 89H97M217 69Q280 68 315 74M219 89H318M97 57l117-3 2 82-116 4z",
    "M119 54C114 -9 197 -8 193 54M132 53C132 9 183 10 179 54",
    "M156 78c13-2 14 14 6 18l4 15h-17l4-15q-14-9 3-18M105 120l10-8m-9 17 18-14m-10 17 19-15",
  ],
} as const;

export function Detail({ name }: { name: keyof typeof details }) {
  const project = name === "fork" || name === "ledger";
  return (
    <Boil
      id={`detail-${name}`}
      className={`detail ${name}`}
      viewBox={project ? "0 0 360 196" : "0 0 320 156"}
      wobble={2.5}
      grain={0.11}
    >
      {details[name].map((d) => (
        <path key={d} d={d} pathLength={1} />
      ))}
      {name === "fork" &&
        [32, 99, 168].map((y) => <path key={y} d={ringPath(326, y, 6)} pathLength={1} />)}
      {name === "ledger" && <Hatch x={257} y={167} n={6} dx={5} dy={-3} length={12} />}
      {!project && (
        <Punches
          d={
            name === "sealed"
              ? "M7 79H90M226 78H314"
              : name === "gate"
                ? "M3 79H79M239 79H314"
                : "M4 84H89M188 80H310"
          }
        />
      )}
    </Boil>
  );
}

export function Break() {
  return (
    <Sheet name="break" size="480 256">
      <Trace d="M-4 57Q74 38 152 95L166 81L160 114L133 107L144 135L126 145L131 164Q65 123 2 144M482 215Q360 226 277 152L281 134L294 137L288 103L308 107L315 75Q388 130 479 121" />
      <Punches d="M2 73Q68 54 139 103M305 152Q366 205 470 197" />
      <Hatch x={310} y={131} n={15} dx={5} dy={3} />
    </Sheet>
  );
}
