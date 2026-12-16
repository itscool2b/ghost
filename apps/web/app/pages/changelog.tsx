import { useEffect, useRef } from "react";
import { useLocation } from "react-router";
// The repository's CHANGELOG.md, parsed when the site is built (scripts/changelog.ts).

import catalog from "#release-catalog";
import days from "../changelog-data";
import type { ChangelogDay } from "../changelog-types";
import { WingSprite } from "../home/Sprite";
import { pageMeta } from "../meta";
import { REPOSITORY } from "../repo";
import { Arrow, Page, SectionLink } from "../ui";
import { ChangelogSketch } from "./sketches";

export const meta = () =>
  pageMeta({
    title: "Changelog · Ghost",
    description: "Every change merged into Ghost, newest first.",
    path: "/changelog",
  });

/** A line's text with its `code` set in the mono face. */
function Inline({ text }: { text: string }) {
  const parts = text.split("`");
  return (
    <>
      {parts.map((part, i) =>
        // biome-ignore lint/suspicious/noArrayIndexKey: a fixed line; the position is identity.
        i % 2 === 1 ? <code key={i}>{part}</code> : part,
      )}
    </>
  );
}

/** The days by the month they fell in, newest first: "December 2026" and its days. */
function byMonth(list: readonly ChangelogDay[]) {
  const months: { key: string; label: string; days: ChangelogDay[] }[] = [];
  for (const day of list) {
    const key = day.date.slice(0, 7);
    const month = months.at(-1);
    if (month?.key === key) month.days.push(day);
    else months.push({ key, label: day.label.split(" ").slice(1).join(" "), days: [day] });
  }
  return months;
}

/**
 * Every change merged into Ghost, by month and day, straight from CHANGELOG.md. Each line opens in
 * ink and explains itself in grey, and ends with a link to its pull request in the public
 * repository.
 */
const months = byMonth(days);
function MonthLinks() {
  return (
    <nav aria-label="Months">
      {months.map((month) => (
        <SectionLink key={month.key} href={`#month-${month.key}`}>
          {month.label}
        </SectionLink>
      ))}
    </nav>
  );
}

export default function Changelog() {
  const rail = useRef<HTMLDivElement>(null);
  const { hash } = useLocation();
  useEffect(() => {
    // A late font swap can change thousands of line breaks above an early jump. Use the
    // native anchor again once the text settles, unless the reader has moved on.
    if (!hash.startsWith("#month-") || document.fonts.status !== "loading") return;
    let moved = false;
    const cancel = () => {
      moved = true;
    };
    const events = ["pointerdown", "touchstart", "wheel", "keydown"];
    for (const event of events) window.addEventListener(event, cancel, { passive: true });
    const cleanup = () => {
      cancel();
      for (const event of events) window.removeEventListener(event, cancel);
    };
    void document.fonts.ready.then(() => {
      if (!moved && hash === location.hash) {
        document.getElementById(hash.slice(1))?.scrollIntoView();
      }
      cleanup();
    });
    return cleanup;
  }, [hash]);
  useEffect(() => {
    const root = rail.current;
    if (!root || !window.IntersectionObserver) return;
    const links = Array.from(root.querySelectorAll("a"));
    const sections = Array.from(document.querySelectorAll(".release-month"));
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const index = sections.indexOf(entry.target);
          root.style.setProperty("--month", String(index));
          for (const [i, a] of links.entries()) {
            if (i === index) a.setAttribute("aria-current", "location");
            else a.removeAttribute("aria-current");
          }
        }
      },
      { rootMargin: "-22% 0px -72% 0px" },
    );
    for (const section of sections) observer.observe(section);
    return () => observer.disconnect();
  }, []);
  const release = catalog.release;
  return (
    <Page
      wide
      art={
        <>
          <WingSprite />
          <ChangelogSketch />
        </>
      }
      title="Changelog."
      tone="Every change, as it lands."
      lead={
        <>
          {release
            ? `Version ${release.version} is available, with its release notes, requirements and checksums on the download page.`
            : "No public installer is published yet. Its release notes and checksums will be on the download page."}{" "}
          <a className="text-link" href="/download">
            Download <Arrow />
          </a>
        </>
      }
    >
      <div className="archive" id="months">
        <div className="month-index" ref={rail}>
          <svg className="bookmark" viewBox="0 0 40 96" aria-hidden="true">
            <path d="M4 5L35 4L36 84L19 66L4 87ZM9 14l14-2m-14 9 21-3m-21 9 17-3" />
          </svg>
          <MonthLinks />
        </div>
        <details className="month-menu">
          <summary>Jump to a month</summary>
          <MonthLinks />
        </details>
        <div className="changes">
          {months.map((month) => (
            <section
              className="release-month"
              key={month.key}
              aria-labelledby={`month-${month.key}`}
            >
              <h2 id={`month-${month.key}`}>{month.label}</h2>
              {month.days.map((day) => (
                <div className="release-entry" key={day.date}>
                  <div className="release-meta">
                    <h3>
                      <time dateTime={day.date}>{day.label.split(" ").slice(0, 2).join(" ")}</time>
                    </h3>
                    <span>
                      {day.entries.length} {day.entries.length === 1 ? "change" : "changes"}
                    </span>
                  </div>
                  <ul className="change-list">
                    {day.entries.map((entry) => (
                      <li key={entry.pull} className="change">
                        <p>
                          <strong>
                            <Inline text={entry.head} />
                          </strong>
                          {entry.rest ? (
                            <>
                              {" "}
                              <Inline text={entry.rest} />
                            </>
                          ) : null}
                        </p>
                        <a className="change-pull" href={`${REPOSITORY}/pull/${entry.pull}`}>
                          <span className="sr-only">Pull request </span>#{entry.pull}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              <SectionLink className="text-link month-return" href="#months">
                Back to months <Arrow direction="up-right" />
              </SectionLink>
            </section>
          ))}
        </div>
      </div>
    </Page>
  );
}
