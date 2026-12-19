const WIDE = "(min-width: 1024px)";

/**
 * Called only from a summary's own activation, before the disclosure above it folds.
 * Leave the page alone if the heading will still be visible. Otherwise put it back under
 * the finger, moving up only as far as needed to make room for the newly opened content.
 */
export function keepSummary(summary: HTMLElement) {
  if (window.matchMedia(WIDE).matches) return;
  const before = summary.getBoundingClientRect().top;
  const scroll = window.scrollY;
  summary.focus({ preventScroll: true });
  const afterLayout = () => {
    if (document.activeElement !== summary || window.scrollY !== scroll) return;
    const box = summary.getBoundingClientRect();
    const bar = document.querySelector(".site-nav")?.getBoundingClientRect().bottom ?? 0;
    if (box.top >= bar && box.bottom <= window.innerHeight) return;
    const floor = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
    const height = summary.closest("details")?.offsetHeight ?? box.height;
    const top = Math.max(floor, Math.min(before, window.innerHeight - height));
    window.scrollBy({ top: box.top - top, behavior: "instant" });
  };
  // Native ::details-content transitions aren't exposed by getAnimations in every engine.
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // The production minifier may express a millisecond token in seconds.
  const token = getComputedStyle(summary).getPropertyValue("--d-base").trim();
  const duration = Number.parseFloat(token) * (token.endsWith("ms") ? 1 : 1000);
  if (still) requestAnimationFrame(afterLayout);
  else window.setTimeout(() => requestAnimationFrame(afterLayout), duration);
}
