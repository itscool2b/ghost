import { Agents } from "../home/Agents";
import { Away } from "../home/Away";
import { Factory } from "../home/Factory";
import { Faq } from "../home/Faq";
import { Features } from "../home/Features";
import { Games } from "../home/Games";
import { GetIt } from "../home/GetIt";
import { Hero } from "../home/Hero";
import { Shipped } from "../home/Shipped";
import { AgentSprite } from "../home/Sprite";
import { Trust } from "../home/Trust";
import { pageMeta } from "../meta";

export const meta = () =>
  pageMeta({
    title: "Ghost ADE · One window for every coding agent",
    description:
      "Run Claude Code, Codex, Grok Build and every other coding agent you use side by side in one desktop app for Windows, macOS and Linux. Free and MIT licensed.",
    path: "/",
  });

/** The markup also serves as the complete, script-free product tour. */
export default function Home() {
  return (
    <main id="main" className="home">
      <AgentSprite />
      <Hero />
      <Agents />
      <Factory />
      <Away />
      <Shipped />
      <div className="wrap extras">
        <details className="expand">
          <summary>All features</summary>
          <Features />
        </details>
        <details className="expand">
          <summary>Game development</summary>
          <Games />
        </details>
        <details className="expand">
          <summary>Security and permissions</summary>
          <Trust />
        </details>
        <details className="expand">
          <summary>Frequently asked questions</summary>
          <Faq />
        </details>
      </div>
      <GetIt />
    </main>
  );
}
