import catalog from "#release-catalog";
import { counted } from "../counted";
import { SystemGlyph } from "../home/Hero";
import { WingSprite } from "../home/Sprite";
import { pageMeta } from "../meta";
import { usePlatform } from "../platform";
import { REPOSITORY } from "../repo";
import { Arrow, DisclosureSummary, Page, SectionLink } from "../ui";
import { DownloadSketch } from "./sketches";

export const meta = () =>
  pageMeta({
    title: "Download Ghost ADE · Windows, macOS and Linux",
    description:
      "Ghost for Windows, macOS and Linux: every installer with its requirements and checksum. Free and MIT licensed.",
    path: "/download",
  });

const PLATFORMS = [
  {
    name: "Windows",
    architectures: "x64 and ARM64",
    format: "NSIS installer",
    requirements: "Windows 10 or newer, with Microsoft Edge WebView2",
  },
  {
    name: "macOS",
    architectures: "Apple silicon and Intel",
    format: "Universal DMG",
    requirements: "macOS 13.3 or newer",
  },
  {
    name: "Linux",
    architectures: "x64",
    format: "deb, rpm and AppImage",
    requirements:
      "glibc 2.35 or newer and WebKitGTK 4.1: Ubuntu 22.04, Debian 12, Fedora 36 or newer",
  },
] as const;

/**
 * How to open a build nobody has signed, system by system. Shown only for such a build: a signed
 * release opens without any of this.
 */
function InstallSteps({
  downloads,
  windowsSigned,
}: {
  downloads: readonly { kind: string; file: string }[];
  windowsSigned: boolean;
}) {
  const file = (kind: string) => downloads.find((download) => download.kind === kind)?.file;
  const deb = file("linux_x64_deb");
  const rpm = file("linux_x64_rpm");
  const appimage = file("linux_x64_appimage");
  return (
    <ul>
      {windowsSigned ? (
        <li>
          <strong>Windows.</strong> Both installers are digitally signed. To check the signature,
          right-click the installer and open Properties, then Digital Signatures. If Windows reports
          an invalid signature, stop and download the installer again.
        </li>
      ) : (
        <li>
          <strong>Windows.</strong> SmartScreen says "Windows protected your PC". Choose More info,
          then Run anyway. Where Smart App Control is on, it may block the installer outright; do
          not turn it off for Ghost.
        </li>
      )}
      <li>
        <strong>macOS.</strong> The first time you open Ghost, macOS refuses. Open System Settings,
        then Privacy &amp; Security, and choose Open Anyway beside the message about Ghost.
      </li>
      <li>
        <strong>Linux.</strong> On Debian and Ubuntu, <code>sudo apt install ./{deb}</code>. On
        Fedora, <code>sudo dnf install ./{rpm}</code>. Anywhere else,{" "}
        <code>chmod +x {appimage}</code> and run it.
      </li>
    </ul>
  );
}

