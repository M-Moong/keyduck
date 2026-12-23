// A bruise is the skin gone purple, so it is drawn as part of the skin: soft-edged stains laid on the body surface point by
// point (each vertex put on the surface as modelled) and bent by the same shader as the body, so that it hugs a curve, a
// squash and a twist and never stands off it. Nothing of it stands out: a rosy wash, a purple blotch with a dark middle,
// a cartoon swirl and two little stars. Each stain fades out towards its edge (vertex alpha), so it melts into the skin.
import { Color } from "three";
import { grad, march, nearest, type P3, type Sdf } from "./sdf";

interface Part {
  x: number;
  y: number;
  rx: number;
  ry: number;
  turn: number;
  /** How far over the skin: layers are this far apart so they never fight. */
  lift: number;
  color: string;
  /** Opacity in the middle; it fades to nothing at the edge. */
  alpha: number;
  /** How lumpy the edge is, so that a stain is never a perfect ellipse. */
  wob?: number;
  /** Sharp to the edge, for a star's thin arm. */
  crisp?: boolean;
  /** A swirl instead of a stain: how many turns, and how wide a line. */
  swirl?: { turns: number; width: number };
}
const STAR = "#ffd24a";
const PARTS: Part[] = [
  { x: 0, y: 0, rx: 0.25, ry: 0.19, turn: 0.2, lift: 0.006, color: "#e8607f", alpha: 0.6, wob: 0.12 },
  { x: 0.015, y: 0.005, rx: 0.17, ry: 0.125, turn: -0.4, lift: 0.009, color: "#8a5fc4", alpha: 0.85, wob: 0.1 },
  { x: 0.025, y: 0.01, rx: 0.09, ry: 0.065, turn: 0.6, lift: 0.012, color: "#4b2f8f", alpha: 0.9, wob: 0.08 },
  {
    x: 0.025,
    y: 0.01,
    rx: 0.062,
    ry: 0.062,
    turn: 0,
    lift: 0.015,
    color: "#e3d3ff",
    alpha: 1,
    swirl: { turns: 1.6, width: 0.011 },
  },
  ...(
    [
      [-0.21, 0.15, 0.3],
      [0.23, -0.13, -0.2],
    ] as const
  ).flatMap(([x, y, r]) => [
    { x, y, rx: 0.06, ry: 0.016, turn: r, lift: 0.018, color: STAR, alpha: 1, crisp: true },
    { x, y, rx: 0.06, ry: 0.016, turn: r + Math.PI / 2, lift: 0.018, color: STAR, alpha: 1, crisp: true },
  ]),
];
/** The stains fade towards their edge, so they are drawn this much bigger to look as big. */
const SIZE = 1.1;
const RINGS = 4;
const SEGS = 24;
const STEPS = 28; // along a swirl
/** How far from the flat plane of the stain the skin may be for it to lie there: a bend of the body, not another side. */
const REACH = 0.25;

/** Where each vertex lies in the plane of the stain (x, y) and how far over the skin; the same for every bruise. */
const flat: number[] = [];
const colors: number[] = [];
const index: number[] = [];
for (const d of PARTS) {
  const base = flat.length / 3;
  const c = new Color(d.color);
  const cos = Math.cos(d.turn),
    sin = Math.sin(d.turn);
  const put = (u: number, v: number, a: number) => {
    flat.push(d.x + u * cos - v * sin, d.y + u * sin + v * cos, d.lift);
    colors.push(c.r, c.g, c.b, a);
  };
  if (d.swirl) {
    // A spiral out from the middle, a line thinning towards its end.
    for (let i = 0; i <= STEPS; i++) {
      const t = i / STEPS,
        a = t * d.swirl.turns * Math.PI * 2,
        r = t * d.rx,
        w = d.swirl.width * (1 - t * 0.6),
        [ca, sa] = [Math.cos(a), Math.sin(a)];
      put((r - w) * ca, (r - w) * sa, d.alpha);
      put((r + w) * ca, (r + w) * sa, d.alpha);
      if (i)
        index.push(base + 2 * i - 2, base + 2 * i - 1, base + 2 * i, base + 2 * i - 1, base + 2 * i + 1, base + 2 * i);
    }
    continue;
  }
  const segs = d.crisp ? 8 : SEGS;
  const rings = d.crisp ? 1 : RINGS;
  put(0, 0, d.alpha);
  for (let r = 1; r <= rings; r++)
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2,
        k = r / rings,
        lumpy = 1 + (d.wob ?? 0) * Math.sin(3 * a + d.turn * 5) * k;
      // Opaque in the middle, nothing at the rim: the stain has no edge to see.
      put(Math.cos(a) * k * d.rx * lumpy, Math.sin(a) * k * d.ry * lumpy, d.crisp ? d.alpha : d.alpha * (1 - k * k));
    }
  for (let s = 0; s < segs; s++) {
    const next = (s + 1) % segs;
    index.push(base, base + 1 + s, base + 1 + next);
    for (let r = 1; r < rings; r++) {
      const a = base + 1 + (r - 1) * segs,
        b = a + segs;
      index.push(a + s, b + s, b + next, a + s, b + next, a + next);
    }
  }
}
export const BRUISE = {
  count: flat.length / 3,
  index: new Uint32Array(index),
  colors: new Float32Array(colors),
};

/** The vertices of a bruise at `p`, facing `n` (as modelled), `scale` of its usual size: on the surface of `plain`, and the way out there. */
export function lay(plain: Sdf, p: P3, n: P3, scale: number, pos: Float32Array, nor: Float32Array) {
  // A spot saved off the body (a blow that missed it, before it was snapped on) goes to the skin nearest it.
  if (!(Math.abs(plain(p)) < 0.02)) {
    p = nearest(plain, p);
    n = grad(plain, p);
  }
  // x runs sideways and y up along the surface, as for the other things pinned to the body.
  let x = [n[2], 0, -n[0]];
  if (Math.hypot(...x) < 1e-3) x = [1, 0, 0];
  const l = Math.hypot(...x);
  x = x.map((a) => a / l);
  const y = [n[1] * x[2] - n[2] * x[1], n[2] * x[0] - n[0] * x[2], n[0] * x[1] - n[1] * x[0]];
  const back = [-n[0], -n[1], -n[2]];
  for (let i = 0; i < BRUISE.count; i++) {
    const [u, v, lift] = [flat[i * 3] * scale * SIZE, flat[i * 3 + 1] * scale * SIZE, flat[i * 3 + 2]];
    // Past the edge of the body the way in meets nothing: then the first place towards the middle that does, and the
    // middle itself when none does. A hit far from where the flat stain lies is another side of the body, not this one.
    let q: P3 = p;
    for (let t = 1; t >= 0; t -= 0.15) {
      const [fx, fy, fz] = [0, 1, 2].map((a) => p[a] + (x[a] * u + y[a] * v) * t);
      const r = march(plain, [fx + n[0] * 0.3, fy + n[1] * 0.3, fz + n[2] * 0.3], back);
      if (Math.abs(plain(r)) < 0.003 && Math.hypot(r[0] - fx, r[1] - fy, r[2] - fz) < REACH) {
        q = r;
        break;
      }
    }
    const g = grad(plain, q);
    for (let a = 0; a < 3; a++) {
      pos[i * 3 + a] = q[a] + g[a] * lift;
      nor[i * 3 + a] = g[a];
    }
  }
}
