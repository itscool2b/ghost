export type Paint = (x: number, y: number, w: number, h: number, color: string) => void;
const ink = "#101115";
const stone = "#393a40";
const paper = "#ece9dc";
const gold = "#e6b66b";

export function skyline(paint: Paint, height: number) {
  let seed = 85;
  function random(n: number) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * n);
  }
  paint(0, 0, 240, height, ink);
  const levels = [
    "#15161b",
    "#191b21",
    "#1e2027",
    "#24262c",
    "#2b2c32",
    "#35363a",
    "#414145",
    "#504f50",
  ];
  for (const [i, color] of levels.entries()) paint(0, i * 14, 240, 14, color);
  for (let i = 0; i < 85; i++) {
    const x = random(240),
      y = random(72);
    paint(x, y, 1, 1, i % 4 === 0 ? paper : "#787875");
    if (i % 13 === 0) {
      paint(x - 1, y, 3, 1, paper);
      paint(x, y - 1, 1, 3, paper);
    }
  }
  for (let row = -22; row <= 22; row++) {
    const half = Math.floor(Math.sqrt(22 ** 2 - row ** 2));
    paint(191 - half, 33 + row, 2 * half + 1, 1, paper);
  }
  for (let i = 0; i < 18; i++) {
    const x = random(225),
      y = 20 + random(54);
    if (x < 133 && y < 52) continue;
    paint(x, y, 14 + random(19), 1, "#525258");
    paint(x + 7, y - 1, 12, 1, "#525258");
  }
  // Distant spires, lit windows and television aerials.
  for (let layer = 0; layer < 3; layer++) {
    const color = ["#393940", "#26272d", "#191a20"][layer] ?? ink;
    for (let x = -3; x < 240; ) {
      const w = 9 + random(21),
        y = 63 + layer * 20 + random(31);
      paint(x, y, w, height - y, color);
      paint(x + 2, y - 3, w - 6, 3, color);
      if (random(3) === 1) {
        paint(x + 4, y - 15, 1, 13, color);
        paint(x + 1, y - 13, 7, 1, color);
        paint(x + 2, y - 9, 5, 1, color);
      } else {
        paint(x + 4, y - 7, 4, 6, color);
      }
      for (let iy = y + 3; iy < height; iy += 5) {
        for (let ix = x + 2; ix < x + w - 2; ix += 4) {
          if (random(5) === 0) paint(ix, iy, 2, 2, random(4) ? "#666360" : "#ad9166");
        }
      }
      x += w + 1;
    }
  }
}

export function roof(paint: Paint, x: number, y: number, width: number) {
  paint(x, y, width, 2, "#afa99b");
  paint(x, y + 2, width, 2, "#67635e");
  paint(x + 2, y + 4, width - 4, 88, ink);
  for (let row = 0; row < 6; row++) {
    for (let i = 3 + (row % 2) * 5; i < width - 5; i += 10) {
      paint(
        x + i,
        y + 5 + row * 5,
        Math.min(width - i - 3, 9),
        4,
        (i + row) % 3 ? "#242327" : stone,
      );
    }
  }
  for (let i = 7; i < width - 12; i += 18) {
    paint(x + i, y + 21, 10, 19, ink);
    for (let r = 0; r < 4; r++)
      for (let c = 0; c < 2; c++) {
        paint(x + i + 1 + c * 4, y + 22 + r * 4, 3, 3, (i + c + r) % 4 ? "#4a4541" : "#ab8960");
      }
  }
}
export function coin(paint: Paint, x: number, y: number) {
  paint(x - 2, y - 4, 5, 9, ink);
  paint(x - 3, y - 3, 7, 7, ink);
  paint(x - 1, y - 3, 3, 7, gold);
  paint(x - 2, y - 2, 5, 5, gold);
  paint(x - 1, y - 2, 2, 4, paper);
  paint(x + 1, y, 1, 3, "#a57549");
}
export function flag(paint: Paint, x: number, y: number) {
  paint(x - 1, y - 31, 2, 31, paper);
  for (let i = 0; i < 10; i++) paint(x + 1, y - 30 + i, 14 - Math.min(i, 9 - i), 1, gold);
  paint(x - 2, y - 32, 4, 3, gold);
}

const sprite = [
  "       #######   ",
  "      #wwwwwww#  ",
  "     #wwwwwwwww# ",
  "     #www####### ",
  "     #ww##w##w## ",
  "     #ss##w##w## ",
  "      #s#######  ",
  "  aa###aaaaaaa#  ",
  " aaaaaa#######   ",
  "aa   #s#wwww#w#  ",
  "     ##swwww###  ",
  "      #sssss#    ",
  "      #######    ",
];
const horns = [
  "#           #",
  "#w#       #w#",
  "#sa#######as#",
  " #drrrrrrrd# ",
  " #rrddrddrr# ",
  " #d#######d# ",
  " #d#wa#aw#d# ",
  "#rd#######dr#",
  "#dd#w###w#dd#",
  " ##ddddddd## ",
  "   #######   ",
];
const colors: Record<string, string> = {
  "#": ink,
  w: paper,
  s: "#a4a199",
  a: gold,
  d: "#853e36",
  r: "#bf604a",
};
function drawSprite(
  paint: Paint,
  rows: string[],
  x: number,
  y: number,
  scale: number,
  origin: number,
) {
  rows.forEach((line, row) => {
    for (const [col, pixel] of [...line].entries()) {
      const color = colors[pixel];
      if (color)
        paint(x + (col - origin) * scale, y + (row - rows.length) * scale, scale, scale, color);
    }
  });
}
export function demon(paint: Paint, x: number, y: number, scale: number, stride: boolean) {
  drawSprite(paint, [...horns, stride ? "  ###   ###  " : "   ### ###   "], x, y, scale, 6);
}
export function courier(paint: Paint, x: number, y: number, scale: number, stride: boolean) {
  const feet = stride
    ? ["     ###   ###   ", "    ###     ###  "]
    : ["      ### ###    ", "      ### ####   "];
  drawSprite(paint, [...sprite, ...feet], x, y, scale, 10);
}

