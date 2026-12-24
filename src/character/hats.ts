// The shapes of the hats. All but the bow are modelled in the frame of the keycap's tilted top: y = 0 is the plane of
// the rim, +y out of the top, +z towards the face; the dish lies below 0. The bow is pinned to a point of the rim.
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  CylinderGeometry,
  DoubleSide,
  Group,
  LatheGeometry,
  Mesh,
  MeshPhysicalMaterial,
  Quaternion,
  RepeatWrapping,
  SphereGeometry,
  SRGBColorSpace,
  TubeGeometry,
  Vector2,
  Vector3,
  type MeshPhysicalMaterialParameters,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { CHARS, H, plainSdf, type BodyId } from "./chars";
import type { HatId } from "./look";
import { march, type P3 } from "./sdf";

export const TILT = Math.atan(0.36); // the lean of the keycap's top (chars.ts)
export const ORIGIN = new Vector3(0, H + 0.032, -0.09); // the middle of the rim plane, over the deepest of the dish
/** The bow sits on the rim of the top, clear of the marks on the front: where, and the way it faces. */
const BOW_AT = [0.6, 2.4, 0.42] as P3;
export const BOW_N = new Vector3(0, 0.45, 0.89);
const TAU = Math.PI * 2;
const X = new Vector3(1, 0, 0),
  Y = new Vector3(0, 1, 0),
  Z = new Vector3(0, 0, 1);

/** Height of the keycap's surface under (x, z), in the hat's frame: about -0.3 in the middle of the dish. */
function surface(id: BodyId) {
  const f = plainSdf(CHARS[id]);
  const c = Math.cos(TILT),
    s = Math.sin(TILT);
  return (x: number, z: number) => {
    let h = -9;
    // Past the outline the ray meets nothing: the first place towards the middle where it does.
    for (let k = 1; h < -0.45 && k > 0; k -= 0.04) {
      const from: P3 = [x * k, ORIGIN.y + c - z * k * s, ORIGIN.z + s + z * k * c];
      const q = march(f, from, [0, -c, -s]);
      h = 1 - Math.hypot(q[0] - from[0], q[1] - from[1], q[2] - from[2]);
    }
    return h;
  };
}
type Surface = ReturnType<typeof surface>;

const mat = (color: string, o: MeshPhysicalMaterialParameters = {}) =>
  new MeshPhysicalMaterial({ color, roughness: 0.46, clearcoat: 0.35, clearcoatRoughness: 0.35, ...o });
const glossy = (color: string) => mat(color, { roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12 });
const cloth = (color: string) =>
  mat(color, { roughness: 0.85, clearcoat: 0, sheen: 0.6, sheenRoughness: 0.5, sheenColor: "#ffffff" });

/** A surface over u (closed: 0 meets 1) and v. */
function sheet(nu: number, nv: number, at: (u: number, v: number) => P3) {
  const pos: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  for (let j = 0; j <= nv; j++)
    for (let i = 0; i < nu; i++) {
      pos.push(...at(i / nu, j / nv));
      uv.push(i / nu, j / nv);
    }
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const a = j * nu + i,
        b = j * nu + ((i + 1) % nu);
      idx.push(a, b, b + nu, a, b + nu, a + nu);
    }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function add(
  g: Group,
  geo: BufferGeometry,
  m: MeshPhysicalMaterial,
  p: P3 = [0, 0, 0],
  s: P3 = [1, 1, 1],
  r: P3 = [0, 0, 0],
) {
  const o = new Mesh(geo, m);
  o.position.fromArray(p);
  o.scale.fromArray(s);
  o.rotation.set(r[0], r[1], r[2]);
  g.add(o);
  return o;
}
const ball = new SphereGeometry(1, 20, 14);
const tube = (pts: P3[], r: number) =>
  new TubeGeometry(new CatmullRomCurve3(pts.map((p) => new Vector3().fromArray(p))), 24, r, 10);

/** A leaf from its stalk at the origin along +x: plump, pointed, its tip curling up. */
const leaf = (len: number, wide: number, thick: number) =>
  sheet(24, 14, (u, v) => {
    const a = u * TAU,
      w = wide * Math.sin(Math.PI * v ** 0.8) ** 0.8,
      t = thick * Math.sin(Math.PI * v) ** 0.6;
    const y = Math.sin(a) * t + 0.3 * len * v * v + 0.45 * (Math.cos(a) * w) ** 2 * (1 / wide);
    return [v * len, y, Math.cos(a) * w];
  });

