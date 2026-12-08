import { LOGO_EYE_PATHS, LOGO_OUTLINE_PATH, LOGO_VIEWBOX } from "@ghost/ui/graphite";
import type { CSSProperties, ReactNode } from "react";

/**
 * An inner page, in the home page's language: a title in one ink at the statement's size (its
 * second sentence, `tone`, on its own line) and a grey line, then flat cards. Wide pages
 * take the page's column; documents keep a narrower one. No eyebrow above the title; an optional
 * picture stands beside it.
 */
export function Page({
  title,
  tone,
  lead,
  art,
  wide = false,
  children,
}: {
  title: string;
  tone?: string;
  lead?: ReactNode;
  /** Decorative, beside the title on wide screens. */
  art?: ReactNode;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <main id="main" className="page">
      <div className={wide ? "wrap page-column page-column-wide" : "wrap page-column"}>
        <header className={art ? "page-head page-head-art" : "page-head"}>
          <div className="page-head-text">
            <h1 className="page-title">
              {title}
              {tone ? (
                <>
                  {" "}
                  <span>{tone}</span>
                </>
              ) : null}
            </h1>
            {lead ? <p className="page-lead">{lead}</p> : null}
          </div>
          {art ? (
            <div className="page-art" aria-hidden="true">
              {art}
            </div>
          ) : null}
        </header>
        {children}
      </div>
    </main>
  );
}

/** The three takes a boiling drawing is traced in. */
const TAKES = [1, 2, 3] as const;

/**
 * A drawing in hand-drawn line that boils, as Venice draws its mark: the same lines traced three
 * times through three different wobbles (turbulence displacing the line), the takes stacked and
 * shown one after another (base.css, .boil). Each take is an SVG of its own, so the browser draws
 * each once and then only changes which one shows. As the drawing arrives its lines draw
 * themselves, each path in its turn (`--i` on a path or a group). `boil` says when it boils: all
 * the time it is on screen, or while the pointer is on what holds it ([data-boil-host]). `over` is
 * drawn crisp on top in the same frame: words, and anything that moves. Without scripts, or where
 * motion is not welcome, the first take stands, whole. Decorative.
 */
export function Boil({
  id,
  viewBox,
  wobble,
  grain,
  boil = "always",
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
  return (
    <span
      className={className ? `boil ${className}` : "boil"}
      data-boil={boil}
      data-reveal=""
      data-zone=""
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

/** The wing's outline and its two eyes, in the logo's own units (LOGO_VIEWBOX). */
export function WingLines() {
  return (
    <>
      <path className="wing-outline" d={LOGO_OUTLINE_PATH} pathLength={1} />
      {LOGO_EYE_PATHS.map((d) => (
        <path key={d} className="wing-eye" d={d} pathLength={1} />
      ))}
    </>
  );
}

/**
 * The wing in one line, `width` wide, for a drawing made by hand to place wherever it flies: the
 * game's player, the relay, whoever answers. It points at #wing-line in the page's sprite
 * (home/Sprite.tsx: the home page's, or WingSprite on another page). The wing's own units are many times a
 * small drawing's, so its line is set to keep the drawing's weight (--line, in the drawing's own
 * units: home.css, mock.css).
 */
export function LineWing({
  x,
  y,
  width,
  className,
}: {
  x: number;
  y: number;
  width: number;
  className?: string;
}) {
  const [wide, tall] = LOGO_VIEWBOX;
  return (
    <use
      href="#wing-line"
      className={className}
      x={x}
      y={y}
      width={width}
      height={(width * tall) / wide}
      style={{ strokeWidth: `calc(var(--line) * ${(wide / width).toFixed(2)}px)` } as CSSProperties}
    />
  );
}

/**
 * The wing drawn by hand, boiling (Boil): it draws itself as it arrives, its outline and then its
 * eyes, which blink now and then once drawn. Decorative.
 */
export function BoilWing({ id = "boil" }: { id?: string }) {
  const [width, height] = LOGO_VIEWBOX;
  return (
    <Boil
      id={id}
      className="boil-wing"
      viewBox={`-24 -24 ${width + 48} ${height + 48}`}
      wobble={18}
      grain={0.012}
    >
      <WingLines />
    </Boil>
  );
}

/** A small arrow drawn on whole pixels, for links that move you somewhere. */
export function Arrow({ direction = "right" }: { direction?: "right" | "up-right" }) {
  const path = direction === "up-right" ? "M4 3h5v5M9 3 3 9" : "M2 6h8M6.5 2.5 10 6l-3.5 3.5";
  return (
    <svg
      className="arrow"
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      aria-hidden="true"
      focusable="false"
    >
      <path d={path} />
    </svg>
  );
}
