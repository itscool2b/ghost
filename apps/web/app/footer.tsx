import { Wordmark } from "@ghost/ui/graphite";
import { REPOSITORY } from "./repo";

const COLUMNS: readonly { heading: string; links: readonly { href: string; text: string }[] }[] = [
  {
    heading: "Product",
    links: [
      { href: "/#features", text: "Features" },
      { href: "/#agents", text: "Agents" },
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

/**
 * The footer on every page (its parts kept: the owner liked it), laid out as Grok closes its pages:
 * the wordmark and its line at left, a hairline standing between them and the columns of small
 * links, and the operator's copyright under them. Under it, as X Money closes its pages on its own
 * name, the name drawn very large in one hairline and cut off by the page's foot, drawing itself
 * as it comes up the screen (enhance.tsx). Decorative: the wordmark above names Ghost.
 */
export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="footer-frame">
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
                        <a href={link.href}>{link.text}</a>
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
      <div className="footer-mark" data-scroll="" aria-hidden="true">
        <svg viewBox="0 40 1000 250" aria-hidden="true" focusable="false">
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
          <text x="0" y="330" fontSize="386" textLength="1000" lengthAdjust="spacing">
            Ghost
          </text>
        </svg>
      </div>
    </footer>
  );
}
