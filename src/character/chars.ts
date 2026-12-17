// The three characters: one shared keycap body plus the parts that make each animal.
// Body space: y = 0 is the keycap's bottom edge, +z is the face.
import {
  clamp,
  cone,
  ellip,
  grad,
  lerp,
  march,
  mesh,
  rbox2,
  smax,
  smin,
  smooth,
  sphere,
  type P3,
  type Sdf,
  type Shape,
} from "./sdf";

export type CharId = "duck" | "dog" | "cat";
/** The characters one can choose, and the doctor. */
export type BodyId = CharId | "goat";
interface Cap {
  base: number;
  top: number;
  belly: number;
}
interface Limb {
  root: P3;
  mid: P3;
  tip: P3;
  k: number; // how softly it melts into the body
  sdf: Sdf;
}
type Mask = (p: P3, limb: string | null) => number;
export interface CharSpec {
  legend: string; // letter on the top of the keycap
  bounce: number;
  colors: { base: string; a: string; b: string; blush: string; ink: string };
  cap: Cap;
  bumps: ((p: P3, d: number) => number) | null;
  limbs: (Limb & { name: string })[];
  maskA: Mask; // below 0: colour a
  maskB: Mask; // below 0: colour b
  inner?: boolean;
  eye: { x: number; y: number; r: [number, number, number]; lid: number };
  cheek: { x: number; y: number; r: number };
}

export const H = 1.5;
const TILT = 0.36,
  TN = Math.hypot(1, TILT);

// 시안: VITE_CAP=a (약하게) | b (강하게). Without it, the body as it is.
// flare: wider at the bottom. taper: 1 = straight sides. corner: of the width. lip, blend, foot: roundness of the
// top edge, the dish's edge and the bottom edge. R, dish: the dish. inset, round: the lighter top face.
const NOW = {
  flare: 0,
  narrow: 0,
  belly: 1,
  taper: 1.3,
  corner: 0.56,
  lip: 0.24,
  R: 0.95,
  dish: 0.17,
  blend: 0.1,
  foot: 0.2,
  skirt: 0,
  inset: 0.13,
  round: 0.5,
  shade: 0,
  ear: 0,
};
const LOOKS: Record<string, typeof NOW> = {
  a: {
    ...NOW,
    flare: 0.07,
    belly: 0.75,
    taper: 1.15,
    corner: 0.5,
    lip: 0.13,
    R: 1.25,
    dish: 0.22,
    blend: 0.05,
    foot: 0.14,
    inset: 0.13,
    round: 0.42,
    shade: 0.22,
    ear: 0.07,
  },
  b: {
    ...NOW,
    flare: 0.13,
    narrow: 0.01,
    belly: 0.3,
    taper: 1,
    corner: 0.38,
    lip: 0.13,
    R: 1.1,
    dish: 0.27,
    blend: 0.07,
    foot: 0.11,
    skirt: 0.045,
    inset: 0.13,
    round: 0.32,
    shade: 0.32,
    ear: 0.11,
  },
};
const K = LOOKS[import.meta.env?.VITE_CAP as string] ?? NOW;

const dished = (p: P3, k: typeof NOW) => -sphere(p, [0, H + (k.R - k.dish) / TN, ((k.R - k.dish) * TILT) / TN], k.R);

function cap(p: P3, o: Cap) {
  const [x, y, z] = p,
    t = clamp(y / H, -0.1, 1.1);
  const w =
    lerp(o.base + K.flare, o.top - K.narrow, Math.max(t, 0) ** K.taper) +
    o.belly * K.belly * Math.sin(Math.PI * clamp(t * 0.85 + 0.1)) +
    // The skirt: a low step around the bottom edge.
    K.skirt * smooth(0.31, 0.19, y);
  const side = rbox2(x, z, w, w * 0.92, w * K.corner) * 0.94;
  let d = smax(side, (y - H + z * TILT) / TN, K.lip);
  // Dish on the top, leaning towards the viewer as on a real keyboard row.
  d = smax(d, dished(p, K), K.blend);
  d = smax(d, -y, K.foot);
  // Hollow underneath, as on a real keycap.
  const hole = Math.max(rbox2(x, z, o.base - 0.17, o.base * 0.92 - 0.17, 0.4), y - 0.16);
  return smax(d, -hole, 0.1);
}
const topFace = (p: P3, o: Cap) =>
  Math.max(rbox2(p[0], p[2] - 0.03, o.top - K.inset, o.top * 0.92 - K.inset, o.top * K.round), 1.0 - p[1]);
