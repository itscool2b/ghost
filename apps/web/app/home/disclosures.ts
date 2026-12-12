import { useEffect, useState } from "react";

/** The bands and the viewer become stacked disclosures below this width. */
const WIDE = "(min-width: 1024px)";

export function useWide() {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const media = window.matchMedia(WIDE);
    const update = () => setWide(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return wide;
}

/**
 * Called only from a summary's own activation, before the disclosure above it folds.
 * Leave the page alone if the heading will still be visible. Otherwise put it back under
 * the finger, moving up only as far as needed to make room for the newly opened content.
 */
export function keepSummary(summary: HTMLElement, fold = 0) {
  if (window.matchMedia(WIDE).matches) return;
  const before = summary.getBoundingClientRect().top;
  const scroll = window.scrollY;
  summary.focus({ preventScroll: true });
  const afterLayout = () => {
    if (document.activeElement !== summary || (fold && window.scrollY !== scroll)) return;
    const box = summary.getBoundingClientRect();
    const bar = document.querySelector(".site-nav")?.getBoundingClientRect().bottom ?? 0;
    if (box.top >= bar && box.bottom <= window.innerHeight) return;
    const floor = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
    const height = summary.closest("details")?.offsetHeight ?? box.height;
    const top = Math.max(floor, Math.min(before, window.innerHeight - height));
    window.scrollBy({ top: box.top - top, behavior: "instant" });
  };
  if (fold) window.setTimeout(() => requestAnimationFrame(afterLayout), fold);
  else requestAnimationFrame(afterLayout);
}
