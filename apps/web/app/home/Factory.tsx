import { Boil, LineWing } from "../ui";
import { Hatch, Punches, Sheet, Trace } from "./Paper";
import { Shot } from "./Shot";
import { Words } from "./Words";

/** View down the feed. Tooth, axle, rim and the little witness line on each roller. */
function Roller({ x, y, r = 28 }: { x: number; y: number; r?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${r / 28})`}>
      <g className="roller">
        <circle className="stock" r="26" />
        <circle r="21" />
        <circle r="9" />
        <circle r="4" />
        <path d="M0-19V-12M0 12V19M11 0H19M-11 0H-19M-13-13l4 4m18 18 4 4m0-26-4 4M-9 9l-4 4" />
        <circle r="27" strokeDasharray="3 6" strokeWidth="4" />
      </g>
    </g>
  );
}

function Intake() {
  return (
    <g className="intake">
      <path d="M38 110L43 70Q49 64 70 63H287L307 75L310 109L286 125H62Z" className="stock" />
      <Trace d="M47 73L289 72L301 80M72 117H279M262 90H277M71 88h32" />
      <Hatch x={82} y={112} n={40} dx={5} length={9} />
      <g className="brief">
        <path className="stock" d="M103 92C125 75 95 27 138 8H278C233 41 275 70 244 92Z" />
        <Punches d="M135 20L120 82M255 23L236 81" />
        <Trace d="M154 30l63 1M151 44l78 1M150 53l45 1M152 69l50 1" />
      </g>
      <Roller x={44} y={97} />
      <Roller x={304} y={97} />
      <Trace d="M3 118l14-5m12 19-10 7M308 50l8-20M323 60l20-8M63 39L39 23" />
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
        <Hatch x={92} y={25} n={33} dx={5} length={12} />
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
    copy: "Move billing to a new queue without stopping the service. The coordinator turns that brief into a board of tasks.",
    alt: "The billing project in Software Factory, with contract tests in progress.",
    Art: Intake,
  },
  {
    name: "team",
    title: "Match each task to an agent.",
    copy: "Pick an agent, model and thinking level for each kind of work. Or let Ghost choose for lowest cost, balance or best quality.",
    alt: "Codex is writing contract tests. Grok Build has reported on the runbook.",
    Art: Split,
  },
  {
    name: "report",
    title: "Read what’s left.",
    copy: "The runbook is ready. The diagram still needs the final topic names. Send a correction now or queue it for later, all in the coordinator chat.",
    alt: "The documentation worker’s report describes the rollback steps it checked and the missing diagram.",
    Art: Return,
  },
] as const;

function Sorter() {
  return (
    <div className="sorter" aria-hidden="true">
      <Sheet name="press" size="560 660">
        <Trace d="M116 172L63 199L50 305V420L111 498L163 515M438 172L493 198L508 301V421L458 491L397 513M53 297L101 313L109 412M507 296L462 314L451 410" />
        <path
          className="dry"
          d="M81 199L68 272M59 315L61 398L82 436M492 288L477 214M501 387L459 458M127 539L167 544"
        />
        <g className="belt">
          <path d="M50 288L24 401Q19 440 64 461L139 485M510 288L535 399Q540 440 501 463L427 482" />
          <path d="M61 289L37 398Q31 434 75 452L140 473M498 292L522 399Q528 438 476 453L422 471" />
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
        <Hatch x={224} y={581} n={22} dx={6} length={12} />
        <Punches d="M260 620L380 616M242 553L332 548" />
      </Sheet>
      <Boil id="press-turn" className="press-turn" viewBox="0 0 80 56" wobble={1.5} grain={0.11}>
        <path pathLength={1} d="M7 48C27 42 60 20 72 6M52 12l21-7-6 20M25 13l1 14M12 26l8 6" />
      </Boil>
    </div>
  );
}

export function Factory() {
  return (
    <section id="factory" className="wrap section factory" aria-labelledby="factory-title">
      <div className="section-head">
        <h2 id="factory-title" className="title" data-reveal="words">
          <Words text="Give the team one job." />
        </h2>
        <p className="lead">
          Turn on Software Factory in Settings under Experiments. A coordinator plans the work and
          runs your agents. You decide what’s ready.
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