// A soft shadow in the bowl, so that the dish reads from the front too.
const bowl = ([x, y, z]: P3) =>
  Math.abs(dished([x, y, z], K)) < 0.03 ? K.shade * clamp(-(y - H + z * TILT) / TN / K.dish) : 0;
// How much lower than now the middle of the dish lies, so that what stands in it stays on it.
const floorOf = (k: typeof NOW, z: number) => {
  let y = H + 0.3;
  while (Math.max((y - H + z * TILT) / TN, dished([0, y, z], k)) > 0) y -= 0.002;
  return y;
};
const SINK = floorOf(NOW, -0.2) - floorOf(K, -0.2);

const mirror = (p: P3, s: number) => (s < 0 ? [-p[0], p[1], p[2]] : p);
const pair = (name: string, l: Limb) =>
  [-1, 1].map((s) => ({
    ...l,
    name: name + (s < 0 ? "L" : "R"),
    root: mirror(l.root, s),
    mid: mirror(l.mid, s),
    tip: mirror(l.tip, s),
    sdf: (p: P3) => l.sdf(mirror(p, s)),
  }));

const foot = (wide: number, len: number) => (p: P3) => {
  const leg = cone(p, [0.42, 0.2, 0], [0.43, -0.16, 0.02], 0.22, 0.2);
  const f = ellip(p, [0.44, -0.2, 0.13], [wide, 0.19, len]);
  return smax(smin(leg, f, 0.16), -(p[1] + 0.36), 0.06);
};
const duckFoot = (p: P3) => {
  const leg = cone(p, [0.42, 0.2, 0], [0.42, -0.2, 0.0], 0.16, 0.14);
  let f = 1;
  for (const a of [-0.5, 0, 0.5])
    f = smin(
      f,
      cone(
        [p[0], p[1] * 1.1, p[2]],
        [0.42, -0.28, 0.02],
        [0.42 + Math.sin(a) * 0.4, -0.3, 0.04 + Math.cos(a) * 0.42],
        0.12,
        0.135,
      ),
      0.09,
    );
  return smax(smin(leg, f, 0.14), -(p[1] + 0.36), 0.06);
};
const legs = (sdf: Sdf) =>
  pair("leg", { root: [0.4, 0.14, 0], mid: [0.4, -0.12, 0.02], tip: [0.42, -0.36, 0.05], k: 0.14, sdf });
const paw = (r: number) => (p: P3) =>
  smin(cone(p, [0.74, 0.74, 0.06], [1.22, 0.6, 0.1], 0.2, 0.2), ellip(p, [1.3, 0.57, 0.11], [r, r * 0.92, r]), 0.14);
const wing = (p: P3) => {
  // Plump leaf, turned so that its broad side can be seen from the front.
  const c = Math.cos(0.75),
    k = Math.sin(0.75),
    y0 = p[1] - 0.72 + (p[0] - 0.8) * 0.3,
    q = [p[0], c * y0 + k * p[2], c * p[2] - k * y0];
  let d = smin(ellip(q, [0.98, 0, 0], [0.34, 0.15, 0.24]), ellip(q, [1.2, 0, 0.02], [0.3, 0.14, 0.27]), 0.14);
  for (const [x, z, r] of [
    [1.44, 0.12, 0.15],
    [1.38, -0.12, 0.14],
  ])
    d = smin(d, ellip(q, [x, 0, z], [r, r * 0.8, r]), 0.1);
  return d;
};
const arms = (sdf: Sdf) =>
  pair("arm", { root: [0.8, 0.74, 0.05], mid: [1.08, 0.66, 0.08], tip: [1.34, 0.58, 0.1], k: 0.2, sdf });

const disc = (p: P3, x: number, y: number, r: number, ry = r) => (Math.hypot((p[0] - x) / r, (p[1] - y) / ry) - 1) * r;
const front = (p: P3) => -p[2];

