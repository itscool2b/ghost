import { Boil, boxPath, ringPath } from "@ghost/ui/art";
import { LOGO_EYE_PATHS, LOGO_OUTLINE_PATH, LOGO_VIEWBOX } from "@ghost/ui/graphite";
import { type CSSProperties, type ReactNode, useId } from "react";
// The drawings carry their own rules, so a page that draws one without the app's entry still boils.
import "../../art.css";

/*
 * The desktop's drawings, in the art kit's boiling line (owner, 9 December 2026: the app takes
 * the website's art style). Each is decorative: the words beside it say what it shows. A drawing
 * never moves for its own sake (art.css): it boils only when what it shows is live, or under the
 * hand. Colour in a drawing is one small spot.
 */

/** The weight of a drawing's line, in its own units: about a pixel and a half as drawn. */
const LINE = 1.6;

const turn = (i: number) => ({ "--i": i }) as CSSProperties;

/** A line that draws itself as the drawing arrives, in its turn. */
function Line({ d, i = 0, className }: { d: string; i?: number; className?: string }) {
  return <path d={d} pathLength={1} className={className} style={turn(i)} />;
}

/** The wing in one line, `width` wide with its top left at (`x`, `y`). */
function InkWing({ x, y, width, i = 0 }: { x: number; y: number; width: number; i?: number }) {
  const scale = width / LOGO_VIEWBOX[0];
  return (
    <g
      className="ink"
      transform={`translate(${x} ${y}) scale(${scale.toFixed(5)})`}
      strokeWidth={LINE / scale}
      style={turn(i)}
    >
      <path d={LOGO_OUTLINE_PATH} pathLength={1} />
      {LOGO_EYE_PATHS.map((d) => (
        <path key={d} d={d} pathLength={1} />
      ))}
    </g>
  );
}

