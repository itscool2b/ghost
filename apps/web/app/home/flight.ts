// The drawing and the still on the link card share the logo's coordinate space.
export const flight = {
  bounds: "-86 -142 1216 724",
  // The orbit passes behind the wing. Start and end tangents match at the seam.
  orbit: "M-34 420C-94 231 953-163 1062 9C1171 181 26 609-34 420Z",
  guide: "M-32 152h48m-24-24v48M963 478h48m-24-24v48",
  crease:
    "M6 333L522 64 1038 333 M14 350L257 277 368 351 438 305 522 362 607 305 676 351 789 277 1030 350",
};

// Vary the pitch of the strokes along the two faces of the folded leading edge.
export const contours = Array.from({ length: 6 }, (_, i) => {
  const rise = 5 + i * 5;
  const depth = 70 + i * 9;
  return `M${rise} 333L522 ${depth} ${1044 - rise} 333`;
}).join("");

const folds = [
  [13, 358],
  [61, 388],
  [254, 304],
  [368, 382],
  [438, 337],
  [522, 394],
  [607, 337],
  [676, 382],
  [790, 304],
  [982, 388],
  [1031, 358],
] as const;

// Hatch up to the crease. Mirrored strokes make the paper look folded at the centre.
export const shading = folds
  .slice(1)
  .map(([x, y], i) => {
    const [left, top] = folds[i] ?? folds[0];
    const count = Math.round((x - left) / 11);
    return Array.from({ length: count }, (_, j) => {
      const t = (j + 0.5) / count;
      const u = Math.round(left + (x - left) * t);
      const v = Math.round(top + (y - top) * t);
      const depth = 21 + ((i * 3 + j * 5) % 7);
      return `M${u} ${v}l${u < 522 ? 5 : -5} -${depth}`;
    }).join("");
  })
  .join("");

// Project a family of fine orbits into the space behind the wing. The tight
// side recedes and the opposite side opens up as the angle of each ring changes.
export const tracks = Array.from({ length: 36 }, (_, i) => {
  const t = i / 35;
  return {
    rx: Math.round(268 + 217 * t),
    ry: Math.round(102 + 114 * t),
    angle: Math.round(-24 + 39 * t),
    opacity: Number((0.28 + 0.68 * Math.sin(Math.PI * t)).toFixed(2)),
  };
});
