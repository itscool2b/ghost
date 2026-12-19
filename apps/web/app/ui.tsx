import { Boil } from "@ghost/ui/art";
import { LOGO_EYE_PATHS, LOGO_OUTLINE_PATH, LOGO_VIEWBOX } from "@ghost/ui/graphite";
import type { ComponentPropsWithoutRef, CSSProperties, ReactNode } from "react";
import { Link, useLocation } from "react-router";

/** The native disclosure works before hydration and in the static site. */
export function Disclosure({
  summary,
  children,
  onActivate,
  ...props
}: ComponentPropsWithoutRef<"details"> & {
  summary: ReactNode;
  onActivate?: (head: HTMLElement) => void;
}) {
  return (
    <details {...props}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: Native summary activates by keyboard and pointer. */}
      <summary className="disclosure" onClick={(event) => onActivate?.(event.currentTarget)}>
        {summary}
        <span className="disclosure-icon" aria-hidden="true">
          <span />
          <span />
        </span>
      </summary>
      <div className="disclosure-content">{children}</div>
    </details>
  );
}

export function openDestination(panel: HTMLDetailsElement) {
  panel.dataset.jump = "";
  panel.open = true;
  // Commit the open layout before restoring transitions for the next click.
  void panel.offsetHeight;
  delete panel.dataset.jump;
}

/**
 * Same-document jumps get their own router history entries. Otherwise every native fragment
 * shares the "default" scroll position, even with a fragment visited on a different page.
 * Keep the ordinary link across documents and in the static HTML.
 */
export function SectionLink({
  href,
  onClick,
  ...props
}: Pick<
  ComponentPropsWithoutRef<"a">,
  "aria-current" | "className" | "children" | "tabIndex" | "onClick"
> & {
  href: string;
}) {
  const { pathname } = useLocation();
  if (!href.startsWith("#") && !(pathname === "/" && href.startsWith("/#"))) {
    return <a href={href} onClick={onClick} {...props} />;
  }
  return (
    <Link
      to={href}
      discover="none"
      {...props}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        onClick?.(event);
        const target = document.getElementById(event.currentTarget.hash.slice(1));
        if (!target) return;
        // A second visit to the same hash must reopen a previously collapsed section too.
        const panel = target.closest<HTMLDetailsElement>("details.expand");
        if (panel) openDestination(panel);
        if (event.detail) return;
        target.tabIndex = -1;
        target.focus({ preventScroll: true });
      }}
    />
  );
}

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

/** The shared wing outline and both eye cutouts, in the logo's own units. */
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
 * relay, whoever answers. Skyhop has a separate player symbol in the home page's sprite
 * (home/Sprite.tsx: the home page's, or WingSprite on another page). The wing's own units are many times a
 * small drawing's, so its line is set to keep the drawing's weight (--line, in the drawing's own
 * units: home.css, paper.css).
 */
export function LineWing({
  href = "#wing-line",
  x,
  y,
  width,
  className,
}: {
  href?: "#wing-line" | "#skyhop-player";
  x: number;
  y: number;
  width: number;
  className?: string;
}) {
  const [wide, tall] = LOGO_VIEWBOX;
  return (
    <use
      href={href}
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