function Drawing({
  viewBox,
  boil,
  className,
  children,
}: {
  viewBox: string;
  boil: "always" | "hover";
  className?: string;
  children: ReactNode;
}) {
  const id = `art-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <Boil
      id={id}
      viewBox={viewBox}
      wobble={2.2}
      grain={0.035}
      boil={boil}
      arrives={false}
      className={className}
    >
      {children}
    </Boil>
  );
}

/**
 * Remote access, as it stands: this computer, the relay (the wing) and what reaches it. Off, the
 * two links are not made. On, they are drawn. With someone connected a spot lights on the phone
 * and the drawing boils.
 */
export function RemoteDrawing({ state }: { state: "off" | "on" | "live" }) {
  const link = state === "off" ? "dash faded" : undefined;
  return (
    <Drawing
      viewBox="0 0 280 92"
      boil={state === "live" ? "always" : "hover"}
      className="remote-drawing"
    >
      {/* This computer: a screen with a chat on it, on its stand. */}
      <Line d={boxPath(6, 10, 78, 52, 6)} i={0} />
      <Line d="M45 62v11M30 75h30" i={1} />
      <Line d="M18 26h30M18 36h20M18 46h36" i={2} className="faded" />
      {/* The relay. */}
      <Line d="M90 40c7-7 13-7 20 0" i={3} className={link} />
      <InkWing x={112} y={28} width={56} i={4} />
      <Line d="M170 40c8-8 22-8 34 0" i={6} className={link} />
      {/* What reaches it: a phone. */}
      <Line d={boxPath(210, 4, 44, 80, 9)} i={7} />
      <Line d="M226 12h12" i={8} />
      <Line d="M220 30h24M220 40h16M220 50h20" i={9} className="faded" />
      {state === "live" ? (
        <path d={ringPath(244, 72, 3)} className="dot live" style={turn(10)} />
      ) : null}
    </Drawing>
  );
}

/** A list of devices with none in it: a phone and a tablet, waiting. */
export function DevicesDrawing() {
  return (
    <Drawing viewBox="0 0 120 72" boil="hover">
      <Line d={boxPath(18, 8, 34, 58, 7)} i={0} />
      <Line d="M30 15h10" i={1} />
      <Line d={boxPath(62, 20, 44, 34, 5)} i={2} className="faded" />
      <Line d="M72 62h24" i={3} className="faded" />
      <path d={ringPath(35, 56, 2.4)} className="dot" style={turn(4)} />
    </Drawing>
  );
}

/** A list of bots with none linked: a speech bubble with the wing's eyes in it. */
export function BotsDrawing() {
  return (
    <Drawing viewBox="0 0 120 72" boil="hover">
      <Line
        d="M30 12h60a10 10 0 0 1 10 10v22a10 10 0 0 1-10 10H58l-14 12v-12H30a10 10 0 0 1-10-10V22a10 10 0 0 1 10-10Z"
        i={0}
      />
      <Line d="M46 30v6M74 30v6" i={2} className="ink" />
      <Line d="M52 42c5 4 11 4 16 0" i={3} className="faded" />
    </Drawing>
  );
}

/** A list of automations with none made: something arriving at a door, and a chat starting. */
export function AutomationsDrawing() {
  return (
    <Drawing viewBox="0 0 120 72" boil="hover">
      <Line d="M8 36h34M34 28l8 8-8 8" i={0} />
      <Line d={boxPath(52, 12, 56, 48, 8)} i={1} />
      <Line d="M64 28h30M64 38h20M64 48h26" i={2} className="faded" />
      <path d={ringPath(46, 36, 2.4)} className="dot" style={turn(3)} />
    </Drawing>
  );
}

/** A chat with nothing said yet: the message box, a few words in it, and an answer to come. */
export function ChatDrawing() {
  return (
    <Drawing viewBox="0 0 120 72" boil="hover">
      <Line d="M22 10h50M22 20h34" i={0} className="faded" />
      <Line d={boxPath(14, 32, 92, 30, 10)} i={1} />
      <Line d="M26 47h22" i={2} className="ink" />
      <path d={ringPath(92, 47, 2.4)} className="dot" style={turn(3)} />
    </Drawing>
  );
}

/** A list of notes with none written: two sheets, the one in front ruled. */
export function NotesDrawing() {
  return (
    <Drawing viewBox="0 0 120 72" boil="hover">
      <Line d={boxPath(46, 8, 44, 52, 6)} i={0} className="faded" />
      <Line d={boxPath(30, 14, 44, 52, 6)} i={1} />
      <Line d="M40 28h24M40 38h16M40 48h20" i={2} className="faded" />
      <path d={ringPath(64, 56, 2.4)} className="dot" style={turn(3)} />
    </Drawing>
  );
}

/** No device chosen yet: a phone, and beside it the chat it sits next to. */
export function PhoneDrawing() {
  return (
    <Drawing viewBox="0 0 120 72" boil="hover">
      <Line d="M12 24h28M12 34h20M12 44h24" i={0} className="faded" />
      <Line d={boxPath(56, 4, 36, 64, 8)} i={1} />
      <Line d="M68 11h12" i={2} />
      <Line d="M64 26h20M64 36h14" i={3} className="faded" />
      <path d={ringPath(74, 58, 2.4)} className="dot" style={turn(4)} />
    </Drawing>
  );
}

/** No game here yet: a controller, waiting to be picked up. */
export function GameDrawing() {
  return (
    <Drawing viewBox="0 0 120 72" boil="hover">
      <Line
        d="M34 13h52c12 0 18 10 20 24 2 14-4 22-12 22-6 0-10-6-14-12H40c-4 6-8 12-14 12-8 0-14-8-12-22 2-14 8-24 20-24Z"
        i={0}
      />
      <Line d="M38 24v12M32 30h12" i={1} className="ink" />
      <Line d={ringPath(92, 34, 3.2)} i={2} className="faded" />
      <path d={ringPath(82, 26, 2.4)} className="dot" style={turn(3)} />
    </Drawing>
  );
}

/** No art or sound yet: a picture in its frame, and a sound beside it. */
export function AssetsDrawing() {
  return (
    <Drawing viewBox="0 0 120 72" boil="hover">
      <Line d={boxPath(14, 10, 60, 50, 6)} i={0} />
      <Line d="M20 52l16-18 12 12 8-8 12 14" i={1} className="faded" />
      <Line d="M88 30v12M96 24v24M104 32v8" i={2} />
      <path d={ringPath(58, 24, 3)} className="dot" style={turn(3)} />
    </Drawing>
  );
}

/** The browser with no page to show: its window, the address bar, and lines where a page would be. */
export function BrowserDrawing() {
  return (
    <Drawing viewBox="0 0 120 72" boil="hover">
      <Line d={boxPath(14, 8, 92, 56, 8)} i={0} />
      <Line d="M14 22h92" i={1} />
      <Line d="M24 15h44" i={2} className="faded" />
      <Line d="M26 34h44M26 44h30M26 54h36" i={3} className="faded" />
      <path d={ringPath(94, 15, 2.4)} className="dot" style={turn(4)} />
    </Drawing>
  );
}

/** No plan yet: a list of steps, the first one ticked. */
export function PlanDrawing() {
  return (
    <Drawing viewBox="0 0 120 72" boil="hover">
      <Line d={boxPath(28, 12, 10, 10, 3)} i={0} />
      <Line d="M30.5 17l2.5 2.5 4.5-5" i={1} className="ink" />
      <Line d="M46 17h40" i={2} />
      <Line d={boxPath(28, 31, 10, 10, 3)} i={3} className="faded" />
      <Line d="M46 36h30" i={4} className="faded" />
      <Line d={boxPath(28, 50, 10, 10, 3)} i={5} className="faded" />
      <Line d="M46 55h36" i={6} className="faded" />
      <path d={ringPath(84, 36, 2.4)} className="dot" style={turn(7)} />
    </Drawing>
  );
}

/** Nothing removed: a folder, kept. */
export function FolderDrawing() {
  return (
    <Drawing viewBox="0 0 120 72" boil="hover">
      <Line
        d="M26 18a6 6 0 0 1 6-6h16l6 7h34a6 6 0 0 1 6 6v29a6 6 0 0 1-6 6H32a6 6 0 0 1-6-6Z"
        i={0}
      />
      <Line d="M26 28h68" i={1} className="faded" />
      <path d={ringPath(84, 48, 2.4)} className="dot" style={turn(2)} />
    </Drawing>
  );
}

/** No agent on this computer yet: a terminal with a prompt, waiting for one. */
export function AgentsDrawing() {
  return (
    <Drawing viewBox="0 0 120 72" boil="hover">
      <Line d={boxPath(20, 12, 80, 48, 8)} i={0} />
      <Line d="M32 30l8 6-8 6" i={1} className="ink" />
      <Line d="M46 42h16" i={2} className="faded" />
      <path d={ringPath(88, 22, 2.4)} className="dot" style={turn(3)} />
    </Drawing>
  );
}

/** A project with no variables yet: a key, and the lines of a .env beside it. */
export function KeysDrawing() {
  return (
    <Drawing viewBox="0 0 120 72" boil="hover">
      <Line d={ringPath(30, 36, 12)} i={0} />
      <Line d="M42 36h36M66 36v10M74 36v7" i={1} />
      <Line d="M88 22h22M88 32h16M88 42h20M88 52h12" i={2} className="faded" />
      <path d={ringPath(30, 36, 2.4)} className="dot" style={turn(3)} />
    </Drawing>
  );
}

/** Software Factory with nothing to do yet: one plan, branching into three pieces of work. */
export function FactoryDrawing() {
  return (
    <Drawing viewBox="0 0 120 72" boil="hover">
      <Line d={boxPath(8, 24, 32, 24, 6)} i={0} />
      <Line d="M40 36h14M54 16v40M54 16h12M54 36h12M54 56h12" i={1} className="faded" />
      <Line d={boxPath(68, 8, 42, 16, 5)} i={2} />
      <Line d={boxPath(68, 28, 42, 16, 5)} i={3} />
      <Line d={boxPath(68, 48, 42, 16, 5)} i={4} className="faded" />
      <path d={ringPath(24, 36, 2.4)} className="dot" style={turn(5)} />
    </Drawing>
  );
}
