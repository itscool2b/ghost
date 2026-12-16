import type { CSSProperties } from "react";
import catalog from "#release-catalog";
import { counted } from "../counted";
import { usePlatform } from "../platform";
import type { ArtifactKind } from "../release-types";
import { GitHubMark, REPOSITORY } from "../repo";
import { Arrow, Boil } from "../ui";
import { SystemGlyph } from "./Hero";
import { boxPath } from "./lines";
import { Tear } from "./Paper";
import { Flight } from "./Sketch";
import { Words } from "./Words";

/** In the order the heading names them. */
const SYSTEMS: readonly {
  name: string;
  kinds: readonly ArtifactKind[];
  /** What it needs, before a release says so itself. */
  needs: string;
  /** Its glyph drawn by hand: the lines of a 24-unit glyph, each its own path. */
  glyph: readonly string[];
}[] = [
  {
    name: "Windows",
    kinds: ["windows_x64_nsis", "windows_arm64_nsis"],
    needs: "Windows 10 or newer, on x64 and ARM64",
    glyph: ["M3.5 4.5h7v7h-7Z", "M13.5 4.5h7v7h-7Z", "M3.5 13.5h7v6h-7Z", "M13.5 13.5h7v6h-7Z"],
  },
  {
    name: "macOS",
    kinds: ["macos_universal_dmg"],
    needs: "macOS 13.3 or newer, on Apple silicon and Intel",
    glyph: [boxPath(4.5, 5, 15, 10.5, 1.5), "M2.5 19h19"],
  },
  {
    name: "Linux",
    kinds: ["linux_x64_appimage", "linux_x64_deb", "linux_x64_rpm"],
    needs: "x64: Ubuntu 22.04, Debian 12, Fedora 36 or newer",
    glyph: [boxPath(3.5, 4.5, 17, 15, 2), "m7.5 9.5 3 2.5-3 2.5", "M12.5 14.5h4"],
  },
];

export function GetIt() {
  const release = catalog.release;
  const platform = usePlatform();

  return (
    <section className="section get" id="download" aria-labelledby="get-title" data-zone="">
      <div className="wrap">
        <Tear />
        <div className="close" data-scroll="">
          <div className="close-text">
            <h2 id="get-title" className="close-title serif" data-reveal="words">
              <span className="close-line">
                <Words text="Take Ghost" />
              </span>{" "}
              <span className="close-line">
                <Words text="with you." from={2} />
              </span>
            </h2>
            <p className="lead" data-reveal="soft" style={{ "--delay": "300ms" } as CSSProperties}>
              Free and MIT licensed for Windows, macOS and Linux.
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
          <div className="close-art" data-model="closing">
            <Flight />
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
                data-boil-host=""
                data-reveal="card"
                style={{ "--delay": `${index * 90}ms` } as CSSProperties}
              >
                <Boil
                  id={`get-${system.name.toLowerCase()}`}
                  className="get-glyph"
                  viewBox="0 0 24 24"
                  wobble={2.2}
                  grain={0.08}
                  boil="hover"
                >
                  {system.glyph.map((d, line) => (
                    <path key={d} d={d} pathLength={1} style={{ "--i": line } as CSSProperties} />
                  ))}
                </Boil>
                <div className="get-name">
                  <h3>{system.name}</h3>
                  <p>{downloads[0]?.requirements ?? system.needs}</p>
                </div>
                <div className="get-actions">
                  {downloads.length > 0 ? (
                    downloads.map((download) => (
                      <a
                        key={download.kind}
                        className="btn btn-quiet"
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
