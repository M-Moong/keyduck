// Renders every picture the app ships: stills of the characters, the app icon and the menu bar frames.
// Run `pnpm dev`, open http://localhost:1420/tools/render.html and save what changed:
//   src/assets/*.png, src-tauri/icons/source/*.png (then src-tauri/scripts/pack-icons.sh), src-tauri/icons/tray/*/*.png
import {
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SphereGeometry,
  Vector3,
} from "three";
import type { BufferGeometry, Material } from "three";
import { BILL_BOUNDS, billLow, billUp, charShapes, CHARS, FACE, type CharId } from "../src/character/chars";
import { Character, REST } from "../src/character/rig";
import { geometry, makeStage } from "../src/character/scene";
import { mesh, rbox2, smax, type P3 } from "../src/character/sdf";

const pictures: Record<string, string> = {};
Object.assign(window, { pictures });

function shrink(source: HTMLCanvasElement, size: number): HTMLCanvasElement {
  let from = source;
  for (;;) {
    const to = document.createElement("canvas");
    to.width = to.height = Math.max(size, from.width >> 1);
    const x = to.getContext("2d")!;
    x.imageSmoothingQuality = "high";
    x.drawImage(from, 0, 0, to.width, to.height);
    if (to.width === size) return to;
    from = to;
  }
}

const RES = 2048;
const st = makeStage(document.createElement("canvas"), 2048);
st.r.setPixelRatio(1);
st.r.setSize(RES, RES, false);
function snap() {
  st.r.render(st.scene, st.cam);
  const c = document.createElement("canvas");
  c.width = c.height = RES;
  c.getContext("2d")!.drawImage(st.r.domElement, 0, 0);
  return c;
}

function stills() {
  st.floor.visible = st.contact.visible = false;
  st.cam.fov = 20;
  st.look([0, 3.1, 8.6], [0, 1.08, 0]);
  st.cam.updateProjectionMatrix();
  const white = document.createElement("canvas");
  white.width = white.height = 4;
  white.getContext("2d")!.fillStyle = "#fff";
  white.getContext("2d")!.fillRect(0, 0, 4, 4);
  for (const id of ["duck", "dog", "cat"] as CharId[]) {
    const ch = new Character(id, charShapes(id));
    ch.nextBlink = 1e9;
    st.scene.add(ch.root);
    for (let i = 0; i < 400; i++) ch.apply({ ...REST, mouth: id === "duck" ? 0.25 : 0 }, 1 / 60);
    pictures[`${id}.png`] = shrink(snap(), 384).toDataURL();
    // The toast dances with this one while an update installs.
    for (let i = 0; i < 400; i++) ch.apply({ ...REST, happy: 1, mouth: id === "duck" ? 0.6 : 0.5 }, 1 / 60);
    pictures[`${id}-happy.png`] = shrink(snap(), 384).toDataURL();
    for (let i = 0; i < 400; i++) ch.apply({ ...REST, mouth: id === "duck" ? 0.25 : 0 }, 1 / 60);
    ch.setPicture(white);
    pictures[`${id}-plain.png`] = shrink(snap(), 384).toDataURL();
    st.scene.remove(ch.root);
  }
  // Where .still-face in styles.css has to be, in percent.
  const at = (x: number, y: number) => new Vector3(x, y + 0.36, 0.86).project(st.cam);
  const [a, b] = [at(-FACE.w / 2, FACE.y + FACE.h), at(FACE.w / 2, FACE.y)];
  const pct = (v: number) => Math.round(v * 500) / 10;
  console.log(`still-face left ${pct(a.x + 1)} top ${pct(1 - a.y)} width ${pct(b.x - a.x)} height ${pct(a.y - b.y)}`);
}