export const CHARS: Record<BodyId, CharSpec> = {
  // The old doctor: woolly keycap in a white coat. Horns, beard, glasses and stethoscope are added by the rig.
  goat: {
    legend: "메",
    bounce: 0.8,
    colors: { base: "#cbb9a0", a: "#fbfdff", b: "#6b5848", blush: "#e8a08c", ink: "#2b221c" },
    cap: { base: 0.99, top: 0.72, belly: 0.1 },
    bumps: (p, d) => smin(d, ellip(p, [0, 0.64, 0.84], [0.32, 0.2, 0.26]), 0.14),
    limbs: [
      ...arms(paw(0.21)),
      ...legs(foot(0.22, 0.26)),
      ...pair("ear", {
        root: [0.66, 1.12, -0.1],
        mid: [1.0, 1.06, -0.08],
        tip: [1.36, 0.96, -0.06],
        k: 0.12,
        sdf: (p) => ellip(p, [1.02, 1.05, -0.08], [0.38, 0.13, 0.16]),
      }),
    ],
    // The coat: everything below the chin but a V at the neck, and the sleeves.
    maskA: (p, l) =>
      l?.startsWith("arm")
        ? 1.15 - Math.abs(p[0])
        : l
          ? 1
          : Math.max(p[1] - 0.6, p[2] > 0 ? 0.9 * (p[1] - 0.22) - Math.abs(p[0]) * 1.6 : -1),
    maskB: (p, l) => (l?.startsWith("leg") ? p[1] + 0.12 : 1),
    eye: { x: 0.4, y: 0.96, r: [0.1, 0.12, 0.06], lid: 0.45 },
    cheek: { x: 0.68, y: 0.7, r: 0.1 },
  },
  duck: {
    legend: "꽥",
    bounce: 1.15,
    colors: { base: "#ffd21a", a: "#fff3c9", b: "#ff8412", blush: "#ff8a4a", ink: "#2a1a10" },
    cap: { base: 1.0, top: 0.72, belly: 0.1 },
    bumps: null,
    limbs: [
      ...arms(wing),
      ...legs(duckFoot),
      {
        name: "tail",
        root: [0, 0.4, -0.8],
        mid: [0, 0.62, -1.1],
        tip: [0, 1.02, -1.34],
        k: 0.28,
        sdf: (p) =>
          smin(
            cone([p[0] * 0.8, p[1], p[2]], [0, 0.42, -0.7], [0, 0.64, -1.1], 0.3, 0.2),
            cone([p[0] * 0.8, p[1], p[2]], [0, 0.64, -1.1], [0, 1.0, -1.28], 0.19, 0.08),
            0.14,
          ),
      },
      // Three plump feathers standing in the dish.
      {
        name: "tuft",
        root: [0, 1.44 - SINK, -0.2],
        mid: [0, 1.66 - SINK, -0.24],
        tip: [0, 2.0 - SINK, -0.16],
        k: 0.1,
        sdf: (p) => {
          const leaf = (a: number, len: number, w: number) => {
            // teardrop that leans by a and nods forward at the tip
            const x = p[0],
              y = p[1] - 1.42 + SINK,
              c = Math.cos(a),
              k = Math.sin(a),
              v = c * y + k * x,
              u = c * x - k * y,
              z = p[2] + 0.24 - 0.35 * Math.max(v, 0) ** 2,
              t = clamp(v / len);
            return (Math.hypot(u, z * 1.15, v - t * len) - w * (0.5 + 1.9 * t * (1 - t) ** 0.8 - 0.2 * t)) * 0.75;
          };
          return smin(leaf(0, 0.56, 0.125), smin(leaf(0.75, 0.4, 0.105), leaf(-0.75, 0.4, 0.105), 0.05), 0.05);
        },
      },
    ],
    maskA: (p, l) => (l ? 1 : Math.max(disc(p, 0, 0.16, 0.6, 0.52), front(p))),
    maskB: (_, l) => (l?.startsWith("leg") ? -1 : 1),
    eye: { x: 0.44, y: 0.93, r: [0.135, 0.175, 0.07], lid: 0 },
    cheek: { x: 0.68, y: 0.66, r: 0.13 },
  },
  dog: {
    legend: "멍",
    bounce: 1.25,
    colors: { base: "#fff1dc", a: "#b5672f", b: "#b5672f", blush: "#ff9a86", ink: "#2b1a14" },
    cap: { base: 1.0, top: 0.73, belly: 0.1 },
    bumps: (p, d) =>
      smin(
        d,
        smin(ellip(p, [0.15, 0.63, 0.86], [0.27, 0.21, 0.27]), ellip(p, [-0.15, 0.63, 0.86], [0.27, 0.21, 0.27]), 0.1),
        0.12,
      ),
    limbs: [
      ...arms(paw(0.235)),
      ...legs(foot(0.25, 0.31)),
      {
        name: "tail",
        root: [0, 0.4, -0.8],
        mid: [0, 0.62, -1.02],
        tip: [0, 0.98, -1.06],
        k: 0.18,
        sdf: (p) =>
          smin(
            cone(p, [0, 0.38, -0.72], [0, 0.62, -1.04], 0.17, 0.17),
            cone(p, [0, 0.62, -1.04], [0, 0.95, -1.02], 0.17, 0.13),
            0.1,
          ),
      },
      // Big floppy ears; modelled sideways, gravity is added by the rig.
      ...pair("ear", {
        root: [0.6, 1.36 - K.ear, -0.12],
        mid: [0.98, 1.42 - K.ear, -0.08],
        tip: [1.52, 1.38 - K.ear, 0.0],
        k: 0.14,
        sdf: ([x, y, z]) =>
          smin(
            ellip([x, y + K.ear, z], [0.84, 1.4, -0.1], [0.34, 0.15, 0.24]),
            ellip([x, y + K.ear, z], [1.22, 1.39, -0.02], [0.42, 0.16, 0.34]),
            0.18,
          ),
      }),
    ],
    maskA: (p, l) =>
      l?.startsWith("ear")
        ? -1
        : l === "tail"
          ? 0.72 - p[1]
          : l
            ? 1
            : Math.max(
                disc(p, 0.5, 1.0, 0.33, 0.35),
                front(p),
                -0.08 - ellip(p, [0.15, 0.63, 0.86], [0.27, 0.21, 0.27]) + 0.12,
              ),
    // Brown socks: pale feet vanish against the pale body.
    maskB: (p, l) => (l?.startsWith("leg") ? p[1] + 0.12 : 1),
    eye: { x: 0.43, y: 0.97, r: [0.13, 0.165, 0.07], lid: 0 },
    cheek: { x: 0.7, y: 0.66, r: 0.12 },
  },
  cat: {
    legend: "냥",
    bounce: 0.95,
    colors: { base: "#8f86c9", a: "#f4efff", b: "#5d5399", blush: "#ff8fb0", ink: "#1d1730" },
    cap: { base: 0.98, top: 0.73, belly: 0.09 },
    bumps: (p, d) =>
      smin(
        d,
        smin(ellip(p, [0.11, 0.68, 0.86], [0.2, 0.145, 0.16]), ellip(p, [-0.11, 0.68, 0.86], [0.2, 0.145, 0.16]), 0.06),
        0.08,
      ),
    limbs: [
      ...arms(paw(0.215)),
      ...legs(foot(0.23, 0.28)),
      {
        name: "tail",
        root: [0, 0.36, -0.8],
        mid: [0.12, 0.62, -1.3],
        tip: [0.3, 1.5, -1.3],
        k: 0.14,
        sdf: (p) => {
          const a = cone(p, [0, 0.36, -0.7], [0.06, 0.46, -1.16], 0.15, 0.135),
            b = cone(p, [0.06, 0.46, -1.16], [0.22, 0.95, -1.4], 0.135, 0.13),
            c = cone(p, [0.22, 0.95, -1.4], [0.32, 1.42, -1.22], 0.13, 0.135);
          return smin(smin(a, b, 0.16), c, 0.12);
        },
      },
      ...pair("ear", {
        root: [0.46, 1.36, -0.24],
        mid: [0.54, 1.6, -0.26],
        tip: [0.66, 1.94, -0.26],
        k: 0.14,
        sdf: (p) => {
          const t = clamp((p[1] - 1.36) / 0.5),
            d = cone(p, [0.46, 1.34, -0.26], [0.63, 1.86, -0.26], 0.36, 0.085);
          const thin = smax(d, Math.abs(p[2] + 0.26) - lerp(0.2, 0.1, t), 0.1);
          return smax(thin, -ellip(p, [0.53, 1.54, -0.03], [0.17, 0.22, 0.13]), 0.06);
        },
      }),
    ],
    maskA: (p, l) => {
      if (l?.startsWith("arm")) return 1.2 - Math.abs(p[0]);
      if (l === "tail") return 1.2 - p[1];
      if (l) return 1;
      return Math.max(Math.min(disc(p, 0, 0.2, 0.56, 0.48), disc(p, 0, 0.67, 0.31, 0.18)), front(p));
    },
    maskB: (p, l) => {
      if (l === "tail") return Math.abs(((p[1] + 0.02) % 0.3) - 0.15) - 0.06;
      if (l?.startsWith("leg")) return p[1] + 0.12; // dark socks, for the same reason as the dog's
      if (l) return 1;
      let d = 1;
      // Three forehead stripes and two on each side.
      for (const [x, l0] of [
        [0, 1.06],
        [-0.2, 1.13],
        [0.2, 1.13],
      ])
        d = Math.min(
          d,
          p[2] > 0 ? Math.hypot(p[0] - x, p[1] - clamp(p[1], l0, 1.25)) - 0.052 * smooth(l0 - 0.1, l0 + 0.2, p[1]) : 1,
        );
      for (const y of [0.5, 0.74])
        d = Math.min(d, Math.hypot(p[1] - y, Math.max(p[2] + 0.42, 0) * 0.9) - 0.065 * smooth(-0.22, -0.42, p[2]));
      return d;
    },
    inner: true,
    eye: { x: 0.44, y: 0.92, r: [0.15, 0.165, 0.06], lid: 0.34 },
    cheek: { x: 0.68, y: 0.66, r: 0.11 },
  },
};

