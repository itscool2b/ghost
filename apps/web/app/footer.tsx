import { Wordmark } from "@ghost/ui/graphite";
import { REPOSITORY } from "./repo";
import { SectionLink } from "./ui";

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
                      <SectionLink href={link.href}>{link.text}</SectionLink>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </nav>
        <div className="footer-base">
          <a href="/" aria-label="Ghost home">
            <Wordmark size={18} />
          </a>
          <p className="footer-legal" data-testid="footer-copyright">
            © 2026 BASH.AI LLC. All rights reserved.
            <br />
            Ghost ADE is a product of BASH.AI LLC. Source code is available under the MIT License.
          </p>
        </div>
      </div>
    </footer>
  );
}
