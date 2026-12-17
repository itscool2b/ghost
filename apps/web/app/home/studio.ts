import { MeshBasicMaterial, WebGLRenderer } from "three";
import { createModel } from "./models";

/** One transparent surface. Only the visible illustrations get a viewport, and only while
 * they change. The drawings stay in the HTML until a model has painted successfully. */
export function mountStudio(nodes: HTMLElement[]) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("webgl2", { alpha: true, antialias: true });
  // WebKit can return an already lost context. Its attributes are null, so the
  // renderer cannot initialise. Leave the ink drawing in place.
  if (!context || context.isContextLost()) return;
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  canvas.className = "studio";
  canvas.setAttribute("aria-hidden", "true");
  renderer.autoClear = false;
  renderer.setClearColor(0, 0);
  document.body.append(canvas);
  const models = new Map<HTMLElement, ReturnType<typeof createModel>>();
  const firstSeen = new Map<HTMLElement, number>();
  // On touch screens scroll the actual painted surface with its section. Moving a
  // full-window transparent canvas every frame competes with native scrolling.
  const touch = matchMedia("(pointer: coarse)");
  let settled = 0;
  let frame = 0,
    last = 0,
    width = 0,
    height = 0;
  let dx = 0,
    dy = 0,
    x = 0,
    y = 0,
    slow = 0;
  let ratio = Math.min(devicePixelRatio, innerWidth < 768 ? 1.35 : 1.75);
  const events = new AbortController();
  const options = { passive: true, signal: events.signal };
  const resize = new ResizeObserver(wake);
  function scrolled() {
    if (!touch.matches || innerWidth >= 768) return wake();
    clearTimeout(settled);
    cancelAnimationFrame(frame);
    frame = 0;
    settled = window.setTimeout(() => {
      settled = 0;
      wake();
    }, 125);
  }
  function wake() {
    if (!settled && !frame && !document.hidden && !events.signal.aborted)
      frame = requestAnimationFrame(paint);
  }
  function paint(now: number) {
    frame = 0;
    if (document.hidden) return;
    try {
      const local = touch.matches && innerWidth < 768;
      if (!local && canvas.parentNode !== document.body) {
        canvas.parentElement?.removeAttribute("data-painted");
        document.body.append(canvas);
        width = 0;
      }
      if (width !== innerWidth || height !== innerHeight) {
        width = innerWidth;
        height = innerHeight;
        renderer.setPixelRatio(ratio);
        if (!local) renderer.setSize(width, height, false);
      }
      const delta = now - last;
      last = now;
      if (delta < 100 && delta > 26 && ratio > 1 && ++slow > 18) {
        ratio = 1;
        width = 0;
        wake();
        return;
      }
      const ease = 1 - Math.exp(-Math.min(delta, 50) / 200);
      x += (dx - x) * ease;
      y += (dy - y) * ease;
      let visible = false;
      for (const node of nodes) {
        // A closed disclosure can retain a layout box under content-visibility.
        if (node.closest("details:not([open])")) continue;
        const kind = node.dataset.model ?? "";
        const rect = node.getBoundingClientRect();
        let { left, top, width: w, height: h } = rect;
        const p = (height - top) / (height + h);
        if (top + h <= 0 || top >= height || !w || !h) continue;
        if (local) {
          if (visible) continue;
          if (node !== canvas.parentNode) {
            for (const item of nodes) item.removeAttribute("data-painted");
            node.append(canvas);
          }
          const sw = Math.round(w),
            sh = Math.round(h);
          if (canvas.width !== Math.floor(sw * ratio) || canvas.height !== Math.floor(sh * ratio))
            renderer.setSize(sw, sh, false);
          left = 0;
          top = height - h;
        }
        if (!visible) {
          renderer.setScissorTest(false);
          renderer.clear();
          renderer.setScissorTest(true);
        }
        const model = models.get(node) ?? createModel(kind);
        models.set(node, model);
        // Hold a scene's opening frame until the visitor can see the action.
        const start = firstSeen.get(node) ?? now;
        if (kind !== "game" || rect.top < height * 0.74) firstSeen.set(node, start);
        const sample =
          kind === "game"
            ? node.closest(".games")?.querySelector<HTMLInputElement>('input[name="frame"]:checked')
            : null;
        const elapsed = sample
          ? ([0, 0.467, 1.633, 2.3][Number(sample.value)] ?? 0)
          : (now - start) / 1000;
        const half = (280 * h) / w;
        model.camera.top = half;
        model.camera.bottom = -half;
        model.camera.updateProjectionMatrix();
        model.pose(p, elapsed, kind === "opening" ? x : 0, kind === "opening" ? y : 0);
        renderer.setViewport(left, height - top - h, w, h);
        renderer.setScissor(left, height - top - h, w, h);

        visible = true;
        renderer.render(model.scene, model.camera);
        if (!renderer.getContext().isContextLost()) node.setAttribute("data-painted", "");
        if (
          (!sample && firstSeen.has(node) && elapsed < (kind === "game" ? 2.3 : 1.6)) ||
          Math.abs(dx - x) + Math.abs(dy - y) > 0.002
        )
          wake();
      }
      if (local && !visible) canvas.parentElement?.removeAttribute("data-painted");
      canvas.hidden = !visible;
    } catch {
      dispose();
    }
  }
  function dispose() {
    if (events.signal.aborted) return;
    events.abort();
    resize.disconnect();
    clearTimeout(settled);
    cancelAnimationFrame(frame);
    canvas.remove();
    for (const node of nodes) {
      node.removeAttribute("data-painted");
    }
    for (const { scene } of models.values())
      scene.traverse((part) => {
        if ("geometry" in part && "material" in part) {
          (part as import("three").Mesh).geometry.dispose();
          const material = (part as import("three").Mesh).material;
          for (const m of Array.isArray(material) ? material : [material]) {
            if (m instanceof MeshBasicMaterial) m.map?.dispose();
            m.dispose();
          }
        }
      });
    renderer.dispose();
    renderer.forceContextLoss();
  }
  for (const node of nodes) {
    resize.observe(node);
    node.closest("details")?.addEventListener("toggle", wake, options);
    if (node.dataset.model === "opening") {
      // Only the wing under the pointer banks. Reading or selecting text elsewhere
      // must never wake the renderer or move a product picture.
      node.addEventListener(
        "pointermove",
        (event) => {
          if (event.pointerType !== "mouse") return;
          const rect = node.getBoundingClientRect();
          dx = (2 * (event.clientX - rect.left)) / rect.width - 1;
          dy = (2 * (event.clientY - rect.top)) / rect.height - 1;
          wake();
        },
        options,
      );
      node.addEventListener(
        "pointerleave",
        () => {
          dx = dy = 0;
          wake();
        },
        options,
      );
    }
    if (node.dataset.model === "game") {
      node.closest(".games")?.addEventListener("change", wake, options);
      node.addEventListener(
        "replay",
        () => {
          firstSeen.delete(node);
          wake();
        },
        options,
      );
    }
  }
  resize.observe(document.body);
  window.addEventListener("scroll", scrolled, options);
  window.addEventListener("resize", wake, options);
  document.addEventListener("visibilitychange", wake, options);
  canvas.addEventListener("webglcontextlost", dispose, options);
  wake();
  return dispose;
}
