import { useRef } from "react";
import catalog from "#release-catalog";
import { type Platform, usePlatform } from "../platform";
import { GitHubMark, REPOSITORY } from "../repo";
import { HeroWindow, useHandoffLoop } from "./HeroWindow";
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

/**
 * The opening, as Grok opens its product page with Wabi's serif: the statement large in Source
 * Serif at left, its words sharpening into place one after another (Venice); the line on what Ghost
 * is at right, its first clause in ink; the two tactile pills, Download naming the visitor's
 * system, and the version under them. Under it the app itself, live: the window drawn in HTML
 * (HeroWindow.tsx) replaying one session handed from agent to agent, in the desktop's own Main
 * look. It runs while it is on screen, the tab is visible and motion is welcome; otherwise it is
 * the printed frame. It leans back and comes upright as the page scrolls where the browser ties
 * motion to the scroll. Decorative: the words around it say what it shows.
 */
export function Hero() {
  const platform = usePlatform();
  const release = catalog.release;
  const frame = useRef<HTMLDivElement>(null);
  const state = useHandoffLoop(frame);
  return (
    <section className="hero" id="top" aria-labelledby="hero-title">
      <div className="wrap hero-grid">
        <h1 id="hero-title" className="hero-title serif">
          <span className="hero-line">
            <Words text="Every coding agent," />
          </span>{" "}
          <span className="hero-line">
            <Words text="in one window." from={3} />
          </span>
        </h1>
        <p className="lead hero-lead">
          <strong>
            Claude Code, Codex, Grok Build and the rest, side by side in one desktop app,
          </strong>{" "}
          each signed in with your own account. Free and MIT licensed, for Windows, macOS and Linux.
        </p>
        <div className="hero-actions">
          <a className="btn btn-primary btn-lg" href="/download">
            {platform ? <SystemGlyph platform={platform} /> : null}
            {platform ? `Download for ${platform}` : "Download"}
          </a>
          <a className="btn btn-quiet btn-lg" href={REPOSITORY}>
            <GitHubMark />
            Star on GitHub
          </a>
        </div>
        {release ? <p className="hero-version">Version {release.version}</p> : null}
      </div>
      <div className="wrap hero-stage" data-zone="">
        <div className="hero-tilt">
          <div className="handoff-window" ref={frame} aria-hidden="true">
            <HeroWindow state={state} />
          </div>
        </div>
      </div>
    </section>
  );
}
