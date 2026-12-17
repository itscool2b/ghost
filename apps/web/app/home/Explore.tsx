import { Faq } from "./Faq";
import { Features } from "./Features";
import { Games } from "./Games";
import { Trust } from "./Trust";

const topics = [
  {
    title: "All features",
    copy: "Explore the browser, terminal, diffs and worktrees.",
    icon: "M3 4h14v12H3zM3 8h14M8 8v8",
    Content: Features,
  },
  {
    title: "Game development",
    copy: "Step through a jump, mark an object or replay a run.",
    icon: "M6 5h8q2.5 0 3 3l1 5c.6 3.3-2 4.3-4 2l-1.5-2h-5L6 15c-2 2.3-4.6 1.3-4-2l1-5q.5-3 3-3ZM5 9h3m-1.5-1.5v3m6-.5h.2m1.5-2h.2",
    Content: Games,
  },
  {
    title: "Security and permissions",
    copy: "See what stays local and what needs your approval.",
    icon: "M10 2l7 3v4q0 5-7 9-7-4-7-9V5zm-3 8 2 2 4-5",
    Content: Trust,
  },
  {
    title: "Frequently asked questions",
    copy: "Find answers about agents, accounts and pricing.",
    icon: "M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM7.5 7.5a2.5 2.5 0 1 1 4 2Q10 10.5 10 11.5m0 2.5h.1",
    Content: Faq,
  },
];

export function Explore() {
  return (
    <div className="wrap extras">
      {topics.map(({ title, copy, icon, Content }) => (
        <details key={title} className="expand">
          <summary>
            <svg
              className="explore-art"
              aria-hidden="true"
              viewBox="0 0 20 20"
              width="22"
              height="22"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinejoin="round"
              strokeLinecap="round"
            >
              <path d={icon} />
            </svg>
            <span className="explore-label">{title}</span>
            <span className="explore-copy">{copy}</span>
          </summary>
          <Content />
        </details>
      ))}
    </div>
  );
}