export const bodySdf =
  (c: CharSpec): Sdf =>
  (p) =>
    c.bumps ? c.bumps(p, cap(p, c.cap)) : cap(p, c.cap);
export const plainSdf =
  (c: CharSpec): Sdf =>
  (p) =>
    cap(p, c.cap);

function buildBody(c: CharSpec, h: number) {
  const body = bodySdf(c);
  const all: Sdf = (p) => {
    let d = body(p);
    for (const l of c.limbs) d = smin(d, l.sdf(p), l.k);
    return d;
  };
  return mesh(
    all,
    [
      [-1.9, -0.5, -1.65],
      [1.9, 2.25, 1.3],
    ],
    h,
    (p, n) => {
      const db = Math.max(body(p), 0) + 0.035;
      let best = -1,
        w = 0;
      c.limbs.forEach((l, i) => {
        const q = db / (db + Math.max(l.sdf(p), 0) + 0.035);
        if (q > w) {
          w = q;
          best = i;
        }
      });
      w = smooth(0.12, 0.88, w);
      const l = c.limbs[best],
        ax = [0, 1, 2].map((i) => l.tip[i] - l.root[i]),
        L2 = ax[0] ** 2 + ax[1] ** 2 + ax[2] ** 2;
      const along = ((p[0] - l.root[0]) * ax[0] + (p[1] - l.root[1]) * ax[1] + (p[2] - l.root[2]) * ax[2]) / L2;
      const w2 = l.name.startsWith("leg") ? smooth(0.0, -0.2, p[1]) : smooth(0.3, 0.85, along);
      const e = (w - 0.45) * 0.3,
        side = (m: Mask) => Math.min(Math.max(m(p, null), e), Math.max(m(p, l.name), -e));
      let ao = 0;
      for (let i = 1; i <= 5; i++) {
        const s = i * 0.07;
        ao += (s - Math.max(all([p[0] + n[0] * s, p[1] + n[1] * s, p[2] + n[2] * s]), 0)) / 2 ** i;
      }
      const on = w > 0.45 ? l.name : null;
      const k = c.cheek,
        bl = p[2] > 0 ? Math.exp(-((Math.hypot(Math.abs(p[0]) - k.x, (p[1] - k.y) * 1.25) / k.r) ** 2)) : 0;
      const inner =
        c.inner && on?.startsWith("ear")
          ? smooth(0.0, 0.07, 0.2 - Math.hypot((Math.abs(p[0]) - 0.55) * 1.25, (p[1] - 1.57) * 0.8)) *
            smooth(0.1, 0.5, n[2])
          : 0;
      return {
        aLimb: [best * 2 + 1, w, w2],
        aMask: [side(c.maskA), side(c.maskB), Math.max(bl, inner), clamp(1 - ao * 4.2 - (on ? 0 : bowl(p)))],
        aBump: [c.bumps && !on ? Math.max(cap(p, c.cap), 0) * 1.15 : 0],
        aTop: [Math.max(topFace(p, c.cap), (w - 0.3) * 0.3)],
      };
    },
  );
}

