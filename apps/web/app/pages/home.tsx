import { Agents } from "../home/Agents";
import { Away } from "../home/Away";
import { Faq } from "../home/Faq";
import { Features } from "../home/Features";
import { Games } from "../home/Games";
import { GetIt } from "../home/GetIt";
import { Handoff } from "../home/Handoff";
import { Hero } from "../home/Hero";
import { AgentSprite } from "../home/Sprite";
import { pageMeta } from "../meta";

export const meta = () =>
  pageMeta({
    title: "Ghost ADE · One window for every coding agent",
    description:
      "Run Claude Code, Codex, Grok Build and every other coding agent you use side by side in one desktop app for Windows, macOS and Linux. Free and MIT licensed.",
    path: "/",
  });

/**
 * The home page (docs/design/visual-language.md, "Website"): the statement over a real picture of
 * the app; the agents it runs; the handoff, live; the parts of the app in real pictures and the
 * rest in a grid; games and remote access as a pair; where to get it; and answers. Every part is
 * whole without scripts.
 */
export default function Home() {
  return (
    <main id="main" className="home">
      <AgentSprite />
      <Hero />
      <Agents />
      <Handoff />
      <Features />
      <section className="section pair" aria-label="Games and remote access">
        <div className="wrap pair-grid">
          <Games />
          <Away />
        </div>
      </section>
      <GetIt />
      <Faq />
    </main>
  );
}
