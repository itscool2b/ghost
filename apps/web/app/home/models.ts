import { LOGO_EYE_PATHS, LOGO_OUTLINE_PATH, LOGO_VIEWBOX } from "@ghost/ui/graphite";
import * as T from "three";
import { SVGLoader } from "three/examples/jsm/loaders/SVGLoader.js";

/** A softbox reflected across brushed, folded metal. Shading stays in object space as the
 * camera moves. The narrow edge cuts and the satin face share the same lighting. */
function satin() {
  return new T.ShaderMaterial({
    vertexShader: `
      varying vec3 n, p;
      void main() {
        n = normalMatrix * normal;
        p = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec3 n, p;
      float hash(vec2 v) {
        vec3 q = fract(v.xyx * .1031);
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      float box(float t, float w) {
        return exp(-t*t/(w*w));
      }
      void main() {
        vec3 normal = normalize(n);
        vec2 uv = p.xy / 522.;
        float face = smoothstep(.55, .94, normal.z);
        float fold = smoothstep(-.002,.002,uv.x);
        float x = uv.x + .4*uv.y + normal.x*.86 + normal.y*.46;
        float wash = .22 + .14*uv.y + fold*.085;
        wash += .86*box(x+.38,.32) + .66*box(x-.67,.38);
        wash += .26*box(x+.79,.062) - .21*box(x-.04,.18) + .18*box(x+.23,.023);
        float edge = .11 + .52*pow(abs(normal.x),3.) + .64*max(normal.y,0.);
        edge += .66*box(x+.08,.11) + .44*box(x-.74,.14);
        float grain = hash(floor(p.xy * vec2(.09,1.2))) - .5;
        float value = mix(edge, wash, face);
        value += grain*.04 + (hash(gl_FragCoord.xy)-.5)*.04;
        gl_FragColor = vec4(vec3(.928,.967,1.)*value, 1.);
      }`,
  });
}

function wingShape() {
  const d = LOGO_OUTLINE_PATH + LOGO_EYE_PATHS.join("");
  const svg = new SVGLoader().parse(
    `<svg xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" d="${d}"/></svg>`,
  );
  const path = svg.paths[0];
  if (!path) throw new Error("Missing wing");
  const [shape] = SVGLoader.createShapes(path);
  if (shape?.holes.length !== 2) throw new Error("Invalid wing outline");
  return shape;
}

function wing(width: number, shape: T.Shape, detailed = false) {
  const group = new T.Group();
  const [w, h] = LOGO_VIEWBOX;
  group.scale.setScalar(width / w);
  const geometry = new T.ExtrudeGeometry(shape, {
    depth: 38,
    curveSegments: 5,
    bevelSegments: 5,
    bevelThickness: 8,
    bevelSize: 5,
  });
  geometry.translate(-w / 2, -h / 2, -19);
  geometry.rotateX(Math.PI);
  const body = new T.Mesh(geometry, satin());
  group.add(body);
  if (detailed) {
    // Recessed seam, then a second machined lip along the back of the wing.
    const seam = new T.Mesh(
      geometry,
      new T.MeshStandardMaterial({ color: 0x202127, roughness: 0.45 }),
    );
    seam.position.z = -33;
    seam.scale.set(0.982, 0.982, 0.3);
    group.add(seam);
    const lip = body.clone();
    lip.scale.set(0.994, 0.994, 0.22);
    lip.position.z = -46;
    group.add(lip);
    const outline = shape.getPoints(8);
    for (let i = 0; i < 6; i++) {
      const stroke = new T.LineLoop(
        new T.BufferGeometry().setFromPoints(
          outline.map(({ x, y }) => new T.Vector3(x - w / 2, h / 2 - y, 0)),
        ),
        new T.LineBasicMaterial({ color: 0xe2eeff, transparent: true, opacity: 0.52 - i * 0.08 }),
      );
      stroke.position.z = -60 - i * i * 6;
      stroke.position.y = -10 - i * 5;
      group.add(stroke);
    }
  }
  return group;
}

type Frame = (progress: number, x: number, y: number, elapsed: number) => void;

