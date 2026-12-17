import { LOGO_PATH, LOGO_VIEWBOX } from "@ghost/ui/graphite";
import * as T from "three";
import { SVGLoader } from "three/examples/jsm/loaders/SVGLoader.js";

/** Cast the brand path as one piece. The two eyes are openings through the model.
 * Most of the edge radius sits inside the outline to preserve the original proportions. */
function wing(width: number, hero = false) {
  const svg = new SVGLoader().parse(
    `<svg xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" d="${LOGO_PATH}"/></svg>`,
  );
  const path = svg.paths[0];
  const shape = path && SVGLoader.createShapes(path)[0];
  if (shape?.holes.length !== 2) throw new Error("Invalid wing outline");
  const [w, h] = LOGO_VIEWBOX;
  const depth = 54;
  const geometry = new T.ExtrudeGeometry(shape, {
    depth,
    curveSegments: 6,
    bevelSegments: 9,
    bevelThickness: 10,
    bevelSize: 7,
    bevelOffset: -5,
  });
  geometry.translate(-w / 2, -h / 2, -depth / 2);
  geometry.rotateX(Math.PI);
  // A broad diffuse key across the face and a soft shadow inside the cutouts.
  const material = new T.ShaderMaterial({
    uniforms: { hero: { value: hero } },
    vertexShader: `
      varying vec3 n, p;
      void main() {
        n = normalMatrix * normal;
        p = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      uniform bool hero;
      varying vec3 n, p;
      void main() {
        vec3 N = normalize(n);
        float light = dot(N, normalize(vec3(-.42, .76, .65)));
        float face = smoothstep(27., 37., p.z);
        float wash = smoothstep(-.95,.56, p.y/260.-p.x/920.);
        vec3 paper = mix(vec3(.82,.81,.79),vec3(1.,.997,.99),wash);
        vec3 side = mix(vec3(.32,.31,.29),vec3(.88,.87,.84),smoothstep(-1.,.73,light));
        side *= .81+.19*smoothstep(-37.,26.,p.z);
        float eye = (1.-smoothstep(116.,144.,abs(p.x))) * (1.-smoothstep(42.,68.,abs(p.y-23.)));
        side *= 1.-.7*eye;
        vec3 color = mix(side, paper*(.91+.16*light),face);
        vec3 v=fract(p*.173);
        v+=dot(v,v.yzx+31.32);
        float grain=fract((v.x+v.y)*v.z)-.5;
        if (hero) {
          // Light only the actual surface. The eye openings and background remain transparent.
          float slope = p.y / 440. - p.x / 2600. + .42 * N.x;
          float shade = smoothstep(-.47, .49, slope);
          float edge = clamp(.35 + .62 * N.y - .18 * N.x, .08, .98);
          color = vec3(mix(edge, .13 + .85 * shade, face) + .055 * grain);
        }
        gl_FragColor=vec4(color+.026*grain,1.);
      }`,
  });
  const mark = new T.Mesh(geometry, material);
  mark.scale.setScalar(width / w);
  return mark;
}

/** Skyhop’s player keeps the peak, swept tips and three scallops of the wing.
 * Sections perpendicular to the span get progressively narrower toward each tip. */