export default function Download() {
  const release = catalog.release;
  // Only the universal installer covers every architecture on its system.
  const platform = usePlatform();
  // A missing Windows flag on an older catalog must never imply publisher signing.
  const updates = release?.signed === true;
  const windowsSigned = release?.windows_signed === true;
  const warned = release !== null && release.publisher_signed !== true;
  return (
    <Page
      wide
      art={
        <>
          <WingSprite />
          <DownloadSketch />
        </>
      }
      title="Download Ghost ADE."
      lead={
        release
          ? `Version ${release.version} for Windows, macOS and Linux. Free and MIT licensed.`
          : "Installers for Windows, macOS and Linux are on the way."
      }
    >
      {release?.channel === "staging" ? (
        <p className="note download-status" role="status">
          Staging preview. These builds are for release qualification.
        </p>
      ) : null}
      {warned ? (
        <p className="note download-status" role="status">
          {!updates
            ? "Preview build. These installers are unsigned and do not update themselves."
            : windowsSigned
              ? "Windows installers are signed. Apple has not notarized the Mac app. Once installed, Ghost updates itself."
              : "Your system warns about the missing publisher signature. Once installed, Ghost updates itself."}
        </p>
      ) : null}
      <div className="installers">
        {PLATFORMS.map((os) => {
          const files =
            release?.downloads.filter((file) => file.kind.startsWith(os.name.toLowerCase())) ?? [];
          return (
            <section key={os.name} id={os.name.toLowerCase()} className="installer-group">
              <div>
                <h2 className="download-name">
                  <SystemGlyph platform={os.name} />
                  {os.name}
                </h2>
                <p className="download-sub">{os.architectures}</p>
              </div>
              <div>
                {files.length ? (
                  files.map((download) => (
                    <article className="installer" key={download.kind}>
                      <div className="installer-heading">
                        <h3>
                          {download.label.split(" · ").slice(1).join(" · ") || os.format}{" "}
                          <span>{download.file.split(".").pop()?.toUpperCase()}</span>
                        </h3>
                        <span className="mono">
                          {(download.bytes / 1024 / 1024).toFixed(1)} MiB
                        </span>
                      </div>
                      <a
                        className={
                          platform === "macOS" && download.kind === "macos_universal_dmg"
                            ? "btn btn-primary"
                            : "btn btn-quiet"
                        }
                        href={counted(download.url)}
                        rel="nofollow"
                        aria-label={`Download ${download.label}`}
                      >
                        Download <Arrow />
                      </a>
                      <details>
                        <DisclosureSummary>Requirements and SHA-256</DisclosureSummary>
                        <p>{download.requirements}</p>
                        <dl className="data-rows">
                          <div className="data-row">
                            <dt>Version</dt>
                            <dd className="mono">{release?.version}</dd>
                          </div>
                          <div className="data-row">
                            <dt>Package</dt>
                            <dd className="mono">{download.file}</dd>
                          </div>
                          <div className="data-row">
                            <dt>SHA-256</dt>
                            <dd>
                              <code className="mono">{download.sha256}</code>
                            </dd>
                          </div>
                        </dl>
                        <SectionLink className="text-link" href="#before-you-install">
                          Before you install <Arrow />
                        </SectionLink>
                      </details>
                    </article>
                  ))
                ) : (
                  <div className="installer">
                    <p>
                      {os.requirements}. {os.format}.
                    </p>
                    <button type="button" className="btn btn-quiet" disabled>
                      Installer coming soon
                    </button>
                    <p>Not published. SHA-256 available with release.</p>
                  </div>
                )}
              </div>
            </section>
          );
        })}
      </div>
      <div className="prose-sections">
        {release ? (
          <section className="prose prose-section" aria-labelledby="release-notes">
            <h2 id="release-notes">Release notes · {release.version}</h2>
            <p className="note">
              <time dateTime={release.pub_date}>{release.pub_date.slice(0, 10)}</time>
            </p>
            <p className="release-notes">{release.notes}</p>
            <a className="text-link" href={release.checksums_url}>
              All SHA-256 checksums <Arrow direction="up-right" />
            </a>
          </section>
        ) : null}
        <section className="prose prose-section" aria-labelledby="before-you-install">
          <h2 id="before-you-install">Before you install</h2>
          <p>
            {!release
              ? "Installers, checksums, and versioned release notes will appear here together. There is no public download to verify yet."
              : updates
                ? "Before installing, compare the file’s checksum with the value under Requirements and SHA-256. Ghost verifies the signature of each subsequent update."
                : "Compare the downloaded file's SHA-256 checksum with the value under Requirements and SHA-256 before installing. It is the only check these builds have."}
          </p>
          {warned && release ? (
            <>
              <p>
                {!windowsSigned && "These installers have no publisher signature. "}
                Each installer is built from <a href={REPOSITORY}>the public source</a> by its own
                workflow.{" "}
                {updates
                  ? "Ghost shows Update when a new version is ready."
                  : "They do not update themselves: come back here for a newer one."}
              </p>
              <InstallSteps downloads={release.downloads} windowsSigned={windowsSigned} />
            </>
          ) : (
            <p>
              Preview builds may be unsigned. Review the source and build provenance before running
              one. If your system blocks a build, stop and report the exact warning. Do not disable
              operating-system security protections.
            </p>
          )}
        </section>
      </div>
    </Page>
  );
}
