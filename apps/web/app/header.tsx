import { Wordmark } from "@ghost/ui/graphite";
import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { usePlatform } from "./platform";
import { GitHubMark, REPOSITORY } from "./repo";
import { SectionLink } from "./ui";

/** The bar's links: three parts of the home page and the changelog, then the repository. */
const LINKS: readonly { href: string; text: string; page?: string }[] = [
  { href: "/#agents", text: "Agents" },
  { href: "/#factory", text: "Factory" },
  { href: "/#features", text: "Features" },
  { href: "/changelog", text: "Changelog", page: "/changelog" },
];

/** The phone sheet has one Download action at its foot. */
const MENU: readonly { href: string; text: string; page?: string }[] = [
  { href: "/#agents", text: "Agents" },
  { href: "/#factory", text: "Factory" },
  { href: "/#features", text: "Features" },
  { href: "/#faq", text: "FAQ" },
  { href: "/changelog", text: "Changelog", page: "/changelog" },
];

/**
 * The bar across the top of every page (docs/design/visual-language.md, "Website"). The
 * wing and "Ghost" at left, grey links in the middle with one pill gliding between them under the
 * pointer, and Download at right, naming the visitor's system once the page knows it. It stays at
 * the top as the page scrolls, in the page's own colour, and a hairline draws in under it once the
 * page has moved. Under 768px the links fold into a menu built on <details>, so it opens without
 * JavaScript too: a sheet that covers the page, with Download at its foot.
 */
export function SiteHeader() {
  const menu = useRef<HTMLDetailsElement>(null);
  const links = useRef<HTMLElement>(null);
  const path = useLocation().pathname.replace(/\/+$/, "") || "/";
  const platform = usePlatform();

  // Default to quiet in the printed page. Once the page runs, the bar can take over when
  // neither the opening nor the close (or the way home on an error page) is in view.
  const [inBody, setInBody] = useState<boolean | null>(path === "/" ? true : null);
  const here = path === "/download";
  const quiet = inBody !== false || here || path === "/admin";
  useEffect(() => {
    const header = menu.current?.closest("header");
    if (!header || typeof IntersectionObserver === "undefined") return;
    // The installer list only marks a primary file after it knows the visitor's platform.
    if (path === "/download" && !platform) return;
    const actions = document.querySelectorAll("main .btn-primary");
    if (!actions.length) {
      setInBody(false);
      return;
    }
    const visible = new Set<Element>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target);
          else visible.delete(entry.target);
        }
        setInBody(visible.size > 0);
      },
      { rootMargin: `-${header.offsetHeight}px 0px 0px` },
    );
    for (const action of actions) observer.observe(action);
    return () => observer.disconnect();
  }, [path, platform]);

  // The gliding pill: it takes the place and width of the link under the pointer (or in focus),
  // and fades when neither is on a link.
  useEffect(() => {
    const nav = links.current;
    if (!nav) return;
    const place = (link: HTMLElement) => {
      nav.style.setProperty("--glide-x", `${link.offsetLeft}px`);
      nav.style.setProperty("--glide-w", `${link.offsetWidth}px`);
      nav.setAttribute("data-glide", "");
    };
    const onOver = (event: Event) => {
      const link = event.target instanceof Element ? event.target.closest("a") : null;
      if (link instanceof HTMLElement && nav.contains(link)) place(link);
    };
    const onLeave = () => {
      if (!nav.contains(document.activeElement)) nav.removeAttribute("data-glide");
    };
    const onFocusOut = (event: FocusEvent) => {
      if (!(event.relatedTarget instanceof Node && nav.contains(event.relatedTarget)))
        nav.removeAttribute("data-glide");
    };
    nav.addEventListener("pointerover", onOver);
    nav.addEventListener("focusin", onOver);
    nav.addEventListener("pointerleave", onLeave);
    nav.addEventListener("focusout", onFocusOut);
    return () => {
      nav.removeEventListener("pointerover", onOver);
      nav.removeEventListener("focusin", onOver);
      nav.removeEventListener("pointerleave", onLeave);
      nav.removeEventListener("focusout", onFocusOut);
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
    const onOutside = (event: Event) => {
      if (event.target instanceof Node && !details.contains(event.target)) close(false);
    };
    // A link to a part of this page leaves the menu open otherwise.
    const onClick = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest("a")) close(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onOutside);
    document.addEventListener("focusin", onOutside);
    details.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onOutside);
      document.removeEventListener("focusin", onOutside);
      details.removeEventListener("click", onClick);
    };
  }, []);

  const current = (link: { page?: string }) =>
    link.page !== undefined && path === link.page ? ("page" as const) : undefined;

  return (
    <header className="site-nav" data-body-action={inBody ? "" : undefined}>
      <div className="nav-bar">
        <a className="nav-home" href="/" aria-label="Ghost home">
          <Wordmark size={17} />
        </a>
        <nav className="nav-links" aria-label="Main" ref={links}>
          <span className="nav-glide" aria-hidden="true" />
          {LINKS.map((link) => (
            <SectionLink key={link.href} href={link.href} aria-current={current(link)}>
              {link.text}
            </SectionLink>
          ))}
          <a className="nav-github" href={REPOSITORY}>
            <GitHubMark />
            GitHub
          </a>
        </nav>
        <div className="nav-end">
          <a
            className={`btn ${quiet ? "btn-quiet" : "btn-primary"} nav-cta`}
            href="/download"
            aria-current={here ? "page" : undefined}
          >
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
                  <SectionLink key={link.href} href={link.href} aria-current={current(link)}>
                    {link.text}
                  </SectionLink>
                ))}
                <a href={REPOSITORY}>GitHub</a>
              </nav>
              <a
                className={`btn ${here || inBody === null ? "btn-quiet" : "btn-primary"} btn-lg`}
                href="/download"
                aria-current={here ? "page" : undefined}
              >
                Download Ghost
              </a>
            </div>
          </details>
        </div>
      </div>
    </header>
  );
}
