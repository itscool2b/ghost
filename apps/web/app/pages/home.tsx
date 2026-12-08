import catalog from "#release-catalog";
import { Agents } from "../home/Agents";
import { Away } from "../home/Away";
import { Faq } from "../home/Faq";
import { Features } from "../home/Features";
import { Games } from "../home/Games";
import { GetIt } from "../home/GetIt";
import { Handoff } from "../home/Handoff";
import { Hero } from "../home/Hero";
import { AgentSprite } from "../home/Sprite";
import { pageMeta, SITE } from "../meta";
import { REPOSITORY } from "../repo";

const TITLE = "Ghost ADE · One window for every coding agent";
const DESCRIPTION =
  "Run Claude Code, Codex, Grok Build and every other coding agent you use side by side in one desktop app for Windows, macOS and Linux. Free and MIT licensed.";

/**
 * What search engines read about the site and the app (schema.org, as Google's structured data
 * guidelines ask: JSON-LD, only what the page itself says). The app is free and MIT licensed, runs
 * on the three systems the download page lists, and BASH.AI LLC publishes it (the footer).
 */
const STRUCTURED_DATA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE}/#publisher`,
      name: "BASH.AI LLC",
      url: `${SITE}/`,
      logo: `${SITE}/icon-512.png`,
    },
    {
      "@type": "WebSite",
      "@id": `${SITE}/#website`,
      name: "Ghost ADE",
      url: `${SITE}/`,
      inLanguage: "en",
      publisher: { "@id": `${SITE}/#publisher` },
    },
    {
      "@type": "SoftwareApplication",
      "@id": `${SITE}/#app`,
      name: "Ghost ADE",
      alternateName: "Ghost",
      url: `${SITE}/`,
      description: DESCRIPTION,
      applicationCategory: "DeveloperApplication",
      operatingSystem: "Windows, macOS, Linux",
      ...(catalog.release ? { softwareVersion: catalog.release.version } : {}),
      downloadUrl: `${SITE}/download`,
      image: `${SITE}/og.jpg`,
      license: `${REPOSITORY}/blob/main/LICENSE`,
      isAccessibleForFree: true,
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      publisher: { "@id": `${SITE}/#publisher` },
    },
  ],
};

export const meta = () => [
  ...pageMeta({ title: TITLE, description: DESCRIPTION, path: "/" }),
  { "script:ld+json": STRUCTURED_DATA },
];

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
