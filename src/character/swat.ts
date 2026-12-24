// The cat's small ways of blocking, striking back and sulking. Paws stay at their own size, close to the body.
import type { Pose } from "./rig";
import { clamp, lerp, smooth } from "./sdf";

/** The three counters, in the order they come up: cat punch, "hmph", flailing paws. */
export const SWATS = ["punch", "hmph", "flail"] as const;
export type Swat = (typeof SWATS)[number];
export const SWAT_S: Record<Swat | "block", number> = { punch: 0.75, hmph: 0.85, flail: 0.9, block: 0.8 };

const { sin, PI, max } = Math;
const bump = (t: number, from: number, to: number) => sin(PI * clamp((t - from) / (to - from)));

// `k` 0 leaves the paw where the motion has it, 1 takes it to the spot on the body.
function paw(p: Pose, s: number, x: number, y: number, z: number, k: number) {
  const S = s < 0 ? "L" : "R";
  p[`h${S}x`] = lerp(p[`h${S}x`], s * x, k);
  p[`h${S}y`] = lerp(p[`h${S}y`], y, k);
  p[`h${S}z`] = lerp(p[`h${S}z`], z, k);
  p[`hb${S}`] = lerp(p[`hb${S}`], 1, k);
}

// Puffed cheeks and a glare. The body swells a little, as the cheeks cannot by themselves.
function pout(p: Pose, k: number, calm: boolean) {
  p.blush = max(p.blush, k);
  p.mouth = lerp(p.mouth, 0, k);
  p.happy *= 1 - k;
  p.brow = max(p.brow, k);
  p.browA = lerp(p.browA, 1, k);
  p.earL = lerp(p.earL, -0.8, k);
  p.earR = lerp(p.earR, -0.8, k);
  if (calm) return;
  p.puff = max(p.puff, 0.14 * k);
  p.sq -= 0.05 * k;
}

/** A block or a counter, `t` seconds in; `side` is where the blow came from. With less motion only face and head move. */
export function swat(p: Pose, kind: Swat | "block", t: number, side: number, calm: boolean) {
  const end = SWAT_S[kind];
  const k = smooth(0, 0.08, t) * smooth(end, end - 0.18, t);
  if (k <= 0) return;
  const hands = calm ? 0 : k;
  if (kind === "block") {
    // Both paws over the face, then down a little to peek over them.
    const peek = smooth(0.32, 0.46, t);
    for (const s of [-1, 1]) paw(p, s, 0.34 + peek * 0.1, 0.95 - peek * (s === side ? 0.27 : 0.17), 1.28, hands);
    p.happy *= 1 - k;
    p.squint = max(p.squint, k * (1 - peek));
    p.lid = lerp(p.lid, 0.15, k * peek);
    p.ly = lerp(p.ly, 0.4, k * peek);
    p.earL = p.earR = lerp(p.earL, -0.6, k);
  } else if (kind === "punch") {
    pout(p, k, calm);
    const tap = bump(t, 0.12, 0.3) + bump(t, 0.34, 0.54);
    paw(p, side, lerp(0.42, 0.24, tap), 0.68 + tap * 0.14, 1.18 + tap * 0.27, hands);
  } else if (kind === "hmph") {
    const tap = bump(t, 0.06, 0.28);
    paw(p, side, lerp(0.42, 0.24, tap), 0.62 + tap * 0.2, 1.15 + tap * 0.3, hands * smooth(0.42, 0.28, t));
    // Then the head snaps away, chin up and eyes shut.
    const away = smooth(0.28, 0.38, t) * k;
    p.yaw -= side * 0.7 * away;
    p.pitch -= 0.1 * away;
    p.lid = lerp(p.lid, 1, away);
    p.mouth = lerp(p.mouth, 0, away);
    p.blush = max(p.blush, away);
    p.happy *= 1 - k;
  } else {
    // Eyes squeezed shut and a flurry of paws, then a breath.
    const go = smooth(0.62, 0.5, t);
    for (const s of [-1, 1]) {
      const wave = sin(t * 34 + (s * PI) / 2);
      paw(p, s, 0.38, 0.72 + wave * 0.11, 1.25 + wave * 0.16, hands * go);
    }
    p.squint = max(p.squint, k * go);
    p.happy *= 1 - k;
    p.mouth = lerp(p.mouth, 0.3, k * (1 - go));
    p.lid = lerp(p.lid, 0.6, k * (1 - go));
    if (!calm) p.sq += bump(t, 0.56, end) * 0.07;
  }
}

/** Sitting with puffed cheeks and glaring, for as long as the grudge lasts. */
export function sulk(p: Pose, t: number, calm: boolean) {
  pout(p, smooth(0, 0.25, t), calm);
  p.lid = 0.45;
  p.lx = p.ly = 0;
  p.tailUp = 1;
  p.wag = sin(t * 5) * 0.6;
  if (calm) return;
  for (const s of [-1, 1]) paw(p, s, 0.36, 0.42, 1.18, smooth(0, 0.25, t));
}
