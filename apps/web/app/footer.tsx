import { Wordmark } from "@ghost/ui/graphite";
import { useLocation } from "react-router";
import { Tear } from "./home/Paper";
import { REPOSITORY } from "./repo";
import { SectionLink } from "./ui";

const COLUMNS: readonly { heading: string; links: readonly { href: string; text: string }[] }[] = [
  {
    heading: "Product",
    links: [
      { href: "/#features", text: "Features" },
      { href: "/#agents", text: "Agents" },
      { href: "/#factory", text: "Factory" },
      { href: "/#faq", text: "FAQ" },
      { href: "/changelog", text: "Changelog" },
      { href: REPOSITORY, text: "GitHub" },
    ],
  },
  {
    heading: "Download",
    links: [
      { href: "/download", text: "Windows" },
      { href: "/download", text: "macOS" },
      { href: "/download", text: "Linux" },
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

/** The public frame. Legal documents keep their plain foot. */
export function SiteFooter() {
  const { pathname } = useLocation();
  const plain =
    pathname === "/" || /^\/(terms|privacy|third-party-notices|admin)\/?$/.test(pathname);
  return (
    <footer className="site-footer">
      <div className="footer-frame">
        {!plain && <Tear footer />}
        <div className="footer-grid">
          <div className="footer-home">
            <a href="/" aria-label="Ghost home">
              <Wordmark size={20} />
            </a>
            <p className="footer-statement">Your agents. Your machine.</p>
          </div>
          <span className="footer-rule" aria-hidden="true" />
          <nav className="footer-links" aria-label="Footer">
            <div className="footer-cols">
              {COLUMNS.map((column) => (
                <div className="footer-col" key={column.heading}>
                  <p className="footer-heading">{column.heading}</p>
                  <ul>
                    {column.links.map((link) => (
                      <li key={link.text}>
                        <SectionLink href={link.href}>{link.text}</SectionLink>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </nav>
        </div>
        <p className="footer-legal" data-testid="footer-copyright">
          © 2026 BASH.AI LLC. All rights reserved.
          <br />
          Ghost ADE is a product of BASH.AI LLC. Source code is available under the MIT License.
        </p>
      </div>
      <div className="footer-mark" aria-hidden="true">
        <svg viewBox="-12 17 1024 354" aria-hidden="true" focusable="false">
          <defs>
            <pattern
              id="engraving"
              width="5"
              height="5"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(28)"
            >
              <path d="M0 0V5" stroke="currentColor" strokeWidth="1.4" />
            </pattern>
          </defs>
          <text x="0" y="330" fontSize="352" textLength="1000" lengthAdjust="spacing">
            Ghost
          </text>
        </svg>
      </div>
    </footer>
  );
}
