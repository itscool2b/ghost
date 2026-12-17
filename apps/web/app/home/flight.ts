// Shared with the still version on the link card. All marks use the wing's original units.
export const flight = {
  bounds: "-86 -142 1216 724",
  // A second pencil pass along the fold.
  crease:
    "M22 334Q163 261 309 185 M337 168Q404 130 476 98 M608 106Q766 188 912 279 M952 301l56 29 M72 362L257 280 368 359 438 313 522 372 608 313 674 356 788 279 974 365",
  sparks: [
    "M87 118Q121 115 127 64Q129 112 166 115Q128 119 126 156Q121 120 87 118Z",
    "M816 5Q838 6 842 -30Q843 4 871 8Q844 9 841 41Q837 9 816 5Z",
    "M906 461Q926 458 929 434Q932 458 953 460Q930 462 927 489Q925 462 906 461Z",
  ],
  streaks: [
    "M170 472Q208 430 259 393M215 481L261 440",
    "M696 444Q723 464 743 492M739 439L767 461",
    "M306 34L338 0 M343 42L360 22 M946 162l38 18",
  ],
};

// Short strokes follow the scallops, each leaning in the same direction.
const hem = [
  [65, 388],
  [254, 304],
  [368, 382],
  [438, 337],
  [522, 394],
  [607, 337],
  [676, 382],
  [790, 304],
  [978, 388],
] as const;
export const shading = hem
  .slice(1)
  .map(([x, y], i) => {
    const [left, top] = hem[i] ?? hem[0];
    const count = Math.round((x - left) / 12);
    return Array.from({ length: count }, (_, j) => {
      const t = (j + 0.4) / count;
      const length = 9 + ((i * 3 + j * 5) % 9);
      return `M${Math.round(left + (x - left) * t)} ${Math.round(top + (y - top) * t)}l${Math.round(length * 0.53)} -${length}`;
    }).join("");
  })
  .join("");
