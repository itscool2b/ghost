import { useEffect } from "react";
import { useLocation } from "react-router";

import { useReducedMotion } from "./motion";
import { openDestination } from "./ui";

/**
 * Inline boot script, the first thing in <head>. It marks the page as scripted so a picture that
 * plays on arrival may wait for it, and removes the mark again if the app never hydrates, so
 * nothing stays hidden. The build hashes it into the static CSP (scripts/headers.mjs).
 */
export const BOOT_SCRIPT =
  '(function(){var d=document.documentElement;if(!("IntersectionObserver"in window))return;d.classList.add("js");setTimeout(function(){if(!d.hasAttribute("data-ready"))d.classList.remove("js")},4000)})();';

const REDUCED = "(prefers-reduced-motion: reduce)";

/**
 * The page-wide motion layer (docs/design/visual-language.md, Motion):
 * - arrivals: a block marked [data-reveal] is marked [data-revealed] once it enters (at once under
 *   reduced motion), so the artwork can start drawing. A
 *   block that takes focus arrives then too, wherever it is;
 * - zones: [data-zone] sections hold their ambient loops while offscreen, and the page holds them
 *   all while its tab is hidden ([data-hidden] on the root).
 * The wing is ink on the page. The optional 3D models draw in studio.ts.
 */
export function Enhancements() {
  const reduced = useReducedMotion();
  const { hash } = useLocation();
  useEffect(() => {
    const target = document.getElementById(hash.slice(1));
    if (!target) return;
    const panel = target.closest<HTMLDetailsElement>("details.expand");
    if (panel && !panel.open) {
      openDestination(panel);
      target.scrollIntoView();
    }
  }, [hash]);
  useEffect(() => {
    const nodes = Array.from(document.querySelectorAll<HTMLElement>("[data-model]"));
    if (!nodes.length || reduced || matchMedia(REDUCED).matches) return;
    const device = navigator as Navigator & {
      deviceMemory?: number;
      connection?: { saveData?: boolean };
    };
    if (device.connection?.saveData || (device.deviceMemory && device.deviceMemory <= 2)) return;
    let gone = false;
    let dispose: (() => void) | undefined;
    const afterPaint = requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (gone) return;
        import("./home/studio")
          .then(({ mountStudio }) => {
            if (!gone) dispose = mountStudio(nodes);
          })
          .catch(() => {
            /* Static artwork is already visible. */
          });
      }),
    );
    return () => {
      cancelAnimationFrame(afterPaint);
      gone = true;
      dispose?.();
    };
  }, [reduced]);
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-ready", "");

    const targets = Array.from(document.querySelectorAll<HTMLElement>("[data-reveal]"));
    let observer: IntersectionObserver | null = null;
    const arrive = (target: Element) => {
      target.setAttribute("data-revealed", "");
      observer?.unobserve(target);
    };
    if (typeof IntersectionObserver === "undefined" || reduced || matchMedia(REDUCED).matches) {
      for (const target of targets) arrive(target);
    } else {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) if (entry.isIntersecting) arrive(entry.target);
        },
        { threshold: 0.14, rootMargin: "0px 0px -8% 0px" },
      );
      for (const target of targets) observer.observe(target);
    }

    // The page's last block can stay inside the strip the observer leaves at the foot of the
    // screen (the footer's name on a tall, narrow screen), so at the end of the page whatever is
    // on screen arrives as well.
    let frame = 0;
    const atEnd = () => {
      frame = 0;
      if (window.innerHeight + window.scrollY < root.scrollHeight - 2) return;
      for (const target of targets) {
        if (target.hasAttribute("data-revealed")) continue;
        const box = target.getBoundingClientRect();
        if (box.bottom <= 0 || box.top >= window.innerHeight) continue;
        arrive(target);
      }
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(atEnd);
    };
    // The keyboard reaches a control before the scroll has brought its block in: the browser
    // shows what takes focus only just inside the window, which can be that same strip at the
    // foot, and the reader would be on a control they cannot see. So a block that takes focus
    // arrives at once, with every block it stands in.
    const onFocus = (event: FocusEvent) => {
      if (!(event.target instanceof Element)) return;
      for (
        let block = event.target.closest<HTMLElement>("[data-reveal]");
        block;
        block = block.parentElement?.closest<HTMLElement>("[data-reveal]") ?? null
      ) {
        if (block.hasAttribute("data-revealed")) continue;
        arrive(block);
      }
    };
    if (observer) {
      window.addEventListener("scroll", onScroll, { passive: true });
      document.addEventListener("focusin", onFocus);
      onScroll();
    }

    // Zones with ambient motion (the drawings and punched paper) hold it while
    // offscreen, and the whole page holds it while its tab is hidden.
    let zones: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      zones = new IntersectionObserver((entries) => {
        for (const entry of entries)
          entry.target.toggleAttribute("data-off", !entry.isIntersecting);
      });
      for (const zone of document.querySelectorAll("[data-zone]")) zones.observe(zone);
    }
    const onVisibility = () => root.toggleAttribute("data-hidden", document.hidden);
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("focusin", onFocus);
      cancelAnimationFrame(frame);
      observer?.disconnect();
      zones?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [reduced]);
  return null;
}
