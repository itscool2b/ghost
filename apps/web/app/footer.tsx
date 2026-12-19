import { Wordmark } from "@ghost/ui/graphite";
import { contours, flight, shading, tracks } from "./home/flight";
import { REPOSITORY } from "./repo";
import { Arrow, SectionLink, WingLines } from "./ui";

const COLUMNS: readonly { heading: string; links: readonly { href: string; text: string }[] }[] = [
  {
    heading: "Product",
    links: [
      { href: "/#features", text: "Features" },
      { href: "/#agents", text: "Agents" },
      { href: "/#factory", text: "Factory" },
      { href: "/#remote", text: "Remote access" },
    ],
  },
  {
    heading: "Resources",
    links: [
      { href: "/#faq", text: "FAQ" },
      { href: "/#trust", text: "Security" },
      { href: "/changelog", text: "Changelog" },
      { href: REPOSITORY, text: "GitHub" },
    ],
  },
  {
    heading: "Download",
    links: [
      { href: "/download#windows", text: "Windows" },
      { href: "/download#macos", text: "macOS" },
      { href: "/download#linux", text: "Linux" },
    ],
  },
  {
    heading: "Legal",
    links: [
      { href: "/privacy", text: "Privacy" },
      { href: "/terms", text: "Terms" },
      { href: "/third-party-notices", text: "Notices" },
      { href: "mailto:ghostade.support@gmail.com", text: "Contact" },
    ],
  },
];

function Signature() {
  return (
    <a className="footer-signature" href="/" aria-label="Ghost home" data-reveal="soft">
      <Wordmark mark={false} />
      <svg viewBox="-600 -205 1200 410" fill="none" stroke="currentColor" aria-hidden="true">
        <g className="footer-orbits">
          {tracks.map(({ rx, ry, angle, opacity }) => (
            <ellipse key={rx} rx={rx} ry={ry} transform={`rotate(${angle})`} opacity={opacity} />
          ))}
        </g>
        <ellipse
          className="footer-route"
          rx="546"
          ry="130"
          transform="rotate(-12)"
          pathLength="1"
        />
        <g className="footer-wing">
          <g transform="rotate(-10) scale(.42) translate(-522 -215)">
            <WingLines />
            <path d={flight.crease} />
            <path d={contours} />
            <path d={shading} />
          </g>
        </g>
      </svg>
    </a>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="wrap">
        <nav className="footer-links" aria-label="Footer">
          <div className="footer-cols">
            {COLUMNS.map((column) => (
              <div className="footer-col" key={column.heading}>
                <p className="footer-heading">{column.heading}</p>
                <ul>
                  {column.links.map((link) => (
                    <li key={link.text}>
                      <SectionLink href={link.href}>
                        {link.text}
                        {(link.href === REPOSITORY || link.href.startsWith("mailto:")) && (
                          <Arrow direction="up-right" />
                        )}
                      </SectionLink>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <a href="#main" className="btn btn-quiet footer-top" aria-label="Back to top">
            <Arrow />
          </a>
        </nav>
        <Signature />
        <div className="footer-base">
          <p className="footer-legal" data-testid="footer-copyright">
            <span>© 2026 BASH.AI LLC. All rights reserved.</span>
            <span>
              Ghost ADE is a product of BASH.AI LLC. Source code is available under the{" "}
              <a href={`${REPOSITORY}/blob/main/LICENSE`}>MIT License</a>.
            </span>
          </p>
        </div>
      </div>
    </footer>
  );
}