function sprout(g: Group, at: Surface) {
  const y = at(0, 0);
  add(g, ball, mat("#8a5a36", { roughness: 0.9 }), [0, y + 0.02, 0], [0.19, 0.085, 0.19]);
  const green = mat("#5fb845", { roughness: 0.42 });
  add(
    g,
    tube(
      [
        [0, y, 0],
        [-0.03, y + 0.22, 0],
        [0.01, y + 0.43, 0],
      ],
      0.045,
    ),
    mat("#4c9a3f"),
  );
  add(g, leaf(0.46, 0.17, 0.035), green, [0.01, y + 0.42, 0], [1, 1, 1], [0.5, 0, 0.28]);
  add(g, leaf(0.38, 0.145, 0.032), mat("#79cf55"), [0.01, y + 0.42, 0], [1, 1, 1], [0.5, Math.PI, 0.42]);
}

function egg(g: Group, at: Surface, pointed: boolean) {
  // Between pointed ears: further forward, narrow behind where their roots are, and plumper, to be seen over the rim.
  const Z = pointed ? 0.27 : 0.07;
  const edge = (a: number) => 0.49 * (1 + 0.1 * Math.sin(3 * a + 1) + 0.07 * Math.sin(5 * a));
  const plump = pointed ? 0.15 : 0.095;
  const white = (a: number, v: number): P3 => {
    const x = Math.sin(a) * v * edge(a) * (pointed ? 0.62 + 0.22 * Math.cos(a) : 1),
      z = Z + Math.cos(a) * v * edge(a) * (pointed ? 0.74 : 1);
    return [x, at(x, z) + 0.012 + plump * Math.sqrt(1 - v ** 4), z];
  };
  add(
    g,
    sheet(64, 14, (u, v) => white(u * TAU, v)),
    mat("#fffef9", { roughness: 0.32, clearcoat: 0.7, side: DoubleSide }),
  );
  // The crisp golden edge sets the white apart from a pale top.
  const rim = Array.from({ length: 64 }, (_, i) => new Vector3().fromArray(white((i / 64) * TAU, 1)));
  add(g, new TubeGeometry(new CatmullRomCurve3(rim, true), 128, 0.019, 8, true), mat("#e59a3c"));
  const yolk: P3 = pointed ? [0.2, 0.2, 0.2] : [0.23, 0.17, 0.23];
  add(g, ball, glossy("#ffab0f"), [0.03, at(0.03, Z) + plump + 0.02, Z], yolk);
}

function tangerine(g: Group, at: Surface) {
  const y = at(0, 0) + 0.3;
  const peel = sheet(48, 32, (u, v) => {
    const a = u * TAU,
      b = (v - 0.5) * Math.PI,
      dent = 1 - 0.13 * Math.max(0, Math.sin(b)) ** 12; // the hollow round the stalk
    const r = 0.38 * (1 + 0.006 * Math.sin(a * 14) * Math.sin(b * 16));
    return [Math.sin(a) * Math.cos(b) * r, Math.sin(b) * r * 0.82 * dent, Math.cos(a) * Math.cos(b) * r];
  });
  add(g, peel, mat("#ff9414", { roughness: 0.38, clearcoat: 0.6, side: DoubleSide }), [0, y, 0]);
  add(g, new CylinderGeometry(0.035, 0.05, 0.09, 8), mat("#6e7a2c"), [0, y + 0.3, 0]);
  add(g, leaf(0.34, 0.12, 0.022), mat("#4f9e3a"), [0.02, y + 0.31, 0], [1, 1, 1], [0.35, -0.5, 0.12]);
}

/** A point of a rounded square: half widths a (x) and b (z), angle 0 towards the face. */
const squircle = (t: number, a: number, b: number): [number, number] => {
  const s = Math.sin(t),
    c = Math.cos(t);
  return [a * Math.sign(s) * Math.abs(s) ** 0.62, b * Math.sign(c) * Math.abs(c) ** 0.62];
};

