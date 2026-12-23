// Signed-distance helpers and a sparse surface-nets mesher. Every organic shape comes from here.
// No three.js import: this also runs in the mesh worker.
export type P3 = number[];
export type Sdf = (p: P3) => number;
export interface Shape {
  attrs: Record<string, { data: Float32Array; size: number }>;
  index: Uint32Array;
}

export const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * h * k) / 6;
};
export const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);

export const sphere = (p: P3, c: P3, r: number) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) - r;
export const ellip = (p: P3, c: P3, r: P3) => {
  const x = p[0] - c[0],
    y = p[1] - c[1],
    z = p[2] - c[2];
  const k0 = Math.hypot(x / r[0], y / r[1], z / r[2]);
  const k1 = Math.hypot(x / r[0] ** 2, y / r[1] ** 2, z / r[2] ** 2);
  return k1 < 1e-6 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
};
// Capsule whose radius goes from ra to rb.
export const cone = (p: P3, a: P3, b: P3, ra: number, rb: number) => {
  const bx = b[0] - a[0],
    by = b[1] - a[1],
    bz = b[2] - a[2];
  const px = p[0] - a[0],
    py = p[1] - a[1],
    pz = p[2] - a[2];
  const h = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz));
  return Math.hypot(px - bx * h, py - by * h, pz - bz * h) - lerp(ra, rb, h);
};
export const rbox2 = (x: number, z: number, hx: number, hz: number, r: number) => {
  const qx = Math.abs(x) - hx + r,
    qz = Math.abs(z) - hz + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r;
};

const E = 0.004;
export function grad(f: Sdf, p: P3) {
  const [x, y, z] = p;
  const g: P3 = [
    f([x + E, y, z]) - f([x - E, y, z]),
    f([x, y + E, z]) - f([x, y - E, z]),
    f([x, y, z + E]) - f([x, y, z - E]),
  ];
  const l = Math.hypot(...g) || 1;
  return [g[0] / l, g[1] / l, g[2] / l, l / (2 * E)];
}

