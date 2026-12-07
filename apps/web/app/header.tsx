import { Wordmark } from "@ghost/ui/graphite";
import { useEffect, useRef } from "react";
import { useLocation } from "react-router";
import { usePlatform } from "./platform";
import { GitHubMark, REPOSITORY } from "./repo";

/** The bar's links: two parts of the home page and the changelog, then the repository. */
const LINKS: readonly { href: string; text: string; page?: string }[] = [
  { href: "/#agents", text: "Agents" },
  { href: "/#features", text: "Features" },
  { href: "/changelog", text: "Changelog", page: "/changelog" },
];

/** The phone menu's links: the bar's, the questions and the download page. */
const MENU: readonly { href: string; text: string; page?: string }[] = [
  { href: "/#agents", text: "Agents" },
  { href: "/#features", text: "Features" },
  { href: "/#faq", text: "FAQ" },
  { href: "/changelog", text: "Changelog", page: "/changelog" },
  { href: "/download", text: "Download", page: "/download" },
];

/**
 * The bar across the top of every page (docs/design/visual-language.md, "Website"): the wing and
 * "Ghost" at left, the links in the middle, and Download at right, naming the visitor's system once
 * the page knows it. It stays at the top as the page scrolls, in the page's own black, and a
 * hairline draws in under it once the page has moved. Under 768px the links fold into a menu built
 * on <details>, so it opens without JavaScript too: a sheet that covers the page, with Download at
 * its foot.
 */
export function SiteHeader() {
  const menu = useRef<HTMLDetailsElement>(null);
  const path = useLocation().pathname.replace(/\/+$/, "") || "/";
  const platform = usePlatform();

  // On a phone the bar's Download waits while the opening's own is in view, so the screen never
  // shows two of it; it comes in once that has scrolled away.
  useEffect(() => {
    const header = document.querySelector(".site-nav");
    const action = document.querySelector(".hero-actions .btn-primary");
    if (!header || !action || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (entry) header.toggleAttribute("data-hero-action", entry.isIntersecting);
      },
      { rootMargin: "-56px 0px 0px 0px" },
    );
    observer.observe(action);
    return () => {
      observer.disconnect();
      header.removeAttribute("data-hero-action");
    };
  }, []);

  useEffect(() => {
    const details = menu.current;
    if (!details) return;
    const close = (restoreFocus: boolean) => {
      if (!details.open) return;
      details.open = false;
      if (restoreFocus) details.querySelector("summary")?.focus();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close(true);
    };
    const onPointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !details.contains(event.target)) close(false);
    };
    // A link to a part of this page leaves the menu open otherwise.
    const onClick = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest("a")) close(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    details.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
      details.removeEventListener("click", onClick);
    };
  }, []);

  const current = (link: { page?: string }) =>
    link.page !== undefined && path === link.page ? ("page" as const) : undefined;

  return (
    <header className="site-nav">
      <div className="nav-bar">
        <a className="nav-home" href="/" aria-label="Ghost home">
          <Wordmark size={17} />
        </a>
        <nav className="nav-links" aria-label="Main">
          {LINKS.map((link) => (
            <a key={link.href} href={link.href} aria-current={current(link)}>
              {link.text}
            </a>
          ))}
          <a className="nav-github" href={REPOSITORY}>
            <GitHubMark />
            GitHub
          </a>
        </nav>
        <div className="nav-end">
          <a className="btn btn-primary btn-sm nav-cta" href="/download">
            {/* One flex item, so the button's gap does not open beside the word space. */}
            <span>
              Download
              {platform ? <span className="nav-cta-for"> for {platform}</span> : null}
            </span>
          </a>
          <details className="nav-menu" ref={menu}>
            <summary className="nav-menu-button">
              <span className="sr-only">Menu</span>
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                <path className="nav-menu-bar" d="M2 5.5h12" />
                <path className="nav-menu-bar" d="M2 10.5h12" />
              </svg>
            </summary>
            <div className="nav-sheet">
              <nav aria-label="Menu">
                {MENU.map((link) => (
                  <a key={link.href} href={link.href} aria-current={current(link)}>
                    {link.text}
                  </a>
                ))}
                <a href={REPOSITORY}>GitHub</a>
              </nav>
              <a className="btn btn-primary btn-lg" href="/download">
                Download Ghost
              </a>
            </div>
          </details>
        </div>
      </div>
    </header>
  );
}
