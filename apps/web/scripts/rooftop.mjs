import { coin, courier, flag, roof, skyline } from "../app/home/rooftop-game.ts";

// Ghost's annotation preview freezes DOM boxes. Group each scanline into runs of one ink.
export function rooftop(width, height) {
  const step = width / 240;
  const rows = Math.ceil(height / step);
  const pixels = Array.from({ length: rows }, () => Array(240));
  function paint(x, y, w, h, color) {
    for (let row = Math.max(0, y); row < Math.min(rows, y + h); row++)
      pixels[row].fill(color, Math.max(0, x), Math.min(240, x + w));
  }
  skyline(paint, rows);
  roof(paint, 110, 115, 44);
  roof(paint, 165, 91, 42);
  roof(paint, 215, 76, 38);
  flag(paint, 221, 76);
  for (const [x, y] of [
    [129, 70],
    [141, 60],
    [155, 54],
    [205, 57],
  ])
    coin(paint, x, y);
  courier(paint, 179, 77, 2, true);

  const glyphs = {
    R: [126, 127, 99, 99, 126, 124, 110, 103, 99],
    O: [62, 127, 99, 99, 99, 99, 99, 127, 62],
    F: [127, 127, 96, 96, 124, 124, 96, 96, 96],
    T: [127, 127, 12, 12, 12, 12, 12, 12, 12],
    P: [126, 127, 99, 99, 127, 126, 96, 96, 96],
  };
  function title(y, color) {
    [..."ROOFTOP"].forEach((letter, index) => {
      glyphs[letter].forEach((bits, j) => {
        for (let i = 0; i < 7; i++)
          if (bits & (64 >> i)) paint(12 + index * 16 + i * 2, y + j * 2, 2, 2, color);
      });
    });
  }
  title(34, "#101115");
  title(32, "#88867f");
  title(31, "#ece9dc");
  const runs = [];
  for (const [y, row] of pixels.entries()) {
    for (let x = 0; x < 240; ) {
      const color = row[x];
      let end = x + 1;
      while (end < 240 && row[end] === color) end++;
      runs.push(
        `<i style="left:${x * step}px;top:${y * step}px;width:${(end - x) * step}px;background:${color}"></i>`,
      );
      x = end;
    }
  }
  return `<!doctype html><html lang="en"><title>Rooftop</title><style>
 body{overflow:hidden;background:#15161b;color:#fff;margin:0;font-family:system-ui}
 i{position:absolute;height:${step}px}
 main{position:absolute;top:170px;left:36px}
 button{background:#ece9dc;color:#101115;border:0;border-radius:6px;padding:13px 29px;font:700 19px system-ui;cursor:pointer}
 </style><div aria-hidden="true">${runs.join("")}</div><main aria-label="Rooftop"><button class="play">Play now</button></main></html>`;
}