function plate(
  parent: T.Group,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  r: number,
  depth: number,
  color: number,
) {
  const s = new T.Shape();
  const a = w / 2,
    b = h / 2;
  s.moveTo(-a + r, -b);
  s.lineTo(a - r, -b);
  s.quadraticCurveTo(a, -b, a, -b + r);
  s.lineTo(a, b - r);
  s.quadraticCurveTo(a, b, a - r, b);
  s.lineTo(-a + r, b);
  s.quadraticCurveTo(-a, b, -a, b - r);
  s.lineTo(-a, -b + r);
  s.quadraticCurveTo(-a, -b, -a + r, -b);
  const geometry = new T.ExtrudeGeometry(s, {
    depth,
    curveSegments: 5,
    bevelSegments: 3,
    bevelSize: 1,
    bevelThickness: 1,
  });
  const part = new T.Mesh(geometry, new T.MeshStandardMaterial({ color, roughness: 0.58 }));
  part.position.set(x, y, z - depth);
  parent.add(part);
  const rim = new T.LineLoop(
    new T.BufferGeometry().setFromPoints(s.getPoints(8)),
    new T.LineBasicMaterial({ color: 0xc9d1dd }),
  );
  rim.position.z = depth + 1.05;
  part.add(rim);
  return part;
}

function ink(parent: T.Group, points: T.Vector3[], opacity = 1) {
  const line = new T.Line(
    new T.BufferGeometry().setFromPoints(points),
    new T.LineBasicMaterial({ color: 0xf0f6ff, transparent: true, opacity }),
  );
  parent.add(line);
  return line;
}

/** The laptop displays the site's actual window capture. The phone is a small illustration
 * of those same example chats, typeset once at texture resolution. */
