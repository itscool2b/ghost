import { Shot } from "./Shot";

const releases = [
  {
    name: "sidebar",
    title: "Project sidebar",
    text: "New projects appear first. Use the arrow beside a project’s name for settings, variables and secrets.",
    pull: 293,
  },
  {
    name: "browser",
    title: "Browser annotations",
    text: "Point to an element and send your note with a screenshot and HTML.",
    pull: 291,
  },
  {
    name: "plan",
    title: "Plan review",
    text: "Expand a plan, edit a step or send it back.",
    pull: 290,
  },
] as const;

export function Shipped() {
  return (
    <section className="wrap shipped" id="shipped" aria-labelledby="shipped-title">
      <h2 id="shipped-title" className="title">
        Recently shipped
      </h2>
      <div className="releases">
        {releases.map(({ name, title, text, pull }) => (
          <a
            key={name}
            className="release-card"
            data-preview={name}
            href={`/changelog#change-${pull}`}
          >
            <div aria-hidden="true" className="release-art">
              <Shot name={name} alt="" />
            </div>
            <div className="release-copy">
              <h3>{title}</h3>
              <p>{text}</p>
            </div>
          </a>
        ))}
      </div>
    </section>
  );
}
