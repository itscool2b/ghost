import catalog from "#release-catalog";
import { type Platform, usePlatform } from "../platform";
import { GitHubMark, REPOSITORY } from "../repo";
import { BoilWing } from "../ui";
import { Fold } from "./Paper";
import { Shot } from "./Shot";
import { Words } from "./Words";

/** A plain glyph for the visitor's system, drawn on the pill beside its name. Decorative. */
export function SystemGlyph({ platform }: { platform: Platform }) {
  return (
    <svg
      className="os-glyph"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill={platform === "Windows" ? "currentColor" : "none"}
      stroke={platform === "Windows" ? "none" : "currentColor"}
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {platform === "Windows" ? (
        <path d="M1.5 2.5h5.75v5.25H1.5zM8.75 2.5h5.75v5.25H8.75zM1.5 9.25h5.75v5.25H1.5zM8.75 9.25h5.75v5.25H8.75z" />
      ) : platform === "macOS" ? (
        <>
          <rect x="2.5" y="3" width="11" height="7.5" rx="1.25" />
          <path d="M1 13h14" />
        </>
      ) : (
        <>
          <rect x="1.75" y="2.5" width="12.5" height="11" rx="1.75" />
          <path d="m4.75 6.25 2 1.75-2 1.75M8.5 10h3" />
        </>
      )}
    </svg>
  );
}

export function Hero() {
  const platform = usePlatform();
  const release = catalog.release;
  return (
    <section className="hero" data-scroll="opening" id="top" aria-labelledby="hero-title">
      <div className="wrap hero-grid">
        <Fold />
        <div className="hero-copy">
          <h1 id="hero-title" className="hero-title serif" data-reveal="words">
            <span className="hero-line">
              <Words text="Many agents." />
            </span>{" "}
            <span className="hero-line">
              <Words text="One window." from={2} />
            </span>
          </h1>
          <p className="lead hero-lead">
            Switch coding agents mid-chat. Keep your messages, commands and edits.
          </p>
          <div className="hero-actions">
            <a className="btn btn-primary btn-lg" href="/download">
              {platform ? <SystemGlyph platform={platform} /> : null}
              {platform ? `Download for ${platform}` : "Download"}
            </a>
            <a className="text-link repo-link" href={REPOSITORY}>
              <GitHubMark /> GitHub
            </a>
            {release ? (
              <a className="hero-version text-link" href="/changelog">
                v{release.version}
              </a>
            ) : null}
          </div>
        </div>
        <div className="sculpture" data-model="opening" aria-hidden="true">
          <BoilWing id="boil-hero" />
        </div>
      </div>
      <div className="wrap hero-stage" data-zone="">
        <div className="hero-perch">
          <BoilWing id="boil-perch" />
        </div>
        <div className="handoff-window">
          <Shot
            name="handoff"
            detail="handoff-detail"
            alt="A Ghost chat handed to Codex. Preview what comes along or undo the switch before sending."
            eager
          />
        </div>
      </div>
    </section>
  );
}
