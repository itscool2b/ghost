import { LOGO_EYE_PATHS, LOGO_OUTLINE_PATH, LOGO_VIEWBOX, Logo } from "@ghost/ui/graphite";
import type { ReactNode } from "react";

/**
 * An inner page, in the home page's language: a two-tone title at the statement's size (the first
 * clause in ink, the rest in grey on its own line) and a grey line, then flat cards. Wide pages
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

/**
 * The app as an object: the Ghost logo on a disc of the page's ink. Decorative; the page around
 * it names the app.
 */
export function AppTile({ small = false }: { small?: boolean }) {
  return (
    <span className={small ? "app-tile app-tile-small" : "app-tile"}>
      <Logo size={small ? 44 : 68} />
    </span>
  );
}

/**
 * The wing drawn in one line, as the footer draws the name: once scripts are in it draws itself
 * when it arrives, its outline and then its eyes, which blink now and then once drawn. Without
 * scripts, or where motion is not welcome, it is simply there. Decorative.
 */
export function LineWing() {
  const [width, height] = LOGO_VIEWBOX;
  return (
    <svg
      className="line-wing"
      viewBox={`-8 -8 ${width + 16} ${height + 16}`}
      data-reveal=""
      aria-hidden="true"
      focusable="false"
    >
      <path className="line-wing-outline" d={LOGO_OUTLINE_PATH} pathLength={1} />
      {LOGO_EYE_PATHS.map((d) => (
        <path key={d} className="line-wing-eye" d={d} pathLength={1} />
      ))}
    </svg>
  );
}

/**
 * Grok's opening for a part: a hairline across the column with a short white tick at its left. It
 * draws across as the part arrives (base.css). Decorative.
 */
export function Opener() {
  return (
    <div className="opener" data-reveal="line" aria-hidden="true">
      <span className="opener-line" />
      <span className="opener-tick" />
    </div>
  );
}

/**
 * The wing drawn by hand, as Venice draws its mark: the one line traced three times through three
 * different wobbles, shown one after another every 120ms so the line boils while it is on screen
 * (home.css). It draws itself as it arrives, as LineWing does. Without scripts, or where motion is
 * not welcome, one tracing simply stands. Decorative.
 */
export function BoilWing({ id = "boil" }: { id?: string }) {
  const [width, height] = LOGO_VIEWBOX;
  const frames = [1, 2, 3];
  return (
    <svg
      className="line-wing boil-wing"
      viewBox={`-24 -24 ${width + 48} ${height + 48}`}
      data-reveal=""
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        {frames.map((frame) => (
          <filter key={frame} id={`${id}-${frame}`} x="-5%" y="-10%" width="110%" height="120%">
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.012"
              numOctaves={2}
              seed={frame * 7}
              result="wobble"
            />
            <feDisplacementMap
              in="SourceGraphic"
              in2="wobble"
              scale={18}
              xChannelSelector="R"
              yChannelSelector="G"
            />
          </filter>
        ))}
      </defs>
      {frames.map((frame) => (
        <g key={frame} className="boil-frame" filter={`url(#${id}-${frame})`}>
          <path className="line-wing-outline" d={LOGO_OUTLINE_PATH} pathLength={1} />
          {LOGO_EYE_PATHS.map((d) => (
            <path key={d} className="line-wing-eye" d={d} pathLength={1} />
          ))}
        </g>
      ))}
    </svg>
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
