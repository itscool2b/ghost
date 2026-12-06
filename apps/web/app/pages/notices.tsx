import text from "virtual:third-party-notices";
import { pageMeta } from "../meta";
import { Page } from "../ui";

export const meta = () =>
  pageMeta({
    title: "Third-party notices · Ghost",
    description:
      "The open source software Ghost's website is built with, and the licenses it comes under.",
    path: "/third-party-notices",
  });

/**
 * The website's third-party notices in the site's own frame, as Privacy and Terms are. The text is
 * the verified catalogue's, word for word and with its own line breaks
 * (.github/scripts/third-party-notices.mjs); the app shows its own in Settings, About.
 */
export default function Notices() {
  return (
    <Page
      title="Third-party notices."
      lead="The open source software this website is built with, and the licenses it comes under. The app lists its own in Settings, About."
    >
      <article className="prose">
        <pre className="notices">{text}</pre>
      </article>
    </Page>
  );
}
