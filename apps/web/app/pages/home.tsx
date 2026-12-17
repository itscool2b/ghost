import { Agents } from "../home/Agents";
import { Away } from "../home/Away";
import { Explore } from "../home/Explore";
import { Factory } from "../home/Factory";
import { Faq } from "../home/Faq";
import { GetIt } from "../home/GetIt";
import { Hero } from "../home/Hero";
import { Shipped } from "../home/Shipped";
import { AgentSprite } from "../home/Sprite";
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
      <Explore />
      <Faq />
      <GetIt />
    </main>
  );
}
