import type { ReactNode } from "react";

/** The three takes a boiling drawing is traced in. */
const TAKES = [1, 2, 3] as const;

/**
 * A drawing in hand-drawn line that boils, as Venice draws its mark: the same lines traced three
 * times through three different wobbles (turbulence displacing the line), the takes stacked and
 * shown one after another. Each take is an SVG of its own, so the browser draws each once and then
 * only changes which one shows. As the drawing arrives its lines draw themselves, each path in its
 * turn (`--i` on a path or a group). `boil` says when it boils: all the time it is on screen, or
 * while the pointer is on what holds it ([data-boil-host]). `over` is drawn crisp on top in the same
 * frame: words, and anything that moves. Without scripts, or where motion is not welcome, the first
 * take stands, whole. Decorative.
 *
 * The website and the desktop share this markup and each styles it from its own tokens (the
 * website in base.css, the desktop in art.css). `arrives` is the website's: its script reveals a
 * drawing as it scrolls into view. The desktop draws on mount and leaves it off.
 */
export function Boil({
  id,
  viewBox,
  wobble,
  grain,
  boil = "always",
  arrives = true,
  className,
  children,
  over,
}: {
  /** Unique on the page: it names the three takes' filters. */
  id: string;
  viewBox: string;
  /** How far the line strays, in the drawing's own units. */
  wobble: number;
  /** How fine the wobble is: the turbulence's base frequency, per unit. */
  grain: number;
  boil?: "always" | "hover";
  arrives?: boolean;
  className?: string;
  children: ReactNode;
  over?: ReactNode;
}) {
  const [x = 0, y = 0, width = 0, height = 0] = viewBox.split(" ").map(Number);
  // The wobble may push the line past the frame's edge, so the filter reaches a little beyond it.
  const region = {
    x: x - width * 0.05,
    y: y - height * 0.05,
    width: width * 1.1,
    height: height * 1.1,
  };
  const arrival = arrives ? { "data-reveal": "", "data-zone": "" } : {};
  return (
    <span
      className={className ? `boil ${className}` : "boil"}
      data-boil={boil}
      {...arrival}
      aria-hidden="true"
    >
      {TAKES.map((take) => (
        <svg
          key={take}
          className="boil-take"
          viewBox={viewBox}
          aria-hidden="true"
          focusable="false"
        >
          <filter id={`${id}-${take}`} filterUnits="userSpaceOnUse" {...region}>
            <feTurbulence
              type="fractalNoise"
              baseFrequency={grain}
              numOctaves={2}
              seed={take * 7}
              result="wobble"
            />
            <feDisplacementMap
              in="SourceGraphic"
              in2="wobble"
              scale={wobble}
              xChannelSelector="R"
              yChannelSelector="G"
            />
          </filter>
          <g filter={`url(#${id}-${take})`}>{children}</g>
        </svg>
      ))}
      {over ? (
        <svg className="boil-over" viewBox={viewBox} aria-hidden="true" focusable="false">
          {over}
        </svg>
      ) : null}
    </span>
  );
}