function cushion() {
  const columns = 72,
    sides = 32;
  const points = [],
    indices = [];
  for (let i = 0; i <= columns; i++) {
    const x = 522 * Math.sin((i / columns - 0.5) * Math.PI);
    const d = Math.abs(x);
    const peak = 242 - 0.7 * (Math.sqrt(x * x + 125 * 125) - 125);
    const scallop = (center: number, r: number) => Math.exp(-(((d - center) / r) ** 2));
    const hem = -195 + 61 * scallop(107, 48) + 99 * scallop(278, 84) + 27 * (d / 522) ** 4;
    const cap = Math.sqrt(Math.max(0.00001, 1 - (Math.max(0, d - 464) / 58) ** 2));
    const half = (peak - hem) * 0.5 * cap;
    const middle = (peak + hem) * 0.5;
    const depth = (172 - 116 * (d / 522) ** 1.6) * cap;
    for (let j = 0; j < sides; j++) {
      const a = (j * 2 * Math.PI) / sides;
      const arc = (v: number) => Math.sign(v) * Math.abs(v) ** 0.86;
      points.push(
        x,
        middle + half * arc(Math.cos(a)),
        depth * arc(Math.sin(a)) - 22 * (d / 522) ** 2,
      );
      if (i === columns) continue;
      const a0 = i * sides + j,
        a1 = i * sides + ((j + 1) % sides);
      indices.push(a0, a1, a0 + sides, a1, a1 + sides, a0 + sides);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(points, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** Soft diffuse light, a little fabric grain and a cool shadow under each fold. */
function cotton(flap: T.Uniform<number>) {
  return new T.ShaderMaterial({
    uniforms: { flap },
    vertexShader: `
    uniform float flap;
    varying vec3 n, pos;
    void main(){
      n=normalMatrix*normalize(normal-vec3(2.*flap*position.x*normal.y/272484.,0.,0.));
      pos=position;
      vec3 p=position;
      p.y+=flap*pow(abs(position.x)/522.,2.);
      gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
    }`,
    fragmentShader: `
    varying vec3 n, pos;
    void main(){
      vec3 N=normalize(n);
      float light=dot(N,normalize(vec3(-.34,.78,.64)));
      vec3 c=mix(vec3(.52,.53,.65), vec3(.98,.98,1.),smoothstep(-.74,.96,light));
      c+=.016*smoothstep(.6,.98,light);
      c+=.13*pow(1.-abs(N.z),3.);
      float lower=1.-smoothstep(-210.,-40.,pos.y);
      c-=.044*lower*vec3(1.,.96,.5);
      vec3 p=fract(pos*.1831);
      p+=dot(p,p.yzx+31.32);
      float fuzz=fract((p.x+p.y)*p.z)-.5;
      gl_FragColor=vec4(c+.033*fuzz,1.);
    }`,
  });
}

function skyhopPlayer(width: number) {
  const group = new T.Group();
  group.scale.setScalar(width / LOGO_VIEWBOX[0]);
  const flap = new T.Uniform(0);
  const body = new T.Mesh(cushion(), cotton(flap));
  group.add(body);
  const dark = new T.MeshBasicMaterial({ color: 0x191822 });
  const cheeks = new T.MeshBasicMaterial({ color: 0xffacb4 });
  const eyes: T.Group[] = [];
  for (const side of [-1, 1]) {
    const eye = new T.Group();
    eye.position.set(side * 90, 20, 163);
    eye.rotation.y = side * 0.18;
    group.add(eye);
    eyes.push(eye);
    const pupil = new T.Mesh(new T.SphereGeometry(1, 24, 18), dark);
    pupil.scale.set(29, 52, 17);
    eye.add(pupil);
    const blush = new T.Mesh(new T.SphereGeometry(1, 20, 12), cheeks);
    blush.scale.set(29, 12, 6);
    blush.position.set(side * 145, -34, 150);
    blush.rotation.y = side * 0.35;
    group.add(blush);
  }
  const smile = new T.QuadraticBezierCurve3(
    new T.Vector3(-21, -35, 169),
    new T.Vector3(0, -66, 168),
    new T.Vector3(21, -35, 169),
  );
  group.add(new T.Mesh(new T.TubeGeometry(smile, 20, 5, 8, false), dark));
  for (const t of [0, 1]) {
    const tip = new T.Mesh(new T.SphereGeometry(5, 10, 8), dark);
    tip.position.copy(smile.getPoint(t));
    group.add(tip);
  }
  function animate(t: number, lift: number) {
    flap.value = lift * 125;
    const blink = Math.exp(-(((t - 1.12) / 0.066) ** 2));
    for (const eye of eyes) eye.scale.y = 1 - 0.95 * blink;
  }
  return Object.assign(group, { animate });
}

// Skyhop pickups. The two halves catch the light separately as the gem turns.
function gem(size: number) {
  const mesh = new T.Mesh(
    new T.OctahedronGeometry(size),
    new T.MeshStandardMaterial({
      color: 0x5bf1ee,
      roughness: 0.85,
      flatShading: true,
      emissive: 0x103c54,
    }),
  );
  mesh.scale.y = 1.42;
  return mesh;
}

function heart() {
  const outline = new T.Shape();
  outline.moveTo(0, -14);
  outline.bezierCurveTo(3, -12, 17, -3, 17, 7);
  outline.bezierCurveTo(17, 17, 6, 18, 0, 10);
  outline.bezierCurveTo(-6, 18, -17, 17, -17, 7);
  outline.bezierCurveTo(-17, -3, -3, -12, 0, -14);
  const mesh = new T.Mesh(
    new T.ExtrudeGeometry(outline, { depth: 4, bevelThickness: 4, bevelSize: 3, bevelSegments: 8 }),
    new T.MeshStandardMaterial({ color: 0xff739e, roughness: 0.84 }),
  );
  return mesh;
}

type Frame = (progress: number, elapsed: number, x: number, y: number) => void;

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

function gameScene(root: T.Group): Frame {
  const player = skyhopPlayer(68);
  root.add(player);
  const land = plate(root, 0, -81, 0, 482, 22, 5, 72, 0x302557);
  land.rotation.x = 0.24;
  const step = plate(root, 111, -8, 0, 118, 15, 4, 56, 0x583e88);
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
        float hatch=sin(185.*(N.y+.25*N.x+.1*N.z));
        float g=fract(sin(dot(gl_FragCoord.xy,vec2(3.3,43.8)))*2718.19);
        float light=smoothstep(-.75,.5,t+.07*hatch+.08*g);
        vec3 color=mix(vec3(.35,.3,.65),vec3(.95,.94,1.),light);
        gl_FragColor=vec4(color+.04*g+.15*pow(1.-abs(N.z),3.),1.);
      }`,
    }),
  );
  moon.position.set(125, 107, -106);
  root.add(moon);
  const sky = [];
  for (let i = 1; i < 74; i++) {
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
  for (let i = 0; i < 18; i++) {
    const ridge = Array.from({ length: 161 }, (_, j) => {
      const a = (j - 80) * 3;
      const u = i / 17;
      const height =
        80 * Math.exp(-(((a + 138 - u * 54) / 55) ** 2)) +
        64 * Math.exp(-(((a - 159 + 39 * u) / 52) ** 2));
      const folds =
        10 * Math.sin(a * 0.064 + i * 0.17) +
        4 * Math.cos(a * 0.13 + i * 0.38) +
        2 * Math.cos(a * 0.46 + i * 0.12);
      return new T.Vector3(a, -51 + (1 - u) * (height + folds + 40) - u * 10, -72 + i * 1.7);
    });
    ink(root, ridge, 0.18 + 0.25 * (1 - i / 17)).material.color.set(0xa69cdf);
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
  // Mint turf and the checkpoint pennant echo the selected page in the browser.
  plate(root, 111, -2, 3, 120, 4, 2, 56, 0x51ceb6).rotation.x = 0.24;
  const post = new T.Mesh(
    new T.CylinderGeometry(1, 1, 44),
    new T.MeshBasicMaterial({ color: 0xfeefff }),
  );
  post.position.set(152, 22, -9);
  const flag = new T.Shape();
  flag.moveTo(0, 0);
  flag.lineTo(24, 0);
  flag.lineTo(17, -7);
  flag.lineTo(24, -14);
  flag.lineTo(0, -14);
  flag.closePath();
  const pennant = new T.Mesh(
    new T.ExtrudeGeometry(flag, { depth: 1, bevelEnabled: false }),
    new T.MeshBasicMaterial({ color: 0xff729b }),
  );
  pennant.position.set(152, 43, -9);
  root.add(post, pennant);
  const prizes = [gem(7), gem(8), gem(7)];
  root.add(...prizes);
  const arc = (u: number) => new T.Vector3(-167 + 278 * u, -49 + 68 * u + 460 * u * (1 - u), 17);
  const bonus = heart();
  bonus.position.set(-182, 80, 0);
  root.add(bonus);
  const track = ink(
    root,
    Array.from({ length: 61 }, (_, i) => arc(i / 60)),
    0.6,
  );
  return (_p, t) => {
    // Freeze midway as the filmstrip fans out, then complete the jump.
    const u = Math.min(1, t < 0.72 ? t / 1.4 : Math.max(0.72 / 1.4, (t - 0.7) / 1.4));
    player.position.copy(arc(u));
    player.animate(t, Math.sin(u * Math.PI * 4) * 0.7);
    prizes.forEach((reward, i) => {
      const at = 0.23 + i * 0.23;
      const collected = T.MathUtils.smoothstep(u, at - 0.04, at + 0.08);
      reward.position.copy(arc(at));
      reward.position.y += collected * 25;
      reward.position.z -= 22;
      reward.rotation.y = t * 3 + i;
      reward.scale.set(1 - collected, 1.45 * (1 - collected), 1 - collected);
      reward.visible = collected < 1;
    });
    player.rotation.z = Math.atan2(68 + 460 * (1 - 2 * u), 278) * 0.3 * (1 - u);
    bonus.scale.setScalar(0.6 * T.MathUtils.smoothstep(t, 1.8, 2.15));
    bonus.rotation.z = 0.2;
    track.geometry.setDrawRange(0, Math.floor(60 * u) + 1);
    root.rotation.set(-0.04, 0.025, 0);
    root.position.y = -32;
  };
}

export function createModel(kind: string) {
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-280, 280, 200, -200, 1, 2000);
  camera.position.z = 900;
  const root = new T.Group();
  const key = new T.DirectionalLight(0xf1f6ff, 2.5);
  key.position.set(-4, 5, 2);
  scene.add(root, key, new T.HemisphereLight(0xffffff, 0x8a909a, 1.35));
  let pose: Frame;
  if (kind === "game") pose = gameScene(root);
  else if (kind === "download" || kind === "relay") {
    const mark = wing(414);
    root.add(mark);
    pose = (_p, t) => {
      const k = 1 - T.MathUtils.smoothstep(t, 0, 1.25);
      mark.position.y = kind === "download" ? k * 24 : 0;
      mark.rotation.set(-0.1, 0.05, k * 0.08);
    };
  } else {
    const mark = wing(490, kind === "opening");
    root.add(mark);
    pose = (_p, t, x, y) => {
      const intro = 1 - T.MathUtils.smoothstep(t, 0, 1.55);
      mark.rotation.set(
        -0.15 + 0.15 * y - 0.22 * intro,
        0.18 * x - 0.3 * intro,
        0.035 * x + 0.08 * intro,
      );
      mark.position.y = 10 * intro;
    };
  }
  return { scene, camera, pose };
}