function beanie(g: Group, at: Surface) {
  const A = 0.69,
    B = 0.63;
  const base = (t: number) => at(...squircle(t, A - 0.04, B - 0.04)) + 0.03;
  const knit = cloth("#23998a");
  knit.side = DoubleSide;
  add(
    g,
    sheet(96, 14, (u, v) => {
      const t = u * TAU,
        q = v * (Math.PI / 2),
        rib = 1 + 0.016 * Math.cos(t * 24) * Math.sin(Math.PI * v);
      const k = Math.max(Math.cos(q), 0) ** 0.6 * rib;
      const [x, z] = squircle(t, A * k, B * k);
      return [x, base(t) * (1 - v) + 0.43 * Math.sin(q) ** 0.9, z];
    }),
    knit,
  );
  const fold = cloth("#3fb8a6");
  fold.side = DoubleSide;
  add(
    g,
    sheet(144, 8, (u, v) => {
      const t = u * TAU,
        q = v * TAU,
        r = 0.082 * (1 + 0.13 * Math.cos(t * 24));
      const [x, z] = squircle(t, A + Math.cos(q) * r, B + Math.cos(q) * r);
      return [x, base(t) + 0.04 + Math.sin(q) * r * 1.15, z];
    }),
    fold,
  );
  const fluff = sheet(32, 20, (u, v) => {
    const a = u * TAU,
      b = (v - 0.5) * Math.PI;
    const r = 0.185 * (1 + 0.09 * Math.sin(a * 11) * Math.sin(b * 13));
    return [Math.sin(a) * Math.cos(b) * r, Math.sin(b) * r, Math.cos(a) * Math.cos(b) * r];
  });
  const pom = cloth("#fff6e6");
  pom.side = DoubleSide;
  add(g, fluff, pom, [0, 0.55, 0]);
}

function hardhat(g: Group, at: Surface) {
  const y = Math.max(at(0, 0.55), at(0.6, 0)) + 0.05;
  const shell = glossy("#ff8a14");
  shell.side = DoubleSide;
  const dome = (u: number, v: number, grow = 0): P3 => {
    const t = u * TAU,
      q = v * (Math.PI / 2),
      k = Math.cos(q) ** 0.8;
    return [Math.sin(t) * (0.6 + grow) * k, y + (0.45 + grow) * Math.sin(q), Math.cos(t) * (0.56 + grow) * k];
  };
  add(
    g,
    sheet(64, 16, (u, v) => dome(u, v)),
    shell,
  );
  // The brim, longer over the face.
  add(
    g,
    sheet(64, 12, (u, v) => {
      const t = u * TAU,
        q = v * TAU,
        peak = 0.12 * Math.max(Math.cos(t), 0) ** 4;
      const out = 0.04 + (0.07 + peak) * (0.5 + 0.5 * Math.cos(q));
      return [Math.sin(t) * (0.56 + out), y + 0.01 + 0.028 * Math.sin(q), Math.cos(t) * (0.52 + out)];
    }),
    shell,
  );
  // The ridge from front to back.
  const ridge = tube(
    [
      ...[0.75, 1.05, 1.35].map((q) => dome(0, q / (Math.PI / 2), -0.012)),
      ...[1.35, 1.0, 0.65, 0.3].map((q) => dome(0.5, q / (Math.PI / 2), -0.012)),
    ],
    0.038,
  );
  add(g, ridge, shell, [0, 0, 0], [2.4, 1, 1]);
  const badge = new Group();
  badge.position.set(0, y + 0.2, 0.515);
  badge.rotation.x = -0.45;
  g.add(badge);
  add(badge, ball, glossy("#ffffff"), [0, 0, 0], [0.15, 0.15, 0.045]);
  const cross = glossy("#1f9d5b");
  add(badge, ball, cross, [0, 0, 0.035], [0.1, 0.036, 0.025]);
  add(badge, ball, cross, [0, 0, 0.035], [0.036, 0.1, 0.025]);
}

/** Plaited straw, a small drawn tile. */
function weave() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const x = c.getContext("2d")!;
  x.fillStyle = "#e8bd62";
  x.fillRect(0, 0, 64, 64);
  for (let j = 0; j < 4; j++)
    for (let i = 0; i < 4; i++) {
      x.fillStyle = (i + j) % 2 ? "#f6d488" : "#d9a64b";
      x.beginPath();
      x.ellipse(i * 16 + 8, j * 16 + 8, (i + j) % 2 ? 8 : 4, (i + j) % 2 ? 4 : 8, 0, 0, TAU);
      x.fill();
    }
  const map = new CanvasTexture(c);
  map.colorSpace = SRGBColorSpace;
  map.wrapS = map.wrapT = RepeatWrapping;
  map.repeat.set(18, 5);
  return map;
}

