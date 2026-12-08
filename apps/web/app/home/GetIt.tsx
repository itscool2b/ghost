import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import catalog from "#release-catalog";
import { counted } from "../counted";
import { useInView, usePageVisible, useReducedMotion } from "../motion";
import { usePlatform } from "../platform";
import type { ArtifactKind } from "../release-types";
import { GitHubMark, REPOSITORY } from "../repo";
import { Arrow, BoilWing } from "../ui";
import { SystemGlyph } from "./Hero";
import { AGENTS } from "./Sprite";
import { Words } from "./Words";

/** In the order the heading names them. */
const SYSTEMS: readonly {
  name: string;
  kinds: readonly ArtifactKind[];
  /** What it needs, before a release says so itself. */
  needs: string;
  glyph: ReactNode;
}[] = [
  {
    name: "Windows",
    kinds: ["windows_x64_nsis", "windows_arm64_nsis"],
    needs: "Windows 10 or newer, on x64 and ARM64",
    glyph: <path d="M3.5 4.5h7v7h-7zM13.5 4.5h7v7h-7zM3.5 13.5h7v6h-7zM13.5 13.5h7v6h-7z" />,
  },
  {
    name: "macOS",
    kinds: ["macos_universal_dmg"],
    needs: "macOS 13.3 or newer, on Apple silicon and Intel",
    glyph: (
      <>
        <rect x="4.5" y="5" width="15" height="10.5" rx="1.5" />
        <path d="M2.5 19h19" />
      </>
    ),
  },
  {
    name: "Linux",
    kinds: ["linux_x64_appimage", "linux_x64_deb", "linux_x64_rpm"],
    needs: "x64: Ubuntu 22.04, Debian 12, Fedora 36 or newer",
    glyph: (
      <>
        <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
        <path d="m7.5 9.5 3 2.5-3 2.5M12.5 14.5h4" />
      </>
    ),
  },
];

/** How long each agent's colour holds the closing plate before the next one floods in, in ms. */
const TURN = 4200;

/** The agent at a place in brand order, going round. */
const agentAt = (index: number) => AGENTS[index % AGENTS.length] ?? "claude-code";

/**
 * The close: one last plate, the largest on the page, with the closing words in the serif, the
 * way to get Ghost under them and the wing drawn large beside them in one boiling line (it draws
 * itself as it arrives). The plate wears each agent's colour in turn: while it is on screen, the
 * tab is visible and motion is welcome, the next agent's colour floods in from the wing every few
 * seconds, as the opening's plate does at a handoff. Without scripts, or where motion is not
 * welcome, it rests in the first agent's colour. Then a card for each system with its installers
 * straight from the release catalog, each through the site's download counter. Before a release
 * is published, each card leads to the download page instead.
 */
export function GetIt() {
  const release = catalog.release;
  const platform = usePlatform();
  const plate = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const visible = usePageVisible();
  const inView = useInView(plate, { threshold: 0.35 });
  /** The agent whose colour the plate wears, and the one it wore before. */
  const [hue, setHue] = useState({ at: 0, before: 0 });

  useEffect(() => {
    if (reduced || !visible || !inView) return;
    const timer = window.setInterval(
      () => setHue(({ at }) => ({ before: at, at: (at + 1) % AGENTS.length })),
      TURN,
    );
    return () => window.clearInterval(timer);
  }, [reduced, visible, inView]);

  return (
    <section className="section get" id="download" aria-labelledby="get-title" data-zone="">
      <div className="wrap">
        <div
          className="close plate"
          ref={plate}
          data-stage={agentAt(hue.before)}
          data-reveal="card"
          data-scroll=""
        >
          <i
            key={hue.at}
            className="plate-flood"
            data-stage={agentAt(hue.at)}
            data-flood={hue.at === hue.before ? undefined : ""}
            aria-hidden="true"
          />
          <div className="close-text">
            <h2 id="get-title" className="close-title serif" data-reveal="words">
              <span className="close-line">
                <Words text="Bring every agent." />
              </span>{" "}
              <span className="close-line">
                <Words text="Keep one window." from={3} />
              </span>
            </h2>
            <p className="lead" data-reveal="soft" style={{ "--delay": "300ms" } as CSSProperties}>
              Ghost is free. Download it, open the agents you already use, and start a chat.
            </p>
            <div
              className="close-actions"
              data-reveal="soft"
              style={{ "--delay": "420ms" } as CSSProperties}
            >
              <a className="btn btn-primary btn-lg" href="/download">
                {platform ? <SystemGlyph platform={platform} /> : null}
                {platform ? `Download for ${platform}` : "Download Ghost"}
              </a>
              <a className="btn btn-quiet btn-lg" href={REPOSITORY}>
                <GitHubMark />
                Star on GitHub
              </a>
            </div>
          </div>
          <div className="close-art">
            <BoilWing />
          </div>
        </div>
        <ul className="get-cards">
          {SYSTEMS.map((system, index) => {
            const downloads = (release?.downloads ?? []).filter((download) =>
              system.kinds.includes(download.kind),
            );
            return (
              <li
                key={system.name}
                className="get-card"
                data-reveal="card"
                style={{ "--delay": `${index * 90}ms` } as CSSProperties}
              >
                <svg
                  className="get-glyph"
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  focusable="false"
                >
                  {system.glyph}
                </svg>
                <div className="get-name">
                  <h3>{system.name}</h3>
                  <p>{downloads[0]?.requirements ?? system.needs}</p>
                </div>
                <div className="get-actions">
                  {downloads.length > 0 ? (
                    downloads.map((download, place) => (
                      <a
                        key={download.kind}
                        className={place === 0 ? "btn btn-primary" : "btn btn-quiet"}
                        href={counted(download.url)}
                        rel="nofollow"
                        aria-label={`Download ${download.label}`}
                      >
                        {download.label.split(" · ").at(-1)}
                      </a>
                    ))
                  ) : (
                    <a className="btn btn-quiet" href="/download">
                      Download page
                    </a>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <p className="get-more">
          {release ? <span>Version {release.version}</span> : null}
          <a className="text-link" href="/download">
            Checksums and release notes <Arrow />
          </a>
        </p>
      </div>
    </section>
  );
}
