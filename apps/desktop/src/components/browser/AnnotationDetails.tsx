import { Fragment } from "react";

/** Read the agent's plain-text page reference without rendering any page markup.
 * Keep unfamiliar lines visible for older saved selections. */
function field(line: string): [string, string] {
  const page = /^Annotated in the browser on (.*):$/.exec(line);
  if (page) return ["Page", page[1] ?? ""];
  const element = /^(?:-|([0-9]+)\.) (.+)$/.exec(line);
  if (element) return [element[1] ? `Element ${element[1]}` : "Element", element[2] ?? ""];
  const fact = /^ {3}(Selector|Component|Styles|HTML): (.+)$/.exec(line);
  if (fact) return [fact[1] ?? "", fact[2] ?? ""];
  if (line.startsWith("The area marked: ")) return ["Area", line.slice("The area marked: ".length)];
  if (/^ {3}\d+×\d+ at /.test(line)) return ["Bounds", line.trim()];
  return ["Context", line];
}

export function AnnotationDetails({ details }: { readonly details: string }) {
  const fields = details
    .split("\n")
    .filter((line) => line && line !== "The attached image shows it outlined on the page.");
  return (
    <dl className="g-facts annotation-description">
      {fields.map((line, index) => {
        const [label, value] = field(line);
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: Immutable lines can repeat for different elements.
          <Fragment key={index}>
            <dt>{label}</dt>
            <dd>{label === "HTML" ? <pre>{value}</pre> : value}</dd>
          </Fragment>
        );
      })}
    </dl>
  );
}
