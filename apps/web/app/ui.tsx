import { Boil } from "@ghost/ui/art";
import { LOGO_VIEWBOX } from "@ghost/ui/graphite";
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

// Boil, the drawing in hand-drawn line that boils, is the art kit's (@ghost/ui/art): the desktop
// draws with the same hand. base.css (.boil) styles it here.
export { Boil };

/** The mascot in the logo's coordinate space. Navigation still carries the original mark. */
export function WingLines() {
  return (
    <>
      <path
        className="wing-outline"
        d="M522 13C437 12 170 180 46 276C-42 352 33 462 122 393Q241 298 288 365Q352 457 399 382Q416 348 443 389Q517 471 599 389Q629 348 649 383Q703 456 762 363Q812 301 925 391C1016 462 1085 348 999 278C870 172 604 11 522 13Z"
        pathLength={1}
      />
      {[432, 612].map((x) => (
        <path
          key={x}
          className="wing-eye"
          fill="currentColor"
          d={`M${x} 151a27 49 0 1 1 -1 0Z`}
          pathLength={1}
        />
      ))}
      <path d="M499 254 Q521 285 545 254" pathLength={1} />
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
