import { DisclosureSummary, SectionLink } from "../ui";
import { Shot, ShotDetail } from "./Shot";

const beats = [
  {
    name: "factory",
    title: "Start with a goal.",
    copy: "Move billing to a new queue with no downtime. The coordinator breaks the job into tasks.",
    alt: "Software Factory shows the billing project with a worker writing contract tests.",
  },
  {
    name: "team",
    title: "Match each task to an agent.",
    copy: "Choose an agent and model for each kind of work, or let Ghost balance cost and quality.",
    alt: "Codex is writing contract tests. Grok Build has reported on the runbook.",
  },
  {
    name: "report",
    title: "Read what’s left.",
    copy: "The runbook is ready. The diagram still needs the final topic names. Ask for a revision or queue it for later.",
    alt: "The documentation worker’s report describes the rollback steps it checked and the missing diagram.",
  },
] as const;

export function Factory() {
  return (
    <section className="story factory wrap" id="factory" aria-labelledby="factory-title">
      <h2 className="title" id="factory-title">
        Put your agents to work together.
      </h2>
      <div className="story-grid">
        <div className="story-media">
          <Shot name="factory" detail="factory-detail" alt={beats[0].alt} />
          <ShotDetail name="team" />
        </div>
        <div className="story-copy">
          <p>
            <strong>Give Software Factory one goal.</strong> A coordinator splits it into tasks. You
            decide what’s ready.
          </p>
          <ul>
            <li>
              <SectionLink href="#worktrees">Parallel worktrees</SectionLink>
            </li>
            <li>
              <SectionLink href="#team">Model routing</SectionLink>
            </li>
            <li>
              <SectionLink href="#report">Worker reports</SectionLink>
            </li>
            <li>
              <SectionLink href="#report">Review and revisions</SectionLink>
            </li>
          </ul>
        </div>
      </div>
      <details className="expand">
        <DisclosureSummary>Explore the Software Factory experiment</DisclosureSummary>
        <p>Turn on Software Factory in Settings under Experiments. {beats[0].copy}</p>
        <div className="worker-examples">
          {beats.slice(1).map(({ name, title, copy, alt }) => (
            <article key={name} id={name}>
              <h3>{title}</h3>
              <p>{copy}</p>
              <Shot name={name} detail={`${name}-detail`} alt={alt} />
            </article>
          ))}
        </div>
      </details>
    </section>
  );
}