// The keycap of the menu bar panel: seen from high up in front, without the word, which the panel draws itself.
function keycaps() {
  st.cam.fov = 16.8;
  st.cam.updateProjectionMatrix();
  st.look([0, 8.9, 5.82], [0, 0.94, -0.12]);
  const white = document.createElement("canvas");
  white.width = white.height = 4;
  white.getContext("2d")!.fillStyle = "#fff";
  white.getContext("2d")!.fillRect(0, 0, 4, 4);
  const faces = {
    "": {},
    "-tired": { mouth: 0.9, tongue: 1, lid: 0.4, brow: 1, browA: -1 },
    "-ko": { mouth: 0.8, tongue: 1, ko: 1 },
  };
  for (const id of ["duck", "dog", "cat"] as CharId[]) {
    // Tuft and ears sit at the back edge here, so that the whole top is free for the word.
    for (const l of CHARS[id].limbs) {
      if (l.name !== "tuft" && !(id === "cat" && l.name.startsWith("ear"))) continue;
      const { sdf } = l;
      const [dx, dy, dz] = [Math.sign(l.root[0]) * 0.1, -0.06, id === "cat" ? -0.36 : -0.48];
      const moved = (p: P3): P3 => [p[0] + dx, p[1] + dy, p[2] + dz];
      l.sdf = (p) => sdf([p[0] - dx, p[1] - dy, p[2] - dz]);
      [l.root, l.mid, l.tip] = [moved(l.root), moved(l.mid), moved(l.tip)];
    }
    const shapes = charShapes(id);
    const ch = new Character(id, shapes);
    ch.nextBlink = 1e9;
    st.scene.add(ch.root);
    ch.root.traverse((o) => {
      if (o instanceof Mesh && (o.material as MeshStandardMaterial).alphaMap) o.visible = false;
    });
    // The face looks up to the viewer and the paws lie beside it.
    const pose = { ...REST, ly: 0.75, hLx: -1.12, hRx: 1.12, hLy: 0.5, hRy: 0.5, hLz: 0.5, hRz: 0.5 };
    const take = (name: string, face: object) => {
      for (let i = 0; i < 300; i++) ch.apply({ ...pose, ...face }, 1 / 60);
      pictures[`top-${id}${name}.png`] = shrink(snap(), 208).toDataURL();
    };
    for (const [name, face] of Object.entries(faces)) take(name, face);
    ch.setPicture(white);
    take("-plain", {});
    // Corners of the face picture (FACE in keycap.ts), as shares of the image.
    const { data } = shapes.picture.attrs.position;
    const n = Math.sqrt(data.length / 3);
    const at = (i: number) => {
      const v = new Vector3(data[i * 3], data[i * 3 + 1] + 0.36, data[i * 3 + 2]).project(st.cam);
      return [(v.x + 1) / 2, (1 - v.y) / 2].map((k) => k.toFixed(3)).join(" ");
    };
    console.log(id, "face", [0, n - 1, n * (n - 1), n * n - 1].map(at).join(" | "));
    st.scene.remove(ch.root);
  }
}

