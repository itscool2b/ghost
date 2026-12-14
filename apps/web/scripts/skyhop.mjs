/**
 * A small original game landing page used only in the screenshot studio.
 * The desktop browser fixture paints DOM boxes when Annotate freezes a page.
 * Horizontal runs of pixels keep all the scenery visible in that capture.
 */
export function skyhop(width, height) {
  const step = 3,
    cols = Math.ceil(width / step),
    rows = Math.ceil(height / step);
  const pixels = Array.from({ length: rows }, () => Array(cols));
  function paint(x, y, w, h, color) {
    for (let row = Math.max(y, 0); row < Math.min(rows, y + h); row++)
      pixels[row].fill(color, Math.max(0, x), Math.min(cols, Math.max(0, x + w)));
  }
  let seed = 2049;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const sky = [
    "#151447",
    "#211e62",
    "#332b89",
    "#4b3caa",
    "#6d50bb",
    "#975cbd",
    "#c270bf",
    "#f091bc",
    "#ffb9c5",
  ];
  for (let y = 0; y < rows; y++) paint(0, y, cols, 1, sky[Math.min(8, Math.floor(y / 13))]);
  function star(x, y, s = 1) {
    paint(x - s, y, s * 2 + 1, 1, "#c4faff");
    paint(x, y - s, 1, s * 2 + 1, "#fffaff");
  }
  for (let i = 0; i < 160; i++) {
    const x = Math.floor(random() * cols),
      y = Math.floor(random() * 83);
    if (i % 13 === 0) star(x, y, 1);
    else paint(x, y, 1, 1, i % 2 ? "#afa6f2" : "#7369ca");
  }
  function circle(x, y, r, color) {
    for (let i = -r; i <= r; i++) {
      const d = Math.round(Math.sqrt(r * r - i * i));
      paint(x - d, y + i, 2 * d + 1, 1, color);
    }
  }
  const cx = Math.round(cols * 0.75);
  circle(cx + 16, 39, 25, "#b7cfff");
  circle(cx + 16, 38, 24, "#dcefff");
  circle(cx + 14, 35, 21, "#f5faff");
  for (const [x, y, w] of [
    [-16, 60, 34],
    [40, 88, 24],
    [84, 64, 22],
    [110, 47, 12],
    [178, 52, 18],
    [154, 93, 30],
    [12, 114, 22],
  ]) {
    for (let i = 0; i < 12; i++) {
      const s = Math.floor(random() * w * 0.41) + 2;
      const a = x + Math.floor(random() * w * 2);
      const b = y - Math.floor(random() * 6);
      circle(a, b, s, "#ecb3ed");
      circle(a, b + 2, s, "#af86e6");
      paint(a - s, b, s * 2 + 1, 12, "#af86e6");
    }
    paint(x - 4, y + 6, w * 2, 2, "#d397e3");
  }
  function pine(x, y, h, color) {
    for (let i = 0; i < h; i++) {
      const w = Math.floor(i * 0.23 * (0.66 + 0.34 * ((i % 6) / 5)));
      paint(x - w, y - h + i, w * 2 + 1, 1, color);
    }
  }
  for (let layer = 0; layer < 3; layer++) {
    const shade = ["#7762bb", "#493e94", "#29266d"][layer];
    for (let x = 0; x < cols; x++) {
      const y = Math.floor(
        93 +
          layer * 18 +
          11 * Math.sin(x * 0.07 + layer * 4) +
          7 * Math.cos(x * 0.16) +
          random() * 3,
      );
      paint(x, y, 1, rows - y, shade);
      if (random() < 0.32) pine(x, y + 2, Math.floor(random() * 14) + 5, shade);
    }
  }
  function island(x, y, w) {
    for (let i = -w; i <= w; i++) {
      const h = Math.floor(
        5 + (1 - Math.abs(i) / w) * (w * 0.8 + Math.sin(i * 0.51) * 4) + random() * 3,
      );
      paint(x + i, y, 1, h + 3, "#16133c");
      paint(x + i, y, 1, h, i % 5 === 0 ? "#493579" : "#33245b");
      paint(x + i, y, 1, Math.min(h, 6 + Math.floor(random() * 6)), "#644185");
      paint(x + i, y, 1, 4 + Math.floor(random() * 3), "#15507d");
      paint(x + i, y, 1, 3, "#27c6af");
      paint(x + i, y - (random() > 0.75 ? 2 : 1), 1, 2, "#97ffe1");
      if (i % 11 === 0) paint(x + i, y + 2, 1, Math.floor(random() * 10) + 3, "#20b8a5");
    }
  }
  island(cx - 46, 94, 11);
  island(cx + 43, 99, 19);
  pine(cx + 15, 76, 23, "#25245c");
  pine(cx + 27, 76, 18, "#322775");
  pine(cx - 20, 76, 15, "#27245b");
  island(cx, 76, 32);
  paint(cx + 22, 54, 1, 21, "#fff4ff");
  for (let i = 0; i < 10; i++)
    paint(cx + 23, 55 + i, 12 - Math.min(i, 9 - i), 1, i < 3 ? "#ffb4d4" : "#ff548d");
  // The same friendly wing that makes the jump in the game chapter.
  const palette = { o: "#251949", w: "#ffffff", s: "#bbbaff", p: "#ff94be", e: "#171528" };
  const ghost = [
    ".........ooooooo.........",
    ".......oowwwwwwwoo.......",
    "......owwwwwwwwwwwo......",
    ".....owwwwwwwwwwwwwo.....",
    "...oowwwwewwwwwewwwwoo...",
    "..owwwwwwewwwwwewwwwwwo..",
    ".owwwwwpwwwewewwwpwwwwwo.",
    "owwwwwwwwwwwewwwwwwwwwwwo",
    "owwsswwwwsswwwsswwwwsswwo",
    "ossoosswsossssoswssooosso",
    ".oo...ooo..ooo..ooo...oo.",
  ];
  ghost.forEach((row, j) => {
    [...row].forEach((k, i) => {
      if (palette[k]) paint(cx - 35 + i * 2, 45 + j * 2, 2, 2, palette[k]);
    });
  });
  star(cx - 38, 37, 3);
  star(cx + 42, 30, 2);
  star(cx - 27, 79, 2);
  for (const [x, y] of [
    [cx - 45, 68],
    [cx + 38, 76],
    [cx + 33, 42],
  ]) {
    for (let i = -4; i <= 4; i++) {
      const w = Math.floor((4 - Math.abs(i)) * 0.83);
      paint(x - w, y + i, w + 1, 1, "#8bfeff");
      paint(x + 1, y + i, w, 1, "#4b9fec");
    }
  }
  // Seven by nine arcade lettering. Draw a deep shadow, the bevel and face in order.
  const glyphs = {
    S: [62, 127, 99, 96, 62, 3, 99, 127, 62],
    K: [99, 99, 102, 108, 120, 124, 110, 103, 99],
    Y: [99, 99, 99, 119, 62, 28, 28, 28, 28],
    H: [99, 99, 99, 127, 127, 99, 99, 99, 99],
    O: [62, 127, 99, 99, 99, 99, 99, 127, 62],
    P: [126, 127, 99, 99, 127, 126, 96, 96, 96],
  };
  function title(y, color) {
    [..."SKYHOP"].forEach((letter, index) => {
      glyphs[letter].forEach((bits, j) => {
        for (let i = 0; i < 7; i++)
          if (bits & (64 >> i)) paint(12 + index * 16 + i * 2, y + j * 2, 2, 2, color);
      });
    });
  }
  title(34, "#231943");
  title(32, "#c7bbff");
  title(31, "#ffffff");
  const runs = [];
  for (const [y, row] of pixels.entries()) {
    for (let x = 0; x < cols; ) {
      const color = row[x];
      let end = x + 1;
      while (end < cols && row[end] === color) end++;
      runs.push(
        `<i style="left:${x * step}px;top:${y * step}px;width:${(end - x) * step}px;background:${color}"></i>`,
      );
      x = end;
    }
  }
  return `<!doctype html><html lang="en"><title>Skyhop</title><style>
 body{overflow:hidden;background:#211e62;color:#fff;margin:0;font-family:system-ui}
 i{position:absolute;height:${step}px}
 main{position:absolute;top:170px;left:36px}
 button{background:#91ffe2;color:#12162f;border:0;border-radius:9px;padding:13px 29px;font:700 19px system-ui;cursor:pointer}
 </style><div aria-hidden="true">${runs.join("")}</div><main aria-label="Skyhop"><button class="play">Play now</button></main></html>`;
}
