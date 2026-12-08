import { type CSSProperties, Fragment } from "react";

/**
 * A line whose words arrive one after another, as Venice opens its pages: each word sharpens out of
 * a 6px blur as it rises 6px into place, 60ms after the one before (base.css, home.css). Every word
 * is in the markup, so the line reads whole without scripts and to everyone else. `from` continues
 * the count of a line that runs on from another.
 */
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
