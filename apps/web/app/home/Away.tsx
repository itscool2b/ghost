import { DisclosureSummary, SectionLink } from "../ui";
import { Shot } from "./Shot";

const WAYS: readonly { title: string; text: string }[] = [
  {
    title: "Pair your phone with a code",
    text: "Scan the code or open the link in a browser. It works once, for ten minutes.",
  },
  {
    title: "An outbound connection",
    text: "Ghost connects to the relay. Your phone session stays encrypted end to end.",
  },
  {
    title: "Link an assistant",
    text: "Grok Bot, Muse, Hermes and OpenClaw can send tasks to Ghost and receive the results.",
  },
];

export function Away() {
  return (
    <section className="wrap story away" id="remote" aria-labelledby="away-title">
      <h2 className="title" id="away-title">
        Review the work from anywhere.
      </h2>
      <div className="story-grid">
        <div className="story-media review">
          <Shot
            name="browser"
            alt="Ghost’s Annotate tool on Cadence. The Download button has a note for the agent."
          />
          <Shot
            name="changes"
            alt="A comment on the changed line asks to keep the active chat in view."
          />
          <Shot
            name="remote"
            alt="The remote browser client waits for you to allow or reject a frame test."
          />
        </div>
        <div className="story-copy">
          <p>
            <strong>Answer a request on your phone.</strong> Your agents keep working on your
            computer.
          </p>
          <ul>
            <li>
              <SectionLink href="#pairing">Ghost for iPhone</SectionLink>
            </li>
            <li>
              <SectionLink href="#pairing">Browser access</SectionLink>
            </li>
            <li>
              <SectionLink href="#trust">End-to-end encryption</SectionLink>
            </li>
            <li>
              <SectionLink href="#pairing">Linked assistants</SectionLink>
            </li>
          </ul>
        </div>
      </div>
      <details className="expand">
        <DisclosureSummary>How remote access works</DisclosureSummary>
        <p>
          Remote access needs a free Ghost account, made in the app. Use Ghost for iPhone or a
          browser to start a task or review a request.
        </p>
        <ul className="spec" id="pairing">
          {WAYS.map((way) => (
            <li key={way.title}>
              <h3>{way.title}</h3>
              <p>{way.text}</p>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