// One duck key among the other keys, seen from above. Up to 32 px only the duck key is shown, with a larger face.
function appIcon() {
  const g = new Group();
  const big = geometry(
    mesh(
      (q) => {
        const k = Math.min(Math.max(q[1] / 0.8, 0), 1) * 0.2;
        let d = smax(rbox2(q[0], q[2], 0.95 - k, 0.95 - k, 0.36) * 0.96, q[1] - 0.8, 0.2);
        d = smax(d, -(Math.hypot(q[0], q[1] - 3.7, q[2]) - 3), 0.08);
        return smax(d, -q[1], 0.06);
      },
      [
        [-1.05, -0.05, -1.05],
        [1.05, 0.95, 1.05],
      ],
      0.026,
    ),
  );
  const mat = (color: string) =>
    new MeshPhysicalMaterial({ color, roughness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.25 });
  const add = (geo: BufferGeometry, m: Material, x: number, y: number, z: number, to = g) => {
    const o = new Mesh(geo, m);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    to.add(o);
    return o;
  };
  for (let i = -2; i <= 2; i++)
    for (let j = -2; j <= 2; j++)
      if (i || j)
        add(big, mat((i + j) & 1 ? "#3fb487" : i === 1 && j === 1 ? "#ff6b35" : "#9fe5c8"), i * 2, -0.25, j * 2);
  add(new PlaneGeometry(20, 20), new MeshStandardMaterial({ color: "#0f4a35" }), 0, -0.25, 0).rotation.x = -Math.PI / 2;
  const duck = new Group();
  g.add(duck);
  duck.scale.setScalar(1.16);
  add(big, mat("#ffd21a"), 0, 0.12, 0, duck);
  const enlarge: Mesh[] = [];
  const ink = new MeshPhysicalMaterial({ color: "#2a1a10", roughness: 0.3, clearcoat: 1 });
  for (const s of [-1, 1]) {
    const eye = add(new SphereGeometry(1, 32, 24), ink, s * 0.4, 0.86, -0.2, duck);
    eye.scale.set(0.135, 0.08, 0.175);
    enlarge.push(eye);
    const spot = add(
      new SphereGeometry(0.05, 16, 12),
      new MeshBasicMaterial({ color: "#fff" }),
      s * 0.4 + 0.045,
      0.93,
      -0.275,
      duck,
    );
    spot.scale.y = 0.3;
    const cheek = add(new SphereGeometry(1, 24, 16), mat("#ff9a4a"), s * 0.56, 0.825, 0.14, duck);
    cheek.scale.set(0.1, 0.018, 0.075);
    spot.castShadow = cheek.castShadow = false;
  }
  for (const f of [billUp, billLow]) {
    const o = add(geometry(mesh(f, BILL_BOUNDS, 0.02)), mat("#ff7a14"), 0, 0.82, 0.2, duck);
    o.rotation.x = -Math.PI / 2 + 0.25;
    o.scale.setScalar(1.25);
    enlarge.push(o);
  }
  st.scene.add(g);
  st.cam.fov = 24;
  st.cam.updateProjectionMatrix();
  st.key.position.set(-4, 7, -2.5);
  st.look([0, 9.2, 3.3], [0, 0.2, 0.08]);
  const wide = snap();
  for (const o of enlarge) o.scale.multiplyScalar(1.35);
  st.look([0, 5.7, 1.5], [0, 0.4, 0.04]);
  const close = snap();
  // macOS icons keep an empty margin with a soft shadow from 64 px up; Windows icons fill the square.
  const plate = (size: number, mac: boolean) => {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const x = c.getContext("2d")!;
    const margin = mac && size >= 64;
    const m = margin ? size * 0.098 : size * 0.03;
    const w = size - m * 2;
    const path = () => {
      x.beginPath();
      x.roundRect(m, m, w, w, w * 0.225);
    };
    if (margin) {
      x.save();
      x.shadowColor = "rgba(0,0,0,.28)";
      x.shadowBlur = size * 0.02;
      x.shadowOffsetY = size * 0.01;
      x.fillStyle = "#1c6a4c";
      path();
      x.fill();
      x.restore();
    }
    path();
    x.clip();
    const px = Math.round(w);
    x.drawImage(shrink(size > 32 ? wide : close, px), m, m, w, w);
    return c.toDataURL();
  };
  for (const size of [16, 32, 64, 128, 256, 512, 1024]) pictures[`source/mac-${size}.png`] = plate(size, true);
  for (const size of [16, 24, 32, 48, 64, 256]) pictures[`source/win-${size}.png`] = plate(size, false);
  st.scene.remove(g);
}

