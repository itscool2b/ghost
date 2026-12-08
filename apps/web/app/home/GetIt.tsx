import type { CSSProperties, ReactNode } from "react";
import catalog from "#release-catalog";
import { counted } from "../counted";
import { usePlatform } from "../platform";
import type { ArtifactKind } from "../release-types";
import { GitHubMark, REPOSITORY } from "../repo";
import { Arrow, BoilWing, Opener } from "../ui";
import { SystemGlyph } from "./Hero";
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

/**
 * The close, as Venice ends a page: the wing drawn in one boiling line (it draws itself as it
 * arrives and wavers like a hand-drawn line for a few seconds), the closing words large in the
 * serif with the way to get Ghost beside them, then a card for each system with its installers
 * straight from the release catalog, each through the site's download counter. Before a release
 * is published, each card leads to the download page instead.
 */
export function GetIt() {
  const release = catalog.release;
  const platform = usePlatform();
  return (
    <section className="section get" id="download" aria-labelledby="get-title" data-zone="">
      <div className="wrap">
        <Opener />
        <BoilWing />
        <div className="close">
          <div className="close-text">
            <h2 id="get-title" className="close-title serif" data-reveal="words">
              <span className="close-line">
                <Words text="Bring every agent." />
              </span>{" "}
              <span className="close-line tone">
                <Words text="Keep one window." from={3} />
              </span>
            </h2>
            <p className="lead" data-reveal="soft" style={{ "--delay": "300ms" } as CSSProperties}>
              Ghost is free. Download it, open the agents you already use, and start a chat.
            </p>
          </div>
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
