/**
 * Small, dependency-free motion helpers for the website. Every moving thing here pauses while it is
 * offscreen or the tab is hidden, and stops for prefers-reduced-motion. Measured timings live in
 * docs/design/visual-language.md and the shared motion tokens.
 */
import { type RefObject, useEffect, useState, useSyncExternalStore } from "react";

const REDUCED = "(prefers-reduced-motion: reduce)";

function subscribeReduced(onChange: () => void): () => void {
  const media = window.matchMedia(REDUCED);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

/** The OS reduced-motion preference. False on the server, which renders the full-motion markup. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReduced,
    () => window.matchMedia(REDUCED).matches,
    () => false,
  );
}

function subscribeVisibility(onChange: () => void): () => void {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

/** Whether the tab is visible. True on the server. */
export function usePageVisible(): boolean {
  return useSyncExternalStore(
    subscribeVisibility,
    () => document.visibilityState === "visible",
    () => true,
  );
}

/** Whether an element intersects the viewport (with a margin), updated live. */
export function useInView(
  ref: RefObject<Element | null>,
  { rootMargin = "0px", threshold = 0 }: { rootMargin?: string; threshold?: number } = {},
): boolean {
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (entry) setInView(entry.isIntersecting);
      },
      { rootMargin, threshold },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref, rootMargin, threshold]);
  return inView;
}

/**
 * Points something's eyes at the pointer, as the desktop app's own wing looks (packages/ui,
 * Wing.tsx, the same measures): sets `--look-x` and `--look-y`, each from -1 to 1, on the element,
 * eased so the eyes follow instead of snapping. Does nothing for touch, where motion is not
 * welcome, or while the element is offscreen.
 */
export function useLook(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const node = ref.current;
    if (
      !node ||
      typeof IntersectionObserver === "undefined" ||
      window.matchMedia(REDUCED).matches ||
      !window.matchMedia("(hover: hover)").matches
    )
      return;
    let frame = 0;
    let visible = true;
    const target = { x: 0, y: 0 };
    const now = { x: 0, y: 0 };
    const step = () => {
      frame = 0;
      now.x += (target.x - now.x) * 0.14;
      now.y += (target.y - now.y) * 0.14;
      node.style.setProperty("--look-x", now.x.toFixed(3));
      node.style.setProperty("--look-y", now.y.toFixed(3));
      if (Math.abs(target.x - now.x) + Math.abs(target.y - now.y) > 0.004)
        frame = requestAnimationFrame(step);
    };
    const onMove = (event: PointerEvent) => {
      if (!visible || event.pointerType === "touch") return;
      const box = node.getBoundingClientRect();
      // A full look at about a third of the window away; further than that looks the same.
      const reach = Math.max(240, window.innerWidth / 3);
      const clamp = (value: number) => Math.max(-1, Math.min(1, value));
      target.x = clamp((event.clientX - (box.left + box.width / 2)) / reach);
      target.y = clamp((event.clientY - (box.top + box.height / 2)) / reach);
      if (!frame) frame = requestAnimationFrame(step);
    };
    const observer = new IntersectionObserver((entries) => {
      visible = entries[entries.length - 1]?.isIntersecting ?? true;
    });
    observer.observe(node);
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [ref]);
}