// The menu bar creature: a keyboard whose two middle keys are eyes and whose space bar is the mouth, 18 x 18 points.
interface Bar {
  breath?: number; // -1 to 1
  key?: number; // pressed key
  shut?: boolean;
  pant?: { w: number; drop: number };
}
// Worn out after a long rush: melted flat, crossed-out eyes, tongue on the floor and smoke on top. Few, big shapes.
function wreck(i: number, px: number, colour: string, keys?: string) {
  const c = document.createElement("canvas");
  c.width = c.height = px;
  const x = c.getContext("2d")!;
  x.scale(px / 18, px / 18);
  const w = [0, 1, 0, -1][i];
  const top = 8.2 - w * 0.35;
  const body = (inset: number) => {
    const a = 0.2 + inset - w * 0.15;
    const b = 17.8 - inset + w * 0.15;
    x.beginPath();
    x.moveTo(a, 17 - inset);
    x.bezierCurveTo(a, 12.5, 2.2 + inset, top + inset, 5.4, top + inset + 0.2);
    x.quadraticCurveTo(9, top + inset + 0.9, 12.6, top + inset + 0.2);
    x.bezierCurveTo(15.8 - inset, top + inset, b, 12.5, b, 17 - inset);
    x.closePath();
    x.fill();
  };
  x.fillStyle = colour;
  x.strokeStyle = colour;
  body(0);
  x.globalCompositeOperation = "destination-out";
  x.lineWidth = 1.25;
  x.lineCap = "round";
  for (const e of [5.2, 12.8]) {
    x.beginPath();
    for (const s of [-1, 1]) {
      x.moveTo(e - 1.25, top + 3.3 - s * 1.25);
      x.lineTo(e + 1.25, top + 3.3 + s * 1.25);
    }
    x.stroke();
  }
  x.beginPath();
  x.roundRect(6.6, top + 5.3, 4.8, 2.6, 1.2);
  for (const e of [2.7, 13.2]) x.roundRect(e, top + 6, 2.1, 1.9, 0.7);
  x.fill();
  x.globalCompositeOperation = "source-over";
  // Two puffs that rise in turn.
  for (const k of [0, 2]) {
    const u = ((i + k) % 4) / 4;
    x.globalAlpha = 1 - u * 0.65;
    x.beginPath();
    x.arc(9 + (k ? 1.7 : -1.7) + Math.sin(u * 6) * 0.5, top - 1.6 - u * 4.4, 1.15 + u * 0.75, 0, 7);
    x.fill();
  }
  x.globalAlpha = 1;
  if (keys) {
    x.globalCompositeOperation = "destination-over";
    x.fillStyle = keys;
    body(0.7);
  }
  return c.toDataURL();
}
function bar({ breath = 0, key = -1, shut = false, pant }: Bar, px: number, colour: string, keys?: string) {
  const c = document.createElement("canvas");
  c.width = c.height = px;
  const x = c.getContext("2d")!;
  x.scale(px / 18, px / 18);
  x.fillStyle = colour;
  const rr = (a: number, b: number, w: number, h: number, r: number) => {
    x.beginPath();
    x.roundRect(a, b, w, h, Math.max(0, Math.min(r, w / 2, h / 2)));
    x.fill();
  };
  const dip = key >= 0 ? 0.8 : 0;
  const b = pant ? pant.w * 0.75 : breath * 0.55;
  const top = 3.5 - b + dip * 0.9;
  const wide = -b * 0.25 + dip * 0.25;
  const H = 15.5 - top;
  rr(1 - wide, top, 16 + wide * 2, H, 3.1);
  x.globalCompositeOperation = "destination-out";
  const y1 = top + H * 0.19;
  const y2 = top + H * 0.56;
  const u = H / 12;
  [
    [2.9, y1],
    [12.9, y1],
    [2.9, y2],
    [12.9, y2],
  ].forEach(([a, y], i) => {
    const k = i === key ? 1 : 0;
    rr(a + k * 0.5, y + k * 1.5, 2.2 - k, 2.4 * u - k * 1.5, 0.7);
  });
  const P = pant ? 1 : 0;
  for (const a of [6.1, 9.7]) shut ? rr(a, y1 + 1.1, 2.2, 0.8, 0.4) : rr(a, y1 - 0.15 + P * 0.2, 2.2, 2.9 * u, 1.1);
  rr(6.1 + P * 0.5, y2 + 0.1 - P * 0.35, 5.8 - P, 2.1 * u + (pant ? 2 + pant.w * 0.5 : 0), 0.8 + P * 1.2);
  x.globalCompositeOperation = "source-over";
  if (pant) {
    rr(7.9, y2 + 1.7, 2.2, 2.2 + pant.w * 0.4, 1.1); // tongue
    const dy = 1.2 + pant.drop * 2.2;
    x.beginPath();
    x.moveTo(16.1, dy - 1.2);
    x.quadraticCurveTo(17.8, dy + 1.3, 16.1, dy + 1.5);
    x.quadraticCurveTo(14.4, dy + 1.3, 16.1, dy - 1.2);
    x.globalCompositeOperation = "destination-out";
    x.lineWidth = 1.8;
    x.stroke();
    x.globalCompositeOperation = "source-over";
    x.globalAlpha = 1 - pant.drop * pant.drop;
    x.fill();
    x.globalAlpha = 1;
  }
  if (keys) {
    // Coloured version: the holes show light keys instead of the taskbar.
    x.globalCompositeOperation = "destination-over";
    x.fillStyle = keys;
    rr(1.6 - wide, top + 0.6, 14.8 + wide * 2, H - 1.2, 2.5);
  }
  return c.toDataURL();
}
// The gauge filled in a rush: the keyboard bursts into a spiky star, keys flying.
function boom(i: number, px: number, colour: string, keys?: string) {
  const c = document.createElement("canvas");
  c.width = c.height = px;
  const x = c.getContext("2d")!;
  x.scale(px / 18, px / 18);
  const star = (r: number) => {
    x.beginPath();
    for (let k = 0; k < 16; k++) {
      const a = (k + i * 0.7) * (Math.PI / 8);
      const q = k % 2 ? r * 0.6 : r;
      x.lineTo(9 + Math.cos(a) * q, 9.5 + Math.sin(a) * q);
    }
    x.closePath();
    x.fill();
  };
  x.fillStyle = colour;
  star(i ? 7.6 : 6.4);
  for (const [a, b] of [
    [1.5, 1.5],
    [14.5, 2],
    [1, 13.5],
    [14.8, 14],
  ])
    x.fillRect(a + (9 - a) * (i ? 0 : 0.18), b + (9 - b) * (i ? 0 : 0.18), 2.4, 2.4);
  x.globalCompositeOperation = "destination-out";
  for (const e of [6.9, 11.1]) {
    x.beginPath();
    x.arc(e, 8.6, 1.1, 0, 7);
    x.fill();
  }
  x.beginPath();
  x.ellipse(9, 12, 1.9, 1.4, 0, 0, 7);
  x.fill();
  if (keys) {
    x.globalCompositeOperation = "destination-over";
    x.fillStyle = keys;
    star(4.5);
  }
  return c.toDataURL();
}
function tray() {
  for (const i of [0, 1]) {
    pictures[`tray/mac/boom${i}.png`] = boom(i, 36, "#000");
    pictures[`tray/win/boom${i}.png`] = boom(i, 32, "#23855d", "#fff6e6");
  }
  const frames: Record<string, Bar> = { paused: { breath: -1, shut: true }, blink: { shut: true } };
  for (let i = 0; i < 4; i++) {
    frames[`breath${i}`] = { breath: (i * 2) / 3 - 1 };
    frames[`tap${i}`] = { key: [0, 3, 1, 2][i] };
    frames[`pant${i}`] = { pant: { w: [0, 1, 0, -1][i], drop: i / 4 } };
  }
  for (const [name, f] of Object.entries(frames)) {
    pictures[`tray/mac/${name}.png`] = bar(f, 36, "#000");
    pictures[`tray/win/${name}.png`] = bar(f, 32, "#23855d", "#fff6e6");
  }
  for (let i = 0; i < 4; i++) {
    pictures[`tray/mac/wreck${i}.png`] = wreck(i, 36, "#000");
    pictures[`tray/win/wreck${i}.png`] = wreck(i, 32, "#23855d", "#fff6e6");
  }
}

stills();
keycaps();
appIcon();
tray();
for (const [name, url] of Object.entries(pictures)) {
  const a = Object.assign(document.createElement("a"), { href: url, download: name.split("/").pop()! });
  a.append(Object.assign(new Image(), { src: url }), name);
  document.body.append(a);
}
document.title = "done";