function phoneScene(root: T.Group, shape: T.Shape, wake: () => void): Frame {
  const laptop = new T.Group(),
    phone = new T.Group();
  root.add(laptop, phone);
  laptop.position.set(-64, 14, 0);
  phone.position.set(151, -20, 248);
  plate(laptop, 0, 0, 0, 350, 232, 12, 8, 0x848a91);
  plate(laptop, 0, 0, 2, 347, 229, 10, 3, 0x090909);
  const screen = new T.Mesh(
    new T.PlaneGeometry(334, 209),
    new T.MeshBasicMaterial({ color: 0xffffff }),
  );
  screen.position.z = 4;
  screen.visible = false;
  laptop.add(screen);
  const capture = new T.TextureLoader().load(
    "/product/window.webp",
    () => {
      screen.visible = true;
      wake();
    },
    undefined,
    () => {
      const fallback = wing(120, shape);
      fallback.position.z = 12;
      laptop.add(fallback);
      wake();
    },
  );
  capture.colorSpace = T.SRGBColorSpace;
  screen.material.map = capture;
  const base = plate(laptop, 0, -133, 70, 368, 140, 10, 6, 0x7c8188);
  base.rotation.x = -1.32;
  const keys = new T.InstancedMesh(
    new T.BoxGeometry(19, 11, 1),
    new T.MeshStandardMaterial({ color: 0x1a1b1e }),
    75,
  );
  for (let i = 0; i < 75; i++)
    keys.setMatrixAt(
      i,
      new T.Matrix4().makeTranslation(((i % 15) - 7) * 22, Math.floor(i / 15) * 14, 8),
    );
  base.add(keys);
  const pad = plate(laptop, 0, 0, 0, 102, 49, 4, 2, 0x81878c);
  base.add(pad);
  pad.position.set(0, -35, 7);
  plate(phone, 0, 0, 0, 144, 288, 22, 13, 0x91979e);
  plate(phone, 0, 0, 2, 140, 284, 20, 4, 0x070707);
  plate(phone, 0, 0, 4, 132, 276, 18, 2, 0x131211);
  plate(phone, 0, 121, 7, 40, 9, 4, 1, 0x070707);
  plate(phone, 0, -127, 7, 48, 1, 0.4, 1, 0xdce0e4);
  const canvas = document.createElement("canvas");
  canvas.width = 480;
  canvas.height = 836;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Phone artwork unavailable");
  ctx.fillStyle = "#ffffff";
  ctx.font = "500 52px sans-serif";
  ctx.fillText("Chats", 18, 78);
  ctx.font = "36px sans-serif";
  ctx.fillText("+", 424, 72);
  const rows = [
    "Ship the frame pacing fix",
    "Make the sidebar clearer",
    "Review the latest diff",
    "Update the changelog",
    "Check the pricing page",
  ];
  rows.forEach((label, i) => {
    const top = 118 + 126 * i;
    ctx.fillStyle = "#333333";
    ctx.fillRect(18, top, 444, 1);
    ctx.fillStyle = ["#e9eef4", "#d97757", "#b3a8ff", "#e9eef4", "#ecece8"][i] ?? "#ffffff";
    ctx.beginPath();
    ctx.arc(32, top + 45, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "500 27px sans-serif";
    ctx.fillText(label, 58, top + 54, 395);
    ctx.fillStyle = "#a7a7a7";
    ctx.font = "23px sans-serif";
    ctx.fillText(i === 0 ? "Ghost   ·   Working" : "Ghost", 58, top + 91);
  });
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  const chats = new T.Mesh(
    new T.PlaneGeometry(124, 216),
    new T.MeshBasicMaterial({ map: texture, transparent: true }),
  );
  phone.add(chats);
  chats.position.set(0, -6, 7);
  const relay = wing(50, shape);
  root.add(relay);
  const path = new T.CatmullRomCurve3([
    new T.Vector3(-110, 110, -8),
    new T.Vector3(-24, 169, -6),
    new T.Vector3(96, 170, 40),
    new T.Vector3(154, 126, 246),
  ]);
  const route = ink(root, path.getPoints(90), 0.7);
  return (p, x, y, t) => {
    const travel = T.MathUtils.smoothstep(t, 0, 2.3);
    laptop.rotation.set(-0.015 + y * 0.06, 0.22 + x * 0.18, -0.025);
    phone.rotation.set(
      0.08 + y * 0.12,
      -0.3 + x * 0.25 + (p - 0.5) * 0.65,
      -0.11 + 0.12 * (1 - travel),
    );
    phone.position.y = -20 - (1 - travel) * 36;
    route.geometry.setDrawRange(0, 1 + Math.floor(90 * travel));
    relay.position.copy(path.getPoint(travel * 0.58));
    relay.rotation.set(-0.38, 0.4 + 0.14 * x, 0.25);
  };
}

function gameScene(root: T.Group, shape: T.Shape): Frame {
  const player = wing(68, shape);
  root.add(player);
  const land = plate(root, 0, -81, 0, 482, 22, 5, 72, 0x22252a);
  land.rotation.x = 0.24;
  const step = plate(root, 111, -8, 0, 118, 15, 4, 56, 0x393d44);
  step.rotation.x = 0.24;
  // Each contour is a slice of the same ridged terrain. Putting the slices in depth
  // keeps the slopes coherent when the viewer moves across the landscape.
  const moon = new T.Mesh(
    new T.SphereGeometry(52, 64, 48),
    new T.ShaderMaterial({
      vertexShader: `varying vec3 n; void main(){n=normalMatrix*normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec3 n;
      void main(){
        vec3 N=normalize(n);
        float t=dot(N,normalize(vec3(-.82,.7,.16)));
        float hatch=sin(440.*(N.y+.25*N.x+.1*N.z));
        float g=fract(sin(dot(gl_FragCoord.xy,vec2(3.3,43.8)))*2718.19);
        float light=.06+.82*smoothstep(-.3,.54,t+.15*hatch+.15*g)+.09*g+.32*pow(1.-N.z,3.);
        gl_FragColor=vec4(light*vec3(.94,.96,1.),1.);
      }`,
    }),
  );
  moon.position.set(125, 107, -106);
  root.add(moon);
  const sky = [];
  for (let i = 1; i < 165; i++) {
    const a = (Math.sin(i * 876.45) * 821.7) % 241;
    const b = Math.abs((Math.cos(i * 42.83) * 452.97) % 149) + 31;
    sky.push(a, b, -140 - (i % 38));
  }
  const stars = new T.BufferGeometry();
  stars.setAttribute("position", new T.Float32BufferAttribute(sky, 3));
  root.add(
    new T.Points(
      stars,
      new T.PointsMaterial({ color: 0xe3edff, size: 1.25, transparent: true, opacity: 0.55 }),
    ),
  );
  for (let i = 0; i < 35; i++) {
    const ridge = Array.from({ length: 161 }, (_, j) => {
      const a = (j - 80) * 3;
      const u = i / 34;
      const height =
        80 * Math.exp(-(((a + 138 - u * 54) / 55) ** 2)) +
        64 * Math.exp(-(((a - 159 + 39 * u) / 52) ** 2));
      const folds =
        10 * Math.sin(a * 0.064 + i * 0.17) +
        4 * Math.cos(a * 0.13 + i * 0.38) +
        2 * Math.cos(a * 0.46 + i * 0.12);
      return new T.Vector3(a, -51 + (1 - u) * (height + folds + 40) - u * 10, -72 + i * 1.7);
    });
    ink(root, ridge, 0.14 + 0.18 * (1 - i / 34));
  }
  for (const [x, y] of [
    [-192, 124],
    [-56, 89],
    [207, 93],
    [-102, 160],
  ] as const) {
    ink(root, [new T.Vector3(x - 4, y, 0), new T.Vector3(x + 4, y, 0)], 0.76);
    ink(root, [new T.Vector3(x, y - 4, 0), new T.Vector3(x, y + 4, 0)], 0.76);
  }
  for (let i = 0; i < 10; i++) {
    const x = 64 + i * 10;
    ink(root, [new T.Vector3(x, -13, 3), new T.Vector3(x + 7, -3, 3)], 0.46);
  }
  const arc = (u: number) => new T.Vector3(-167 + 278 * u, -49 + 68 * u + 460 * u * (1 - u), 17);
  const track = ink(
    root,
    Array.from({ length: 61 }, (_, i) => arc(i / 60)),
    0.6,
  );
  const frames = Array.from({ length: 4 }, (_, i) => {
    const frame = new T.Group();
    root.add(frame);
    plate(frame, 0, 0, 0, 106, 56, 4, 4, 0x101113);
    const mark = wing(27, shape);
    // Sample the same parabola as the full-size player, including its higher landing.
    const u = i / 3;
    mark.position.set(-30 + 57 * u, -10 + 14 * u + 87 * u * (1 - u), 5);
    frame.add(mark);
    plate(frame, 22, -5, 2, 37, 4, 1, 1, 0x46494e);
    ink(frame, [new T.Vector3(-42, -17, 4), new T.Vector3(42, -17, 4)], 0.5);
    return frame;
  });
  return (p, x, y, t) => {
    // Freeze midway as the filmstrip fans out, then complete the jump.
    const u = Math.min(1, t < 0.72 ? t / 1.4 : Math.max(0.72 / 1.4, (t - 0.7) / 1.4));
    player.position.copy(arc(u));
    player.rotation.z = Math.atan2(68 + 460 * (1 - 2 * u), 278) * 0.3 * (1 - u);
    track.geometry.setDrawRange(0, Math.floor(60 * u) + 1);
    root.rotation.set(-0.05 + y * 0.13, 0.045 + x * 0.12 - (p - 0.5) * 0.3, 0);
    frames.forEach((frame, i) => {
      const k = T.MathUtils.smoothstep(t, 1.1 + i * 0.13, 1.8 + i * 0.13);
      frame.position.set((i - 1.5) * 123 * k, -80 - k * 69, 24);
      frame.scale.setScalar(0.001 + 0.999 * k);
    });
  };
}

export function createModel(kind: string, wake = () => {}) {
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-280, 280, 200, -200, 1, 2000);
  camera.position.z = 900;
  const root = new T.Group();
  const key = new T.DirectionalLight(0xf1f6ff, 2.5);
  key.position.set(-4, 5, 2);
  scene.add(root, key, new T.HemisphereLight(0xffffff, 0x8a909a, 1.35));
  const shape = wingShape();
  let pose: Frame;
  if (kind === "game") pose = gameScene(root, shape);
  else if (kind === "devices") pose = phoneScene(root, shape, wake);
  else if (kind === "download" || kind === "relay") {
    const mark = wing(414, shape);
    root.add(mark);
    pose = (p, x, y, t) => {
      const k = 1 - T.MathUtils.smoothstep(t, 0, 1.25);
      mark.position.y = kind === "download" ? k * 46 : 0;
      mark.rotation.set(-0.24 + 0.17 * y, 0.22 * x + (p - 0.5) * 0.35, 0.06 * x + k * 0.24);
    };
  } else {
    const sculpture = wing(kind === "opening" ? 480 : 420, shape, true);
    root.add(sculpture);
    pose = (p, x, y, t) => {
      const intro = 1 - T.MathUtils.smoothstep(t, 0, 1.55);
      const travel =
        kind === "opening"
          ? T.MathUtils.smoothstep(p, 0.45, 0.95)
          : kind === "closing"
            ? T.MathUtils.smoothstep(p, 0.08, 0.48)
            : 0;
      const tilt = 1 - travel;
      sculpture.rotation.set(
        (-0.43 + 0.22 * y + 0.4 * intro) * tilt,
        (0.47 + 0.32 * x + 0.38 * intro) * tilt,
        (0.31 + 0.08 * x + 0.17 * intro) * tilt,
      );
      sculpture.position.y = (13 + intro * 16) * tilt + (kind === "closing" ? travel * 94 : 0);
      sculpture.scale.setScalar((kind === "opening" ? 480 : 420 + travel * 110) / LOGO_VIEWBOX[0]);
    };
  }
  return { scene, camera, pose };
}