// Grid laid over the body; used for the face picture and the letter on top.
function patch(f: Sdf, n: number, at: (u: number, v: number) => [P3, P3]): Shape {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= n; j++)
    for (let i = 0; i <= n; i++) {
      const [o, d] = at(i / n, j / n);
      const q = march(f, o, d);
      const g = grad(f, q);
      for (let a = 0; a < 3; a++) pos.push(q[a] + g[a] * 0.012);
      nor.push(g[0], g[1], g[2]);
      uv.push(i / n, j / n);
      if (i < n && j < n) {
        const a = j * (n + 1) + i;
        idx.push(a, a + 1, a + n + 2, a, a + n + 2, a + n + 1);
      }
    }
  return {
    attrs: {
      position: { data: new Float32Array(pos), size: 3 },
      normal: { data: new Float32Array(nor), size: 3 },
      uv: { data: new Float32Array(uv), size: 2 },
      aLimb: { data: new Float32Array(pos.length), size: 3 },
    },
    index: new Uint32Array(idx),
  };
}

export const billUp: Sdf = (p) => {
  const q = [p[0], p[1] - 0.5 * Math.max(p[2] - 0.16, 0) ** 2 - 0.22 * p[0] * p[0], p[2]];
  return smin(ellip(q, [0, 0.07, 0.0], [0.22, 0.17, 0.24]), ellip(q, [0, 0.0, 0.2], [0.275, 0.105, 0.24]), 0.18);
};
export const billLow: Sdf = (p) =>
  ellip(
    [p[0], p[1] - 0.45 * Math.max(p[2] - 0.16, 0) ** 2 - 0.22 * p[0] * p[0], p[2]],
    [0, -0.04, 0.13],
    [0.225, 0.075, 0.22],
  );
