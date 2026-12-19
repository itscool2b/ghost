import { useState } from "react";
import { type Platform, usePlatform } from "../platform";
import { GitHubMark, REPOSITORY } from "../repo";
import { Boil, SectionLink, WingLines } from "../ui";
import { contours, flight, shading, tracks } from "./flight";
import { AGENT_OPTIONS, AgentGlyph } from "./Sprite";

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

const capabilities = [
  ["Switch agents mid-chat", " and take your messages, commands and edits with you.", "#agents"],
  ["Run agents in parallel", " with a separate Git worktree for each chat.", "#factory"],
  ["Review every change", " from the desktop or a paired phone.", "#remote"],
] as const;

function AgentStrip() {
  const [paused, setPaused] = useState(false);
  return (
    <nav className="agent-strip" aria-label="Supported coding agents" data-zone="">
      <div className="agent-window" data-paused={paused || undefined}>
        <div className="agent-track">
          {/* A second lap covers the seam. Only the first is in the reading and tab order. */}
          {[false, true].map((repeat) => (
            <div className="agent-lap" key={String(repeat)} aria-hidden={repeat || undefined}>
              {AGENT_OPTIONS.map(({ id, label }) => (
                <SectionLink
                  href="#all-agents"
                  key={id}
                  tabIndex={repeat ? -1 : undefined}
                  onClick={() =>
                    document
                      .querySelector<HTMLInputElement>(`input[name="agent"][value="${id}"]`)
                      ?.click()
                  }
                >
                  <AgentGlyph agent={id} size={32} />
                  {id === "generic" ? "Any ACP agent" : label}
                </SectionLink>
              ))}
            </div>
          ))}
        </div>
      </div>
      <button
        className="btn btn-quiet agent-playback"
        type="button"
        aria-label={paused ? "Play agent animation" : "Pause agent animation"}
        onClick={() => setPaused(!paused)}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <path d={paused ? "M5 2.5 13 8 5 13.5Z" : "M4 3h2.5v10H4zm5.5 0H12v10H9.5z"} />
        </svg>
      </button>
    </nav>
  );
}

export function DownloadActions() {
  const platform = usePlatform();
  return (
    <>
      <a className="btn btn-primary btn-lg" href="/download">
        {platform && <SystemGlyph platform={platform} />}
        {platform ? `Download for ${platform}` : "Download Ghost"}
      </a>
      <a className="btn btn-quiet btn-lg" href={REPOSITORY}>
        <GitHubMark />
        GitHub
      </a>
    </>
  );
}

export function Hero() {
  return (
    <section className="hero wrap" id="top" aria-labelledby="hero-title">
      <SectionLink className="announcement" href="#shipped">
        <span>See what the latest features are!</span>
        <span className="btn btn-quiet btn-sm">
          See what’s new <span aria-hidden="true">›</span>
        </span>
      </SectionLink>
      <div className="hero-grid">
        <div className="hero-copy">
          <h1 id="hero-title" className="hero-title">
            Many agents.
            <br /> One window.
          </h1>
          <p className="mobile-lead mono">Switch coding agents mid-chat.</p>
          <div className="hero-actions">
            <DownloadActions />
          </div>
        </div>
        <div className="sculpture" aria-hidden="true">
          <svg
            className="flight-tracks"
            aria-hidden="true"
            viewBox="-510 -300 1020 600"
            focusable="false"
          >
            {tracks.map(({ rx, ry, angle, opacity }) => (
              <ellipse key={rx} rx={rx} ry={ry} transform={`rotate(${angle})`} opacity={opacity} />
            ))}
          </svg>
          <Boil
            id="flight"
            className="flight"
            viewBox={flight.bounds}
            wobble={7}
            grain={0.012}
            over={
              <>
                <path className="orbit" d={flight.orbit} />
                <path className="satellite" d={flight.orbit} pathLength={100} />
                <path className="guide" d={flight.guide} />
              </>
            }
          >
            <g className="airframe">
              <WingLines />
              <path className="crease" d={flight.crease} pathLength={1} />
              <path className="hatch contours" d={contours} />
              <path className="hatch" d={shading} />
            </g>
          </Boil>
        </div>
        <nav aria-label="What Ghost does" className="capabilities">
          {capabilities.map(([title, copy, url]) => (
            <SectionLink href={url} key={url}>
              {title}
              <span className="capability-detail">
                <span>{copy}</span>
              </span>
            </SectionLink>
          ))}
        </nav>
      </div>
      <AgentStrip />
    </section>
  );
}
