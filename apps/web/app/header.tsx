import { Wordmark } from "@ghost/ui/graphite";
import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { usePlatform } from "./platform";
import { GitHubMark, REPOSITORY } from "./repo";
import { SectionLink } from "./ui";

const groups = [
  {
    title: "Product",
    columns: [
      {
        title: "Work with agents",
        links: [
          ["Agents", "/#agents"],
          ["Handoff", "/#handoff"],
          ["Software Factory", "/#factory"],
        ],
      },
      {
        title: "Tools",
        links: [
          ["Features", "/#features"],
          ["Games", "/#games"],
          ["Remote access", "/#remote"],
        ],
      },
    ],
  },
  {
    title: "Resources",
    columns: [
      {
        title: "Learn",
        links: [
          ["Recently shipped", "/#shipped"],
          ["Security", "/#trust"],
          ["Changelog", "/changelog"],
        ],
      },
      {
        title: "Support",
        links: [
          ["Download", "/download"],
          ["Contact", "mailto:ghostade.support@gmail.com"],
          ["GitHub", REPOSITORY],
        ],
      },
    ],
  },
] as const;

function Navigation({ mobile = false, path }: { mobile?: boolean; path: string }) {
  const hovering = useRef<HTMLDetailsElement | null>(null);
  return (
    <nav className="nav-links" aria-label={mobile ? "Menu" : "Main"}>
      {groups.map((group) => (
        <details
          name={mobile ? "mobile-groups" : "desktop-groups"}
          key={group.title}
          className="nav-group"
          onPointerEnter={(e) => {
            if (
              !mobile &&
              e.pointerType === "mouse" &&
              !e.currentTarget.closest("nav")?.querySelector("details[open]:focus-within")
            ) {
              hovering.current = e.currentTarget;
              e.currentTarget.open = true;
            }
          }}
          onPointerLeave={(e) => {
            if (!mobile && e.pointerType === "mouse" && !e.currentTarget.matches(":focus-within"))
              e.currentTarget.open = false;
          }}
        >
          {/* biome-ignore lint/a11y/noStaticElementInteractions: The native summary handles keyboard activation. A pointer click keeps a hover-open menu visible. */}
          <summary
            onClick={(e) => {
              if (
                e.detail &&
                hovering.current === e.currentTarget.parentElement &&
                hovering.current?.open
              )
                e.preventDefault();
              hovering.current = null;
            }}
          >
            {group.title}
          </summary>
          <div className="nav-panel">
            <div className="wrap">
              {group.columns.map((column) => (
                <div key={column.title}>
                  <p>{column.title}</p>
                  {column.links.map(([label, url]) => (
                    <SectionLink key={url} href={url}>
                      {label}
                    </SectionLink>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </details>
      ))}
      <SectionLink href="/changelog" aria-current={path === "/changelog" ? "page" : undefined}>
        Changelog
      </SectionLink>
      <SectionLink href="/#faq">FAQ</SectionLink>
      {mobile && (
        <a className="btn btn-quiet" href={REPOSITORY}>
          <GitHubMark />
          GitHub
        </a>
      )}
    </nav>
  );
}

export function SiteHeader() {
  const menu = useRef<HTMLDetailsElement>(null);
  const bar = useRef<HTMLElement>(null);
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

  useEffect(() => {
    const header = bar.current;
    if (!header) return;
    const close = (event: Event) => {
      const esc = event instanceof KeyboardEvent && event.key === "Escape";
      if (event instanceof KeyboardEvent && !esc) return;
      const link =
        event.type === "click" && event.target instanceof Element && event.target.closest("a");
      for (const details of header.querySelectorAll("details[open]")) {
        if (esc || link || !(event.target instanceof Node && details.contains(event.target))) {
          const restore = esc && details.contains(document.activeElement);
          details.removeAttribute("open");
          if (restore) details.querySelector("summary")?.focus();
        }
      }
    };
    const controller = new AbortController();
    for (const type of ["keydown", "pointerdown", "focusin", "click"])
      document.addEventListener(type, close, { signal: controller.signal });
    return () => controller.abort();
  }, []);
  return (
    <header ref={bar} className="site-nav" data-body-action={inBody ? "" : undefined}>
      <div className="wrap nav-bar">
        <a className="nav-home" href="/" aria-label="Ghost home">
          <Wordmark size={18} />
        </a>
        <Navigation path={path} />
        <div className="nav-end">
          <a className="btn btn-quiet nav-github" href={REPOSITORY}>
            <GitHubMark />
            GitHub
          </a>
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
              <Navigation mobile path={path} />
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
