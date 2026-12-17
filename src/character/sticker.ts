// The user's cut-out as a puffy sticker on the front of the keycap: a fine grid that lies over the keycap, rises
// from its edge like a cushion and stays flat and stiff where it reaches past the body.
import type { P3, Sdf, Shape } from "./sdf";
import { clamp, march } from "./sdf";

const SIZE = 1.42; // side of the sticker's picture, in body units
const CY = 0.76; // height of its middle
const N = 96; // cells a side
const SMOOTH = 40;

/** Distance of every pixel from the sticker's edge, in pixels; 0 outside it. */
function inward(alpha: Uint8ClampedArray, S: number) {
  const dist = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) dist[i] = alpha[i * 4 + 3] > 128 ? 1e6 : 0;
  for (const dir of [1, -1])
    for (let j = 0; j < S * S; j++) {
      const i = dir > 0 ? j : S * S - 1 - j,
        x = i % S;
      for (const [dx, dy] of [
        [-1, 0],
        [0, -1],
        [-1, -1],
        [1, -1],
      ]) {
        const n = i + dir * (dx + dy * S),
          nx = x + dir * dx;
        const there = n >= 0 && n < S * S && nx >= 0 && nx < S ? dist[n] : 0;
        dist[i] = Math.min(dist[i], there + (dx && dy ? Math.SQRT2 : 1));
      }
    }
  return dist;
}

export function stickerShape(art: HTMLCanvasElement, keycap: Sdf) {
  const S = art.width;
  const dist = inward(art.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, S, S).data, S);
  const W = N + 1;
  const at = (i: number) => (i / N - 0.5) * SIZE;
  // Depth of the keycap under each grid point, evened out so that the dish does not crease the sticker.
  let z = new Float32Array(W * W);
  for (let j = 0; j < W; j++)
    for (let i = 0; i < W; i++)
      z[j * W + i] = march(keycap, [clamp(at(i), -0.66, 0.66), clamp(CY + at(j), 0.2, 1.2), 1.8], [0, 0, -1])[2];
  const raw = z.slice();
  for (let pass = 0; pass < SMOOTH; pass++) {
    const next = z.slice();
    for (let j = 1; j < N; j++)
      for (let i = 1; i < N; i++) {
        const k = j * W + i;
        next[k] = Math.max(raw[k], (z[k - 1] + z[k + 1] + z[k - W] + z[k + W]) / 4);
      }
    z = next;
  }
  const position = new Float32Array(W * W * 3),
    uv = new Float32Array(W * W * 2),
    covered = new Uint8Array(W * W),
    index: number[] = [];
  const points: P3[] = [];
  for (let j = 0; j < W; j++)
    for (let i = 0; i < W; i++) {
      const [u, v] = [i / N, j / N];
      const d = (dist[Math.min(S - 1, Math.round((1 - v) * S)) * S + Math.min(S - 1, Math.round(u * S))] * SIZE) / S;
      const e = Math.min(1, d / 0.11);
      const k = j * W + i;
      z[k] += 0.025 + 0.14 * Math.sqrt(1 - (1 - e) ** 2) + 0.05 * Math.min(1, d / 0.5);
      position.set([at(i), CY + at(j), z[k]], k * 3);
      uv.set([u, v], k * 2);
      if (d > 0) {
        covered[k] = 1;
        points.push([at(i), CY + at(j), z[k]]);
      }
    }
  // Only the cells with something of the sticker in them.
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const a = j * W + i;
      let any = false;
      for (let y = Math.max(0, j - 1); y <= Math.min(N, j + 2) && !any; y++)
        for (let x = Math.max(0, i - 1); x <= Math.min(N, i + 2) && !any; x++) any = !!covered[y * W + x];
      if (any) index.push(a, a + 1, a + W + 1, a, a + W + 1, a + W);
    }
  const shape: Shape = {
    attrs: {
      position: { data: position, size: 3 },
      normal: { data: new Float32Array(position.length), size: 3 },
      uv: { data: uv, size: 2 },
      aLimb: { data: new Float32Array(position.length), size: 3 },
    },
    index: new Uint32Array(index),
  };
  return {
    shape,
    /** Points of the body that the sticker covers. */
    points,
    /** How far forward the sticker reaches at a point of the body's front, or null where there is none of it. */
    front(x: number, y: number) {
      const i = Math.round((x / SIZE + 0.5) * N),
        j = Math.round(((y - CY) / SIZE + 0.5) * N);
      return i >= 0 && i <= N && j >= 0 && j <= N && covered[j * W + i] ? z[j * W + i] : null;
    },
  };
}
