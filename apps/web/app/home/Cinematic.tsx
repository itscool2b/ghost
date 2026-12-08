import type { CSSProperties } from "react";
import pictures from "../product-images.json";

/**
 * The specks of dust that drift over the picture: placed by a fixed seed, so the page prints the
 * same specks the browser draws (no randomness at render).
 */
const DUST = (() => {
  let seed = 7;
  const next = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  return Array.from({ length: 26 }, () => ({
    x: `${(next() * 100).toFixed(2)}%`,
    y: `${(next() * 100).toFixed(2)}%`,
    size: `${(1 + next() * 2).toFixed(2)}px`,
    alpha: (0.18 + next() * 0.4).toFixed(2),
    drift: `${(-24 + next() * 48).toFixed(1)}px`,
    duration: `${(9 + next() * 9).toFixed(2)}s`,
    delay: `${(-next() * 18).toFixed(2)}s`,
  }));
})();

/**
 * Venice's cinematic stage: the real window, edge to edge and as tall as the screen. Where motion
 * is welcome it settles from a slight zoom as the page scrolls through it (enhance.tsx sets --p),
 * film grain shifts over it and dust drifts up through it while it is on screen. A shade at its
 * foot carries the caption. The picture is the app as it ships (public/product, made by
 * scripts/product-images.mjs).
 */
export function Cinematic() {
  const { width, height } = pictures.window;
  return (
    <figure className="cinematic" data-zone="" data-scroll="">
      <div className="cinematic-frame">
        <img
          className="cinematic-img"
          src="/product/window.webp"
          width={width}
          height={height}
          alt="Ghost's window: the sidebar with a project and its chats, a Claude Code chat with its answer, and the agent terminal running a dev server under it."
          loading="lazy"
          decoding="async"
        />
      </div>
      <span className="cinematic-shade" aria-hidden="true" />
      <span className="grain" aria-hidden="true" />
      <span className="dust" aria-hidden="true">
        {DUST.map((speck) => (
          <i
            key={`${speck.x}-${speck.y}`}
            style={
              {
                "--x": speck.x,
                "--y": speck.y,
                "--s": speck.size,
                "--o": speck.alpha,
                "--dx": speck.drift,
                "--d": speck.duration,
                "--t": speck.delay,
              } as CSSProperties
            }
          />
        ))}
      </span>
      <figcaption className="cinematic-caption">
        <span className="wrap">
          Ghost as it ships: a chat, the terminal under it, and the agent you picked.
        </span>
      </figcaption>
    </figure>
  );
}
