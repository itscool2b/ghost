import type { AgentBrandId } from "@ghost/ui";
import { LOGO_VIEWBOX } from "@ghost/ui/graphite";
import type { CSSProperties } from "react";
import { Boil, LineWing, WingLines } from "../ui";
import { boxPath, ringPath } from "./lines";
import { AGENTS } from "./Sprite";

/*
 * The page's smaller drawings made by hand (ui.tsx, Boil), each standing on the page in its white
 * line beside the words it draws. An agent is a spot of its own colour in them: a small solid
 * shape ([data-stage] gives it the colour; base.css, .dot). All decorative: the words beside each
 * say what it shows.
 */

const step = (index: number) => ({ "--i": index }) as CSSProperties;

/** A spot in a drawing: the agent's colour as a small solid circle. */
function Spot({
  agent,
  cx,
  cy,
  r,
  index,
}: {
  agent: AgentBrandId;
  cx: number;
  cy: number;
  r: number;
  index: number;
}) {
  return <path className="dot" data-stage={agent} d={ringPath(cx, cy, r)} style={step(index)} />;
}

/**
 * Plan with one, build with another: Codex's plan, a sheet of steps, carried by the wing to Claude
 * Code, which builds it into the sidebar the chat beside it is about.
 */
export function PlanSketch() {
  return (
    <Boil
      id="boil-plan"
      className="sketch thread-sketch"
      viewBox="0 0 360 168"
      wobble={3}
      grain={0.06}
      over={
        <>
          <text x="68" y="158" textAnchor="middle">
            Codex plans
          </text>
          <text x="292" y="158" textAnchor="middle">
            Claude Code builds
          </text>
        </>
      }
    >
      <g style={step(0)}>
        <path d={boxPath(20, 28, 96, 108, 8)} pathLength={1} />
        <path d="M48 44h40" pathLength={1} />
      </g>
      <Spot agent="codex" cx={35} cy={44} r={4.5} index={0} />
      <g style={step(1)}>
        {[66, 88, 110].map((y, row) => (
          <g key={y}>
            <path d={boxPath(31, y - 5, 10, 10, 2.5)} pathLength={1} />
            <path d={`M49 ${y}h${[50, 38, 44][row]}`} pathLength={1} />
          </g>
        ))}
      </g>
      <g style={step(2)}>
        <path className="dash" d="M126 76C158 46 202 46 234 76" />
        <path d="M231.4 67.4 234 76 225.2 74" pathLength={1} />
        <LineWing x={158} y={22} width={44} />
      </g>
      <g style={step(3)}>
        <path d={boxPath(244, 28, 96, 108, 8)} pathLength={1} />
        <path d="M244 56h96" pathLength={1} />
        <path d="M272 44h40" pathLength={1} />
      </g>
      <Spot agent="claude-code" cx={259} cy={44} r={4.5} index={3} />
      <g style={step(4)}>
        <path d="M274 56v80" pathLength={1} />
        <path d="M253 70h13M253 82h13M253 94h13" pathLength={1} />
        <path d={boxPath(284, 66, 46, 22, 4)} pathLength={1} />
        <path d={boxPath(284, 96, 46, 30, 4)} pathLength={1} />
      </g>
    </Boil>
  );
}

/** Where Claude Code's turns stand on the conversation's line, before the limit and after it. */
const TURNS_AT = [48, 96, 144, 216, 264, 312] as const;

/**
 * Past a usage limit, keep going: one conversation drawn as one line, Claude Code's turns on it,
 * paused where the first account ran out and going on under the second.
 */
export function LimitSketch() {
  return (
    <Boil
      id="boil-limit"
      className="sketch thread-sketch"
      viewBox="0 0 360 128"
      wobble={3}
      grain={0.06}
      over={
        <>
          <text x="180" y="24" textAnchor="middle">
            Limit reached
          </text>
          <text x="94" y="120" textAnchor="middle">
            Personal
          </text>
          <text x="266" y="120" textAnchor="middle">
            Work
          </text>
        </>
      }
    >
      <g style={step(0)}>
        <path d="M20 64H171" pathLength={1} />
      </g>
      <g style={step(2)}>
        <path d={ringPath(180, 64, 9)} pathLength={1} />
        <path d="M177 60v8M183 60v8" pathLength={1} />
        <path d="M180 32v16" pathLength={1} />
      </g>
      <g style={step(3)}>
        <path d="M189 64H340" pathLength={1} />
        <path d="M333 58l7 6-7 6" pathLength={1} />
      </g>
      <g style={step(4)}>
        <path className="soft" d="M24 86v8h140v-8" pathLength={1} />
        <path className="soft" d="M196 86v8h140v-8" pathLength={1} />
      </g>
      {TURNS_AT.map((cx, index) => (
        <Spot key={cx} agent="claude-code" cx={cx} cy={64} r={5.5} index={index < 3 ? 1 : 4} />
      ))}
    </Boil>
  );
}

/** A question asked, and the wing answering it in three plain lines. */
export function QuestionSketch() {
  return (
    <Boil id="boil-faq" className="sketch faq-sketch" viewBox="0 0 220 96" wobble={3} grain={0.06}>
      <g style={step(0)}>
        <path
          d="M22 30h40a16 16 0 0 1 16 16v14a16 16 0 0 1-16 16H36L23 88V76h-1a16 16 0 0 1-16-16V46a16 16 0 0 1 16-16Z"
          pathLength={1}
        />
        <path d="M35.5 46.5a7 7 0 1 1 10 6.3c-2.4 1.1-3.3 2.5-3.3 4.7" pathLength={1} />
        <path d="M42.2 63.4v.4" pathLength={1} />
      </g>
      <g style={step(2)}>
        <LineWing x={148} y={0} width={56} />
      </g>
      <g style={step(3)}>
        <path
          d="M114 38h52l9-11 5 11h18a16 16 0 0 1 16 16v22a16 16 0 0 1-16 16h-84a16 16 0 0 1-16-16V54a16 16 0 0 1 16-16Z"
          pathLength={1}
        />
      </g>
      <g style={step(5)}>
        <path d="M116 56h80" pathLength={1} />
        <path d="M116 67h62" pathLength={1} />
        <path className="soft" d="M116 78h38" pathLength={1} />
      </g>
    </Boil>
  );
}

/** Where each agent flies behind the wing: a V, its point under the wing's middle. */
const FLOCK: readonly (readonly [number, number])[] = [
  [550, 524],
  [450, 594],
  [650, 594],
  [350, 664],
  [750, 664],
  [250, 734],
  [850, 734],
  [150, 804],
  [950, 804],
];

/**
 * The closing picture: the wing drawn large in one boiling line, and the nine agents flying after
 * it in a V, each a spot of its own colour. It draws itself as it arrives, the wing first and then
 * the agents one after another; once drawn the wing blinks now and then (base.css, .boil-wing).
 */
export function Flight() {
  const [width] = LOGO_VIEWBOX;
  return (
    <Boil id="boil" className="boil-wing" viewBox="0 0 1100 840" wobble={18} grain={0.012}>
      <g transform={`translate(${(1100 - width) / 2} 16)`}>
        <WingLines />
      </g>
      {AGENTS.map((agent, index) => {
        const [cx, cy] = FLOCK[index % FLOCK.length] ?? [550, 524];
        return <Spot key={agent} agent={agent} cx={cx} cy={cy} r={17} index={6 + index} />;
      })}
    </Boil>
  );
}