function straw(g: Group) {
  const m = mat("#ffffff", { map: weave(), roughness: 0.75, clearcoat: 0.1, side: DoubleSide });
  const R = 0.9,
    y = 0.012;
  // The brim rests on the rim of the top: it droops a little at the sides and turns up over the face.
  const lift = (r: number, t: number) => {
    const k = Math.max(0, (r - 0.48) / (R - 0.48));
    return y + k * k * (-0.05 + 0.08 * Math.max(Math.cos(t), 0) ** 2);
  };
  add(
    g,
    sheet(72, 16, (u, v) => {
      const t = u * TAU,
        q = v * TAU,
        r = (R + 0.4) / 2 + ((R - 0.4) / 2) * Math.cos(q);
      return [Math.sin(t) * r, lift(r, t) + 0.028 * Math.sin(q), Math.cos(t) * r * 0.95];
    }),
    m,
  );
  const crown = [
    [0.5, y - 0.12],
    [0.5, y],
    [0.47, y + 0.18],
    [0.42, y + 0.3],
    [0.33, y + 0.35],
    [0.001, y + 0.37],
  ].map(([r, h]) => new Vector2(r, h));
  add(g, new LatheGeometry(crown, 56, Math.PI), m, [0, 0, 0], [1, 1, 0.95]);
  const ribbon = mat("#e2493f", { roughness: 0.55, side: DoubleSide });
  const band = [
    [0.515, y + 0.03],
    [0.5, y + 0.14],
  ].map(([r, h]) => new Vector2(r, h));
  add(g, new LatheGeometry(band, 56, Math.PI), ribbon, [0, 0, 0], [1, 1, 0.95]);
  // The bow, on the side.
  for (const s of [-1, 1])
    add(g, ball, ribbon, [0.5, y + 0.09, 0.14 + s * 0.09], [0.04, 0.065, 0.1], [s * 0.4, 0.3, 0]);
  add(g, ball, ribbon, [0.515, y + 0.09, 0.14], [0.05, 0.055, 0.045]);
}

function rubberduck(g: Group, at: Surface) {
  const y = at(0, 0);
  const d = new Group();
  d.position.set(0, y, 0);
  d.rotation.y = -0.35;
  d.scale.setScalar(1.12);
  g.add(d);
  // Sky blue, so that it does not melt into a yellow duck.
  const blue = glossy("#6fd0fa");
  add(d, ball, blue, [0, 0.19, -0.04], [0.32, 0.21, 0.36]);
  add(d, ball, blue, [0, 0.3, -0.34], [0.11, 0.09, 0.14], [0.8, 0, 0]);
  for (const s of [-1, 1]) add(d, ball, blue, [s * 0.27, 0.22, -0.08], [0.09, 0.11, 0.19], [0.25, 0, 0]);
  add(d, ball, blue, [0, 0.49, 0.13], [0.22, 0.21, 0.21]);
  add(d, ball, glossy("#ff6a14"), [0, 0.455, 0.345], [0.12, 0.05, 0.1]);
  const ink = glossy("#2a1a10"),
    white = mat("#ffffff", { emissive: "#ffffff", emissiveIntensity: 0.6 });
  for (const s of [-1, 1]) {
    add(d, ball, ink, [s * 0.095, 0.545, 0.305], [0.036, 0.046, 0.028]);
    add(d, ball, white, [s * 0.095 + 0.012, 0.562, 0.333], [0.012, 0.012, 0.008]);
  }
}

