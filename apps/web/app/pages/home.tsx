import { Agents } from "../home/Agents";
import { Away } from "../home/Away";
import { Band } from "../home/Band";
import { Faq } from "../home/Faq";
import { Features } from "../home/Features";
import { Games } from "../home/Games";
import { GetIt } from "../home/GetIt";
import { Handoff } from "../home/Handoff";
import { Hero } from "../home/Hero";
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

/**
 * The home page (docs/design/visual-language.md, "Website"): Grok's frame, Wabi's serif, Venice's
 * motion and its boiling hand-drawn line, in Ghost's own dark. The statement over the app itself,
 * live; the agents it runs, each a swatch of its own theme; everything around the chat, in a viewer
 * of real pictures, and the rest in tiles; the handoff as one conversation down a thread; games and
 * remote access, each beside a drawing in boiling line; what stays yours; a band of plain facts;
 * answers; and where to get it. Every part is whole without scripts.
 */
export default function Home() {
  return (
    <main id="main" className="home">
      <AgentSprite />
      <Hero />
      <Agents />
      <Features />
      <Handoff />
      <Games />
      <Away />
      <Trust />
      <Band />
      <Faq />
      <GetIt />
    </main>
  );
}
