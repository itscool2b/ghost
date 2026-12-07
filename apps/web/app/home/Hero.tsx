import catalog from "#release-catalog";
import { usePlatform } from "../platform";
import { GitHubMark, REPOSITORY } from "../repo";
import { Shot } from "./Shot";
import { Words } from "./Words";

/**
 * The opening: one statement in the middle whose words flip up into place one after another, the
 * name it makes in ink and the rest in grey, one line on what Ghost is, and the two pills, Download
 * naming the visitor's system. Under them the app itself: a real picture of the desktop window
 * (public/product/window.webp, made by scripts/product-images.mjs from the app's own preview), a
 * Claude Code chat with the agent's dev server running in the terminal under it. It leans back and
 * comes upright as the page scrolls, where the browser ties motion to the scroll and motion is
 * welcome; everywhere else it simply stands.
 */
export function Hero() {
  const platform = usePlatform();
  const release = catalog.release;
  return (
    <section className="hero" id="top" aria-labelledby="hero-title">
      <div className="wrap hero-inner">
        <h1 id="hero-title" className="hero-title">
          <span className="hero-line">
            <Words text="Every coding agent," />
          </span>{" "}
          <span className="hero-line tone">
            <Words text="in one window." from={3} />
          </span>
        </h1>
        <p className="hero-lead">
          Claude Code, Codex, Grok Build and the rest, side by side in one desktop app, each signed
          in with your own account. Free and MIT licensed, for Windows, macOS and Linux.
        </p>
        <div className="hero-actions">
          <a className="btn btn-primary btn-lg" href="/download">
            {platform ? `Download for ${platform}` : "Download"}
          </a>
          <a className="btn btn-quiet btn-lg" href={REPOSITORY}>
            <GitHubMark />
            Star on GitHub
          </a>
        </div>
        {release ? <p className="hero-version">Version {release.version}</p> : null}
      </div>
      <div className="wrap hero-picture">
        <Shot
          name="window"
          eager
          className="hero-shot"
          alt="Ghost's window: a Claude Code chat that made the sidebar easier to scan, its finished turn open, with the dev server the agent started running in the terminal under it."
        />
      </div>
    </section>
  );
}
