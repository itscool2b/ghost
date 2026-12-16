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

/** Back fold and dog-ear. The two ends meet behind the sculpture. */
export function Fold() {
  return (
    <>
      <Sheet name="fold large-sheet" size="1216 460">
        <g className="paper-tail">
          <Trace d="M1256 41C1126 40 1027 113 991 86C949 55 1066 16 1098 51C1139 97 1062 141 978 187L871 239" />
          <Trace d="M1254 123C1174 108 1074 186 1018 155C929 105 937 60 1002 41C1107 11 1157 86 1119 154C1090 204 1022 222 935 265" />
          <path className="dry" d="M1001 41q-70 23-28 76M1113 159q31-50 0-90M1173 64q38-16 98-17" />
          <Punches d="M1262 51C1133 50 1025 125 988 96M1107 152Q1080 196 956 244" />
          <path className="crease" d="M1168 57l7 76M1023 99l26 60" />
          <Hatch x={999} y={104} n={14} dx={3} dy={0} length={11} />
        </g>
        <g className="paper-front">
          <path
            className="stock"
            d="M926 193C783 240 669 261 651 330C633 399 782 378 862 396L1132 468L1199 418C1018 334 761 331 736 303C711 275 875 252 942 220"
          />
          <Trace d="M926 193C783 240 669 261 651 330C633 399 782 378 862 396L1132 468M942 220C875 252 711 275 736 303C761 331 1018 334 1199 418" />
          <Trace d="M657 355C681 382 753 348 764 318M662 308Q695 282 734 291M708 368L729 345" />
          <path
            className="dry"
            d="M645 325q-9 31 41 44M745 309q26 19 140 29M816 382q98 14 230 55M796 238l32-7"
          />
          <Hatch x={678} y={359} n={16} dx={4} dy={-2} length={16} />
          <Punches d="M894 212C753 254 673 274 660 331C649 380 783 371 863 387L1141 460M770 331Q1024 361 1175 417" />
          <path className="crease" d="M840 335l-18 52M1025 364l-42 63" />
          <path d="M946 365l-11 7 7 10m29-12 7 9-11 4m-6-19-13 22M823 349l-30-4m-13-3-4-1M866 358l38 8M863 364l20 5" />
        </g>
      </Sheet>
      <Sheet name="fold small-sheet" size="350 172">
        <Trace d="M363 9C281 13 236 41 248 53C258 63 305 41 313 50C330 70 207 97 190 124C174 150 230 137 296 174M368 42C295 43 286 79 252 59C226 43 272 23 307 37C387 70 244 99 233 120Q226 130 362 158" />
        <Punches d="M355 17Q256 27 252 47M305 69C261 93 188 113 197 130Q203 136 251 149" />
        <Hatch x={202} y={129} n={6} length={9} />
        <path d="M260 134l-10 22M323 41q27 18-4 40" className="dry" />
      </Sheet>
    </>
  );
}

export function Feed() {
  return (
    <Sheet name="feed" size="560 184">
      <Trace d="M4 88Q102 98 165 61T282 48C324 81 229 100 219 61Q209 10 338 60L493 121Q542 136 551 163M4 98Q113 117 171 96T280 62C301 43 246 37 235 55C212 98 421 127 461 181" />
      <Punches d="M13 94Q116 105 179 77M283 80Q423 141 464 172M329 64L488 126" />
      <path className="crease" d="M129 77l11 25M396 82l-34 34" />
      <Hatch x={242} y={74} n={6} dx={4} dy={1} length={11} />
    </Sheet>
  );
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

export function Tear({ footer = false }: { footer?: boolean }) {
  return (
    <div className={footer ? "perforation foot-tear" : "perforation"} aria-hidden="true">
      <Sheet name="large-sheet" size="1216 144">
        <Trace d="M1 72Q461 69 535 72L568 69L575 73L591 69L597 71L605 66L626 64L674 58L703 62L750 51Q957 44 1215 6" />
        <g className="loose">
          <Trace d="M3 82L560 83L569 78L577 82L588 76L605 80L645 77Q780 82 881 123Q793 79 874 72L1216 57M883 124Q955 134 1216 88" />
          <Punches d="M5 96H518M901 115L1210 77" />
          <Hatch x={832} y={91} n={7} dx={6} dy={4} length={14} />
        </g>
        <Punches d="M12 55L516 54M775 38L1178 2" />
      </Sheet>
      <Sheet name="small-sheet" size="350 72">
        <Trace d="M0 22L138 21l12-4 7 4 23-6L344 4M0 32H158Q250 40 299 68Q241 25 347 27" />
        <Punches d="M8 43h130M175 5H310" />
      </Sheet>
    </div>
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
