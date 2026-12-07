import type { ReactNode } from "react";
import catalog from "#release-catalog";
import { counted } from "../counted";
import type { ArtifactKind } from "../release-types";
import { Arrow, LineWing } from "../ui";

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
 * Where to get it: the wing drawing itself, the heading and a line on the version, then a card
 * for each system with its installers straight from the release catalog, each through the site's
 * download counter, and the way to the download page with every checksum. Before a release is
 * published, each card leads to the download page instead.
 */
export function GetIt() {
  const release = catalog.release;
  return (
    <section className="section get" id="download" aria-labelledby="get-title" data-zone="">
      <div className="wrap center-head">
        <LineWing />
        <h2 id="get-title" className="title">
          Download Ghost. <span className="tone">Free for Windows, macOS and Linux.</span>
        </h2>
        <p className="lead">
          {release
            ? `Version ${release.version}. Every installer is listed with its checksum on the download page.`
            : "Installers are on the way. The download page will list each one with its checksum."}
        </p>
      </div>
      <div className="wrap">
        <ul className="get-cards">
          {SYSTEMS.map((system) => {
            const downloads = (release?.downloads ?? []).filter((download) =>
              system.kinds.includes(download.kind),
            );
            return (
              <li key={system.name} className="get-card">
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
                    downloads.map((download, index) => (
                      <a
                        key={download.kind}
                        className={index === 0 ? "btn btn-primary" : "btn btn-quiet"}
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
          <a className="text-link" href="/download">
            Checksums and release notes <Arrow />
          </a>
        </p>
      </div>
    </section>
  );
}
