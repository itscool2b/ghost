import { type CSSProperties, Fragment } from "react";

/** Only the opening, the film and the close use this beat. Keep every word in the
 * document so a line reads whole before hydration and without motion. */
export function Words({ text, from = 0 }: { text: string; from?: number }) {
  return text.split(" ").map((word, index) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: a word's place in a fixed line is its identity
    <Fragment key={index}>
      {index > 0 ? " " : null}
      <span className="word-in" style={{ "--w": from + index } as CSSProperties}>
        {word}
      </span>
    </Fragment>
  ));
}