const tongue: Sdf = (p) =>
  smax(ellip(p, [0, -0.16, 0.03], [0.125, 0.23, 0.05]), -cone(p, [0, 0.1, 0.1], [0, -0.28, 0.1], 0.03, 0.02), 0.04);
const nose =
  (r: number, taper: number): Sdf =>
  (p) =>
    Math.hypot(p[0] * (1 - p[1] * taper), p[1] * 1.25, p[2] * 1.5) - r;
// The "+" switch stem under the keycap, seen when the character is in the air.
const stem: Sdf = (p) => {
  const x = Math.abs(p[0]);
  const z = Math.abs(p[2]);
  return Math.max(Math.min(Math.max(x - 0.19, z - 0.05), Math.max(z - 0.19, x - 0.05)), Math.abs(p[1]) - 0.1) - 0.02;
};

export const BILL_BOUNDS = [
  [-0.42, -0.24, -0.3],
  [0.42, 0.3, 0.62],
];

/** Where the face picture sits on the body: width, bottom and height in body units. */
export const FACE = { w: 1.24, y: 0.16, h: 1.12 };

// Slow (about half a second): called in the mesh worker.
export function charShapes(id: BodyId): Record<string, Shape> {
  const c = CHARS[id];
  const face: Record<string, Shape> =
    id === "duck"
      ? { billUp: mesh(billUp, BILL_BOUNDS, 0.022), billLow: mesh(billLow, BILL_BOUNDS, 0.022) }
      : {
          nose: mesh(
            id === "dog" ? nose(0.135, 1.6) : id === "goat" ? nose(0.1, 3) : nose(0.075, 4),
            [
              [-0.3, -0.2, -0.2],
              [0.3, 0.2, 0.2],
            ],
            0.014,
          ),
        };
  return {
    body: buildBody(c, 0.038),
    tongue: mesh(
      tongue,
      [
        [-0.2, -0.45, -0.1],
        [0.2, 0.12, 0.14],
      ],
      0.02,
    ),
    stem: mesh(
      stem,
      [
        [-0.26, -0.18, -0.26],
        [0.26, 0.18, 0.26],
      ],
      0.03,
    ),
    legend: patch(bodySdf(c), 14, (u, v) => [
      [(u - 0.5) * 0.56, 2.4, 0.56 - v * 0.78],
      [0, -1, 0],
    ]),
    picture: patch(plainSdf(c), 28, (u, v) => [
      [(u - 0.5) * FACE.w, FACE.y + v * FACE.h, 1.6],
      [0, 0, -1],
    ]),
    ...face,
  };
}