// Horizontal position, height of the landing and roof width, in game pixels.
const course = [
  [0, 98, 116],
  [134, 89, 57],
  [212, 75, 61],
  [297, 93, 60],
  [378, 83, 68],
  [470, 72, 66],
  [561, 87, 82],
] as const;
const pickups = course
  .slice(0, -1)
  .map(([start, top, width]) => ({ x: start + width + 10, y: top - 30 }));
const demons = [course[1], course[3], course[5]].map(([start, top]) => ({ x: start + 7, y: top }));
const finish = 614;
export type RunState = "ready" | "running" | "paused" | "hit" | "missed" | "finished";

export function runRooftop(
  canvas: HTMLCanvasElement,
  update: (status: RunState, score: number) => void,
) {
  const ctx = canvas.getContext("2d");
  const sky = document.createElement("canvas");
  sky.width = canvas.width;
  sky.height = canvas.height;
  const background = sky.getContext("2d");
  if (!ctx || !background) throw Error("Canvas unavailable");
  function painter(surface: CanvasRenderingContext2D): Paint {
    return (x, y, w, h, color) => {
      surface.fillStyle = color;
      surface.fillRect(x, y, w, h);
    };
  }
  skyline(painter(background), sky.height);
  const paint = painter(ctx);
  let status: RunState = "ready";
  let x = 27,
    y = 98,
    vy = 0,
    grounded = true;
  let last = 0,
    frame = 0;
  const defeated = new Set<number>();
  const collected = new Set<number>();
  function set(next: RunState) {
    status = next;
    update(next, collected.size);
  }
  function step(dt: number) {
    const before = y;
    x += dt * 58;
    vy += dt * 252;
    y += dt * vy;
    grounded = false;
    for (const [start, top, width] of course) {
      if (x + 3 >= start && x - 3 <= start + width && before <= top && y >= top) {
        grounded = true;
        y = top;
        vy = 0;
        break;
      }
    }
    for (const enemy of demons) {
      if (defeated.has(enemy.x) || Math.abs(x - enemy.x) >= 8) continue;
      // The tips of the horns and the trailing scarf are outside the hit boxes.
      const crown = enemy.y - 10;
      if (y < crown || y - 13 >= enemy.y) continue;
      if (vy > 0 && before <= crown + 1) {
        defeated.add(enemy.x);
        grounded = false;
        y = crown;
        vy = -48;
      } else {
        set("hit");
        return;
      }
    }
    for (const item of pickups) {
      if (!collected.has(item.x) && Math.abs(x - item.x) < 7 && Math.abs(y - 8 - item.y) < 11) {
        collected.add(item.x);
        update(status, collected.size);
      }
    }
    if (y > canvas.height + 16) set("missed");
    else if (x >= finish && grounded) set("finished");
  }
  function draw() {
    if (!ctx) return;
    ctx.drawImage(sky, 0, 0);
    const scroll = Math.max(0, Math.min(finish - 193, Math.round(x) - 52));
    for (const [start, top, width] of course) {
      if (start + width >= scroll && start <= scroll + canvas.width)
        roof(paint, start - scroll, top, width);
    }
    for (const item of pickups) if (!collected.has(item.x)) coin(paint, item.x - scroll, item.y);
    for (const enemy of demons) {
      const at = enemy.x - scroll;
      if (!defeated.has(enemy.x) && at > -7 && at < canvas.width + 7) {
        demon(paint, at, enemy.y, 1, Math.floor(x / 12) % 2 === 0);
      }
    }
    flag(paint, finish - scroll, 87);
    courier(
      paint,
      Math.round(x) - scroll,
      Math.round(y),
      1,
      !grounded || Math.floor(x / 6) % 2 === 0,
    );
  }
  function tick(now: number) {
    let remaining = Math.min((now - last) / 1000, 0.05);
    last = now;
    while (remaining > 0 && status === "running") {
      const dt = Math.min(remaining, 1 / 120);
      step(dt);
      remaining -= dt;
    }
    draw();
    if (status === "running") frame = requestAnimationFrame(tick);
  }
  function pause() {
    if (status !== "running") return;
    cancelAnimationFrame(frame);
    set("paused");
  }
  const panel = canvas.closest("details");
  const hidden = () => {
    if (document.hidden || !panel?.open) pause();
  };
  const watch = new IntersectionObserver(([entry]) => {
    if (!entry?.isIntersecting) pause();
  });
  watch.observe(canvas);
  panel?.addEventListener("toggle", hidden);
  document.addEventListener("visibilitychange", hidden);
  window.addEventListener("blur", pause);
  draw();
  return {
    pause,
    act() {
      if (status === "running") {
        if (grounded) {
          vy = -112;
          grounded = false;
        }
        return;
      }
      if (status !== "paused") {
        x = 27;
        y = 98;
        vy = 0;
        grounded = true;
        collected.clear();
        defeated.clear();
      }
      set("running");
      last = performance.now();
      frame = requestAnimationFrame(tick);
    },
    dispose() {
      cancelAnimationFrame(frame);
      watch.disconnect();
      panel?.removeEventListener("toggle", hidden);
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("blur", pause);
    },
  };
}
