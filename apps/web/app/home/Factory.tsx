import { LineWing } from "../ui";
import { Hatch, Punches, Sheet, Trace } from "./Paper";
import { Shot } from "./Shot";

/** A single index mark on a roller makes even a short turn readable. */
function Roller({ x, y, r = 28 }: { x: number; y: number; r?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${r / 28})`}>
      <g className="roller">
        <circle className="stock" r="26" />
        <circle r="21" className="dry" />
        <circle r="6" />
        <path d="M0-21V-11" />
      </g>
    </g>
  );
}

function Intake() {
  return (
    <g className="intake">
      <path d="M38 110L43 70Q49 64 70 63H287L307 75L310 109L286 125H62Z" className="stock" />
      <Trace d="M47 73L289 72L301 80M72 117H279M262 90H277M71 88h32" />
      <Hatch x={82} y={112} n={10} dx={6} length={8} />
      <g className="brief">
        <path className="stock" d="M103 92C125 75 95 27 138 8H278C233 41 275 70 244 92Z" />
        <Punches d="M135 20L120 82M255 23L236 81" />
        <Trace d="M154 30l63 1M151 44l78 1M150 53l45 1M152 69l50 1" />
      </g>
      <Roller x={44} y={97} />
      <Roller x={304} y={97} />
    </g>
  );
}

const lanes = [54, 175, 296];
function Split() {
  return (
    <g>
      <path
        className="stock"
        d="M82 2L112 28L27 64L22 123H89L93 91L163 45H187L258 91L263 123L328 122L323 62L238 26L268 2"
      />
      <path className="stock" d="M135 22L139 127H211L215 22" />
      <Trace d="M94 10L67 24H18L16 40M257 9L282 24H330L336 40M28 72L88 72M265 72H322M141 72H209" />
      <Punches d="M37 109L40 68L113 36M151 45V122M309 111L306 70L234 36" />
      <g className="carriage">
        <path className="stock" d="M73 13H277L236 54H115Z" />
        <Hatch x={124} y={26} n={7} dx={5} length={10} />
        <Roller x={99} y={37} r={17} />
        <Roller x={251} y={37} r={17} />
        <LineWing x={148} y={29} width={54} />
      </g>
      {lanes.map((x, i) => (
        <g key={x} transform={`translate(${x} 115)`}>
          <rect className="stock" x="-42" y="-16" width="84" height="33" rx="4" />
          <Roller x={-40} y={0} r={12} />
          <Roller x={40} y={0} r={12} />
          <path
            d={
              [
                "M-13-7h25m-25 7h18m-18 7h21",
                "M-7-6l-9 6 9 6M8-6l8 6-8 7M3-8l-6 16",
                "M-14-7l10 1 4 3 4-3 11-1v13L4 7l-4 2-4-2-10-1ZM0-3V9",
              ][i]
            }
          />
        </g>
      ))}
    </g>
  );
}

function Return() {
  return (
    <g>
      <Trace d="M21 5L42 48L139 77M87 4L100 23L155 38M141 4V35M207 5V31M259 5L250 28L202 44M327 4L311 45L210 76" />
      <Punches d="M32 11L47 39L130 63M318 9L304 39L218 62" />
      <path className="stock" d="M85 71H258L264 91L78 90Z" />
      <Hatch x={95} y={84} n={35} dx={4} length={9} />
      <Roller x={94} y={78} r={21} />
      <Roller x={249} y={78} r={21} />
      <g className="report-page">
        <path className="stock" d="M124 82H217Q218 122 245 128L137 133Q119 122 124 82Z" />
        <Trace d="M143 94l52-1m-50 11 59-1m-56 11 28-1M191 113l6 5 12-14" />
        <path d="M126 121l11 14 106-5" className="dry" />
      </g>
    </g>
  );
}

const beats = [
  {
    name: "factory",
    title: "Start with a goal.",
    copy: "Move billing to a new queue with no downtime. The coordinator breaks the job into tasks.",
    alt: "The billing project in Software Factory, with contract tests in progress.",
    Art: Intake,
  },
  {
    name: "team",
    title: "Match each task to an agent.",
    copy: "Choose an agent and model for each kind of work, or let Ghost balance cost and quality.",
    alt: "Codex is writing contract tests. Grok Build has reported on the runbook.",
    Art: Split,
  },
  {
    name: "report",
    title: "Read what’s left.",
    copy: "The runbook is ready. The diagram still needs the final topic names. Ask for a revision or queue it for later.",
    alt: "The documentation worker’s report describes the rollback steps it checked and the missing diagram.",
    Art: Return,
  },
] as const;

function Sorter() {
  return (
    <div className="sorter" aria-hidden="true">
      <Sheet name="press" size="560 660">
        <g className="belt">
          <Trace d="M113 142Q46 216 61 284L62 415Q65 496 186 481M447 142Q515 216 500 284L498 415Q495 496 374 481" />
          <path className="dry" d="M95 180Q42 250 51 312M502 435Q492 490 402 491" />
        </g>
        <Roller x={61} y={283} r={35} />
        <Roller x={500} y={283} r={35} />
        <Roller x={62} y={415} r={39} />
        <Roller x={498} y={415} r={39} />
        <g transform="translate(53 4) scale(1.29)">
          <Intake />
        </g>
        <path className="stock" d="M184 160l9 78h159l19-78Z" />
        <Punches d="M201 171l7 51M353 171l-7 51" />
        <path className="crease" d="M218 191h121" />
        <g transform="translate(63 220) scale(1.24)">
          <Split />
        </g>
        <g transform="translate(63 382) scale(1.24)">
          <Return />
        </g>
        <Trace d="M228 548Q172 565 226 581Q308 599 240 631M366 537Q292 557 374 578Q441 599 381 627L239 632" />
        <Hatch x={224} y={581} n={8} dx={6} length={12} />
        <Punches d="M260 620L380 616M242 553L332 548" />
      </Sheet>
    </div>
  );
}

export function Factory() {
  return (
    <section id="factory" className="wrap section factory" aria-labelledby="factory-title">
      <div className="section-head">
        <h2 id="factory-title" className="title">
          One brief for the team.
        </h2>
        <p className="lead">
          Turn on Software Factory in Settings under Experiments. A coordinator plans and
          assigns the work. You decide what’s ready.
        </p>
      </div>
      <div className="factory-story" data-scroll="factory">
        <Sorter />
        <div className="factory-steps">
          {beats.map(({ name, title, copy, alt, Art }) => (
            <article key={name}>
              <Sheet name="mobile-press" size="350 144">
                <Art />
              </Sheet>
              <div className="caption">
                <h3>{title}</h3>
                <p>{copy}</p>
              </div>
              <Shot name={name} detail={`${name}-detail`} alt={alt} />
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
