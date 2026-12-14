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
        wash += .76*box(x+.38,.32) + .66*box(x-.67,.38);
        wash += .18*box(x+.79,.08) - .14*box(x-.04,.19);
        float edge = .11 + .52*pow(abs(normal.x),3.) + .64*max(normal.y,0.);
        edge += .66*box(x+.08,.11) + .44*box(x-.74,.14);
        float grain = hash(floor(p.xy * vec2(.09,1.2))) - .5;
        float value = mix(edge, wash, face);
        value += grain*.056 + (hash(gl_FragCoord.xy)-.5)*.04;
        gl_FragColor = vec4(vec3(1.,.97,.91)*value, 1.);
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
      new T.MeshStandardMaterial({ color: 0x292825, roughness: 0.45 }),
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
        new T.LineBasicMaterial({ color: 0xf0e7d5, transparent: true, opacity: 0.52 - i * 0.08 }),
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
    new T.LineBasicMaterial({ color: 0xc9c2b5 }),
  );
  rim.position.z = depth + 1.05;
  part.add(rim);
  return part;
}

function ink(parent: T.Group, points: T.Vector3[], opacity = 1) {
  const line = new T.Line(
    new T.BufferGeometry().setFromPoints(points),
    new T.LineBasicMaterial({ color: 0xfff8ed, transparent: true, opacity }),
  );
  parent.add(line);
  return line;
}

function phoneScene(root: T.Group, shape: T.Shape): Frame {
  const laptop = new T.Group(),
    phone = new T.Group();
  root.add(laptop, phone);
  laptop.position.set(-141, -28, 0);
  phone.position.set(163, 0, 20);
  plate(laptop, 0, 0, 0, 220, 147, 9, 8, 0x252320);
  plate(laptop, 0, -4, 3, 203, 125, 3, 2, 0x121110);
  const base = plate(laptop, 0, -82, 34, 238, 70, 6, 5, 0x373330);
  base.rotation.x = 1.28;
  const stamp = wing(90, shape);
  stamp.position.z = 12;
  laptop.add(stamp);
  plate(phone, 0, 0, 0, 142, 277, 20, 12, 0x373533);
  plate(phone, 0, 0, 3, 131, 266, 16, 2, 0x11100f);
  plate(phone, 0, 119, 6, 38, 4, 2, 1, 0x292722);
  const messages = [68, 20, -28, -76].map((y, i) => {
    const row = new T.Group();
    phone.add(row);
    row.position.set(0, y, 7);
    plate(row, -41, 0, 0, 10, 10, 5, 1, [0xd97757, 0xe9eef4, 0xf2c14e, 0xb3a8ff][i] ?? 0xffffff);
    ink(row, [new T.Vector3(-23, 3, 0), new T.Vector3(28 + i * 4, 3, 0)]);
    ink(row, [new T.Vector3(-23, -5, 0), new T.Vector3(15 - i * 4, -5, 0)], 0.45);
    return row;
  });
  const relay = wing(65, shape);
  relay.position.set(2, 141, 20);
  root.add(relay);
  const path = new T.CatmullRomCurve3([
    new T.Vector3(-147, 57, 2),
    new T.Vector3(-94, 132, 0),
    relay.position,
    new T.Vector3(79, 112, 14),
    new T.Vector3(117, 70, 37),
  ]);
  const route = ink(root, path.getPoints(84), 0.65);
  const dot = new T.Mesh(
    new T.SphereGeometry(4, 16, 8),
    new T.MeshBasicMaterial({ color: 0xf6f5f3 }),
  );
  root.add(dot);
  return (p, x, y, t) => {
    laptop.rotation.set(-0.08 + y * 0.12, 0.28 + x * 0.18, -0.04);
    phone.rotation.set(0.08 + y * 0.1, -0.36 + x * 0.23 + (p - 0.5) * 0.65, -0.1);
    const u = Math.min(1, t / 2.4);
    route.geometry.setDrawRange(0, 1 + Math.floor(84 * u));
    dot.position.copy(path.getPoint(u));
    messages.forEach((row, i) => {
      row.scale.setScalar(
        0.001 + 0.999 * T.MathUtils.smoothstep(t, 1.7 + i * 0.17, 2.1 + i * 0.17),
      );
    });
  };
}

function gameScene(root: T.Group, shape: T.Shape): Frame {
  const player = wing(68, shape);
  root.add(player);
  const land = plate(root, 0, -81, 0, 482, 22, 5, 72, 0x292726);
  land.rotation.x = 0.24;
  const step = plate(root, 111, -8, 0, 118, 15, 4, 56, 0x43403b);
  step.rotation.x = 0.24;
  const moon = new T.Mesh(
    new T.SphereGeometry(30, 48, 32),
    new T.MeshStandardMaterial({ color: 0xf3ebda, roughness: 1 }),
  );
  moon.position.set(166, 120, -88);
  root.add(moon);
  for (let i = 0; i < 7; i++) {
    const ridge = Array.from(
      { length: 97 },
      (_, j) =>
        new T.Vector3(
          -237 + j * 4.95,
          -19 +
            Math.sin(j * 0.09 + i * 0.25) * 19 +
            Math.cos(j * 0.18) * 8 +
            Math.sin(j * 2) * 1.5 +
            i * 6,
          -90 - i * 17,
        ),
    );
    ink(root, ridge, 0.18 + i * 0.035);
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
    plate(frame, 0, 0, 0, 106, 56, 4, 4, 0x191817);
    const mark = wing(27, shape);
    mark.position.set(-30 + i * 19, -10 + Math.sin(i * 0.95) * 21, 5);
    frame.add(mark);
    ink(frame, [new T.Vector3(-42, -17, 4), new T.Vector3(42, -17, 4)], 0.5);
    return frame;
  });
  return (p, x, y, t) => {
    // Freeze midway as the filmstrip fans out, then complete the jump.
    const u = Math.min(1, t < 0.72 ? t / 1.4 : Math.max(0.72 / 1.4, (t - 0.7) / 1.4));
    player.position.copy(arc(u));
    player.rotation.z = Math.atan2(73 + 460 * (1 - 2 * u), 278) * 0.3 * (1 - u);
    track.geometry.setDrawRange(0, Math.floor(60 * u) + 1);
    root.rotation.set(-0.05 + y * 0.13, 0.15 + x * 0.16 - (p - 0.5) * 0.56, 0);
    frames.forEach((frame, i) => {
      const k = T.MathUtils.smoothstep(t, 1.1 + i * 0.13, 1.8 + i * 0.13);
      frame.position.set((i - 1.5) * 123 * k, -80 - k * 69, 24);
      frame.scale.setScalar(0.001 + 0.999 * k);
    });
  };
}

export function createModel(kind: string) {
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-280, 280, 200, -200, 1, 2000);
  camera.position.z = 900;
  const root = new T.Group();
  const key = new T.DirectionalLight(0xfff6e8, 2.5);
  key.position.set(-4, 5, 2);
  scene.add(root, key, new T.HemisphereLight(0xffffff, 0x98918a, 1.35));
  const shape = wingShape();
  let pose: Frame;
  if (kind === "game") pose = gameScene(root, shape);
  else if (kind === "devices") pose = phoneScene(root, shape);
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