function crown(g: Group, at: Surface) {
  const R = 0.47,
    y = at(0, R) - 0.005,
    // Bright gold. Much metal would mirror the dim room and turn brown.
    gold = mat("#ffd633", {
      metalness: 0.3,
      roughness: 0.22,
      clearcoat: 1,
      clearcoatRoughness: 0.1,
      emissive: "#8a6200",
      emissiveIntensity: 0.45,
    });
  gold.side = DoubleSide;
  const top = (t: number) => y + 0.27 + 0.25 * (1 - Math.abs((((t / TAU) * 5) % 1) * 2 - 1)) ** 1.3;
  // Points at the front and four round: t = 0 is the middle of a point.
  const peak = (t: number) => top(t + TAU / 10);
  add(
    g,
    sheet(100, 8, (u, v) => {
      const t = u * TAU,
        q = v * TAU,
        rim = peak(t);
      const r = R + 0.03 * Math.cos(q) + (rim - y) * 0.06;
      return [Math.sin(t) * r, (y + rim) / 2 - ((rim - y) / 2) * Math.sin(q), Math.cos(t) * r];
    }),
    gold,
  );
  const foot = new LatheGeometry(
    Array.from({ length: 13 }, (_, i) => {
      const q = (i / 12) * TAU;
      return new Vector2(R + 0.02 + 0.045 * Math.cos(q), y + 0.045 + 0.045 * Math.sin(q));
    }),
    64,
    Math.PI,
  );
  add(g, foot, gold);
  const red = glossy("#e5384f"),
    blue = glossy("#2f86e0");
  for (let k = 0; k < 5; k++) {
    const t = (k / 5) * TAU,
      r = R + 0.03;
    add(g, ball, gold, [Math.sin(t) * r, peak(t) + 0.03, Math.cos(t) * r], [0.062, 0.062, 0.062]);
    add(
      g,
      ball,
      k ? blue : red,
      [Math.sin(t) * (R + 0.05), y + 0.16, Math.cos(t) * (R + 0.05)],
      [0.07, 0.085, 0.04],
      [0, t, 0],
    );
  }
  add(g, ball, cloth("#c92f48"), [0, y + 0.1, 0], [R - 0.05, 0.25, R - 0.05]);
}

/** The bow, in its own frame: z out of the rim. */
function bow(g: Group) {
  const pink = mat("#ff5a6e", { roughness: 0.4, clearcoat: 0.6 }),
    knot = mat("#e83d55", { roughness: 0.4, clearcoat: 0.6 });
  add(g, ball, pink, [-0.19, 0, 0.07], [0.2, 0.135, 0.09], [0, 0, -0.35]);
  add(g, ball, pink, [0.19, 0, 0.07], [0.2, 0.135, 0.09], [0, 0, 0.35]);
  add(g, ball, knot, [0, 0, 0.09], [0.09, 0.095, 0.11]);
}

const BUILD: Record<HatId, (g: Group, at: Surface, pointed: boolean) => void> = {
  sprout,
  egg,
  tangerine,
  beanie,
  hardhat,
  straw,
  rubberduck,
  crown,
  bow,
};

/** One mesh for each material: a hat is a handful of draws, not one for every bead on it. */
function merged(parts: Group) {
  parts.updateMatrixWorld(true);
  const by = new Map<MeshPhysicalMaterial, BufferGeometry[]>();
  parts.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const m = o.material as MeshPhysicalMaterial;
    by.set(m, [...(by.get(m) ?? []), (o.geometry as BufferGeometry).clone().applyMatrix4(o.matrixWorld)]);
  });
  return [...by].map(([material, list]) => ({ material, geometry: mergeGeometries(list)! }));
}

const made = new Map<string, ReturnType<typeof merged>>();

// Between pointed ears: how wide, high and deep a hat is made there, and how far forward it sits.
const BETWEEN: Partial<Record<HatId, [number, number, number, number]>> = {
  tangerine: [0.8, 0.85, 0.8, 0.26],
  beanie: [0.86, 0.8, 0.86, 0.08],
  hardhat: [0.82, 0.82, 0.82, 0.08],
  straw: [0.86, 0.86, 0.86, 0.06],
  rubberduck: [0.75, 0.85, 0.75, 0.28],
  crown: [0.66, 0.85, 0.66, 0.28],
};
/** The hats that cover the ears' places: they have a hole for each, edged in this colour. */
const HOLES: Partial<Record<HatId, string>> = { beanie: "#3fb8a6", hardhat: "#e0700c", straw: "#c98f35" };

/** How far a point of the body is from the cat's right ear, standing, lying down or tipped as any motion has it. */
function earGap(p: Vector3) {
  const ear = CHARS.cat.limbs.find((l) => l.name === "earR")!;
  const root = new Vector3().fromArray(ear.root);
  const q = new Vector3();
  let d = 9;
  for (const down of [-0.15, 0, 0.35, 0.7, 1])
    for (const tip of [-0.6, 0, 0.6]) {
      q.copy(p).sub(root).applyAxisAngle(X, -tip).applyAxisAngle(Z, down).add(root);
      d = Math.min(d, ear.sdf([q.x, q.y, q.z]));
    }
  return d;
}