// f: distance function, bounds: [min, max], h: cell size. attrs(p, n) returns extra named per-vertex data.
export function mesh(f: Sdf, [mn, mx]: P3[], h: number, attrs?: (p: P3, n: P3) => Record<string, P3>): Shape {
  const n = [0, 1, 2].map((i) => Math.ceil((mx[i] - mn[i]) / h / 4) * 4 + 1);
  const [nx, ny, nz] = n,
    sxy = nx * ny;
  const val = new Float32Array(nx * ny * nz).fill(NaN);
  const B = 4,
    rad = B * h * 0.87;
  const live: number[] = [];
  for (let k = 0; k < nz - 1; k += B)
    for (let j = 0; j < ny - 1; j += B)
      for (let i = 0; i < nx - 1; i += B) {
        const c = f([mn[0] + (i + B / 2) * h, mn[1] + (j + B / 2) * h, mn[2] + (k + B / 2) * h]);
        if (Math.abs(c) > rad * 1.8) continue;
        live.push(i, j, k);
        for (let c2 = k; c2 <= k + B; c2++)
          for (let b = j; b <= j + B; b++)
            for (let a = i; a <= i + B; a++) {
              const id = a + b * nx + c2 * sxy;
              if (val[id] !== val[id]) val[id] = f([mn[0] + a * h, mn[1] + b * h, mn[2] + c2 * h]);
            }
      }
  const vid = new Int32Array(nx * ny * nz).fill(-1);
  const pos: number[] = [],
    cells: number[] = [];
  const eachCell = (fn: (i: number, j: number, k: number) => void) => {
    for (let q = 0; q < live.length; q += 3)
      for (let c = 0; c < B; c++)
        for (let b = 0; b < B; b++) for (let a = 0; a < B; a++) fn(live[q] + a, live[q + 1] + b, live[q + 2] + c);
  };
  const EDG: [number, number][] = [];
  for (const bit of [1, 2, 4]) for (let a = 0; a < 8; a++) if (!(a & bit)) EDG.push([a, a | bit]);
  const v = new Float32Array(8);
  eachCell((i, j, k) => {
    let m = 0;
    for (let q = 0; q < 8; q++) {
      v[q] = val[i + (q & 1) + (j + ((q >> 1) & 1)) * nx + (k + (q >> 2)) * sxy];
      if (v[q] < 0) m |= 1 << q;
    }
    if (m === 0 || m === 255) return;
    let x = 0,
      y = 0,
      z = 0,
      c = 0;
    for (const [a, b] of EDG) {
      if (v[a] < 0 === v[b] < 0) continue;
      const t = v[a] / (v[a] - v[b]);
      x += lerp(a & 1, b & 1, t);
      y += lerp((a >> 1) & 1, (b >> 1) & 1, t);
      z += lerp(a >> 2, b >> 2, t);
      c++;
    }
    vid[i + j * nx + k * sxy] = pos.length / 3;
    pos.push(mn[0] + (i + x / c) * h, mn[1] + (j + y / c) * h, mn[2] + (k + z / c) * h);
    cells.push(i, j, k);
  });
  const idx: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    idx.push(...(flip ? [a, c, b, a, d, c] : [a, b, c, a, c, d]));
  };
  for (let q = 0; q < cells.length; q += 3) {
    const i = cells[q],
      j = cells[q + 1],
      k = cells[q + 2],
      o = i + j * nx + k * sxy,
      s = val[o] < 0;
    if (j && k && s !== val[o + 1] < 0) quad(vid[o - nx - sxy], vid[o - sxy], vid[o], vid[o - nx], !s);
    if (i && k && s !== val[o + nx] < 0) quad(vid[o - 1 - sxy], vid[o - 1], vid[o], vid[o - sxy], !s);
    if (i && j && s !== val[o + sxy] < 0) quad(vid[o - 1 - nx], vid[o - nx], vid[o], vid[o - 1], !s);
  }
  const N = pos.length / 3,
    nor = new Float32Array(N * 3),
    out: Shape["attrs"] = {};
  for (let i = 0; i < N; i++) {
    const p = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
    let g: P3;
    for (let it = 0; it < 2; it++) {
      g = grad(f, p);
      const d = clamp(f(p) / Math.max(g[3], 0.5), -h * 0.7, h * 0.7);
      p[0] -= g[0] * d;
      p[1] -= g[1] * d;
      p[2] -= g[2] * d;
    }
    g = grad(f, p);
    pos[i * 3] = p[0];
    pos[i * 3 + 1] = p[1];
    pos[i * 3 + 2] = p[2];
    nor[i * 3] = g[0];
    nor[i * 3 + 1] = g[1];
    nor[i * 3 + 2] = g[2];
    if (attrs) {
      const a = attrs(p, g);
      for (const key in a) {
        const s = a[key].length;
        (out[key] ??= { data: new Float32Array(N * s), size: s }).data.set(a[key], i * s);
      }
    }
  }
  out.position = { data: new Float32Array(pos), size: 3 };
  out.normal = { data: nor, size: 3 };
  return { attrs: out, index: new Uint32Array(idx) };
}

// Walk from p along dir to the surface of f.
export function march(f: Sdf, p: P3, dir: P3) {
  const q = [...p];
  for (let i = 0; i < 60; i++) {
    const d = f(q);
    if (d < 1e-4) break;
    for (let a = 0; a < 3; a++) q[a] += dir[a] * d * 0.8;
  }
  return q;
}

// The point of f's surface nearest to p, walked down the distance. A p far off (the slope of f is lost in rounding there) is first pulled in towards the origin.
export function nearest(f: Sdf, p: P3) {
  const r = Math.hypot(...p),
    q = r > 8 ? p.map((a) => (a * 8) / r) : [...p];
  for (let i = 0; i < 40; i++) {
    const d = f(q);
    if (Math.abs(d) < 1e-4) break;
    const g = grad(f, q);
    for (let a = 0; a < 3; a++) q[a] -= (g[a] * d) / Math.max(g[3], 0.5);
  }
  return q;
}
