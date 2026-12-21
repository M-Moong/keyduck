// A bruise is the skin gone purple, so it is drawn as part of the skin: ellipses laid on the body surface point by point
// (each vertex put on the surface as modelled) and bent by the same shader as the body, so that it hugs a curve, a squash
// and a twist and never stands off it. Sizes and colours are those of the blotch: a green-yellow rim, a purple middle,
// a dark core, and two little stars beside it.
import { Color } from "three";
import { grad, march, type P3, type Sdf } from "./sdf";

interface Disc {
  x: number;
  y: number;
  rx: number;
  ry: number;
  turn: number;
  /** How far over the skin: layers are this far apart so they never fight. */
  lift: number;
  color: string;
}
const STAR = "#ffd24a";
const DISCS: Disc[] = [
  { x: 0, y: 0, rx: 0.24, ry: 0.17, turn: 0, lift: 0.006, color: "#c9a24a" },
  { x: 0.01, y: 0, rx: 0.17, ry: 0.115, turn: 0, lift: 0.009, color: "#8a5fc4" },
  { x: 0.02, y: 0.01, rx: 0.09, ry: 0.06, turn: 0, lift: 0.012, color: "#5b3a9c" },
  ...(
    [
      [-0.2, 0.17, 0.3],
      [0.22, -0.14, -0.2],
    ] as const
  ).flatMap(([x, y, r]) => [
    { x, y, rx: 0.075, ry: 0.02, turn: r, lift: 0.015, color: STAR },
    { x, y, rx: 0.075, ry: 0.02, turn: r + Math.PI / 2, lift: 0.015, color: STAR },
    { x, y, rx: 0.03, ry: 0.03, turn: 0, lift: 0.017, color: STAR },
  ]),
];
const RINGS = 3;
const SEGS = 20;
const PER = 1 + RINGS * SEGS;

/** Where each vertex lies in the plane of the blotch (x, y) and how far over the skin; the same for every bruise. */
const flat = new Float32Array(DISCS.length * PER * 3);
const colors = new Float32Array(DISCS.length * PER * 3);
const index: number[] = [];
DISCS.forEach((d, k) => {
  const base = k * PER;
  const c = new Color(d.color);
  const cos = Math.cos(d.turn),
    sin = Math.sin(d.turn);
  for (let i = 0; i < PER; i++) {
    const ring = i ? Math.ceil(i / SEGS) / RINGS : 0,
      a = i ? (((i - 1) % SEGS) / SEGS) * Math.PI * 2 : 0,
      u = Math.cos(a) * ring * d.rx,
      v = Math.sin(a) * ring * d.ry,
      o = (base + i) * 3;
    [flat[o], flat[o + 1], flat[o + 2]] = [d.x + u * cos - v * sin, d.y + u * sin + v * cos, d.lift];
    [colors[o], colors[o + 1], colors[o + 2]] = [c.r, c.g, c.b];
  }
  for (let s = 0; s < SEGS; s++) {
    const next = (s + 1) % SEGS;
    index.push(base, base + 1 + s, base + 1 + next);
    for (let r = 1; r < RINGS; r++) {
      const a = base + 1 + (r - 1) * SEGS,
        b = a + SEGS;
      index.push(a + s, b + s, b + next, a + s, b + next, a + next);
    }
  }
});
export const BRUISE = { count: DISCS.length * PER, index: new Uint32Array(index), colors };

/** The vertices of a bruise at `p`, facing `n` (as modelled): on the surface of `plain`, and the way out there. */
export function lay(plain: Sdf, p: P3, n: P3, pos: Float32Array, nor: Float32Array) {
  // x runs sideways and y up along the surface, as for the other things pinned to the body.
  let x = [n[2], 0, -n[0]];
  if (Math.hypot(...x) < 1e-3) x = [1, 0, 0];
  const l = Math.hypot(...x);
  x = x.map((a) => a / l);
  const y = [n[1] * x[2] - n[2] * x[1], n[2] * x[0] - n[0] * x[2], n[0] * x[1] - n[1] * x[0]];
  const back = [-n[0], -n[1], -n[2]];
  for (let i = 0; i < BRUISE.count; i++) {
    const [u, v, lift] = [flat[i * 3], flat[i * 3 + 1], flat[i * 3 + 2]];
    // Past the edge of the body the way in meets nothing: then the first place towards the middle that does.
    let q: P3 = p;
    for (let t = 1; t >= 0; t -= 0.15) {
      q = march(
        plain,
        [0, 1, 2].map((a) => p[a] + n[a] * 0.3 + (x[a] * u + y[a] * v) * t),
        back,
      );
      if (Math.abs(plain(q)) < 0.003) break;
    }
    const g = grad(plain, q);
    for (let a = 0; a < 3; a++) {
      pos[i * 3 + a] = q[a] + g[a] * lift;
      nor[i * 3 + a] = g[a];
    }
  }
}

/** The bruise `k` of its size (1 to 0), shrunk towards its middle and bent along the surface so that it stays on it. */
export function shrink(laid: Float32Array, p: P3, n: P3, k: number, out: Float32Array) {
  for (let i = 0; i < BRUISE.count; i++) {
    const d = [0, 1, 2].map((a) => laid[i * 3 + a] - p[a]);
    const away = (d[0] * n[0] + d[1] * n[1] + d[2] * n[2]) * (k * k - k);
    for (let a = 0; a < 3; a++) out[i * 3 + a] = p[a] + d[a] * k + away * n[a];
  }
}