/** Cuts a hole for each ear out of the hat's parts, and returns the trim round the edges of the holes. */
function earHoles(parts: ReturnType<typeof merged>) {
  const trim: BufferGeometry[] = [];
  const lean = new Vector3();
  const inside = (v: number[]) => {
    lean.fromArray(v).applyAxisAngle(X, TILT).add(ORIGIN);
    lean.x = Math.abs(lean.x);
    return earGap(lean) - 0.045;
  };
  for (const { geometry } of parts) {
    const names = Object.keys(geometry.attributes);
    const sizes = names.map((n) => geometry.getAttribute(n).itemSize);
    // Each vertex as one row of numbers, the position first.
    const order = ["position", ...names.filter((n) => n !== "position")];
    const rows: number[][] = [];
    const count = geometry.getAttribute("position").count;
    for (let i = 0; i < count; i++)
      rows.push(
        order.flatMap((n) =>
          Array.from({ length: sizes[names.indexOf(n)] }, (_, k) => geometry.getAttribute(n).getComponent(i, k)),
        ),
      );
    const gap = rows.map((r) => inside(r.slice(0, 3)));
    const index: number[] = [];
    const from = geometry.index!;
    for (let t = 0; t < from.count; t += 3) {
      const corners = [0, 1, 2].map((k) => from.getX(t + k));
      const kept: number[] = [];
      const cut: number[] = [];
      for (let k = 0; k < 3; k++) {
        const a = corners[k],
          b = corners[(k + 1) % 3];
        if (gap[a] >= 0) kept.push(a);
        if (gap[a] >= 0 !== gap[b] >= 0) {
          const u = gap[a] / (gap[a] - gap[b]);
          cut.push(rows.length);
          kept.push(rows.length);
          rows.push(rows[a].map((x, i) => x + (rows[b][i] - x) * u));
        }
      }
      for (let k = 2; k < kept.length; k++) index.push(kept[0], kept[k - 1], kept[k]);
      if (cut.length === 2) {
        const [a, b] = cut.map((i) => new Vector3().fromArray(rows[i]));
        const along = b.clone().sub(a),
          length = along.length();
        if (length < 1e-4) continue;
        const piece = new CylinderGeometry(0.022, 0.022, length + 0.022, 6);
        piece.applyQuaternion(new Quaternion().setFromUnitVectors(Y, along.divideScalar(length)));
        piece.translate(...a.lerp(b, 0.5).toArray());
        trim.push(piece);
      }
    }
    let at = 0;
    for (const n of order) {
      const size = sizes[names.indexOf(n)];
      const data = new Float32Array(rows.flatMap((r) => r.slice(at, at + size)));
      geometry.setAttribute(n, new BufferAttribute(data, size));
      at += size;
    }
    geometry.setIndex(index);
  }
  return mergeGeometries(trim)!;
}

/** A hat alone, shaped to that body's top, or made to sit between its pointed ears. */
export function hatModel(body: BodyId, hat: HatId, pointed = false) {
  const key = `${body} ${hat} ${pointed}`;
  let parts = made.get(key);
  if (!parts) {
    const g = new Group();
    // Made smaller and set forward, it still rests on the top.
    const [sx, sy, sz, dz] = (pointed && BETWEEN[hat]) || [1, 1, 1, 0];
    const at = surface(body);
    BUILD[hat](g, (x, z) => at(x * sx, z * sz + dz) / sy, pointed);
    g.scale.set(sx, sy, sz);
    g.position.z = dz;
    parts = merged(g);
    const edge = pointed && HOLES[hat];
    if (edge) parts.push({ geometry: earHoles(parts), material: mat(edge, { side: DoubleSide }) });
    made.set(key, parts);
  }
  const g = new Group();
  for (const { geometry, material } of parts) {
    const o = new Mesh(geometry, material);
    o.castShadow = o.receiveShadow = true;
    o.frustumCulled = false;
    g.add(o);
  }
  return g;
}

/** Where on the body (as modelled) the bow is pinned. */
export function bowPoint(body: BodyId) {
  return new Vector3().fromArray(march(plainSdf(CHARS[body]), BOW_AT, [0, -1, 0]));
}
