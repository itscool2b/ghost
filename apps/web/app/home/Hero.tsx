import { AGENT_BRANDS } from "@ghost/ui";
import { LOGO_PATH, LOGO_VIEWBOX } from "@ghost/ui/graphite";
import { type Platform, usePlatform } from "../platform";
import { GitHubMark, REPOSITORY } from "../repo";
import { SectionLink } from "../ui";
import { SpriteMark } from "./Sprite";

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
const featured = ["claude-code", "codex", "cursor", "grok", "opencode", "hermes"] as const;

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
      <a className="announcement" href="/changelog">
        <span>Browser annotations are now editable</span>
        <span className="btn btn-quiet btn-sm">
          See what’s new <span aria-hidden="true">›</span>
        </span>
      </a>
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
        <div className="sculpture" data-model="opening" aria-hidden="true">
          <svg aria-hidden="true" viewBox={`0 0 ${LOGO_VIEWBOX.join(" ")}`} focusable="false">
            <defs>
              <linearGradient id="wing-light" x1="0%" x2="26%" y1="0%" y2="100%">
                <stop stopColor="currentColor" />
                <stop offset="1" stopColor="var(--s-line-strong)" />
              </linearGradient>
            </defs>
            <path fillRule="evenodd" fill="url(#wing-light)" d={LOGO_PATH} />
          </svg>
        </div>
        <nav aria-label="What Ghost does" className="capabilities">
          {capabilities.map(([title, copy, url]) => (
            <SectionLink href={url} key={url}>
              {title}
              <span>{copy}</span>
            </SectionLink>
          ))}
        </nav>
      </div>
      <nav className="agent-strip" aria-label="Supported coding agents">
        {featured.map((agent) => (
          <SectionLink href="#all-agents" key={agent}>
            <SpriteMark agent={agent} size={32} />
            {AGENT_BRANDS[agent].name}
          </SectionLink>
        ))}
      </nav>
    </section>
  );
}
