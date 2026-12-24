// Every motion is a function that fills a pose. `c` carries time, key hits and helpers.
// Rule for all typing motions: the strike is at full reach within about 35 ms of the key press.
import { Vector3 } from "three";
import type { CharId } from "./chars";
import type { Fx } from "./fx";
import type { Keyboard } from "./keyboard";
import { KB, PITCH } from "./props";
import { LEG, REST, type Character, type Pose } from "./rig";
import { clamp, lerp, smooth } from "./sdf";
import { BOILING, HOT, WARM } from "./mood";

export type Group =
  "idle" | "paused" | "slow" | "normal" | "fast" | "pant" | "collapse" | "party" | "greet" | "hurt" | "blown" | "held";
/** Screen edges with nothing beyond them: how far each is from the middle of the box, in world units. */
export type Walls = Partial<Record<"left" | "right" | "top" | "bottom", number>>;
export interface Cue {
  ch: Character;
  kb: Keyboard;
  fx: Fx;
  walls: Walls;
  calm: boolean; // reduced motion
  clock: number; // seconds since the start, for what goes on across motions
  look: { x: number; y: number };
  t: number; // seconds since the motion started
  dt: number;
  hits: number; // keys since the motion started
  ht: number; // seconds since the last key, then since the last one on the left and on the right
  tL: number;
  tR: number;
  side: number; // -1 or 1, changes with every key
  rate: number; // keys per second
  hitNow: boolean;
  m: { a?: number; v?: number; p?: number; touch?: number }; // scratch values of the motion
  shake(k: number): void;
  every(seconds: number): boolean;
  pass(at: number, u: number): boolean;
}
export interface Motion {
  bare?: boolean; // no keyboard in front of it
  afloat?: boolean; // off the ground: no shadow under it
  sunk?: number; // the ground is brought down to the bottom edge of the screen, and this much further
  group: Group;
  on?: boolean; // stands on the keyboard
  tall?: number; // needs more headroom in the picture
  dur?: number;
  asleep?: boolean; // input wakes it
  bed?: boolean; // dozes off as it is: sleep does not take over
  deaf?: boolean; // keys do not go down on the keyboard
  alone?: boolean; // done by itself at an edge: the edge pose does not take over until it is over
  solid?: boolean; // the screen's edge at its side (`m.v`) is a wall it cannot go past, and touches by `m.touch`
  fn(p: Pose, c: Cue): void;
  key?(c: Cue): number; // which key goes down
  hit?(c: Cue): void;
  exit?(c: Cue): void;
}
type Side = "L" | "R";

const { sin, cos, abs, PI, max, min, floor } = Math;
const T = KB.top,
  rnd = (a = 1) => (Math.random() - 0.5) * 2 * a;
// 1 right after a press, then back to 0.
const strike = (t: number, hold = 0.07, out = 0.22) => (t < 0.035 ? smooth(-0.02, 0.035, t) : 1 - smooth(hold, out, t));
const bump = (u: number) => sin(PI * clamp(u));
const vec = new Vector3();
// Turns the body on the spot, the feet going round with it.
const turn = (p: Pose, a: number) => {
  p.yaw += a;
  const C = cos(a),
    S = sin(a);
  for (const s of ["L", "R"] as const) {
    const [x, z] = [p[`f${s}x`], p[`f${s}z`]];
    p[`f${s}x`] = x * C + z * S;
    p[`f${s}z`] = z * C - x * S;
    p[`f${s}w`] += a;
  }
};

export const sit = (p: Pose, k = 1, y = 0) => {
  p.y = lerp(p.y, y - 0.28, k);
  for (const s of ["L", "R"] as const) {
    const m = s === "L" ? -1 : 1;
    p[`f${s}x`] = lerp(p[`f${s}x`], m * 0.7, k);
    p[`f${s}y`] = lerp(p[`f${s}y`], y + 0.1, k);
    p[`f${s}z`] = lerp(p[`f${s}z`], 0.95, k);
    p[`f${s}p`] = lerp(0, -0.8, k);
    p[`f${s}w`] = m * lerp(0.22, 0.6, k);
  }
};
export const stand = (p: Pose, y: number) => {
  p.y += y;
  p.fLy += y;
  p.fRy += y;
};
const under = (p: Pose) => {
  p.kz = 0.14;
  p.fLz = p.fRz = 0.06;
  stand(p, T - 0.03);
};
// Moves the body sideways, the feet with it.
const at = (p: Pose, x: number) => {
  p.x = x;
  p.fLx += x;
  p.fRx += x;
};
export const hand = (p: Pose, s: Side, x: number, y: number, z: number, b = 0) => {
  p[`h${s}x`] = x;
  p[`h${s}y`] = y;
  p[`h${s}z`] = z;
  p[`hb${s}`] = b;
};
const breathe = (p: Pose, t: number, k = 1) => {
  p.sq += sin(t * 2.2) * 0.022 * k;
  p.hLx -= sin(t * 2.2 - 0.6) * 0.03 * k;
  p.hRx += sin(t * 2.2 - 0.6) * 0.03 * k;
};
const fierce = (p: Pose) => {
  p.brow = 1;
  p.browA = 1;
  p.mouth = 0.45;
};
// Sat with its back against the side `d`, facing the open screen with its legs out; `k` 0 is standing there.
const lean = (p: Pose, c: Cue, d: number, k = 1) => {
  sit(p, k);
  p.x = d * (((d < 0 ? c.walls.left : c.walls.right) ?? 1.5) - 1.02); // as in `wall`
  p.yaw = -d * 0.7 * k;
  p.roll = d * 0.12 * k;
  p.sq = sin(c.clock * 1.6) * 0.025 - 0.04 * k;
  for (const s of ["L", "R"] as const) {
    const m = s === "L" ? -1 : 1;
    p[`f${s}x`] = p.x + lerp(m * 0.42, -d * 0.62 + m * 0.4, k);
    p[`f${s}z`] = lerp(0.05, 0.75 + m * d * 0.25, k);
    p[`f${s}y`] -= 0.08 * k;
    p[`f${s}p`] += 0.35 * k;
    p[`f${s}w`] -= d * 0.75 * k;
    hand(p, s, m * lerp(0.95, 1.05, k), lerp(0.34, 0.45, k), lerp(0.16, 0.5, k), 1);
  }
};
// One of the things it does by itself against a side or in a lower corner (`wander` in show.ts). `v` is the side.
const aside = (dur: number, fn: (p: Pose, c: Cue, d: number, t: number) => void): Motion => ({
  group: "idle",
  bare: true,
  alone: true,
  dur,
  fn: (p, c) => fn(p, c, c.m.v ?? 1, c.t),
});
// 0 to 1 over the first `in_` seconds of a motion that lasts `dur`, back to 0 over its last ones.
const held = (t: number, dur: number, in_ = 0.8) => smooth(0, in_, t) * smooth(dur, dur - in_, t);
// The keyboard lies on the head and follows it. Held any higher, the arms would stretch into tubes.
const onHead = (p: Pose, c: Cue, lift = 0) => {
  const top = c.ch.headTop();
  p.kx = top.x;
  p.ky = top.y + lift;
  p.kz = top.z;
  p.kp = 0.33;
  const C = cos(p.yaw);
  const S = sin(p.yaw);
  hand(p, "L", p.kx - 0.97 * C, p.ky + 0.02 - p.kr * 0.95, p.kz + 0.2 + 0.97 * S);
  hand(p, "R", p.kx + 0.97 * C, p.ky + 0.02 + p.kr * 0.95, p.kz + 0.2 - 0.97 * S);
  p.earL = p.earR = -1;
};
// Caps burst out to the sides so that the face stays visible.
export const throwCaps = (c: Cue, n: number, k = 1) => {
  if (c.calm) return;
  for (let i = 0; i < n; i++) {
    let j = (Math.random() * 13) | 0;
    if (j === 11 && Math.random() < 0.7) j = 4;
    const s = Math.sign(c.kb.keys[j].slot.x) || (Math.random() < 0.5 ? -1 : 1);
    c.kb.fly(
      j,
      vec.set(s * (1.5 + Math.random() * 1.6) * k, (3.4 + Math.random() * 2.6) * k, rnd(0.7) * k),
      0.55 + Math.random() * 0.45,
    );
  }
};
const splash = (c: Cue, x: number, z: number, y = T) => {
  c.fx.hit(x + c.side * 0.45, y, z + 0.2, 2);
};

// Tips the body over with its base sliding away, until it lies on the floor. d: 1 = right or forwards.
export const topple = (p: Pose, th: number, how: "roll" | "pitch", d: number) => {
  p[how] += how === "roll" ? -d * th : d * th;
  p.y += 0.94 * sin(min(th, PI / 2)) - LEG * smooth(0, 0.6, th);
  p.fb = smooth(0.02, 0.3, th);
};
// Rolls it over into the KO's lying pose: however it went down, in the end it is flat out on the floor.
export const flat = (p: Pose, c: Cue, k = 1) => {
  if (k <= 0) return;
  const q = { ...REST };
  MOTIONS.down.fn(q, { ...c, t: 4 + (c.clock % 1.1), pass: () => false });
  for (const key of Object.keys(q) as (keyof Pose)[]) if (key !== "soot") p[key] = lerp(p[key], q[key], k);
};
// Height of something dropped from the air: two bounces, the second one small.
const bounces = (u: number, h: number) => h * bump(u / 0.38) * (u < 0.38 ? 1 : 0) + h * 0.3 * bump((u - 0.38) / 0.24);
// 0 to 1 like a falling tree, at 1 from `to` on.
const fall = (t: number, from: number, to: number) => clamp((t - from) / (to - from)) ** 2.4;
export const crash = (c: Cue, x: number, z: number, k = 1) => {
  c.fx.dust(x, 0, z, 14, 1.5 * k);
  c.ch.kick("s", -5 * k);
  c.ch.kick("belly", 3 * k);
  c.shake(0.11 * k);
};
// Worn out: heavy breath, sweat and a face without hope.
const spent = (p: Pose, c: Cue, b = sin(c.t * 5)) => {
  p.hot = max(p.hot, 0.75 * smooth(9, 2, c.t));
  p.sq += b * 0.035;
  p.mouth = 0.55 + b * 0.2;
  p.tongue = 1;
  p.brow = 1;
  p.browA = -1;
  p.earL = p.earR = -0.5;
  p.tailUp = -0.6;
};
export const headPoint = (c: Cue, x = 0) => {
  const h = c.ch.headTop();
  h.x += x;
  return h;
};

/**
 * What the rage gauge (0 to 100) does on top of every working motion, each character in its own way. It never
 * moves a strike away from its key press.
 */
export function wear(p: Pose, c: Cue, heat: number, steaming: number, hush = 0) {
  const a = smooth(WARM - 6, WARM, heat); // sweating
  const b = smooth(HOT - 6, HOT, heat); // huffing
  const d = smooth(BOILING - 3, BOILING, heat) * (1 - hush); // about to burst, unless the keys have stopped short
  p.hot = max(p.hot, a * 0.3 + b * 0.3 + d * 0.4);
  if (!a) return;
  const who = c.ch.id as CharId;
  if (a > 0.5 && b < 0.5) {
    // Holding out: the duck lifts its chin, the puppy beams, the cat taps its tail.
    if (who === "duck") {
      p.lid = max(p.lid, 0.45);
      p.bz -= 0.1;
    } else if (who === "dog") {
      p.tongue = max(p.tongue, 0.7);
      p.mouth = max(p.mouth, 0.45);
    } else p.lid = max(p.lid, 0.3);
  }
  if (who === "cat") {
    p.wag = (sin(c.clock * 9) > 0 ? 1 : -1) * (0.5 + b * 0.5) * a;
    p.tailUp = max(p.tailUp, b);
    if (b > 0.5) p.earL = p.earR = -0.9;
  }
  if (b > 0.5) {
    p.happy = 0;
    p.brow = 1;
    p.browA = who === "dog" ? -1 : 1;
    p.mouth = max(p.mouth, 0.3 + abs(sin(c.clock * 8)) * 0.4);
    p.tongue = who === "dog" ? 1 : p.tongue;
  }
  if (d > 0.5) {
    p.happy = 0;
    p.puff = max(p.puff, 0.55 * d * (c.calm ? 0.3 : 1));
    p.mouth = max(p.mouth, 0.6);
    if (who === "dog") p.swirl = 1;
    else if (who === "duck") p.squint = 1;
    else {
      p.lid = 0.15;
      p.open = 0.8;
      p.lx = p.ly = 0;
    }
  }
  if (c.calm) return;
  // Huffing: heaving, and harder on the keys.
  p.sq += abs(sin(c.clock * 7)) * -0.05 * b;
  p.bz += 0.1 * b;
  // Trembling.
  p.x += sin(c.clock * 61) * 0.028 * d;
  p.roll += sin(c.clock * 47) * 0.025 * d;
  if (c.hitNow) {
    c.ch.kick("s", -2.4 * b);
    c.ch.kick("rip", 1.6 * b);
    if (b > 0.5) c.fx.hit(c.side * 0.5, T, 1.5, 2);
  }
  if (c.every(lerp(0.55, 0.2, b))) c.fx.sweat(c.ch.bodyPoint(0, 1.3, 0.2), 0.7 + 0.5 * b);
  if (b > 0.5 && steaming > 0) {
    // The duck whistles like a kettle, out of both sides.
    if (who === "duck") {
      if (c.every(lerp(0.2, 0.07, d)))
        for (const s of [-1, 1]) c.fx.steam(c.ch.bodyPoint(s * 0.75, 1.2, 0), (0.7 + d * 0.4) * steaming, s);
    } else if (c.every(lerp(0.35, 0.12, d))) c.fx.steam(headPoint(c, rnd(0.4)), (0.8 + d * 0.4) * steaming);
    if (c.every(0.9)) c.fx.breath(c.ch.bodyPoint(0, 0.6, 1.2));
  }
}

// The wall games are written for a wall on the right; on the left the whole pose is mirrored.
const mirror = (p: Pose) => {
  for (const k of ["x", "yaw", "roll", "fy", "fz", "bx", "tw", "lx", "wag", "kx", "kw", "kr"] as const) p[k] = -p[k];
  [p.hLx, p.hRx] = [-p.hRx, -p.hLx];
  [p.fLx, p.fRx] = [-p.fRx, -p.fLx];
  [p.fLw, p.fRw] = [-p.fRw, -p.fLw];
  for (const k of ["y", "z"] as const) {
    [p[`hL${k}`], p[`hR${k}`]] = [p[`hR${k}`], p[`hL${k}`]];
    [p[`fL${k}`], p[`fR${k}`]] = [p[`fR${k}`], p[`fL${k}`]];
  }
  [p.hbL, p.hbR] = [p.hbR, p.hbL];
  [p.fLp, p.fRp] = [p.fRp, p.fLp];
  [p.earL, p.earR] = [p.earR, p.earL];
};
// `W` is how far the screen's edge is from the middle of the box, `far` how far it may go from the wall.
type WallFn = (p: Pose, c: Cue, W: number, t: number, far: number, d: number) => void;
const atWall = (fn: WallFn) => (p: Pose, c: Cue) => {
  const d = c.m.v ?? 1;
  const W = (d < 0 ? c.walls.left : c.walls.right) ?? 1.5;
  fn(p, c, W, c.t, c.m.p === undefined ? 1.3 : abs(c.m.p - (c.m.a ?? 0)), d);
  if (d < 0) mirror(p);
};
const wallPlay = (dur: number, fn: WallFn): Motion => ({
  group: "idle",
  bare: true,
  alone: true,
  solid: true,
  dur,
  fn: atWall(fn),
});
// The one that goes past the edge on purpose.
const peekOut = (dur: number, fn: WallFn): Motion => ({ ...wallPlay(dur, fn), solid: false });
// Stands there, the feet under it.
const upright = (p: Pose, x: number, y = 0) => {
  at(p, x);
  stand(p, y);
};
// Sat with its back to the wall as `lean` has it, `k` 0 standing.
const rested = (p: Pose, c: Cue, W: number, k: number) => lean(p, { ...c, walls: { right: W } }, 1, k);
// A paw against the wall, or anywhere else on the stage.
const paw = (p: Pose, s: Side, k: number, x: number, y: number, z: number) => {
  const m = s === "L" ? -1 : 1;
  // From where it hangs beside the body, roughly, to the place on the stage.
  p[`h${s}x`] = lerp(p.x + m * 1.15 * cos(p.yaw), x, k);
  p[`h${s}y`] = lerp(p.y + 0.7, y, k);
  p[`h${s}z`] = lerp(0.16 - m * 1.15 * sin(p.yaw), z, k);
  p[`hb${s}`] = 0;
};
// A foot at a place on the stage, `w` and `q` which way it points and tips.
const step = (p: Pose, s: Side, k: number, x: number, y: number, z: number, w: number, q: number) => {
  p[`f${s}x`] = lerp(p[`f${s}x`], x, k);
  p[`f${s}y`] = lerp(p[`f${s}y`], y, k);
  p[`f${s}z`] = lerp(p[`f${s}z`], z, k);
  p[`f${s}w`] = lerp(p[`f${s}w`], w, k);
  p[`f${s}p`] = lerp(p[`f${s}p`], q, k);
};

/** While it hangs by one paw: keys typed now are answered up there first. */
export const HANGING: [number, number] = [1.2, 6.6];
/** For this long it types hanging, then it comes down. */
export const HANG_TYPE = 0.75;
const HIGH = 1.05;
// Hung by the wall-side paw, `up` 0 on the floor and 1 up there.
const hung = (p: Pose, c: Cue, W: number, up: number, k: number) => {
  const t = c.calm ? 0 : c.clock;
  const sway = sin(t * 2.3);
  upright(p, W - lerp(1.02, 1.22, up) + sway * 0.04 * up, HIGH * up);
  p.yaw = -0.2;
  p.roll = -0.2 * up + sway * 0.07 * up;
  p.sq += 0.13 * up + sin(t * 4.6) * 0.015;
  paw(p, "R", k, W, HIGH * up + 2.45, 0.3);
  for (const s of ["L", "R"] as const) {
    const m = s === "L" ? -1 : 1;
    p[`f${s}y`] += (max(0, sin(t * 3.1 + m * 1.4)) * 0.2 - 0.08) * up;
    p[`f${s}x`] += sway * 0.12 * up;
  }
  p.tailUp = -0.5 * up;
  p.wag = sway * 0.6;
};

const defs = {
  // The gauge filled: rest.ts moves the character while this one stands.
  blown: { group: "blown", deaf: true, tall: 0.5, fn() {} },

  // Picked up over the desktop: off the ground and the keyboard, legs kicking and arms flailing.
  held: {
    group: "held",
    deaf: true,
    tall: 0.4,
    fn(p, c) {
      const k = smooth(0, 0.2, c.t);
      const t = c.calm ? 0 : c.t;
      p.y += 0.42 * k;
      p.sq -= 0.06 * k; // stretched out by its own weight
      p.roll = sin(t * 6) * 0.12;
      for (const s of ["L", "R"] as const) {
        const m = s === "L" ? -1 : 1;
        const kick = sin(t * 15 + (m * PI) / 2);
        p[`f${s}y`] += (0.34 + kick * 0.16) * k;
        p[`f${s}z`] += kick * 0.22 * k;
        hand(p, s, m * 1.15, 1.05 + sin(t * 18 + m) * 0.28, 0.45, 1);
      }
      p.brow = 1;
      p.browA = -1;
      p.open = 1.15;
      p.mouth = 0.65;
      p.earL = p.earR = -0.6;
      p.tailUp = -0.5;
      p.wag = sin(t * 12) * 0.7;
    },
  },

  // ───────── put against an edge of the screen (over the desktop only; `settle` in show.ts). `v` is the side.
  wall: {
    group: "idle",
    bare: true,
    fn(p, c) {
      const d = c.m.v ?? 1;
      const wall = (d < 0 ? c.walls.left : c.walls.right) ?? 1.5;
      // Sits with its back against it, legs stretched out, then slips half out of sight and peeps back in.
      const u = c.calm ? 0 : c.t % 16;
      const hide = smooth(8, 9, u) * smooth(15.4, 14.6, u);
      const out = bump((u - 10.4) / 1.5) + bump((u - 12.8) / 1.5);
      const rest = 1 - hide;
      const t = c.calm ? 0 : c.clock;
      sit(p, rest);
      p.x = d * (wall - 1.02 + hide * (1.32 - out * 0.75));
      p.yaw = -d * lerp(0.75, 0.35, hide);
      p.roll = d * (0.13 * rest + 0.3 * hide * (0.4 + out));
      p.sq = sin(t * 1.6) * 0.025 - 0.05 * rest;
      p.bx = sin(t * 0.8) * 0.03 * rest;
      hand(p, "L", lerp(-0.95, -1.1, hide), lerp(0.12, 0.6, hide), lerp(0.5, 0.6, hide), 1);
      hand(p, "R", lerp(0.95, 1.1, hide), lerp(0.12, 0.6, hide), lerp(0.5, 0.6, hide), 1);
      // The feet lie where the body faces, one tapping now and then.
      for (const s of ["L", "R"] as const) {
        const m = s === "L" ? -1 : 1;
        p[`f${s}x`] = p.x + lerp(m * 0.42, -d * 0.62 + m * 0.4, rest);
        p[`f${s}z`] = lerp(0.05, 0.75 + m * d * 0.25, rest);
        p[`f${s}y`] -= 0.08 * rest;
        p[`f${s}p`] += 0.35 * rest;
        p[`f${s}w`] -= d * 0.75 * rest;
      }
      p[d < 0 ? "fRp" : "fLp"] += max(0, sin(t * 4)) * 0.3 * rest * smooth(0.2, 0.5, sin(t * 0.6));
      p.lid = 0.2 * rest;
      p.lx = -d * 0.9 * hide + c.look.x * 0.6 * rest;
      p.ly = c.look.y * 0.5 * rest;
      p.open = 1 + out * 0.15;
      p.mouth = 0.14 + out * 0.3;
    },
  },
  // Wedged into a lower corner, squeezed out of shape, and soon asleep there.
  corner: {
    group: "idle",
    bare: true,
    bed: true,
    sunk: 0.45,
    fn(p, c) {
      const d = c.m.v ?? 1;
      const t = c.t;
      const k = c.calm ? 1 : smooth(0, 0.9, t);
      const asleep = smooth(3, 4.5, t);
      const b = c.calm ? 0 : sin(t * 1.35);
      // Wriggles in deeper before it dozes off.
      const wriggle = c.calm ? 0 : sin(t * 13) * bump((t - 1.3) / 0.9);
      sit(p, k);
      p.x = d * ((d < 0 ? c.walls.left : c.walls.right) ?? 1.5) - d * 1.02;
      p.roll = d * (0.2 * k + wriggle * 0.06);
      p.yaw = -d * 0.3 * k;
      p.sq = -0.24 * k + b * 0.035 + wriggle * 0.04;
      p.bx = d * 0.28 * k;
      for (const s of ["L", "R"] as const) {
        const m = s === "L" ? -1 : 1;
        p[`f${s}x`] = p.x + m * 0.5 - d * 0.3;
        p[`f${s}y`] -= 0.09 * k;
        p[`f${s}z`] += 0.3 * k;
        p[`f${s}p`] += 0.5 * k;
        hand(p, s, m * 0.8, 0.35, 0.85, 1);
      }
      p.lid = 0.45 * k + 0.25 * asleep;
      p.open = t > 4.2 ? 0 : 1;
      p.squint = t < 2.3 && t > 1.3 ? 1 : 0;
      p.blush = 0.4 * k;
      p.mouth = 0.12 + 0.1 * b * asleep;
      p.earL = p.earR = -0.35 * k;
      p.tailUp = -0.4;
      if (t > 4.6 && c.every(1.5)) c.fx.snore(c.ch.bodyPoint(-d * 0.5, 1.4, 0.4));
    },
  },
  // What it does by itself at an edge now and then (`wander` in show.ts); `m.a` is where it stood, `m.p` how far it
  // goes, `m.v` which way. Over, it goes back to the edge pose.
  stroll: {
    group: "idle",
    bare: true,
    alone: true,
    dur: 9,
    fn(p, c) {
      const x0 = c.m.a ?? 0,
        d = c.m.v ?? 1,
        u = c.t / 9;
      const go = smooth(0.04, 0.38, u),
        back = smooth(0.62, 0.96, u);
      p.x = x0 + ((c.m.p ?? 0) - x0) * (go - back);
      // Faces where it walks, and to the front while it stops and looks about.
      const way = smooth(0, 0.08, u) * smooth(0.42, 0.34, u) - smooth(0.58, 0.66, u) * smooth(1, 0.92, u);
      const on = abs(way);
      const w = ((p.x - x0) * PI) / 0.4;
      p.yaw = d * way * 1.25;
      p.y += abs(sin(w)) * 0.05 * on;
      p.roll = sin(w) * 0.05 * on;
      p.sq = sin(c.clock * 2.2) * 0.02;
      for (const s of ["L", "R"] as const) {
        const m = s === "L" ? 1 : -1;
        p[`f${s}x`] = p.x + d * way * 0.34 * cos(w) * m;
        p[`f${s}y`] += max(0, sin(w) * m) * 0.15 * on;
        p[`f${s}w`] = p.yaw;
        hand(p, s, (s === "L" ? -1 : 1) * 0.95, 0.3, 0.2, 1);
      }
      const pause = smooth(0.4, 0.46, u) * smooth(0.6, 0.54, u);
      p.lx = sin(c.t * 3.1) * 0.9 * pause + c.look.x * (1 - pause) * 0.4;
      p.ly = c.look.y * 0.3;
      p.tw = p.lx * 0.4;
      p.mouth = 0.12;
      p.wag = sin(c.t * 5) * 0.4 * on;
    },
  },
  // Gets up and looks about.
  glance: {
    group: "idle",
    bare: true,
    alone: true,
    dur: 4.5,
    fn(p, c) {
      const u = c.t / 4.5,
        k = smooth(0, 0.15, u) * smooth(1, 0.85, u);
      at(p, c.m.a ?? 0);
      p.yaw = sin(u * PI * 3) * 0.7 * k;
      p.lx = sin(u * PI * 3) * 0.9 * k;
      p.ly = -0.1 * k;
      p.tw = p.lx * 0.4;
      p.sq = sin(c.clock * 2.2) * 0.02;
      p.earL = p.earR = 0.3 * k;
    },
  },
  reach: {
    group: "idle",
    bare: true,
    alone: true,
    dur: 2.4,
    fn(p, c) {
      at(p, c.m.a ?? 0);
      FIDGETS.stretch.fn(p, c.t / 2.4, c, 1);
    },
  },
  bounce: {
    group: "idle",
    bare: true,
    alone: true,
    dur: 1.5,
    fn(p, c) {
      at(p, c.m.a ?? 0);
      FIDGETS.hop.fn(p, c.t / 1.5, c, 1);
    },
  },
  hang: {
    group: "idle",
    bare: true,
    afloat: true,
    fn(p, c) {
      const t = c.calm ? 0 : c.clock;
      // Hands stay on the edge, the rest of it dangling under them, the head too.
      const edge = 0.9 + (c.walls.top ?? 1.55);
      stand(p, edge - 2.4);
      const sway = sin(t * 2.1);
      p.roll = sway * 0.12;
      p.x = sway * 0.1;
      p.sq = 0.09 + sin(t * 4.2) * 0.02;
      for (const s of ["L", "R"] as const) {
        const m = s === "L" ? -1 : 1;
        hand(p, s, m * 0.95, edge, 0.35);
        p[`f${s}x`] += p.x * 1.8;
        p[`f${s}y`] += 0.04 + max(0, sin(t * 3.1 + m * 1.4)) * 0.14;
      }
      p.ly = sin(t * 0.7) > 0.3 ? -0.8 : 0.1;
      p.brow = 1;
      p.browA = -0.7;
      p.mouth = 0.25;
      p.tailUp = -0.6;
      p.wag = sway * 0.6;
    },
  },
  perch: {
    group: "idle",
    bare: true,
    sunk: 0.2,
    fn(p, c) {
      const t = c.calm ? 0 : c.clock;
      sit(p, 1);
      // The feet swing in front of the edge.
      for (const s of ["L", "R"] as const) {
        const swing = sin(t * 3.2 + (s === "L" ? 0 : PI));
        p[`f${s}y`] -= 0.3 - swing * 0.14;
        p[`f${s}z`] += 0.1 + swing * 0.28;
        p[`f${s}p`] = -0.2 + swing * 0.4;
      }
      p.bx = sin(t * 1.6) * 0.06;
      p.happy = sin(t * 0.8) > 0.5 ? 1 : 0;
      p.mouth = 0.14;
      p.tailUp = 0.3;
      p.wag = sin(t * 2) * 0.4;
      hand(p, "L", -1.2, 0.1, 0.35, 1);
      hand(p, "R", 1.2, 0.1, 0.35, 1);
    },
  },
  // An L in a lower corner, seen from the side: the wall up its back and its legs along the floor. After a while it
  // slides down into a lounge, paws behind its head and one foot up, and later sits up again.
  nook: {
    group: "idle",
    bare: true,
    sunk: 0.57,
    fn(p, c) {
      const d = c.m.v ?? 1;
      const wall = (d < 0 ? c.walls.left : c.walls.right) ?? 1.5;
      const t = c.calm ? 0 : c.t;
      const u = t % 26;
      const lie = smooth(10, 11.6, u) * smooth(25.6, 24, u);
      const b = sin(t * 1.6);
      // Looks over at you now and then, turning a little out of the profile.
      const see = smooth(4.5, 5.2, u) * smooth(8.6, 7.9, u) + smooth(16, 16.7, u) * smooth(20.5, 19.8, u);
      sit(p, 1);
      p.yaw = 0.13 - d * lerp(1.45, 0.85, see);
      p.pitch = lerp(-0.1, -0.38, lie);
      p.bz = lerp(-0.04, 0.2, lie) + b * 0.025;
      p.sq = lerp(0.07, -0.02, lie) + b * 0.03;
      p.x = d * (wall - lerp(1.08, 1.2, lie));
      p.y += lerp(0, -0.02, lie);
      for (const s of ["L", "R"] as const) {
        const m = s === "L" ? -1 : 1;
        const up = m * d > 0 ? lie : 0; // the foot nearer to you goes up and swings
        const tap = max(0, sin(t * 4 + m)) * smooth(0.3, 0.7, sin(t * 0.7 + m * 2));
        p[`f${s}x`] = p.x - d * lerp(1.34, 1.3, lie);
        p[`f${s}z`] = m * 0.44 * d;
        p[`f${s}y`] = 0.14 + tap * 0.14 + up * (0.5 + sin(t * 2.4) * 0.1);
        p[`f${s}w`] = -d * 1.45;
        p[`f${s}p`] = -0.95 + tap * 0.3 - up * 0.3;
        hand(p, s, m * lerp(1.16, 0.98, lie), lerp(0.42, 1.38, lie) + b * 0.02, lerp(0.55, -0.15, lie), 1);
      }
      p.lid = lerp(0.12, 0.45, lie);
      p.lx = lerp(c.look.x * 0.7, -d * 0.6, see);
      p.ly = c.look.y * 0.5 + 0.2 * lie;
      p.happy = see > 0.6 && lie > 0.5 ? 1 : 0;
      p.mouth = 0.14 + see * 0.18;
      p.tailUp = -0.2;
      p.wag = sin(t * 1.7) * 0.35 * (1 + see);
    },
  },
  // A ¬ in an upper corner, seen from the side: it stands up the wall, bends over under the ceiling and holds on to
  // it with both hands, its legs dangling down the wall.
  ceil: {
    group: "idle",
    bare: true,
    bed: true,
    afloat: true,
    fn(p, c) {
      const d = c.m.v ?? 1;
      const wall = (d < 0 ? c.walls.left : c.walls.right) ?? 1.5;
      const edge = 0.9 + (c.walls.top ?? 1.55);
      const t = c.calm ? 0 : c.clock;
      const sway = sin(t * 1.9);
      const u = t % 13;
      const see = smooth(6, 6.7, u) * smooth(10.4, 9.7, u);
      p.yaw = 0.13 - d * lerp(1.3, 0.8, see);
      p.pitch = 0.1 + sway * 0.035;
      p.bz = 0.62 + sway * 0.04;
      p.sq = 0.16 + sin(t * 3.8) * 0.02;
      p.x = d * (wall - 1.05);
      p.y = edge - 2.48;
      for (const s of ["L", "R"] as const) {
        const m = s === "L" ? -1 : 1;
        const kick = sin(t * 2.7 + m * 1.5);
        hand(p, s, p.x - d * 1.28, edge - 0.17, m * d * 0.6);
        p[`f${s}x`] = p.x + d * (0.68 + kick * 0.14);
        p[`f${s}y`] = p.y - 0.42 + max(0, kick) * 0.2;
        p[`f${s}z`] = m * d * 0.42;
        p[`f${s}w`] = -d * 1.45;
        p[`f${s}p`] = 0.45 + kick * 0.25;
      }
      p.lx = lerp(c.look.x * 0.6, -d * 0.5, see);
      p.ly = lerp(-0.1, 0.25, see);
      p.happy = see > 0.6 ? 1 : 0;
      p.brow = 1 - see;
      p.browA = -0.6;
      p.mouth = 0.2 + see * 0.2;
      p.tailUp = -0.6;
      p.wag = sway * 0.6;
      p.earL = p.earR = -0.3;
    },
  },
  // Sat there, turns its head slowly one way and the other.
  lookAbout: aside(8, (p, c, d, t) => {
    lean(p, c, d);
    const way = sin(t * 0.95) * held(t, 8, 1);
    p.tw = way * 0.7;
    p.yaw += way * 0.35;
    p.lx = way;
    p.ly = 0.15;
    p.earL = p.earR = 0.25;
    p.mouth = 0.14;
    p.wag = sin(t * 2) * 0.3;
  }),
  // Leans its head back and looks up, propped on its hands.
  lookUp: aside(6, (p, c, d, t) => {
    lean(p, c, d);
    const k = held(t, 6, 1.3);
    p.bz = -0.3 * k;
    p.pitch = -0.2 * k;
    p.ly = 1.3 * k;
    p.lx = sin(t * 1.1) * 0.45 * k;
    p.open = 1 + 0.15 * k;
    p.mouth = 0.12 + 0.3 * k;
    for (const s of ["L", "R"] as const) {
      const m = s === "L" ? -1 : 1;
      hand(p, s, m * lerp(1.05, 1.18, k), lerp(0.45, 0.36, k), lerp(0.5, 0.1, k), 1);
    }
  }),
  // The legs out in front go up and down, one and then the other.
  kick: aside(6, (p, c, d, t) => {
    lean(p, c, d);
    const k = held(t, 6, 0.6);
    for (const s of ["L", "R"] as const) {
      const up = max(0, sin(t * 5 + (s === "L" ? 0 : PI))) * k;
      p[`f${s}y`] += up * 0.42;
      p[`f${s}p`] -= up * 0.5;
    }
    p.bx = sin(t * 2.5) * 0.08 * k;
    p.bz = sin(t * 5) * 0.03 * k;
    p.happy = sin(t * 1.7) > 0.2 ? 1 : 0;
    p.mouth = 0.18 + abs(sin(t * 2.5)) * 0.14;
    p.wag = sin(t * 5) * 0.6;
  }),
  // A long stretch with its back to the side, arms and legs all the way out, and a shiver after.
  leanStretch: aside(5, (p, c, d, t) => {
    lean(p, c, d);
    const k = smooth(0.3, 1.3, t) * smooth(3.8, 3.1, t);
    p.sq += 0.17 * k;
    p.bz = -0.22 * k;
    p.pitch = -0.1 * k;
    for (const s of ["L", "R"] as const) {
      const m = s === "L" ? -1 : 1;
      hand(p, s, m * lerp(1.05, 1.2, k), lerp(0.45, 1.6, k), lerp(0.5, 0, k), 1);
      p[`f${s}z`] += 0.18 * k;
      p[`f${s}p`] += 0.3 * k;
    }
    p.squint = k > 0.7 ? 1 : 0;
    p.mouth = 0.14 + 0.6 * k;
    p.tw = sin(t * 40) * 0.25 * bump((t - 3.8) / 0.8);
  }),
  // Gets up, a hand on the side, and looks this way and that.
  peer: aside(7, (p, c, d, t) => {
    const k = held(t, 7);
    lean(p, c, d, 1 - k);
    p.roll += d * 0.09 * k;
    hand(p, d < 0 ? "L" : "R", d * lerp(1.05, 1.22, k), lerp(0.45, 1, k), lerp(0.5, 0.25, k), 1);
    const way = sin((t - 0.8) * 1.6) * k;
    p.tw = way * 0.65;
    p.yaw += way * 0.3;
    p.lx = way;
    p.ly = 0.7 * bump((t - 4.4) / 1.6);
    p.bz = -0.18 * bump((t - 4.4) / 1.6);
    p.earL = p.earR = 0.4 * k;
    p.open = 1 + 0.12 * k;
    p.mouth = 0.14;
    p.wag = sin(t * 3) * 0.4;
  }),
  // Draws its knees up and holds them, chin down, rocking; once it looks up over them.
  hug: aside(7.5, (p, c, d, t) => {
    lean(p, c, d);
    const k = held(t, 7.5);
    const up = bump((t - 3.6) / 2);
    p.yaw = -d * lerp(0.7, 0.35, k);
    for (const s of ["L", "R"] as const) {
      const m = s === "L" ? -1 : 1;
      p[`f${s}x`] = lerp(p[`f${s}x`], p.x + m * 0.3, k);
      p[`f${s}y`] = lerp(p[`f${s}y`], 0.24, k);
      p[`f${s}z`] = lerp(p[`f${s}z`], 0.9, k);
      p[`f${s}p`] = lerp(p[`f${s}p`], -0.25, k);
      hand(p, s, m * lerp(1.05, 0.62, k), lerp(0.45, 0.48, k), lerp(0.5, 1.15, k), 1);
    }
    p.sq -= 0.07 * k;
    p.bz = 0.2 * k - 0.34 * up;
    p.bx = sin(t * 1.8) * 0.09 * k;
    p.ly = -0.35 * k + 1.3 * up;
    p.lid = 0.35 * k * (1 - up);
    p.earL = p.earR = -0.3 * k * (1 - up);
    p.mouth = 0.12 + 0.15 * up;
  }),
  // Turns to the side and taps on it, puts an ear to it, and taps again.
  knock: aside(5.5, (p, c, d, t) => {
    lean(p, c, d);
    const k = held(t, 5.5, 0.6);
    p.yaw = lerp(-d * 0.7, d * 0.5, k);
    const AT = [0.9, 1.25, 1.6, 3.5, 3.85];
    const tap = AT.reduce((sum, at) => sum + bump((t - at) / 0.24), 0);
    hand(p, d < 0 ? "L" : "R", p.x + d * (0.82 + 0.3 * tap), 0.72, 0.62);
    const listen = smooth(2, 2.4, t) * smooth(3.3, 2.9, t);
    p.bx = d * (0.08 * k + 0.24 * listen);
    p.lid = 0.3 * listen;
    p.lx = d * 0.7 * k * (1 - listen);
    p.earL = p.earR = 0.6 * listen;
    p.mouth = 0.14 + 0.2 * min(1, tap);
    p.sq -= min(1, tap) * 0.03;
    if (AT.some((at) => c.pass(at + 0.12, t))) c.fx.hit(p.x + d * 1.15, 0.75, 0.62, 2);
  }),
  // Gets up, wriggles the stiffness out, and sits down again cross-legged, facing you.
  reseat: aside(9, (p, c, d, t) => {
    const up = smooth(0, 0.7, t) * smooth(3.3, 2.6, t);
    const cross = smooth(2.6, 3.4, t) * smooth(8.7, 7.9, t);
    lean(p, c, d, 1 - up);
    const wriggle = smooth(0.8, 1.1, t) * smooth(2.4, 2.1, t);
    p.tw = sin(t * 9) * 0.35 * wriggle;
    p.bx = sin(t * 9 + 1) * 0.09 * wriggle;
    p.happy = wriggle > 0.5 ? 1 : 0;
    p.yaw *= 1 - cross;
    p.roll = lerp(p.roll, sin(t * 1.5) * 0.05, cross);
    for (const s of ["L", "R"] as const) {
      const m = s === "L" ? -1 : 1;
      p[`h${s}y`] += 0.9 * bump((t - 0.9) / 1.4);
      p[`f${s}x`] = lerp(p[`f${s}x`], p.x - m * 0.24, cross);
      p[`f${s}z`] = lerp(p[`f${s}z`], 0.8 + m * 0.08, cross);
      p[`f${s}y`] = lerp(p[`f${s}y`], 0.1, cross);
      p[`f${s}p`] = lerp(p[`f${s}p`], -0.3, cross);
      p[`f${s}w`] = lerp(p[`f${s}w`], -m * 1.3, cross);
      p[`h${s}x`] = lerp(p[`h${s}x`], m * 0.62, cross);
      p[`h${s}y`] = lerp(p[`h${s}y`], 0.45, cross);
      p[`h${s}z`] = lerp(p[`h${s}z`], 0.95, cross);
    }
    p.lx = c.look.x * cross;
    p.ly = c.look.y * cross;
    p.mouth = 0.16;
    p.wag = sin(t * 4) * 0.4;
  }),
  // ───────── games with the wall at a side or in a lower corner (`wander` in show.ts). `v` is the side.
  // Scrabbles up the wall in three pulls, loses its grip and slides back down.
  wallClimb: wallPlay(6.5, (p, c, W, t, _far, d) => {
    const near = smooth(0, 0.6, t) * smooth(6, 5.3, t);
    const slide = clamp((t - 4.1) / 0.9) ** 2;
    const pull = smooth(1, 1.5, t) * 0.4 + smooth(1.9, 2.4, t) * 0.4 + smooth(2.8, 3.3, t) * 0.35;
    const h = pull * (1 - slide);
    const off = smooth(0.02, 0.3, h); // the feet have left the floor
    const busy = smooth(0.8, 1.1, t) * smooth(3.9, 3.5, t);
    const scrabble = sin(t * 9) * busy;
    c.m.touch = near * smooth(0.6, 1, t);
    rested(p, c, W, 1 - smooth(0, 0.5, t) * smooth(6.5, 5.6, t));
    const k = 1 - smooth(0, 0.5, t) * smooth(6.5, 5.6, t);
    if (k < 1) {
      const q = { ...REST };
      upright(q, W - lerp(1.02, 1.12, near), h);
      q.yaw = 1.25 * near;
      q.roll = -0.08 * near + scrabble * 0.04;
      q.sq = scrabble * 0.04 - bump((t - 5.05) / 0.45) * 0.2 + sin(c.clock * 2.2) * 0.02;
      for (const s of ["L", "R"] as const) {
        const m = s === "L" ? -1 : 1;
        paw(q, s, near * smooth(0.4, 0.9, t), W - 0.14, h + 1.45 + m * scrabble * 0.28, -m * 0.42);
        step(q, s, off, W - 0.3, h + 0.02 + max(0, m * scrabble) * 0.25, -m * 0.38, 1.3, -0.7);
      }
      for (const key of Object.keys(q) as (keyof Pose)[]) p[key] = lerp(q[key], p[key], k);
    }
    const falling = smooth(4.1, 4.35, t) * smooth(5.2, 5, t);
    p.brow = max(busy, falling);
    p.browA = busy - falling;
    p.hot = 0.6 * busy;
    p.mouth = 0.14 + 0.4 * busy * abs(scrabble) + 0.6 * falling;
    p.open = 1 + 0.2 * falling;
    p.lx = 0.8 * near;
    p.ly = 0.9 * busy - 0.5 * falling;
    p.earL = p.earR = -0.5 * max(busy, falling);
    p.wag = scrabble * 0.7;
    if (busy > 0.5 && c.every(0.4)) c.fx.sweat(c.ch.bodyPoint(0, 1.3, 0.2), 0.8);
    if (c.pass(5.05, t)) crash(c, d * (W - 1.1), 0.3, 0.45);
  }),
  // Takes a step back, leaps, kicks off the wall, turns over once in the air, lands and hops back.
  wallKick: wallPlay(4.6, (p, c, W, t, far, d) => {
    const x0 = W - 1.02;
    const from = x0 - min(0.45, far);
    const to = x0 - min(1.5, far);
    const leap = smooth(0.85, 1.15, t);
    const u = clamp((t - 1.38) / 0.85); // the flight
    const home = clamp((t - 3.1) / 1);
    const air = smooth(1.38, 1.55, t) * smooth(2.23, 2.05, t);
    const push = leap * smooth(1.5, 1.38, t);
    c.m.touch = push;
    const up = smooth(0, 0.45, t) * smooth(4.6, 4.2, t);
    const y = t < 1.38 ? 0.55 * leap + bump(leap) * 0.15 : 0.55 * (1 - u) + 0.75 * bump(u);
    const x = t < 1.38 ? lerp(lerp(x0, from, smooth(0.25, 0.75, t)), W - 1.08, leap) : lerp(W - 1.08, to, u);
    rested(p, c, W, 1 - up);
    const back = lerp(to, x0, smooth(0, 1, home));
    const hops = abs(sin(home * PI * 3)) * 0.22;
    if (up > 0) {
      const q = { ...REST };
      upright(q, t < 3.1 ? x : back, t < 3.1 ? y : hops);
      q.yaw = 1.1 * smooth(0.2, 0.6, t) * smooth(1.5, 1.38, t) + 0.8 * bump(home);
      q.roll = 0.32 * push;
      q.fz = u < 1 ? 2 * PI * smooth(0, 1, u) : 0;
      // Crouches before the leap and on the wall, and gives on landing.
      q.sq = -0.2 * bump((t - 0.6) / 0.4) - 0.22 * bump((t - 1.12) / 0.3) - 0.24 * bump((t - 2.2) / 0.4);
      for (const s of ["L", "R"] as const) {
        const m = s === "L" ? -1 : 1;
        step(q, s, push, W - 0.3, 0.42 + m * 0.2, -m * 0.3, 1.4, -1);
        // In the air the feet go over with it, tucked up.
        step(q, s, air, m * 0.42, 0.22, 0.2, m * 0.22, -0.3);
      }
      q.fb = air;
      const proud = smooth(2.45, 2.65, t) * smooth(3.15, 2.95, t);
      for (const s of ["L", "R"] as const) {
        const m = s === "L" ? -1 : 1;
        const rise = max(air * 0.6, proud);
        hand(q, s, m * lerp(1.22, 1.15, rise), lerp(0.34, 1.6, rise), 0.3, 1);
      }
      for (const key of Object.keys(q) as (keyof Pose)[]) p[key] = lerp(p[key], q[key], up);
      p.happy = proud > 0.5 ? 1 : 0;
      p.mouth = 0.14 + 0.45 * max(air, proud);
      p.brow = push;
      p.browA = push;
      p.open = 1 + 0.15 * air;
      p.lx = push;
      p.earL = p.earR = 0.4 * proud - 0.5 * air;
      p.wag = sin(t * 14) * 0.6 * proud;
    }
    if (c.pass(1.15, t)) {
      c.fx.dust(d * (W - 0.15), 0.6, 0.4, 8, 0.7);
      c.shake(0.04);
    }
    if (c.pass(2.23, t)) crash(c, d * to, 0.3, 0.5);
  }),
  // Jumps up, catches the wall high with one paw and dangles there.
  wallHang: wallPlay(8, (p, c, W, t) => {
    const up = t < HANGING[1] ? smooth(0.8, 1.15, t) : 1 - clamp((t - HANGING[1]) / 0.4) ** 2;
    hung(p, c, W, up, smooth(0.55, 1, t) * smooth(6.9, 6.6, t));
    c.m.touch = smooth(0.9, 1.2, t) * smooth(6.9, 6.6, t);
    const k = 1 - smooth(0, 0.45, t) * smooth(8, 7.3, t);
    if (k > 0) {
      const q = { ...p };
      rested(p, c, W, k);
      for (const key of Object.keys(q) as (keyof Pose)[]) p[key] = lerp(q[key], p[key], k);
    }
    p.sq += -0.18 * bump((t - 0.5) / 0.35) - 0.22 * bump((t - 6.95) / 0.45);
    const see = smooth(2.6, 3.2, t) * smooth(5.4, 4.8, t);
    p.lx = c.look.x * (1 - see) - 0.8 * see;
    p.ly = lerp(0.6, -0.7, see);
    p.happy = see > 0.5 && sin(t * 5) > 0 ? 1 : 0;
    p.mouth = 0.18 + see * 0.2;
    if (c.pass(7, t)) crash(c, 0, 0.3, 0.2);
  }),
  // Keys came while it hung: it taps them with its free paw up there, then drops to the keyboard.
  wallHangType: {
    group: "greet",
    solid: true,
    dur: HANG_TYPE + 0.35,
    fn: atWall((p, c, W, t) => {
      const down = clamp((t - HANG_TYPE) / 0.35) ** 2;
      hung(p, c, W, 1 - down, 1 - smooth(0, 0.6, down));
      c.m.touch = 1 - smooth(0, 0.6, down);
      // The keyboard is up there to meet the paw, and comes down with it.
      p.kx = lerp(W - 1.95, 0, down);
      p.ky = lerp(HIGH + 0.15, 0, down);
      p.kz = lerp(1.25, 1.42, down);
      p.ks = lerp(0.62, 1, down);
      paw(p, "L", 1 - down, p.x - 0.75, p.ky + 0.34 + 0.35 * (1 - strike(c.ht)), 1.3);
      p.ly = -0.8 * (1 - down);
      p.lx = -0.5 * (1 - down);
      p.mouth = 0.25;
      p.brow = 0.5;
    }),
  },
  // Cartwheels up into a handstand with its feet on the wall, holds it, and comes down dizzy.
  wallStand: wallPlay(7.2, (p, c, W, t, _far, d) => {
    const k = smooth(0.55, 1.35, t) * smooth(5.9, 5.1, t);
    const held = smooth(1.35, 1.8, t) * smooth(5.1, 4.7, t);
    const wobble = sin(t * 5.5) * 0.045 * held;
    c.m.touch = smooth(1.1, 1.5, t) * smooth(5.4, 5, t);
    const sitting = 1 - smooth(0, 0.45, t) * smooth(7.2, 6.4, t);
    rested(p, c, W, sitting);
    const q = { ...REST };
    // Over, it stands further from the wall than half way round, where it lies flat.
    upright(q, lerp(W - 1.02, W - 1.2, k) - bump(k) * 0.5, -0.1 * k + bump(k) * 0.12);
    q.fz = (PI - 0.35) * k + wobble;
    q.sq = sin(t * 4) * 0.02 * held;
    for (const s of ["L", "R"] as const) {
      const m = s === "L" ? -1 : 1;
      // The left arm and foot end up on the wall side.
      paw(q, s, smooth(0.45, 0.95, t) * smooth(6, 5.5, t), q.x - m * 0.9, 0.24, 0.45);
      const kick = sin(t * 3.4 + m * 1.6) * held;
      // The legs lean over to the wall together.
      step(q, s, k, m * 0.3 - 0.55 + kick * 0.08, -0.3 - max(0, kick) * 0.1, 0.05, m * 0.3, 0);
    }
    q.fb = k;
    for (const key of Object.keys(q) as (keyof Pose)[]) p[key] = lerp(q[key], p[key], sitting);
    const dizzy = smooth(5.9, 6.1, t) * smooth(6.9, 6.6, t);
    p.hot = 0.8 * smooth(1.5, 4.8, t) * held;
    p.tw += sin(t * 11) * 0.25 * dizzy;
    p.swirl = dizzy > 0.5 ? 1 : 0;
    p.happy = held > 0.5 && sin(t * 1.9) > 0.3 ? 1 : 0;
    p.brow = held * 0.6;
    p.mouth = 0.16 + 0.3 * held + 0.2 * dizzy;
    p.tailUp = 0.3 * k;
    p.wag = sin(t * 6) * 0.5 * held;
    p.earL = p.earR = -0.4 * k;
    if (c.pass(1.35, t)) c.fx.dust(d * (W - 0.15), 2, 0.3, 6, 0.6);
    if (c.pass(5.85, t)) crash(c, d * (W - 1.2), 0.3, 0.25);
  }),
  // Puts all of itself into pushing the wall, gets nowhere, turns round and slides down against it.
  wallPush: wallPlay(8, (p, c, W, t, _far, d) => {
    const near = smooth(0, 0.6, t);
    const turned = smooth(4.2, 4.9, t);
    const push = smooth(0.7, 1.1, t) * smooth(4.2, 3.8, t);
    const strain = push * (1 + smooth(2.4, 3.4, t));
    const slip = bump((t - 2.3) / 0.5);
    const shake = sin(t * 38) * strain;
    const tired = smooth(4.4, 5.6, t);
    c.m.touch = push;
    rested(p, c, W, 1 - near * (1 - smooth(4.9, 5.8, t)));
    const k = near * (1 - smooth(4.9, 5.8, t));
    if (k > 0) {
      const q = { ...REST };
      upright(q, W - lerp(1.02, 1.3, push));
      q.yaw = lerp(1.25 * near, -0.6, turned);
      q.roll = -0.24 * push - 0.1 * slip + shake * 0.008;
      q.sq = -0.06 * push + shake * 0.012 + sin(c.clock * 2.2) * 0.02;
      for (const s of ["L", "R"] as const) {
        const m = s === "L" ? -1 : 1;
        const scrape = max(0, sin(t * 8 + (m * PI) / 2)) * smooth(2.4, 2.8, t) * push;
        paw(q, s, push, W - 0.14, 1.05 + m * 0.04 - slip * 0.25, -m * 0.45);
        step(q, s, push, q.x - 0.25 + m * 0.3 - scrape * 0.3, 0.04 + scrape * 0.05, -m * 0.4, 1.3, 0);
      }
      for (const key of Object.keys(q) as (keyof Pose)[]) p[key] = lerp(p[key], q[key], k);
    }
    const puff = tired * smooth(8, 6.5, t);
    p.sq += sin(t * 6) * 0.045 * puff;
    p.hot = 0.85 * max(push * smooth(1, 3.5, t), puff * 0.8);
    p.squint = strain > 1.3 ? 1 : 0;
    p.brow = max(push, puff);
    p.browA = push - puff;
    p.mouth = 0.14 + 0.25 * push + puff * (0.45 + sin(t * 6) * 0.15);
    p.tongue = puff > 0.4 ? 1 : 0;
    p.lid = 0.3 * puff;
    p.lx = push - 0.3 * turned;
    p.earL = p.earR = -0.6 * max(push, puff);
    if (push > 0.5 && c.every(0.45)) c.fx.sweat(c.ch.bodyPoint(0, 1.3, 0.2), 0.7 + strain * 0.2);
    if (c.pass(5.7, t)) crash(c, d * (W - 1.2), 0.3, 0.25);
  }),
  // Leans out past the edge of the screen for a look, half of it still to be seen, and comes back.
  wallSpy: peekOut(6.5, (p, c, W, t) => {
    const out = smooth(0.7, 1.8, t) * smooth(5.4, 4.4, t);
    // Twice it draws back a little, and looks again.
    const shy = bump((t - 2.6) / 0.7) + bump((t - 3.6) / 0.5);
    const x = lerp(W - 1.02, W - 0.2, out * (1 - shy * 0.3));
    const up = smooth(0, 0.6, t) * smooth(6.5, 5.6, t);
    const walking = bump((t - 0.7) / 1.1) + bump((t - 4.4) / 1);
    rested(p, c, W, 1 - up);
    if (up > 0) {
      const q = { ...REST };
      upright(q, x);
      q.yaw = -0.1 * out;
      q.roll = -0.2 * out + sin(t * 2) * 0.02;
      q.sq = sin(c.clock * 2.2) * 0.02;
      for (const s of ["L", "R"] as const) {
        const m = s === "L" ? -1 : 1;
        q[`f${s}y`] += max(0, sin(t * 11) * m) * 0.12 * min(1, walking);
      }
      for (const key of Object.keys(q) as (keyof Pose)[]) p[key] = lerp(p[key], q[key], up);
    }
    p.lx = out;
    p.ly = 0.2 * out + sin(t * 3) * 0.3 * out;
    p.open = 1 + 0.15 * out - shy * 0.3;
    p.mouth = 0.14 + 0.25 * shy;
    p.earL = p.earR = 0.5 * out - shy;
    p.wag = sin(t * 5) * 0.5 * out;
  }),
  // Lost its grip: down it comes, lands on its seat, and picks itself up.
  drop: {
    group: "greet",
    bare: true,
    afloat: true,
    dur: 1.6,
    fn(p, c) {
      const fall = c.calm ? 1 : clamp(c.t / 0.34) ** 2;
      const down = smooth(0.3, 0.44, c.t) * smooth(1.5, 1.1, c.t);
      sit(p, down);
      stand(p, 0.95 * (1 - fall));
      p.sq -= bump((c.t - 0.32) / 0.3) * 0.22;
      p.open = c.t < 0.34 ? 1.2 : 1;
      p.mouth = c.t < 0.34 ? 0.8 : 0.2;
      p.ko = c.t > 0.36 && c.t < 1 ? 1 : 0;
      for (const s of ["L", "R"] as const) hand(p, s, s === "L" ? -1.25 : 1.25, lerp(1.4, 0.2, fall), 0.4, 1);
      if (c.t - c.dt < 0.34 && c.t >= 0.34) crash(c, 0, 0.3, 0.8);
    },
  },

  // ───────── waiting
  idle: {
    group: "idle",
    fn(p, c) {
      breathe(p, c.t);
      p.lx = c.look.x;
      p.ly = c.look.y;
      p.tw = c.look.x * 0.3;
      p.bx = c.look.x * 0.05 + sin(c.t * 0.9) * 0.025;
      p.roll = sin(c.t * 0.9) * 0.012;
      p.wag = c.ch.id === "dog" ? sin(c.t * 9) * 0.5 : sin(c.t * 1.4) * 0.2;
    },
  },
  sleep: {
    group: "idle",
    asleep: true,
    fn(p, c) {
      const k = smooth(0, 1.4, c.t),
        t = c.t,
        b = sin(t * 1.35);
      sit(p, k);
      p.lid = smooth(0, 1, c.t) * 0.7;
      p.open = c.t > 1.5 ? 0 : 1;
      p.sq = b * 0.055 - 0.06 * k;
      p.bz = 0.13 * k + b * 0.03;
      p.bx = 0.2 * k * smooth(1, 2.6, t) + sin(t * 0.5) * 0.03;
      p.earL = p.earR = -0.35 * k;
      p.mouth = 0.14 + 0.12 * b;
      p.tailUp = -0.4;
      hand(p, "L", -0.86, 0.2, 0.72, 1);
      hand(p, "R", 0.86, 0.2, 0.72, 1);
      p.kz = 1.75;
      if (t > 1.6 && c.every(1.5)) c.fx.snore(c.ch.bodyPoint(0.65, 1.5, 0.3));
    },
  },

  // ───────── playing with the keyboard while there is nothing to do (show.ts picks one now and then)
  // Puts it on its head and balances it there; half way through it nearly goes over.
  balance: {
    group: "idle",
    dur: 10,
    tall: 1,
    fn(p, c) {
      const t = c.t;
      const lift = smooth(0.1, 0.75, t) * smooth(9.8, 9.15, t); // up in front of the face first
      const back = smooth(0.6, 1.3, t) * smooth(9.25, 8.6, t); // and only then back over the head
      const on = smooth(1.2, 1.6, t) * smooth(8.6, 8.2, t);
      const slip = bump((t - 5.2) / 1.5);
      const w = (sin(t * 1.9) * 0.13 + sin(t * 3.3) * 0.05 + slip * 0.42) * on;
      turn(p, sin(t * 0.75) * 0.7 * on);
      p.roll = -w * 0.35;
      p.bx = -w * 0.5;
      p.sq = sin(t * 2.4) * 0.025 - 0.04 * slip;
      p.x = w * 0.3;
      p.fLx += p.x;
      p.fRx += p.x;
      p.fLy += max(0, w - 0.12) * 0.9;
      p.fRy += max(0, -w - 0.08) * 0.9;
      const top = c.ch.headTop();
      p.ks = lerp(1, 0.8, lift);
      p.kx = lerp(0, top.x + w * 0.55, back);
      p.ky = lerp(lerp(0, 2.25, lift), top.y + 0.02, back);
      p.kz = lerp(lerp(1.42, 1.6, lift), top.z, back);
      p.kp = 0.3 * back;
      p.kw = p.yaw * back;
      p.kr = -w;
      const hold = lift * (1 - on);
      const C = cos(p.yaw),
        S = sin(p.yaw);
      for (const s of ["L", "R"] as const) {
        const m = s === "L" ? -1 : 1;
        const out = c.ch.bodyPoint(m * 1.38, 0.95 - m * w * 1.6, 0.15);
        const r = 0.9 * p.ks;
        hand(
          p,
          s,
          lerp(lerp(m * 1.22, p.kx + m * r * C, hold), out.x, on),
          lerp(lerp(0.7, min(p.ky + 0.1, 2.3), hold), out.y, on),
          lerp(lerp(0.16, p.kz - m * r * S + 0.1, hold), out.z, on),
        );
      }
      p.earL = p.earR = -back;
      p.ly = 0.9 * on;
      p.lx = -w * 1.5;
      p.open = 1 + 0.2 * slip;
      p.brow = on;
      p.browA = -0.7;
      p.tongue = c.ch.id === "dog" ? 0.7 * on : 0;
      p.mouth = 0.18 + 0.5 * slip;
      p.happy = t > 7.1 && t < 8.3 ? 1 : 0;
      p.tailUp = 0.5 * on;
      p.wag = w * 3;
      if (c.pass(5.6, t)) c.fx.sweat(c.ch.bodyPoint(0, 1.3, 0.3));
    },
  },
  // The keyboard grows huge and a key comes out of it. It is a keycap itself, after all: in it goes, is a key for a
  // while, and pops out again.
  slot: {
    group: "idle",
    dur: 10.5,
    tall: 1.2,
    fn(p, c) {
      const t = c.t;
      const grow = smooth(0.2, 1.3, t) * smooth(8.2, 7.4, t);
      const ks = lerp(1, 1.55, grow);
      const kp = 0.78 * grow;
      const ky = 0.5 * grow,
        kz = lerp(1.42, 0.75, grow);
      p.ks = ks;
      p.kp = kp;
      p.ky = ky;
      p.kz = kz;
      // Where the empty place is, two keys by two, for a body as big as those four.
      const sx = -0.5 * PITCH * ks,
        ly = 0.05,
        lz = -0.3 * PITCH;
      const sy = ky + ks * (ly * cos(kp) - lz * sin(kp)),
        sz = kz + ks * (ly * sin(kp) + lz * cos(kp));
      const dive = smooth(2.3, 3.5, t);
      const out = smooth(6.9, 8.1, t);
      const k = dive * (1 - out); // 1 = it is a key
      const wait = smooth(0.2, 0.9, t) * (1 - dive); // up and back, watching it grow
      const arc = bump(dive) * (1 - out) + bump(out);
      p.size = lerp(1, 0.54, k);
      p.x = sx * k;
      p.fLx += p.x;
      p.fRx += p.x;
      p.z = lerp(-1.15 * wait, sz, k);
      p.y = lerp(1.15 * wait + abs(sin(t * 7)) * 0.12 * wait, sy - LEG, k) + arc * 1.55;
      p.fLy += 1.15 * wait;
      p.fRy += 1.15 * wait;
      p.fLz += p.z;
      p.fRz += p.z;
      p.pitch = 0.42 * k;
      p.yaw = 2 * PI * (smooth(2.3, 3.45, t) + smooth(6.9, 8.0, t));
      p.fb = smooth(0, 0.15, dive) * smooth(1, 0.85, out);
      const press = bump((t - 4.3) / 0.35) + bump((t - 5.2) / 0.35) + bump((t - 6.0) / 0.35);
      p.y -= press * 0.07;
      p.sq = arc * 0.14 - press * 0.16 - bump((t - 3.45) / 0.3) * 0.22 + bump((t - 6.6) / 0.35) * -0.25;
      if (p.fb > 0) {
        p.fLx = lerp(p.fLx, -0.4, p.fb);
        p.fRx = lerp(p.fRx, 0.4, p.fb);
        p.fLy = lerp(p.fLy, 0.12, p.fb);
        p.fRy = lerp(p.fRy, 0.12, p.fb);
        p.fLz = lerp(p.fLz, 0.05, p.fb);
        p.fRz = lerp(p.fRz, 0.05, p.fb);
      }
      const up = max(wait * abs(sin(t * 3.5)), arc);
      const tuck = k * (1 - arc);
      for (const s of ["L", "R"] as const) {
        const m = s === "L" ? -1 : 1;
        hand(p, s, m * lerp(1.22, 0.86, tuck), lerp(0.34 + up * 1.2, 0.4, tuck), lerp(0.16, 0.5, tuck), 1);
      }
      p.happy = (t > 3.7 && t < 6.5) || t > 8.2 ? 1 : 0;
      p.open = 1 + 0.2 * wait;
      p.ly = -0.5 * wait;
      p.mouth = 0.25 + 0.6 * max(wait * abs(sin(t * 3.5)), arc);
      p.earL = p.earR = arc * 0.8 - 0.3 * tuck;
      p.tailUp = up;
      p.wag = sin(t * 14) * (1 - tuck);
      // The four keys that make room wait beside the keyboard, two on each side.
      if (t > 1.5 && t < 7.7) {
        const away = smooth(1.5, 2.2, t);
        for (const [n, i] of [1, 6, 2, 7].entries()) {
          const m = n < 2 ? -1 : 1,
            from = c.kb.keys[i].slot;
          c.kb.hold(
            i,
            vec.set(
              lerp(from.x * ks, m * 1.6, away),
              sy + bump(away) * 0.9 + away * (0.55 + (n % 2) * 0.6),
              lerp(sz, 0.9, away),
            ),
            t * 1.2 + n,
            -0.4 * m,
          );
        }
      }
      if (c.pass(7.7, t)) c.kb.release();
      for (const [i, at] of [4.3, 5.2, 6.0].entries())
        if (c.pass(at, t)) {
          c.kb.press([5, 4, 3][i]);
          c.kb.press(8 + (i % 2));
        }
      if (c.pass(3.45, t)) c.fx.hit(0, sy + 0.5, sz + 0.5, 6);
      if (c.pass(6.95, t)) c.fx.dust(0, sy + 0.2, sz + 0.3, 8, 1);
      if (c.pass(8.1, t)) crash(c, 0, 0.3, 0.6);
    },
    exit(c) {
      c.kb.release();
    },
  },
  // Turns the keyboard into a slide: down on its bottom, back up with a hop, and again.
  slide: {
    group: "idle",
    dur: 11.2,
    tall: 1,
    fn(p, c) {
      const t = c.t;
      // The keyboard goes back under it, and comes forward again, while it is up in the air.
      const set = smooth(0.1, 0.8, t) * smooth(10.5, 9.95, t);
      const ks = lerp(1, 1.25, set),
        kr = 0.5 * set,
        half = (KB.w / 2) * ks;
      p.ks = ks;
      p.kr = kr;
      p.ky = half * sin(kr);
      p.kx = 0.38 * set; // room to land at the low end
      p.kz = lerp(1.42, 0.35, set);
      const into = smooth(0.1, 1.3, t),
        outOf = smooth(9.9, 11, t);
      const ride = into * (1 - outOf);
      p.size = lerp(1, 0.58, ride);
      const cyc = 4.3;
      const u = clamp(t - 1.3, 0, 2 * cyc - 0.001) % cyc;
      const go = clamp((u - 0.9) / 1.15) ** 1.8; // waits at the top, then down faster and faster
      const fly = clamp((u - 2.05) / 0.45); // off the end
      const hop = smooth(3.0, 4.3, u); // and back up
      const at = lerp(0.68, -0.72, go) * half;
      const on = (1 - fly) * (1 - hop) + smooth(0.92, 1, hop);
      const top = 0.68 * half;
      const onX = (x: number) => p.kx + x * cos(kr) - T * ks * sin(kr),
        onY = (x: number) => p.ky + x * sin(kr) + T * ks * cos(kr);
      let x = onX(at),
        y = onY(at);
      if (fly > 0 && hop <= 0) {
        x = lerp(onX(-0.72 * half), -1.32, fly);
        y = lerp(onY(-0.72 * half), 0.02, fly) + bump(fly) * 0.45;
      } else if (hop > 0) {
        x = lerp(-1.32, onX(top), hop);
        y = lerp(0.02, onY(top), hop) + bump(hop) * 1.25;
      }
      p.x = x * ride;
      p.z = p.kz * ride;
      p.y = lerp(0, y - LEG - 0.02, ride) + (bump(into) + bump(outOf)) * 1.15;
      p.fLy = p.fRy = (bump(into) + bump(outOf)) * 1.15;
      p.fLz += p.z;
      p.fRz += p.z;
      turn(p, -PI * 0.42 * ride);
      const seated = ride * (1 - bump(fly)) * (1 - bump(hop));
      p.pitch = kr * on;
      p.fb = ride;
      for (const s of ["L", "R"] as const) {
        const m = s === "L" ? -1 : 1;
        p[`f${s}x`] = lerp(p[`f${s}x`], m * lerp(0.42, 0.6, seated), ride);
        p[`f${s}y`] = lerp(p[`f${s}y`], lerp(0.05, 0.3, seated), ride);
        p[`f${s}z`] = lerp(p[`f${s}z`], lerp(0.05, 1.0, seated), ride);
        p[`f${s}p`] = lerp(0, -0.9, seated);
        p[`f${s}w`] = lerp(p[`f${s}w`], 0, ride);
      }
      const whee = bump((u - 0.9) / 1.6) * ride;
      hand(p, "L", -1.25, lerp(0.34, 1.75, whee), lerp(0.16, 0.05, whee), 1);
      hand(p, "R", 1.25, lerp(0.34, 1.75, whee), lerp(0.16, 0.05, whee), 1);
      p.sq = whee * 0.08 - bump((u - 2.5) / 0.4) * 0.2 + bump(hop) * 0.12;
      p.happy = whee > 0.45 ? 1 : 0;
      p.mouth = 0.2 + whee * 0.75;
      p.open = 1 + 0.15 * bump(u / 0.9);
      p.ly = -0.6 * bump(u / 0.9);
      p.earL = p.earR = whee * 0.9;
      p.earF = -whee;
      p.tailUp = whee;
      p.wag = sin(t * 16) * whee;
      if (t > 1.3 && t < 9.9 && c.pass(2.5, u)) {
        c.fx.dust(-1.32, 0, p.kz, 8, 0.9);
        c.ch.kick("s", -3);
      }
    },
  },
  // Takes one keycap out and fiddles with it: has a good look, tosses it up twice, hugs it and puts it back.
  pluck: {
    group: "idle",
    dur: 10,
    tall: 0.8,
    fn(p, c) {
      const t = c.t;
      const k = smooth(0.1, 0.8, t) * smooth(9.8, 9.0, t);
      sit(p, k);
      turn(p, 0.62 * k);
      p.kx = 1.42 * k;
      p.kz = lerp(1.42, 0.75, k);
      p.kw = -0.85 * k;
      const got = smooth(1.3, 1.9, t);
      const look = smooth(1.9, 2.4, t) * smooth(4.5, 4.1, t);
      const v = (t - 4.5) / 1.35;
      const toss = t > 4.5 && t < 7.2 ? bump(v % 1) : 0;
      const hug = smooth(7.2, 7.7, t) * smooth(8.9, 8.5, t);
      p.bz = 0.16 * look - 0.1 * toss - 0.05 * hug;
      p.bx = 0.24 * hug + sin(t * 1.4) * 0.04;
      p.roll = sin(t * 1.1) * 0.03 * k;
      p.sq = sin(t * 2.1) * 0.025 - 0.03 * k + bump((v % 1) / 0.2) * -0.1 * (toss > 0 && v > 1 ? 1 : 0);
      // Between its paws, in front of the chest; against the cheek for the hug.
      const at = c.ch.bodyPoint(lerp(0.05, 0.72, hug), lerp(0.5 + 0.12 * look, 0.72, hug), lerp(1.38, 1.18, hug));
      const tx = at.x,
        ty = at.y + toss * 1.75,
        tz = at.z;
      if (t > 1.3 && t < 9.0)
        c.kb.hold(
          4,
          vec.set(tx, ty, tz),
          t < 4.5 ? 0.9 + sin(t * 2.2) * 0.9 : toss * 6.28 + 0.9,
          sin(t * 1.7) * 0.6 * look,
        );
      if (c.pass(9.0, t)) c.kb.release();
      if (c.pass(1.3, t)) c.kb.press(4);
      const reach = smooth(0.8, 1.3, t) * (1 - got);
      const have = got * smooth(9.4, 9.0, t);
      for (const s of ["L", "R"] as const) {
        const m = s === "L" ? -1 : 1;
        const h = c.ch.bodyPoint(lerp(0.05, 0.72, hug) + m * 0.38, lerp(0.42, 0.55, hug) + toss * 0.25, 1.22);
        const side = c.ch.bodyPoint(m * 1.12, 0.14, 0.45);
        hand(p, s, lerp(side.x, h.x, have), lerp(side.y, h.y, have), lerp(side.z, h.z, have));
      }
      if (reach > 0) {
        p.hRx = lerp(p.hRx, 1.3, reach);
        p.hRy = lerp(p.hRy, 0.55, reach);
        p.hRz = lerp(p.hRz, 0.7, reach);
      }
      p.ly = lerp(-0.45, 0.95, toss) * k * (1 - hug);
      p.lx = 0.5 * reach + sin(t * 2.2) * 0.25 * look;
      p.open = 1 + 0.18 * look + 0.15 * toss;
      p.happy = hug > 0.5 ? 1 : 0;
      p.blush = 0.5 * hug;
      p.mouth = 0.14 + 0.45 * toss + 0.15 * look;
      p.tongue = c.ch.id === "dog" ? 0.6 * look : 0;
      p.earR = 0.6 * look;
      p.tailUp = 0.3;
      p.wag = sin(t * (hug > 0.5 ? 16 : 3)) * 0.7 * k;
      if (c.pass(7.7, t)) c.fx.love(headPoint(c));
    },
    exit(c) {
      c.kb.release();
    },
  },
  // Sleeps with the keyboard over its eyes like a sleep mask; now and then lifts it to see whether anything is up.
  mask: {
    group: "idle",
    asleep: true,
    fn(p, c) {
      const t = c.t;
      const k = smooth(0, 1.2, t);
      const lift = smooth(0.2, 0.9, t);
      const on = smooth(0.8, 1.6, t);
      const u = (t + 6) % 15;
      const peek = c.calm || t < 4 ? 0 : smooth(12, 12.6, u) * smooth(14.6, 14, u);
      const b = c.calm ? 0 : sin(t * 1.35);
      sit(p, k);
      p.pitch = -0.34 * k;
      p.z = -0.25 * k;
      p.sq = b * 0.045 - 0.05 * k;
      p.bx = sin(t * 0.5) * 0.03;
      const at = c.ch.bodyPoint(0, 0.88 + peek * 0.58, lerp(1.6, 1.04, on) + peek * 0.1);
      p.ks = lerp(1, 0.6, lift);
      p.kd = lerp(1, 0.56, lift);
      p.kx = at.x * lift;
      p.ky = lerp(0, at.y, lift);
      p.kz = lerp(1.42, at.z, lift);
      p.kp = (PI / 2 + p.pitch - peek * 0.25) * lift;
      const hold = lift * max(1 - smooth(1.7, 2.3, t), peek);
      for (const s of ["L", "R"] as const) {
        const m = s === "L" ? -1 : 1;
        const rest = c.ch.bodyPoint(m * 0.95, 0.16, 0.75);
        hand(
          p,
          s,
          lerp(rest.x, p.kx + m * 0.66, hold),
          lerp(rest.y, p.ky, hold) + b * 0.02,
          lerp(rest.z, p.kz + 0.06, hold),
        );
      }
      p.open = t > 1.5 && peek < 0.5 ? 0 : 1;
      p.lx = peek * sin(t * 2.4) * 0.8;
      p.lid = 0.3;
      p.mouth = 0.14 + 0.12 * b * (1 - peek);
      p.earL = p.earR = -0.35 * on;
      p.tailUp = -0.4;
      if (t > 2 && !peek && c.every(1.5)) c.fx.snore(c.ch.bodyPoint(0.75, 1.6, 0.3));
    },
  },
  // Pulls the keyboard over as a pillow and lies down on it.
  pillow: {
    group: "idle",
    asleep: true,
    fn(p, c) {
      const t = c.t;
      const move = smooth(0, 0.9, t);
      const lie = smooth(0.8, 2.1, t);
      const b = c.calm ? 0 : sin(t * 1.35);
      topple(p, 1.22 * lie, "roll", -1);
      p.x = 0.72 * lie;
      p.y += 0.1 * lie;
      turn(p, 0.22 * lie);
      // Under the top of its head, wherever that comes to lie.
      const top = c.ch.bodyPoint(-0.55, 1.2, 0);
      p.ks = lerp(1, 0.8, move);
      p.kx = lerp(0, min(top.x, -0.55), move);
      p.ky = bump(move) * 0.6;
      p.kz = lerp(1.42, 0.3, move);
      p.kw = -1.35 * move;
      p.sq = b * 0.05;
      p.bx = b * 0.02;
      const curl = c.calm ? 0 : bump(((t % 7) - 5.5) / 1.2);
      p.fRy += 0.34 * lie + curl * 0.2;
      p.fRx += 0.2 * lie;
      p.fLz += 0.3 * lie;
      hand(p, "L", -0.95, 0.75, 0.85, 1);
      hand(p, "R", lerp(1.22, 0.75, lie), lerp(0.34, 0.6, lie) + curl * 0.15, lerp(0.16, 1.0, lie), 1);
      p.open = t > 2.2 ? 0 : 1;
      p.lid = 0.65 * lie;
      p.mouth = 0.14 + 0.12 * b * lie;
      p.earL = p.earR = -0.45 * lie;
      p.tailUp = -0.4;
      if (c.pass(2.0, t)) c.fx.dust(-0.7, 0.3, 0.6, 6, 0.8);
      if (t > 2.6 && c.every(1.5)) c.fx.snore(c.ch.bodyPoint(0.6, 1.5, 0.6));
    },
  },

  // ───────── counting is paused: one of these, picked by pickPause (mood.ts). pause.ts adds what they hold.
  // Sits with the keyboard on its lap and enjoys the break.
  rest: {
    group: "paused",
    fn(p, c) {
      const k = smooth(0, 0.5, c.t);
      const b = sin(c.t * 1.5);
      sit(p, k);
      p.happy = 1;
      p.sq = b * 0.03 - 0.03;
      p.bz = -0.1 * k;
      p.bx = sin(c.t * 0.7) * 0.08;
      p.kz = 1.28;
      p.ky = 0.3 + b * 0.012;
      p.kp = 0.16;
      hand(p, "L", -0.74, 0.62, 1.12);
      hand(p, "R", 0.74, 0.62, 1.12);
      p.earL = p.earR = -0.12;
      p.wag = sin(c.t * 1.2) * 0.3;
    },
  },

  // Flings the keyboard aside and plays a game instead; throws its paws up when it wins.
  game: {
    group: "paused",
    fn(p, c) {
      const toss = smooth(0.15, 0.7, c.t);
      p.kx = -1.3 * toss;
      p.kz = lerp(1.42, -0.15, toss);
      p.ky = bump(toss) * 1.3 + 0.12 * toss;
      p.kr = 0.5 * toss + bump(toss) * 2;
      p.kw = -0.5 * toss;
      sit(p, smooth(0.4, 0.8, c.t));
      const u = c.t % 5;
      const win = smooth(3.6, 3.85, u) * smooth(4.9, 4.6, u);
      const lean = sin(c.t * 3.3) * (1 - win);
      const tap = abs(sin(c.t * 17)) * 0.04 * (1 - win);
      p.bx = lean * 0.2;
      p.roll = lean * 0.07;
      p.bz = 0.1 * (1 - win);
      p.sq = -0.03 + win * 0.12;
      hand(p, "L", lerp(-0.4, -1.1, win) + lean * 0.12, lerp(0.42 + tap, 1.65, win), lerp(1.45, 0.4, win), win);
      hand(p, "R", lerp(0.4, 1.1, win) + lean * 0.12, lerp(0.46 - tap, 1.65, win), lerp(1.45, 0.4, win), win);
      p.ly = lerp(-0.55, 0, win);
      p.lx = lean * 0.4;
      p.happy = win > 0.5 ? 1 : 0;
      p.brow = 1 - win;
      p.browA = 0.8;
      p.tongue = 0.7 * (1 - win);
      p.mouth = win * 0.9;
      p.wag = sin(c.t * 14);
      if (c.pass(0.7, c.t)) {
        crash(c, -1.4, 0.2, 0.5);
        throwCaps(c, 4, 0.7);
      }
    },
  },
  // Drops flat on the spot and snores, scratching its belly.
  nap: {
    group: "paused",
    fn(p, c) {
      const lie = fall(c.t, 0.05, 0.4);
      const b = sin(c.t * 1.5);
      topple(p, 1.45 * lie, "roll", -1);
      p.x = 0.55 * lie;
      p.kz = 1.85;
      p.open = c.t > 0.5 ? 0 : 1;
      p.lid = 0.7;
      p.mouth = 0.3 + b * 0.2;
      p.sq = b * 0.06;
      p.earL = p.earR = -0.5;
      p.tailUp = -0.4;
      p.fRx += 0.25 * lie;
      p.fRy += 0.3 * lie + max(0, sin(c.t * 0.8)) ** 8 * 0.2;
      const scratch = c.t % 4 < 1.2 ? sin(c.t * 22) * 0.1 : 0;
      hand(p, "L", -1.1, 0.8, 0.8, 1);
      hand(p, "R", 0.5, 0.5 + scratch, 1.2, 1);
      if (c.pass(0.4, c.t)) crash(c, -0.4, 0.2, 0.6);
      if (c.t > 1 && c.every(1.1)) c.fx.snore(c.ch.bodyPoint(0.2, 1.6, 0.5));
    },
  },
  // Scrolls its phone, sniggers, and now and then looks up at you.
  phone: {
    group: "paused",
    fn(p, c) {
      const k = smooth(0, 0.5, c.t);
      sit(p, k);
      p.kx = 1.3 * k;
      p.kz = lerp(1.42, -0.15, k);
      p.kw = 0.6 * k;
      const u = c.t % 6;
      const snigger = smooth(2.4, 2.6, u) * smooth(3.8, 3.6, u);
      const look = smooth(4.4, 4.6, u) * smooth(5.8, 5.6, u);
      p.bz = -0.14 * k;
      p.bx = -0.08 * k;
      p.sq = -0.03 + snigger * abs(sin(c.t * 18)) * 0.07;
      hand(p, "R", 0.55, 0.6, 1.5);
      hand(p, "L", -0.95, 1.15, -0.1, 1);
      p.lx = lerp(0.5, 0, look);
      p.ly = lerp(-0.35, 0.1, look);
      p.lid = lerp(0.38, 0.5, look);
      p.happy = snigger > 0.5 ? 1 : 0;
      p.mouth = snigger * 0.5;
      p.tongue = look;
      p.fRy += 0.35 * k;
      p.fRz += 0.1 * k;
      p.fRp = sin(c.t * 4) * 0.35;
      p.wag = sin(c.t * 1.5) * 0.4;
    },
  },
  // Nyah-nyah: waves its paws beside its head, then leans in and sticks its tongue out.
  bleh: {
    group: "paused",
    fn(p, c) {
      const u = c.t % 4.4;
      const near = smooth(2.2, 2.5, u) * smooth(4.4, 4.1, u);
      const w = sin(c.t * 13);
      p.kz = 1.95;
      p.tongue = 1;
      p.mouth = 0.55;
      p.bx = sin(c.t * 5) * 0.2 * (1 - near);
      p.roll = sin(c.t * 5) * 0.07 * (1 - near);
      p.bz = near * 0.45;
      p.z = near * 0.15;
      p.sq = abs(sin(c.t * 5)) * 0.05 - 0.02;
      stand(p, abs(sin(c.t * 5)) * 0.1 * (1 - near));
      hand(p, "L", lerp(-1.2, -0.9, near), lerp(1.35 + w * 0.18, 0.35, near), lerp(0.55, 0.3, near), 1);
      hand(p, "R", lerp(1.2, 0.48, near), lerp(1.35 - w * 0.18, 1.0, near), lerp(0.55, 1.2, near), 1);
      p.squint = near < 0.5 ? 1 : 0;
      p.open = 1.15;
      p.brow = near > 0.5 ? 1 : 0;
      p.browA = 0.6;
      p.wag = w;
      p.earL = w * 0.5;
      p.earR = -w * 0.5;
    },
  },
  // One enormous yawn after another, patting its mouth, as if you were the boring one.
  bigyawn: {
    group: "paused",
    tall: 0.4,
    fn(p, c) {
      const u = c.t % 4.5;
      const big = smooth(0.3, 1.2, u) * smooth(2.8, 2.3, u);
      const pat = smooth(2.5, 2.8, u) * smooth(4.2, 3.9, u);
      sit(p, smooth(0, 0.5, c.t));
      p.kz = 1.9;
      p.bz = -0.28 * big;
      p.sq = -0.05 + big * 0.18;
      p.mouth = lerp(0.1 + pat * abs(sin(c.t * 9)) * 0.4, 1, big);
      p.open = big > 0.5 ? 0 : 1;
      p.lid = 0.55;
      p.tongue = big > 0.6 ? 0.5 : 0;
      p.earL = p.earR = -0.4 * big;
      hand(p, "L", lerp(-0.9, -1.1, big), lerp(0.2, 1.75, big), lerp(0.7, 0.1, big), 1);
      const tap = abs(sin(c.t * 9)) * 0.2 * pat;
      hand(
        p,
        "R",
        lerp(lerp(0.9, 0.3, pat), 1.1, big),
        lerp(lerp(0.2, 0.65, pat), 1.75, big),
        lerp(lerp(0.7, 1.3, pat) + tap, 0.1, big),
        1,
      );
      if (c.pass(1.6, u)) for (const s of [-1, 1]) c.fx.tear(c.ch.bodyPoint(s * 0.45, 1, 1.1), s);
    },
  },
  // Turns its back and wiggles its bottom at you, peeking over its shoulder.
  wiggle: {
    group: "paused",
    fn(p, c) {
      const u = c.t % 4;
      const peek = smooth(2.6, 2.85, u) * smooth(3.9, 3.65, u);
      const w = sin(c.t * 8) * (1 - peek * 0.6);
      p.yaw = smooth(0, 0.5, c.t) * (PI - 0.95 * peek);
      p.kz = 1.95;
      p.pitch = -0.2;
      p.bx = w * 0.22;
      p.roll = w * 0.12;
      p.x = w * 0.1;
      p.sq = abs(w) * 0.07 - 0.05;
      hand(p, "L", -1.1, 0.5, 0.2, 1);
      hand(p, "R", 1.1, 0.5, 0.2, 1);
      p.tailUp = 0.8;
      p.wag = w * 1.5;
      p.tongue = peek;
      p.mouth = 0.5 * peek;
      p.lid = 0.3;
      p.lx = -0.8 * peek;
    },
  },
  // Gets out the popcorn and watches you like a film.
  popcorn: {
    group: "paused",
    fn(p, c) {
      const k = smooth(0, 0.5, c.t);
      sit(p, k);
      p.kx = -1.3 * k;
      p.kz = lerp(1.42, -0.15, k);
      p.kw = -0.6 * k;
      const u = c.t % 1.8;
      const up = smooth(0.1, 0.5, u) * smooth(1, 0.75, u);
      const chew = u > 0.8 ? abs(sin(c.t * 14)) : 0;
      hand(p, "L", -0.5, 0.35, 1.4, 1);
      hand(p, "R", lerp(0.1, 0.2, up), lerp(0.5, 0.85, up), lerp(1.6, 1.35, up), 1);
      p.mouth = up > 0.6 ? 0.8 : chew * 0.3;
      p.sq = -0.03 + chew * 0.025;
      p.open = 1.15;
      p.lx = sin(c.t * 0.6) * 0.15;
      p.bx = sin(c.t * 0.9) * 0.05;
      p.wag = sin(c.t * 6) * 0.6;
    },
  },
  // Sulks with its back half turned; looks round, sees you, and turns away again with a huff.
  huff: {
    group: "paused",
    fn(p, c) {
      const u = c.t % 5;
      const glance = smooth(2.6, 2.9, u) * smooth(3.9, 3.7, u);
      sit(p, smooth(0, 0.5, c.t));
      p.yaw = smooth(0, 0.6, c.t) * lerp(-2.15, -0.9, glance);
      p.kz = 1.9;
      p.bz = -0.18 * (1 - glance);
      p.puff = 0.18 * (1 - glance);
      p.sq = sin(c.t * 2) * 0.02;
      hand(p, "L", 0.28, 0.5, 1.3, 1);
      hand(p, "R", -0.28, 0.42, 1.36, 1);
      p.brow = 1;
      p.browA = 1;
      p.lid = 0.45;
      p.open = glance > 0.5 ? 1 : 0;
      p.lx = 0.8 * glance;
      p.earL = p.earR = -0.6;
      p.tailUp = 0.4;
      p.wag = sin(c.t * 7) * (1 - glance) * 0.5;
      if (c.pass(4, u)) {
        c.fx.steam(headPoint(c, 0.4), 1.2);
        c.ch.kick("bx", -2.5);
      }
    },
  },
  // Sunbathes in shades with its feet up on the keyboard.
  tan: {
    group: "paused",
    fn(p, c) {
      const k = smooth(0, 0.6, c.t);
      const w = sin(c.t * 2.6);
      sit(p, k);
      p.pitch = -0.3 * k;
      p.z = -0.2 * k;
      p.kz = lerp(1.42, 1.5, k);
      p.fLx = lerp(p.fLx, -0.4, k);
      p.fRx = lerp(p.fRx, 0.4, k);
      p.fLy = lerp(p.fLy, T + 0.08, k);
      p.fRy = lerp(p.fRy, T + 0.16 + max(0, w) * 0.2, k);
      p.fLz = p.fRz = lerp(0.05, 1.2, k);
      hand(p, "L", -1.05, 1.15, -0.15, 1);
      hand(p, "R", 1.05, 1.15, -0.15, 1);
      p.sq = sin(c.t * 1.3) * 0.03 - 0.04;
      p.bx = sin(c.t * 1.3) * 0.07;
      p.mouth = 0.2 + max(0, w) * 0.15;
      p.wag = w * 0.4;
    },
  },

  // ───────── slow
  hold: {
    group: "slow",
    fn(p, c) {
      const s = strike(c.ht),
        i = c.hits;
      breathe(p, c.t, 0.8);
      p.kx = -0.04;
      p.ky = 0.17 - s * 0.05 + sin(c.t * 2.2) * 0.02;
      p.kz = 1.52;
      p.kp = 0.42;
      p.kr = 0.06 - s * 0.05;
      p.bz = 0.04 + s * 0.1;
      p.sq -= s * 0.06;
      p.tw = -0.08 + s * 0.06;
      hand(p, "L", -0.98, p.ky + 0.14, 1.3);
      const x = 0.12 + ((i * 7) % 5) * 0.13,
        up = 0.52 * (1 - s);
      hand(p, "R", x + 0.12 + up * 0.5, 0.66 + up * 0.8, 1.55 - up * 0.2);
      p.ly = -0.7;
      p.lx = 0.15;
      p.mouth = s * 0.15;
      p.wag = sin(c.t * 6) * 0.5;
      p.roll = sin(c.t * 1.7) * 0.02;
    },
    key: (c) => [1, 2, 3, 6, 7, 8][c.hits % 6],
  },
  sit: {
    group: "slow",
    fn(p, c) {
      breathe(p, c.t);
      sit(p);
      p.kz = 1.9;
      p.ky = 0;
      p.bz = 0.12;
      const k = (s: Side, t: number, m: number) => {
        const a = strike(t);
        hand(p, s, m * (0.42 + (1 - a) * 0.22), 0.5 + (1 - a) * 0.42, 1.6 - (1 - a) * 0.12);
        return a;
      };
      const l = k("L", c.tL, -1),
        r = k("R", c.tR, 1),
        a = max(l, r);
      p.sq -= a * 0.07;
      p.bx = (r - l) * 0.1;
      p.roll = (l - r) * 0.04;
      p.ly = -0.8;
      p.lx = (r - l) * 0.5;
      p.wag = sin(c.t * 7) * 0.5;
      p.fLp += sin(c.t * 3) * 0.18;
      p.fRp += sin(c.t * 3 + 2) * 0.18;
    },
    key: (c) => (c.side < 0 ? [5, 6, 0][c.hits % 3] : [8, 9, 4][c.hits % 3]),
  },
  toe: {
    group: "slow",
    fn(p, c) {
      const s = strike(c.ht);
      breathe(p, c.t);
      p.kz = 1.5;
      p.x = -0.1;
      p.fRx = 0.42;
      p.fRx = 0.5;
      p.fRz = 0.86;
      p.fRy = T + (1 - s) * 0.17;
      p.fRp = -0.55 + s * 0.6;
      p.bz = -0.16 + s * 0.06;
      p.roll = 0.09 - s * 0.03;
      p.sq -= s * 0.05;
      p.tw = 0.14;
      hand(p, "L", -0.98, 0.62, 0.42, 1);
      hand(p, "R", 0.98, 0.62, 0.42, 1);
      p.lx = 0.5 + sin(c.t * 0.8) * 0.4;
      p.ly = 0.25;
      p.lid = 0.15;
      p.wag = s;
      p.earR = s * 0.3;
    },
    key: () => 2 + ((Math.random() * 2) | 0),
  },
  peck: {
    group: "slow",
    fn(p, c) {
      const s = strike(c.ht, 0.08, 0.3),
        w = 1 - s;
      breathe(p, c.t);
      p.kz = 1.72;
      p.pitch = s * 0.42 - w * 0.04;
      p.bz = s * 0.72 - w * 0.1;
      p.z = -s * 0.04;
      p.sq = w * 0.04 + s * 0.06;
      hand(p, "L", -1.12 - s * 0.2, 0.42 + s * 0.65, -0.1 - s * 0.45, 1);
      hand(p, "R", 1.12 + s * 0.2, 0.42 + s * 0.65, -0.1 - s * 0.45, 1);
      p.tailUp = s * 0.7;
      p.ly = -0.5 * w;
      p.earF = -s;
      p.squint = s > 0.6 ? 1 : 0;
      p.x = sin(c.hits * 2.4) * 0.08;
    },
    key: (c) => [1, 2, 3, 7, 6][c.hits % 5],
  },
  bored: {
    group: "slow",
    fn(p, c) {
      const s = strike(c.ht);
      breathe(p, c.t, 1.3);
      sit(p);
      p.kz = 1.9;
      p.bx = -0.34;
      p.bz = 0.06;
      p.roll = 0.05;
      p.tw = -0.1;
      p.lid = 0.38;
      p.lx = 0.4;
      p.ly = -0.5;
      hand(p, "L", -0.86, 0.72, 0.8, 1);
      hand(p, "R", 0.34 + (c.hits % 3) * 0.18, 0.46 + (1 - s) * 0.3, 1.72);
      p.sq -= s * 0.04;
      p.wag = sin(c.t * 1.5) * 0.4;
      p.mouth = 0.5 * bump(((c.t % 7) - 5) / 1.4);
      p.fLp += max(0, sin(c.t * 5)) * 0.25;
    },
    key: (c) => [7, 8, 9][c.hits % 3],
  },

  lounge: {
    group: "slow",
    fn(p, c) {
      // Stretched out on its side like at the beach: one hand on the hip, one foot swinging, one lazy finger for the keys.
      const s = strike(c.ht);
      const w = sin(c.t * 2.8);
      breathe(p, c.t, 0.8);
      topple(p, 1.6, "roll", -1);
      p.y -= 0.04;
      p.x = 0.66;
      p.z = -0.1;
      p.bx = 0.62 + sin(c.t * 1.3) * 0.04;
      p.pitch = -0.1;
      p.kz = 1.6;
      p.kx = 0.1;
      p.fLz = 0.1;
      p.fRx = 0.5 + abs(w) * 0.1;
      p.fRy = 0.02;
      p.fRz = 0.25 + w * 0.3;
      p.fRp = w * 0.4;
      hand(p, "R", 1.12, 0.36 + w * 0.04, 0.42, 1);
      const x = 0.12 + (c.hits % 3) * 0.18;
      hand(p, "L", x + (1 - s) * 0.06, 0.44 + (1 - s) * 0.26, 1.5 - (1 - s) * 0.1);
      p.sq -= s * 0.04;
      p.lid = 0.3;
      p.lx = 0.3;
      p.ly = -0.5;
      p.wag = w * 0.6;
    },
    key: (c) => [6, 7, 8][c.hits % 3],
  },
  peep: {
    group: "slow",
    fn(p, c) {
      // Hides behind the upright keyboard, shoots up for every key and ducks again.
      const up = smooth(-0.03, 0.06, c.ht) * (1 - smooth(0.34, 0.62, c.ht));
      const s = strike(c.ht, 0.14, 0.34);
      p.kp = 1.18;
      p.ky = 0.6 - s * 0.03;
      p.kz = 1.25;
      p.kr = sin(c.t * 1.3) * 0.03 - s * 0.05;
      p.y = lerp(-0.34, 0.24, up);
      p.sq = lerp(-0.26, 0.16, up);
      p.fLy = p.fRy = up * 0.2;
      p.fLp = p.fRp = up * 0.7;
      p.x = sin(c.hits * 2.4) * 0.16 * (1 - up) + sin(c.hits * 2.4) * 0.1;
      p.bz = 0.1 + s * 0.22;
      p.ly = lerp(0.9, 0, up);
      p.lx = lerp(sin(c.t * 2.2) * 0.8, 0, up);
      p.open = 1 + 0.2 * up;
      p.mouth = up * 0.7;
      hand(p, "L", -0.72, 1.12, 1.02);
      hand(p, "R", lerp(0.72, 0.36, s), lerp(1.12, 1.0, s) + bump(up) * 0.3 * (1 - s), lerp(1.02, 1.42, s));
      p.earL = p.earR = up * 0.6 - 0.1;
      p.wag = up * sin(c.t * 22);
    },
    key: (c) => [1, 2, 3, 7, 8][c.hits % 5],
  },
  crane: {
    group: "slow",
    tall: 0.5,
    fn(p, c) {
      // Old master: balances on one leg with raised wings, one chop per key, then slowly back into the pose.
      const s = strike(c.ht, 0.16, 0.6);
      const w = 1 - s;
      const sway = sin(c.t * 1.7);
      p.kz = 1.5;
      p.yaw = -0.32 + s * 0.3;
      p.x = -0.2 + sway * 0.03;
      p.roll = 0.1 * w + sway * 0.025;
      p.y = 0.05 * w - 0.05 * s;
      p.bz = -0.08 * w + s * 0.4;
      p.sq = 0.06 * w - s * 0.1 + sin(c.t * 1.7) * 0.015;
      p.fLx = -0.2;
      p.fRx = 0.56;
      p.fRy = lerp(0.5, 0.04, s);
      p.fRz = lerp(0.62, 0.3, s);
      p.fRp = lerp(0.55, 0, s);
      hand(p, "L", -1.16, 1.52 + sway * 0.05, 0.1 + s * 0.2, 1);
      hand(p, "R", lerp(1.2, 0.26, s), lerp(1.78 + sway * 0.05, 0.44, s), lerp(0.2, 1.5, s));
      p.open = s > 0.5 ? 1.15 : 0;
      p.brow = 1;
      p.browA = 0.7;
      p.mouth = s * 0.8;
      p.tw = -s * 0.3;
      p.tailUp = w * 0.4;
    },
    key: (c) => [2, 7, 3, 8][c.hits % 4],
    hit(c) {
      c.fx.hit(0.4, T + 0.1, 1.6, 2);
    },
  },

  // ───────── normal
  stomp: {
    group: "normal",
    on: true,
    fn(p, c) {
      under(p);
      const f = (s: number, t: number) => {
        const last = s < 0 === c.side < 0,
          rest = smooth(1.2, 0.8, c.ht);
        return last ? 0.5 * (1 - smooth(-0.02, 0.035, t)) : 0.5 * smooth(0.03, 0.15, c.ht) * rest;
      };
      const l = f(-1, c.tL),
        r = f(1, c.tR),
        a = strike(c.ht, 0.05, 0.2),
        d = (r - l) * 2;
      p.fLy += l;
      p.fRy += r;
      p.fLp = -l * 0.7;
      p.fRp = -r * 0.7;
      p.fLz += l * 0.3;
      p.fRz += r * 0.3;
      p.x = -d * 0.13;
      p.roll = d * 0.15;
      p.bx = -d * 0.06;
      p.y += 0.06 - a * 0.1;
      p.sq = 0.05 - a * 0.13;
      hand(p, "L", -1.24, 0.62 + r * 1.1 - l * 0.4, 0.24 + r * 0.8, 1);
      hand(p, "R", 1.24, 0.62 + l * 1.1 - r * 0.4, 0.24 + l * 0.8, 1);
      p.ly = -0.35;
      p.lx = d * 0.4;
      p.mouth = 0.2 + a * 0.4;
      p.wag = d;
      p.tw = d * 0.12;
    },
    key: (c) => c.kb.nearest(c.side * 0.42, 0),
    hit(c) {
      c.fx.dust(c.side * 0.45, T, 0.5, 4, 0.8);
    },
  },
  tramp: {
    tall: 1,
    group: "normal",
    on: true,
    fn(p, c) {
      under(p);
      const t = c.ht,
        up = t < 0.04 ? 0.35 * (1 - smooth(-0.01, 0.04, t)) : 0.55 * sin(PI * clamp((t - 0.06) / 0.52)),
        a = strike(t, 0.06, 0.2);
      stand(p, up);
      p.sq = up * 0.22 - a * 0.22;
      p.fLy -= up * 0.12;
      p.fRy -= up * 0.12;
      p.fLp = p.fRp = up * 0.8;
      p.fLx -= up * 0.2;
      p.fRx += up * 0.2;
      p.yaw = sin(c.hits * 1.7) * 0.3;
      const h = 0.55 + up * 1.7;
      hand(p, "L", -1.28, h, 0.2, 1);
      hand(p, "R", 1.28, h, 0.2, 1);
      p.happy = up > 0.12 ? 1 : 0;
      p.mouth = 0.3 + up;
      p.earL = p.earR = up * 0.8;
      p.tailUp = up;
    },
    key: (c) => c.kb.nearest(c.side * 0.42, 0),
    hit(c) {
      c.kb.press(c.kb.nearest(-c.side * 0.42, 0));
      c.fx.dust(0, T, 0.45, 6, 0.9);
    },
  },
  dance: {
    group: "normal",
    on: true,
    fn(p, c) {
      under(p);
      const s = c.side * smooth(-0.02, 0.07, c.ht) - c.side * (1 - smooth(-0.02, 0.07, c.ht)),
        a = strike(c.ht, 0.05, 0.24),
        l = s < 0 ? a * 0.0 : 0.24,
        r = s > 0 ? 0 : 0.24;
      p.x = s * 0.26;
      p.bx = -s * 0.24;
      p.roll = -s * 0.07;
      p.sq = 0.03 - a * 0.13;
      p.yaw = s * 0.32;
      p.fLx = -0.5;
      p.fRx = 0.5;
      p.fLy += l;
      p.fRy += r;
      p.fLp = l * 1.8;
      p.fRp = r * 1.8;
      p.tw = s * 0.25;
      hand(p, "L", -1.06, s > 0 ? 1.5 : 0.5, s > 0 ? 0.3 : 0.7, 1);
      hand(p, "R", 1.06, s < 0 ? 1.5 : 0.5, s < 0 ? 0.3 : 0.7, 1);
      p.happy = 1;
      p.mouth = 0.45;
      p.wag = s * 1.2;
      p.lx = s * 0.6;
    },
    key: (c) => c.kb.nearest(c.side * 0.5, ((c.hits % 3) - 1) * 0.37),
  },
  butt: {
    group: "normal",
    on: true,
    fn(p, c) {
      under(p);
      const t = c.ht,
        up = t < 0.035 ? 0.2 * (1 - smooth(-0.01, 0.035, t)) : 0.34 * sin(PI * clamp((t - 0.05) / 0.42)),
        a = strike(t, 0.06, 0.22),
        y = T - 0.04 + up;
      sit(p, 1, y);
      p.y = y - 0.34;
      p.kz = 0.02;
      p.fLx = -0.82;
      p.fRx = 0.82;
      p.fLz = p.fRz = 0.9;
      p.fLy = p.fRy = y + 0.06 + a * 0.12;
      p.fLp = p.fRp = -1.1 - a * 0.25;
      p.sq = up * 0.25 - a * 0.24;
      p.bz = -0.12 + a * 0.12;
      p.roll = c.side * 0.08 * (1 - a * 0.5);
      hand(p, "L", -1.28, 0.7 + up * 1.8, 0.35, 1);
      hand(p, "R", 1.28, 0.7 + up * 1.8, 0.35, 1);
      p.mouth = 0.3 + a * 0.3;
      p.squint = a > 0.75 ? 1 : 0;
      p.earL = p.earR = up;
    },
    key: (c) => c.kb.nearest(c.side * 0.3, -0.1),
    hit(c) {
      c.kb.press(6 + (c.hits % 3));
      c.fx.dust(0, T, 0.5, 4, 0.8);
    },
  },
  drum: {
    group: "normal",
    fn(p, c) {
      p.kz = 1.46;
      const d = (s: Side, t: number, m: number) => {
        const last = m < 0 === c.side < 0,
          a = last ? smooth(-0.02, 0.035, t) : 1 - smooth(0.02, 0.15, c.ht) * smooth(1.6, 0.9, c.ht);
        hand(p, s, m * lerp(0.98, 0.5, a), lerp(1.85, 0.5, a), lerp(0.75, 1.3, a));
        return a;
      };
      const l = d("L", c.tL, -1),
        r = d("R", c.tR, 1),
        a = strike(c.ht),
        s = r - l;
      p.bz = 0.1 + a * 0.16;
      p.sq = 0.03 - a * 0.1;
      p.bx = s * 0.14;
      p.roll = -s * 0.07;
      p.tw = -s * 0.22;
      p.y = -0.03 - a * 0.04;
      p.fLy = r > 0.5 ? 0.08 : 0;
      p.fRy = l > 0.5 ? 0.08 : 0;
      p.mouth = 0.4;
      p.ly = -0.5;
      p.lx = s * 0.4;
      p.wag = s;
      p.earL = -s * 0.4;
      p.earR = s * 0.4;
    },
    key: (c) => c.kb.nearest(c.side * 0.5, -0.1),
    hit(c) {
      splash(c, c.side * 0.5, 1.4);
    },
  },
  carry: {
    tall: 1,
    group: "normal",
    fn(p, c) {
      const a = strike(c.ht, 0.05, 0.2);
      const l = c.side < 0 ? 0 : 0.26 * smooth(0, 0.08, c.ht);
      const r = c.side > 0 ? 0 : 0.26 * smooth(0, 0.08, c.ht);
      const s = r - l;
      p.y = 0.05 - a * 0.07;
      p.sq = 0.03 - a * 0.12;
      p.fLy = l;
      p.fRy = r;
      p.fLp = l;
      p.fRp = r;
      p.roll = s * 0.35;
      p.x = sin(c.t * 1.6) * 0.18;
      p.yaw = cos(c.t * 1.6) * 0.16;
      p.kr = -s * 0.3;
      p.kw = p.yaw;
      onHead(p, c, (1 - a) * 0.08);
      p.mouth = 0.35;
      p.ly = 0.6;
      p.wag = s * 3;
    },
    hit(c) {
      if (c.calm) return;
      const j = (Math.random() * 13) | 0;
      c.kb.fly(j, vec.set(rnd(0.5), 3.4, rnd(0.3)), 0.38);
    },
  },

  surf: {
    group: "normal",
    on: true,
    tall: 0.4,
    fn(p, c) {
      // The keyboard is the surfboard and every key is a wave.
      const a = strike(c.ht, 0.06, 0.3);
      const q = smooth(-0.02, 0.1, c.ht);
      const s = c.side * (2 * q - 1);
      const swell = sin(c.t * 3.1);
      p.kz = 0.2;
      p.kw = 0.3;
      p.kr = -s * 0.2;
      p.kp = 0.1 + swell * 0.07;
      p.ky = 0.42 + swell * 0.1 - a * 0.16;
      p.kx = sin(c.t * 1.2) * 0.2;
      const x = p.kx;
      const at = (d: number) => p.ky + T - 0.03 + d * p.kr;
      p.fLx = x - 0.6;
      p.fRx = x + 0.6;
      p.fLy = at(-0.6);
      p.fRy = at(0.6);
      p.fLz = 0.32;
      p.fRz = 0.12;
      p.fLw = 0.5;
      p.fRw = 0.9;
      p.x = x - s * 0.1;
      p.z = 0.14;
      p.y = p.ky + T - 0.12 - a * 0.06;
      p.yaw = 0.62;
      p.roll = p.kr * 0.5 - s * 0.08;
      p.bx = s * 0.34;
      p.sq = -0.05 - a * 0.1 + swell * 0.02;
      hand(p, "L", -1.34, 0.85 - s * 0.6, 0.3, 1);
      hand(p, "R", 1.34, 0.85 + s * 0.6, 0.1, 1);
      p.happy = a > 0.5 ? 0 : 1;
      p.mouth = 0.6;
      p.earF = 0.6;
      p.earL = p.earR = 0.5 + a * 0.3;
      p.wag = s;
      p.tailUp = 0.4;
    },
    key: (c) => c.kb.nearest(c.side * 0.6, 0),
    hit(c) {
      c.fx.spray(c.side * 1.0, 0.25, 0.4, c.side);
    },
  },
  piano: {
    group: "normal",
    fn(p, c) {
      // A virtuoso: the hands run along the keys and fly off after every note, the head is far away.
      const a = strike(c.ht, 0.06, 0.26);
      const seat = sin(c.hits * 0.55);
      p.kz = 1.52;
      p.ky = 0.12;
      p.kp = 0.2;
      p.x = seat * 0.26;
      p.bx = seat * 0.3 + sin(c.t * 2) * 0.05;
      p.bz = -0.24 + a * 0.34;
      p.roll = -seat * 0.06;
      p.tw = -seat * 0.25;
      p.sq = 0.06 - a * 0.1;
      p.y = -0.04;
      const play = (s: Side, t: number, m: number) => {
        const k = strike(t, 0.09, 0.34);
        const x = seat * 0.42 + m * 0.36;
        hand(p, s, lerp(m * 1.25 + seat * 0.2, x, k), lerp(1.62, 0.56, k), lerp(0.7, 1.5, k));
      };
      play("L", c.tL, -1);
      play("R", c.tR, 1);
      p.open = 0;
      p.brow = 1;
      p.browA = -0.7;
      p.mouth = 0.25 + a * 0.3;
      p.earL = p.earR = -0.1 + a * 0.5;
      p.wag = seat;
      p.fLp = -max(0, sin(c.t * 6)) * 0.3;
    },
    key: (c) => c.kb.nearest(clamp(sin(c.hits * 0.55) * 0.5 + c.side * 0.3, -0.75, 0.75), ((c.hits % 2) - 0.5) * 0.4),
    hit(c) {
      c.fx.hit(c.side * 0.5, T + 0.2, 1.4, 1);
    },
  },
  wheel: {
    group: "normal",
    on: true,
    tall: 0.7,
    fn(p, c) {
      // Cartwheels on the keys, a quarter turn per press: foot, hand, hand, foot.
      c.m.a = lerp(c.m.a ?? 0, (c.hits * PI) / 2, 1 - Math.exp(-c.dt * 17));
      const w = c.m.a;
      const a = strike(c.ht, 0.05, 0.16);
      const upside = (1 - cos(w)) / 2;
      under(p);
      p.fLz = p.fRz = 0.05;
      p.fb = 1;
      p.fLy = p.fRy = 0;
      p.fLx = -0.62;
      p.fRx = 0.62;
      p.fLp = p.fRp = 0.2;
      p.fz = -w;
      p.x = sin(w * 0.5) * 0.3;
      p.y = T - 0.02 + upside * 0.3 + abs(sin(w)) * 0.2 - a * 0.04;
      p.sq = 0.05 - a * 0.13;
      hand(p, "L", -1.16, 1.36 + upside * 0.2, 0.15, 1);
      hand(p, "R", 1.16, 1.36 + upside * 0.2, 0.15, 1);
      p.happy = 1;
      p.mouth = 0.8;
      p.earL = p.earR = lerp(0.3, -0.6, upside);
      p.wag = sin(w) * 1.2;
    },
    key: (c) => c.kb.nearest(sin(c.hits * 1.6) * 0.7, 0),
    hit(c) {
      c.fx.dust(c.side * 0.4, T, 0.3, 4, 0.8);
    },
  },

  // ───────── fast
  smash: {
    group: "fast",
    fn(p, c) {
      p.kz = 1.46;
      fierce(p);
      const d = (s: Side, t: number, m: number) => {
        const last = m < 0 === c.side < 0,
          a = last ? smooth(-0.02, 0.03, t) : 1 - smooth(0.01, 0.09, c.ht);
        hand(p, s, m * lerp(1.1, 0.46, a), lerp(2.15, 0.48, a), lerp(0.3, 1.36, a));
        return a;
      };
      const l = d("L", c.tL, -1),
        r = d("R", c.tR, 1),
        s = r - l,
        a = strike(c.ht, 0.04, 0.12);
      p.bz = 0.2 + a * 0.2;
      p.bx = s * 0.2;
      p.tw = -s * 0.4;
      p.roll = -s * 0.1;
      p.y = 0.1 * (1 - a);
      p.sq = 0.06 - a * 0.16;
      p.fLy = r > 0.5 ? 0.16 : 0;
      p.fRy = l > 0.5 ? 0.16 : 0;
      p.squint = c.hits % 8 > 4 ? 1 : 0;
      p.mouth = 0.8;
      p.ly = -0.5;
      p.wag = s * 1.4;
      p.kr = s * 0.04;
      p.ky = a * 0.0;
    },
    key: (c) => c.kb.nearest(c.side * 0.46, 0),
    hit(c) {
      splash(c, c.side * 0.46, 1.45);
      throwCaps(c, c.hits % 2 ? 2 : 1);
    },
  },
  flop: {
    tall: 1,
    group: "fast",
    on: true,
    fn(p, c) {
      // Dives on once, then every key makes the belly bounce; jumps again now and then.
      // Lands like a seal: the chest bends up, so the face looks at the viewer and not into the keys.
      const cyc = c.t % 3.2;
      const j = clamp(cyc / 0.5);
      const fl = smooth(0.3, 1, j);
      const up = sin(PI * j) * 0.75;
      const a = strike(c.ht, 0.04, 0.13);
      const w = c.t * 22;
      p.kz = 0.42;
      p.yaw = 0.2 + 0.28 * fl;
      p.pitch = 0.88 * fl;
      p.y = T + 0.16 * fl + up + (1 - a) * 0.12 * fl;
      p.x = -0.3 * fl;
      p.z = -0.4 * fl;
      p.bz = -0.95 * fl + a * 0.2;
      p.sq = -0.02 + a * 0.1 + up * 0.1;
      p.fb = 1;
      p.fLy = p.fRy = -0.16 * fl;
      p.fLz = 0.05 + sin(w) * 0.34 * fl;
      p.fRz = 0.05 - sin(w) * 0.34 * fl;
      p.fLp = p.fRp = 0.7 * fl;
      hand(p, "L", -1.36, 0.8 + sin(w) * 0.4, 0.2, 1);
      hand(p, "R", 1.36, 0.8 - sin(w) * 0.4, 0.2, 1);
      p.squint = fl > 0.9 && a > 0.5 ? 1 : 0;
      p.happy = up > 0.3 ? 1 : 0;
      p.mouth = 0.8;
      p.wag = sin(w);
      p.ly = 0.4;
      if (c.hitNow) c.ch.kick("belly", 2.4);
      if (c.pass(0.5, cyc)) {
        c.fx.dust(0, T, 0.6, 12, 1.5);
        throwCaps(c, 6, 1.1);
        c.ch.kick("s", -3);
        c.shake(0.09);
      }
    },
    hit(c) {
      throwCaps(c, 1);
    },
  },
  spin: {
    group: "fast",
    fn(p, c) {
      c.m.a = (c.m.a || 0) + (c.m.v || 0) * c.dt;
      c.m.v = lerp(c.m.v || 0, 5 + min(c.rate, 14) * 1.0, 1 - Math.exp(-c.dt * 8));
      const y = c.m.a,
        a = strike(c.ht, 0.05, 0.14);
      p.kz = 1.5;
      p.yaw = y;
      p.y = 0.14 + abs(sin(y)) * 0.1 - a * 0.06;
      p.x = sin(y * 0.5) * 0.16;
      p.roll = 0;
      p.sq = 0.06 - a * 0.1;
      p.bz = -0.2;
      const ey = y - 0.15,
        R = 1.12 + a * 0.3;
      p.fRx = p.x + sin(ey) * R;
      p.fRz = cos(ey) * R;
      p.fRy = 0.5 + a * 0.06;
      p.fRp = -1.0;
      p.fRw = ey;
      p.fLx = p.x;
      p.fLz = 0;
      p.fLy = p.y * 0.9;
      p.fLw = y;
      p.fLp = 0.3;
      hand(p, "L", -1.4, 0.95, 0.1, 1);
      hand(p, "R", 1.4, 0.95, 0.1, 1);
      p.mouth = 0.7;
      p.happy = 1;
      p.earL = p.earR = 0.8;
      p.kw = sin(c.hits) * 0.05;
    },
    hit(c) {
      throwCaps(c, 1, 0.95);
      splash(c, rnd(0.6), 1.5, 0.4);
      c.m.v = (c.m.v ?? 0) + 2.2;
      if (c.hits % 3 === 0) c.fx.dust(0, 0, 0.2, 4);
    },
  },
  butt2: {
    group: "fast",
    fn(p, c) {
      fierce(p);
      const a = strike(c.ht, 0.035, 0.11),
        w = 1 - a;
      p.kz = 1.52;
      p.pitch = a * 0.4 - w * 0.1;
      p.bz = a * 0.78 - w * 0.22;
      p.z = -a * 0.05;
      p.sq = w * 0.07 + a * 0.02;
      p.bx = sin(c.hits * 2.1) * 0.12;
      hand(p, "L", -0.96, 0.28, 1.2);
      hand(p, "R", 0.96, 0.28, 1.2);
      p.y = -0.05;
      p.squint = a > 0.3 ? 1 : 0;
      p.tailUp = a;
      p.wag = sin(c.t * 20) * 0.6;
      p.earF = -a;
      p.fLz = p.fRz = -0.12;
      p.kp = -a * 0.05;
      p.ky = w * 0.02;
    },
    key: (c) => [1, 2, 3, 7][c.hits % 4],
    hit(c) {
      splash(c, 0, 1.5, 0.5);
      throwCaps(c, c.hits % 3 ? 1 : 2);
      c.shake(0.02);
    },
  },
  juggle: {
    tall: 1,
    group: "fast",
    fn(p, c) {
      const N = 6,
        m = c.m,
        to = c.hits * 0.5;
      m.p = lerp(m.p ?? to - 0.5, to + min(c.ht * 1.2, 0.2), 1 - Math.exp(-c.dt * 16));
      const a = strike(c.ht, 0.05, 0.14);
      p.kz = 1.45;
      p.sq = 0.03 - a * 0.1;
      p.y = (1 - a) * 0.05;
      p.bx = c.side * 0.07;
      p.roll = -c.side * 0.04;
      p.fLy = c.side > 0 ? 0.1 : 0;
      p.fRy = c.side < 0 ? 0.1 : 0;
      const L = [-1.12, 1.12, 0.92],
        R = [1.12, 1.12, 0.92];
      p.happy = 0;
      p.open = 1.15;
      p.ly = 0.9;
      p.lx = sin(m.p * PI) * 0.7;
      p.mouth = 0.5;
      p.tongue = c.ch.id === "dog" ? 0.5 : 0;
      if (!c.calm)
        for (let i = 0; i < N; i++) {
          // each cap flies left to right and back in an arc, always in front of the face
          const u = ((m.p / N) * 2 + i / N) % 1,
            g = u < 0.5 ? u * 2 : u * 2 - 1,
            d = u < 0.5 ? 1 : -1,
            x = lerp(-1.12, 1.12, g) * d;
          c.kb.hold(
            [1, 2, 3, 6, 7, 8][i],
            vec.set(x, 1.28 + sin(PI * g) * 1.75, 0.95 + sin(PI * g) * 0.15),
            c.t * 6 + i,
            c.t * 5 + i * 2,
          );
        }
      const k = (s: number, q: number[]) => {
        const b = s === c.side ? a : 0;
        hand(p, s < 0 ? "L" : "R", q[0] - s * b * 0.1, q[1] - 0.15 + b * 0.34, q[2]);
      };
      k(-1, L);
      k(1, R);
      p.wag = c.side;
    },
    key: (c) => [0, 4, 5, 9, 10, 11, 12][c.hits % 7],
    exit(c) {
      c.kb.release();
    },
  },
  // Against the side of the screen: the keyboard goes into it.
  wallslam: {
    group: "fast",
    fn(p, c) {
      fierce(p);
      const d = c.m.v ?? 1;
      const wall = (d < 0 ? c.walls.left : c.walls.right) ?? 1.5;
      const hit = c.side > 0;
      const q = smooth(-0.02, 0.05, c.ht);
      const k = hit ? q : 1 - q; // 1 = against the edge, 0 = drawn back
      const a = hit ? strike(c.ht, 0.05, 0.14) : 0;
      p.x = d * lerp(-0.35, 0.05, k);
      p.kx = d * lerp(0.1, wall - 0.35, k);
      p.ky = lerp(1.7, 0.85, k) + bump(k) * 0.3;
      p.kz = lerp(0.9, 0.75, k);
      p.kr = d * lerp(0.4, -1.45, k);
      p.bx = d * lerp(-0.2, 0.3, k);
      p.roll = d * lerp(0.1, -0.14, k);
      p.yaw = d * lerp(0, 0.45, k);
      p.sq = lerp(0.1, -0.06, k) - a * 0.1;
      p.fLx += p.x;
      p.fRx += p.x;
      hand(p, "L", d * lerp(-0.6, 0.7, k) - 0.35, lerp(1.6, 0.9, k), 1, 1);
      hand(p, "R", d * lerp(-0.6, 0.7, k) + 0.35, lerp(1.6, 0.9, k), 1, 1);
      p.squint = k > 0.8 ? 1 : 0;
      p.mouth = 0.9;
      p.earL = p.earR = lerp(0, 0.8, k);
    },
    hit(c) {
      if (c.side < 0) return;
      const d = c.m.v ?? 1;
      const wall = (d < 0 ? c.walls.left : c.walls.right) ?? 1.5;
      c.fx.hit(d * (wall - 0.1), 1, 0.9, 6);
      throwCaps(c, 3, 1);
      c.shake(0.07);
    },
  },
  slam: {
    tall: 1,
    group: "fast",
    fn(p, c) {
      // Swings the keyboard by one end, beside the body, so that it never passes in front of the face.
      fierce(p);
      const dn = c.side > 0;
      const q = smooth(-0.02, 0.05, c.ht);
      const k = dn ? q : 1 - q; // 1 = on the floor, 0 = raised
      const a = dn ? strike(c.ht, 0.05, 0.14) : 0;
      p.x = lerp(-0.42, -0.3, k);
      p.kx = lerp(1.0, 0.72, k) + bump(k) * 0.35;
      p.ky = lerp(1.75, 0.02, k);
      p.kz = lerp(0.1, 1.5, k);
      p.kr = lerp(1.3, 0, k);
      p.kw = lerp(0.5, -0.15, k);
      p.bx = lerp(-0.26, 0.24, k);
      p.bz = lerp(-0.12, 0.26, k);
      p.roll = lerp(0.1, -0.08, k);
      p.sq = lerp(0.12, -0.08, k) - a * 0.1;
      p.y = lerp(0.2, -0.03, k);
      p.fLx += p.x;
      p.fRx += p.x;
      p.fLy = p.fRy = lerp(0.2, 0, k);
      p.fLp = p.fRp = lerp(0.6, 0, k);
      hand(p, "R", lerp(0.86, 0.72, k), lerp(0.98, 0.3, k), lerp(0.3, 0.9, k));
      hand(p, "L", -1.3, lerp(0.5, 1.4, k), 0.2, 1);
      p.squint = k > 0.8 ? 1 : 0;
      p.mouth = 0.9;
      p.earL = p.earR = lerp(0, 0.8, k);
      p.tailUp = k;
    },
    hit(c) {
      if (c.side > 0) {
        c.fx.dust(0.7, 0, 1.6, 8, 1.2);
        throwCaps(c, 3, 0.9);
        c.shake(0.05);
      } else throwCaps(c, 1, 0.8);
    },
  },
  run: {
    group: "fast",
    on: true,
    fn(p, c) {
      under(p);
      const step = (c.m.p = lerp(c.m.p ?? c.hits, c.hits, 1 - Math.exp(-c.dt * 26)));
      const f = (k: number) => {
          const w = (step + k) * PI;
          return [max(0, sin(w)) * 0.46, cos(w) * 0.5, sin(w)];
        },
        l = f(0),
        r = f(1),
        a = strike(c.ht, 0.04, 0.12);
      p.yaw = 0.62;
      p.pitch = 0.16;
      p.bz = 0.26;
      const C = cos(p.yaw),
        S = sin(p.yaw),
        pl = (s: Side, q: number[], x: number) => {
          p[`f${s}x`] = x * C + q[1] * S;
          p[`f${s}z`] = 0.06 - x * S + q[1] * C;
          p[`f${s}y`] = T - 0.03 + q[0];
          p[`f${s}p`] = q[1] < 0 ? 0.9 * q[0] * 2 : -0.5;
          p[`f${s}w`] = p.yaw;
        };
      pl("L", l, -0.4);
      pl("R", r, 0.4);
      p.y += 0.22 - a * 0.1;
      p.sq = 0.05 - a * 0.1;
      p.roll = l[2] * 0.07;
      p.tw = l[2] * 0.2;
      hand(p, "L", -1.18, 0.75, r[1] * 1.3, 1);
      hand(p, "R", 1.18, 0.75, l[1] * 1.3, 1);
      p.brow = 1;
      p.browA = 0.8;
      p.mouth = 0.7;
      p.earL = p.earR = 0.3;
      p.earF = 1;
      p.tailUp = 0.6;
      p.lx = 0.2;
      p.kr = l[2] * 0.02;
      if (c.every(0.24)) c.fx.sweat(c.ch.bodyPoint(0, 1.4, 0));
    },
    key: (c) => c.kb.nearest(c.side * 0.4, 0.2),
    hit(c) {
      throwCaps(c, 1, 0.85);
      c.fx.dust(-0.4, T, -0.3, 2, 0.8);
    },
  },

  headspin: {
    group: "fast",
    on: true,
    tall: 0.7,
    fn(p, c) {
      // Breakdance: spins on its head while the feet kick.
      c.m.v = lerp(c.m.v ?? 0, 5 + min(c.rate, 14) * 0.7, 1 - Math.exp(-c.dt * 8));
      c.m.a = (c.m.a ?? 0) + c.m.v * c.dt;
      const a = strike(c.ht, 0.05, 0.14);
      p.kz = 0.12;
      p.yaw = c.m.a;
      p.fz = PI;
      p.y = T + 0.12 + (c.ch.id === "cat" ? 0.12 : 0) + (1 - a) * 0.06;
      p.bx = sin(c.m.a * 1.5) * 0.12;
      p.sq = 0.03 - a * 0.12;
      p.fb = 1;
      const kick = c.side * (2 * smooth(-0.02, 0.06, c.ht) - 1);
      p.fLx = -0.78;
      p.fRx = 0.78;
      p.fLy = -0.1 - kick * 0.16;
      p.fRy = -0.1 + kick * 0.16;
      p.fLz = kick * 0.3;
      p.fRz = -kick * 0.3;
      p.fLp = p.fRp = 0.5;
      hand(p, "L", -1.2, 1.15 + a * 0.15, 0.2, 1);
      hand(p, "R", 1.2, 1.15 + a * 0.15, 0.2, 1);
      p.happy = 1;
      p.mouth = 0.9;
      p.earL = p.earR = -0.8;
      p.wag = kick;
      p.kw = sin(c.hits * 1.3) * 0.08;
    },
    key: (c) => c.kb.nearest(c.side * 0.7, 0.2),
    hit(c) {
      throwCaps(c, 1, 0.9);
      c.m.v = (c.m.v ?? 0) + 1.6;
      if (c.hits % 3 === 0) c.fx.dust(0, T, 0.3, 5);
    },
  },
  mill: {
    group: "fast",
    fn(p, c) {
      // Both arms go round like the sails of a windmill; each key is one sail coming down.
      fierce(p);
      c.m.p = lerp(c.m.p ?? c.hits, c.hits + min(c.ht * 2, 0.3), 1 - Math.exp(-c.dt * 24));
      const a = strike(c.ht, 0.04, 0.12);
      p.kz = 1.56;
      const sail = (s: Side, m: number) => {
        const w = (c.m.p! + (m < 0 ? 1 : 0)) * PI; // a multiple of 2 pi = down on the keys
        hand(p, s, m * (0.98 - 0.42 * max(0, cos(w))), 1.22 - cos(w) * 0.82, 0.72 + cos(w) * 0.6 - sin(w) * 0.85);
        return cos(w);
      };
      const l = sail("L", -1);
      const r = sail("R", 1);
      p.bz = 0.24 + a * 0.12;
      p.bx = (r - l) * 0.11;
      p.tw = (l - r) * 0.24;
      p.y = 0.02 + (1 - a) * 0.08;
      p.sq = 0.04 - a * 0.1;
      p.fLy = max(0, r) * 0.2;
      p.fRy = max(0, l) * 0.2;
      p.fLx = -0.52;
      p.fRx = 0.52;
      p.squint = a > 0.5 ? 1 : 0;
      p.mouth = 0.9;
      p.ly = -0.4;
      p.earL = p.earR = 0.4;
      p.earF = 0.7;
      p.tailUp = 0.5;
    },
    key: (c) => c.kb.nearest(c.side * 0.5, 0),
    hit(c) {
      splash(c, c.side * 0.5, 1.5);
      throwCaps(c, 1, 0.95);
    },
  },
  rodeo: {
    group: "fast",
    tall: 1,
    fn(p, c) {
      // Rides the bucking keyboard, one hand on it and one in the air.
      const q = smooth(-0.02, 0.07, c.ht);
      const s = c.side * (2 * q - 1);
      const a = strike(c.ht, 0.04, 0.16);
      const lift = 0.5 + bump(q) * 0.3 + (1 - a) * 0.08;
      p.kz = 0.35;
      p.ky = lift;
      p.kp = s * 0.36;
      p.kr = sin(c.hits * 1.9) * 0.14;
      p.kw = 0.25 + sin(c.t * 2.4) * 0.3;
      p.yaw = p.kw * 0.8;
      const y = lift + T - 0.05 + bump(q) * 0.12;
      sit(p, 1, y);
      p.y = y - 0.34;
      p.z = 0.05;
      p.pitch = p.kp * 0.4;
      p.bz = -s * 0.5 + 0.06;
      p.bx = sin(c.hits * 1.9) * 0.2;
      p.sq = 0.06 - a * 0.16;
      p.fb = 1;
      for (const f of ["L", "R"] as const) {
        const m = f === "L" ? -1 : 1;
        p[`f${f}x`] = m * 1.02;
        p[`f${f}y`] = 0.12 - s * 0.1;
        p[`f${f}z`] = 0.62 + s * 0.14;
        p[`f${f}p`] = -0.3 - s * 0.4;
      }
      hand(p, "L", -0.36, 0.3, 1.16, 1);
      const w = c.t * 15;
      hand(p, "R", 1.05 + cos(w) * 0.22, 1.72 + sin(w) * 0.1, 0.1 + sin(w) * 0.3, 1);
      p.squint = a > 0.7 ? 1 : 0;
      p.happy = a > 0.7 ? 0 : 1;
      p.mouth = 1;
      p.earL = p.earR = 0.2 + s * 0.6;
      p.wag = s;
      p.tailUp = s;
    },
    hit(c) {
      throwCaps(c, 1, 0.9);
      c.shake(0.015);
      if (c.side > 0) c.fx.dust(0, 0, 0.5, 5, 0.9);
    },
  },

  // ───────── after a rush
  pant: {
    group: "pant",
    dur: 8,
    fn(p, c) {
      const k = smooth(0, 0.35, c.t),
        fade = 1 - 0.55 * smooth(4.5, 8, c.t),
        w = c.t * 12.5,
        b = sin(w) * fade;
      p.kz = 1.98;
      p.bz = 0.3 * k + b * 0.06;
      p.pitch = 0.08 * k;
      p.sq = -0.07 * k + b * 0.085;
      p.y = -0.08 * k + b * 0.02;
      p.fLx = -0.56;
      p.fRx = 0.56;
      p.fLw = -0.4;
      p.fRw = 0.4;
      hand(p, "L", -0.8, 0.3 + b * 0.02, 0.62);
      hand(p, "R", 0.8, 0.3 + b * 0.02, 0.62);
      p.mouth = 0.75 + b * 0.25;
      p.tongue = 1;
      p.lid = 0.18;
      p.brow = 1;
      p.browA = -1;
      p.ly = 0.75;
      p.earL = p.earR = -0.3;
      p.tailUp = -0.5;
      p.bx = sin(c.t * 1.9) * 0.05;
      if (c.every(0.5)) c.fx.breath(c.ch.bodyPoint(0, 0.5, 1.25));
      if (c.every(0.2 / fade)) c.fx.sweat(c.ch.bodyPoint(0, 1.3, 0.2), 0.8);
    },
  },
  fan: {
    group: "pant",
    dur: 8,
    fn(p, c) {
      const k = smooth(0, 0.3, c.t),
        fade = 1 - 0.5 * smooth(4.5, 8, c.t),
        b = sin(c.t * 11.5) * fade,
        f = sin(c.t * 19);
      sit(p, k);
      p.kz = 2.02;
      p.bz = -0.1 + b * 0.05;
      p.bx = -0.12 + sin(c.t * 1.3) * 0.07;
      p.sq = -0.08 + b * 0.08;
      p.roll = 0.05;
      hand(p, "L", -1.12, 0.06, 0.1, 1);
      hand(p, "R", 1.02 + f * 0.05, 0.98 + f * 0.17, 0.92, 1);
      p.mouth = 0.7 + b * 0.25;
      p.tongue = 1;
      p.lid = 0.3;
      p.brow = 1;
      p.browA = -1;
      p.ly = 0.35;
      p.earL = p.earR = -0.35;
      p.fLp -= sin(c.t * 2) * 0.08;
      if (c.every(0.52)) c.fx.breath(c.ch.bodyPoint(0, 0.5, 1.25));
      if (c.every(0.26 / fade)) c.fx.sweat(c.ch.bodyPoint(0, 1.3, 0.2), 0.7);
      if (c.pass(0.22, c.t)) {
        c.fx.dust(0, 0, 0.3, 8, 1.1);
        c.ch.kick("s", -2.5);
      }
    },
  },

  // ───────── after a long rush: gives up. Each ends flat on the floor and stays there; getting up is `getup`.
  faceplant: {
    group: "collapse",
    dur: 10,
    fn(p, c) {
      // Sways, goes stiff, lands face first in the keys; in the end rolls off onto its side.
      const t = c.t;
      const pre = smooth(0, 0.25, t) * smooth(0.75, 0.55, t);
      const f = fall(t, 0.55, 0.88);
      spent(p, c, sin(t * 4.4) * smooth(1.6, 2.6, t));
      p.bx = sin(t * 13) * 0.2 * pre;
      p.bz = -0.4 * pre;
      p.sq += 0.14 * pre;
      p.pitch = -0.14 * pre + 1.5 * f;
      p.y = 0.86 * f + bounces(t - 0.88, 0.5);
      p.z = -0.3 * f;
      p.kz = lerp(1.42, 0.95, f);
      p.fb = smooth(0.02, 0.3, f);
      const kick = bounces(t - 0.88, 0.7);
      p.fLy = -0.06 * f;
      p.fRy = -0.06 * f;
      p.fLz = p.fRz = -0.15 * f - kick;
      p.fLp = p.fRp = (0.7 + kick) * f;
      hand(p, "L", lerp(-1.3, -1.42, f), lerp(0.5 + sin(t * 24) * 0.6 * pre + pre, 0.95, f), lerp(0.2, 0.4, f), 1);
      hand(p, "R", lerp(1.3, 1.42, f), lerp(0.5 - sin(t * 24) * 0.6 * pre + pre, 0.95, f), lerp(0.2, 0.4, f), 1);
      p.ko = t > 0.85 ? 1 : 0;
      p.open = t < 0.85 ? 1.25 : 0.6;
      p.earL = p.earR = lerp(0.6 * pre, -0.4, f);
      if (c.pass(0.88, t)) {
        crash(c, 0, 1.2, 1.2);
        throwCaps(c, 8, 1.1);
      }
      if (c.pass(1.26, t)) crash(c, 0, 1, 0.5);
      if (t > 3.4 && t < 8 && c.every(1.1)) c.fx.breath(c.ch.bodyPoint(0, 0.5, 1.2));
      flat(p, c, smooth(7.4, 8.4, t));
    },
  },
  puddle: {
    group: "collapse",
    dur: 10,
    fn(p, c) {
      // Melts over the keyboard like ice cream, then keels over.
      const t = c.t;
      const pre = smooth(0, 0.2, t) * smooth(0.6, 0.4, t);
      const k = 0.45 * smooth(0.4, 0.9, t) + 0.55 * smooth(1.0, 2.1, t);
      const wave = sin(t * 2.6);
      spent(p, c, wave * 0.6);
      p.sq += 0.16 * pre - 0.48 * k;
      p.tw = sin(t * 34) * 0.12 * pre + 0.3 * k * sin(t * 0.8);
      p.bx = 0.22 * k * sin(t * 1.1 + 1);
      p.bz = -0.1 * k + 0.3 * smooth(0.4, 0.9, t) * (1 - smooth(1, 2.1, t));
      p.y = -0.32 * k;
      p.z = 0.3 * k;
      p.kz = lerp(1.42, 1.66, k);
      for (const s of ["L", "R"] as const) {
        const m = s === "L" ? -1 : 1;
        p[`f${s}x`] = m * lerp(0.42, 1.08, k);
        p[`f${s}z`] = lerp(0.05, 1.62, k);
        p[`f${s}w`] = m * lerp(0.22, 0.7, k);
        p[`f${s}p`] = -0.9 * k;
        p[`f${s}y`] = 0.1 * k;
        hand(p, s, m * lerp(1.22, 1.42, k), lerp(0.7, 0.14, k), lerp(0.2, 0.9, k), 0);
      }
      p.lid = 0.55 * k;
      p.ly = -0.3 * k;
      p.mouth = 0.4 + wave * 0.1;
      if (t > 0.9 && t < 7.5 && c.every(0.85)) {
        c.ch.kick("rip", 0.9);
        c.ch.kick("belly", 0.8);
      }
      if (t < 7 && c.every(0.3)) c.fx.sweat(c.ch.bodyPoint(0, 1.1, 0.4), 0.45);
      if (c.pass(0.95, t)) c.kb.press(7);
      if (c.pass(1.7, t)) c.kb.press(2);
      flat(p, c, smooth(2.4, 3.1, t));
      if (c.pass(3.0, t)) crash(c, 0.3, 0.2, 0.8);
    },
  },
  timber: {
    group: "collapse",
    dur: 10,
    fn(p, c) {
      // Stiff as a board: stares, rocks, hangs for a moment at the point of no return and goes over like a tree.
      const t = c.t;
      const rock = 0.13 * sin(t * 9) * smooth(0, 0.2, t) * smooth(0.8, 0.5, t) + 0.18 * smooth(0.5, 0.8, t);
      const f = fall(t, 0.95, 1.4);
      const th = rock + 1.52 * f - 0.3 * bounces(t - 1.4, 1);
      topple(p, abs(th), "roll", -Math.sign(th) || -1);
      p.y += bounces(t - 1.4, 0.3);
      p.x = 0.6 * f;
      p.pitch = -0.2 * f;
      p.yaw = 0.12 * f;
      p.bx = 0.12 * smooth(2.6, 3.4, t) * sin(t * 1.3);
      p.kz = lerp(1.42, 1.95, f);
      p.hot = 0.7 * smooth(9, 2, t);
      p.sq = 0.05 * (1 - f) + sin(t * 4.2) * 0.03 * smooth(2.4, 3, t);
      hand(p, "L", -1.3, 0.5, 0.02, 1);
      hand(p, "R", 1.3, 0.5, 0.02, 1);
      p.fLw = p.fRw = 0;
      p.ko = t > 1.38 ? 1 : 0;
      p.open = 1.25;
      p.mouth = t > 2.6 ? 0.5 + sin(t * 4.2) * 0.2 : 0;
      p.tongue = smooth(2.6, 2.9, t);
      p.earL = p.earR = 0.5 * (1 - f) - 0.3 * f;
      if (c.pass(1.4, t)) {
        crash(c, -0.4, 0, 1.3);
        throwCaps(c, 4, 0.8);
      }
      if (c.pass(1.78, t)) crash(c, -0.4, 0, 0.5);
    },
  },
  soul: {
    group: "collapse",
    dur: 10,
    tall: 1,
    fn(p, c) {
      // Slumps down; its soul drifts out of the mouth and waves goodbye while the body keels over.
      const t = c.t;
      const k = smooth(0.1, 0.45, t);
      const gone = smooth(1.1, 2.4, t);
      spent(p, c, sin(t * 3) * (1 - gone * 0.8));
      sit(p, k);
      p.kz = 2.0;
      p.bx = -0.34 * k + sin(t * 1.2) * 0.04;
      p.bz = -0.2 * k;
      p.sq += -0.14 * k;
      p.mouth = gone > 0 ? 0.95 : 0.7;
      p.tongue = 0;
      p.ko = t > 0.4 ? 1 : 0;
      p.open = 0.7;
      hand(p, "L", -1.2, 0.1, 0.3, 1);
      hand(p, "R", 1.2, 0.1, 0.3, 1);
      p.earL = p.earR = -0.5;
      flat(p, c, smooth(2.6, 3.5, t));
      if (gone > 0.01) {
        const m = c.ch.bodyPoint(0, 0.6, 0.95);
        const x = lerp(m.x, 0.72 + sin(t * 1.5) * 0.14, gone);
        const y = lerp(m.y, 2.62 + sin(t * 2.3) * 0.08, gone ** 0.8);
        const wave = t > 3 && t < 5.4 ? sin(t * 11) * 0.22 : 0;
        c.fx.ghost(vec.set(x, y, lerp(m.z, 0.9, gone)), (0.25 + 0.75 * gone) * 1.15, -0.34 * gone + wave);
      }
      if (c.pass(0.4, t)) crash(c, 0, 0.4, 0.7);
      if (c.pass(3.4, t)) crash(c, 0.3, 0.2, 0.8);
    },
  },
  crawl: {
    group: "collapse",
    dur: 10,
    fn(p, c) {
      // Drags itself to the keyboard on shaking arms for one last key, and does not make it.
      const t = c.t;
      const k = smooth(0.1, 0.6, t);
      const go = smooth(0.7, 3.5, t);
      const w = t * 5.2;
      const drop = smooth(3.9, 4.06, t);
      const live = k * (1 - drop);
      const pull = sin(w) * live * smooth(0.6, 0.9, t);
      const tremble = sin(t * 46) * 0.03 * live;
      spent(p, c, sin(t * 6) * (1 - drop * 0.6));
      p.yaw = 0.95 * k;
      p.pitch = lerp(1.12, 1.2, drop) * k;
      p.y = lerp(0.5 + abs(pull) * 0.08, 0.3, drop) * k + tremble;
      p.x = lerp(-1.1, -0.8, go) * k;
      p.z = lerp(-0.6, -0.2, go) * k;
      p.bz = lerp(-0.8, -0.9, drop) * k + pull * 0.1;
      p.tw = -0.5 * k;
      p.bx = pull * 0.16 + tremble;
      p.kz = lerp(1.42, 1.85, k);
      p.kx = 0.3 * k;
      p.fb = smooth(0.05, 0.4, k);
      p.fLz = -0.1 * k + pull * 0.3;
      p.fRz = -0.1 * k - pull * 0.3;
      p.fLy = p.fRy = -0.1 * k;
      p.fLp = p.fRp = 0.7 * k;
      const reach = smooth(3.0, 3.5, t) * k;
      const grab = (s: Side, m: number) => {
        const f = sin(w + (m < 0 ? 0 : PI));
        const b = c.ch.bodyPoint(m * 0.95, 0.95, 0.2);
        hand(p, s, b.x + m * 0.12, 0.1 + max(0, f) * 0.34 * live + abs(tremble) * 2, b.z + 0.35 + f * 0.22 * live);
      };
      grab("L", -1);
      grab("R", 1);
      if (reach > 0) {
        p.hRx = lerp(p.hRx, 1.2, reach);
        p.hRy = lerp(p.hRy, lerp(0.95 + tremble * 3, 0.1, drop), reach);
        p.hRz = lerp(p.hRz, 0.85, reach);
      }
      p.ly = 0.4 * live;
      p.lx = 0.4 * live;
      p.ko = t > 4.02 ? 1 : 0;
      p.lid = 0.2;
      if (c.pass(0.5, t)) crash(c, 0, 0.6, 0.6);
      if (c.pass(4.06, t)) {
        crash(c, 0.2, 1.1, 0.9);
        c.ch.kick("bz", 2);
      }
      if (t < 4 && c.every(0.22)) c.fx.sweat(c.ch.bodyPoint(0, 1.3, 0.2), 0.8);
      flat(p, c, smooth(4.5, 5.3, t));
    },
  },
  overheat: {
    group: "collapse",
    dur: 10,
    tall: 0.6,
    fn(p, c) {
      // A kettle: steam out of both ears, higher and higher, until it blows its top and sits there smoking.
      const t = c.t;
      const boil = smooth(0, 2.3, t) * (t < 2.4 ? 1 : 0);
      const u = t - 2.4;
      const jump = bump(u / 0.5) * (u > 0 && u < 0.5 ? 1 : 0);
      const k = smooth(0.1, 0.5, u) * smooth(10, 8.6, t);
      const f = sin(t * lerp(38, 64, boil));
      const cough = [1.7, 3.3, 4.6].reduce((m, at) => max(m, bump((u - at) / 0.36) * (u > at ? 1 : 0)), 0);
      p.hot = t < 2.4 ? 0.7 + boil * 0.3 : 1 - 0.75 * smooth(0, 5.5, u);
      sit(p, k);
      p.y += f * 0.025 * boil + jump * 0.75;
      p.fLy += jump * 0.6;
      p.fRy += jump * 0.6;
      p.x = f * 0.035 * boil;
      p.sq = boil * 0.16 + f * 0.02 * boil + jump * 0.2 - 0.12 * k + sin(u * 3) * 0.03 * k - cough * 0.12;
      p.bz = -0.12 * boil - 0.06 * k + cough * 0.4;
      p.bx = 0.14 * k * sin(t * 1.4);
      p.kz = lerp(1.42, 2.0, k);
      if (boil) c.ch.kick("belly", 0.5 * boil);
      hand(p, "L", lerp(-1.16, -1.24, k), lerp(lerp(0.5, 0.9, boil) + jump, 0.08, k), 0.25, 1);
      hand(p, "R", lerp(1.16, 1.24, k), lerp(lerp(0.5, 0.9, boil) + jump, 0.08, k), 0.25, 1);
      p.squint = t < 2.4 ? 1 : 0;
      p.ko = u > 0 && u < 1.6 ? 1 : 0;
      p.lid = 0.45 * k;
      p.mouth = u > 0 ? max(0.3, cough) : 0.1;
      p.brow = 1;
      p.browA = u > 0 ? -1 : 0.8;
      p.earL = p.earR = lerp(0.9 * boil, -0.6, k) + f * 0.1 * boil;
      p.tailUp = boil - k;
      if (t < 2.4 && c.every(lerp(0.16, 0.05, boil)))
        for (const s of [-1, 1]) c.fx.steam(c.ch.bodyPoint(s * 0.72, 1.2, 0), 0.7 + boil * 0.5, s);
      if (c.pass(2.42, t)) {
        crash(c, 0, 0.2, 1);
        c.ch.kick("s", 8);
        for (let i = 0; i < 12; i++) c.fx.steam(headPoint(c, rnd(0.5)), 1.8, 0, i % 3 ? "#8d9297" : "#5f6368");
      }
      if (c.pass(2.92, t)) crash(c, 0, 0.4, 1);
      if (u > 0.5 && u < 6 && c.every(0.22)) c.fx.steam(headPoint(c, rnd(0.2)), 1.1, 0, "#9aa0a5");
      if (cough > 0.9 && c.every(0.06)) c.fx.steam(c.ch.bodyPoint(0, 0.55, 1.15), 0.9, 0, "#7b8085");
    },
  },
  beetle: {
    group: "collapse",
    dur: 10,
    fn(p, c) {
      // Slips, crashes on its back and lies there with twitching feet, then rolls onto its side.
      const t = c.t;
      const slip = bump(t / 0.5) * (t < 0.5 ? 1 : 0);
      const f = smooth(0.12, 0.55, t);
      const beat = t % 1.9;
      const twitch = t > 1.4 ? smooth(0, 0.06, beat) * smooth(0.75, 0.3, beat) * sin(t * 44) : 0;
      spent(p, c, sin(t * 4));
      p.yaw = -0.95 * f;
      p.tw = 0.85 * f;
      p.fy = 0.6 * f;
      p.pitch = -1.36 * f;
      p.y = 0.5 * f + slip * 0.7 + bounces(t - 0.55, 0.36);
      p.x = -0.6 * f;
      p.z = 0.3 * f;
      p.bz = 0.5 * f;
      p.bx = sin(t * 1.5) * 0.1 * f;
      p.kz = lerp(1.42, 2.02, f);
      p.kx = -0.25 * f;
      p.fb = smooth(0.05, 0.3, f);
      p.fLx = -0.46;
      p.fRx = 0.46;
      p.fLx = lerp(-0.42, -0.62, f);
      p.fRx = lerp(0.42, 0.62, f);
      p.fLy = (-0.2 + twitch * 0.16) * f;
      p.fRy = (-0.2 - twitch * 0.16) * f;
      p.fLz = (0.5 + twitch * 0.3) * f;
      p.fRz = (0.5 - twitch * 0.3) * f;
      p.fLp = (-0.2 + twitch * 0.5) * f;
      p.fRp = (-0.2 - twitch * 0.5) * f;
      hand(p, "L", lerp(-1.22, -1.38, f), 0.75 + twitch * 0.1 + slip, lerp(0.2, 0.0, f), 1);
      hand(p, "R", lerp(1.22, 1.38, f), 0.75 - twitch * 0.1 + slip, lerp(0.2, 0.0, f), 1);
      p.ko = t > 0.5 ? 1 : 0;
      p.open = 1.25;
      p.sq += abs(twitch) * 0.04;
      if (c.pass(0.55, t)) {
        crash(c, 0, 0.2, 1.2);
        throwCaps(c, 4, 0.8);
      }
      if (c.pass(0.93, t)) crash(c, 0, 0.2, 0.5);
      flat(p, c, smooth(7.4, 8.4, t));
    },
  },
  balloon: {
    group: "collapse",
    dur: 10,
    tall: 1,
    fn(p, c) {
      // Holds its breath, lets go, whizzes about like a balloon and flutters down as an empty skin. Fills up again lying there.
      const t = c.t;
      const puff = smooth(0, 0.5, t) * (t < 0.62 ? 1 : 0);
      p.puff = 1.45 * smooth(0.9, 0.62, t); // full from the first moment: it has been swelling up to here
      const u = clamp((t - 0.62) / 2.1);
      const fly = t > 0.62 && u < 1 ? 1 : 0;
      const empty = smooth(0.2, 1, u);
      const pumps = [7.4, 8.1, 8.8].reduce((s, at) => s + smooth(at, at + 0.14, t) / 3, 0);
      const limp = empty * (1 - pumps);
      const w = u * PI * 2;
      const h = smooth(0, 0.14, u) * smooth(1, 0.8, u);
      p.sq = 0.1 * puff - 0.47 * limp + (t < 7 ? sin(t * 3) * 0.02 * empty : 0);
      if (puff) c.ch.kick("belly", 0.9 * puff);
      p.x = sin(w * 2) * 0.5 * h;
      p.y = h * (0.75 + sin(w * 3) * 0.3) - 0.33 * limp * (1 - h);
      p.z = sin(w) * 0.2 * h;
      p.fz = u < 1 ? -w * 2 * smooth(0, 0.1, u) : 0; // two full turns: the same as none
      p.yaw = sin(w * 2) * 0.5 * h;
      p.tw = 0.5 * sin(t * 24) * h + 0.55 * limp * (1 - h);
      p.bx = -0.3 * limp * (1 - h) + sin(t * 31) * 0.25 * h;
      p.bz = -0.16 * limp * (1 - h);
      p.fb = h;
      p.kz = 1.95;
      for (const s of ["L", "R"] as const) {
        const m = s === "L" ? -1 : 1;
        p[`f${s}x`] = m * lerp(0.42, 1.0, limp);
        p[`f${s}z`] = 0.05 + 0.75 * limp * (1 - h) + sin(t * 30 + m) * 0.3 * h;
        p[`f${s}w`] = m * lerp(0.22, 0.9, limp);
        hand(p, s, m * 1.3, lerp(0.6 + sin(t * 33 + m) * 0.5 * h, 0.3, limp), 0.3 * limp, 1);
      }
      p.hot = puff * 0.9 + (t > 0.62 ? 0.8 * smooth(3, 0.7, t) : 0);
      p.squint = puff || (fly && u < 0.5) ? 1 : 0;
      p.ko = limp > 0.5 ? 1 : 0;
      p.mouth = puff ? 0 : fly ? 0.9 : 0.25;
      p.open = 1.2;
      p.earL = p.earR = -0.7 * limp;
      p.tailUp = -limp;
      if (fly && c.every(0.035)) {
        const b = c.ch.bodyPoint(0, 0.55, 1.1);
        c.fx.steam(b, 0.8 * (1 - u * 0.5));
      }
      if (c.pass(2.72, t)) crash(c, 0, 0.4, 0.6);
      for (const at of [7.4, 8.1, 8.8])
        if (c.pass(at, t)) {
          c.ch.kick("s", 4);
          c.ch.kick("belly", 3);
          c.fx.dust(0, 0, 0.5, 6, 0.8);
        }
      // Like the others it ends lying down, to get up from there.
      flat(p, c, smooth(7.4, 8.4, t));
    },
  },

  // ───────── a new character says hello
  greet: {
    group: "greet",
    dur: 1.3,
    fn(p, c) {
      const t = c.t;
      const k = smooth(0, 0.12, t) * smooth(1.3, 1.05, t);
      p.mouth = 0.6 * k;
      if (c.ch.id === "duck") {
        // Two flaps and quacks.
        const f = sin(t * 32);
        const q = abs(sin(t * 8));
        hand(p, "L", -1.3, 0.6 + k * (0.5 + f * 0.55), 0.1, 1);
        hand(p, "R", 1.3, 0.6 + k * (0.5 + f * 0.55), 0.1, 1);
        stand(p, 0.14 * k * q);
        p.bz = -0.16 * k;
        p.mouth = q * k;
        p.happy = 1;
      } else if (c.ch.id === "dog") {
        // Hops, wags with the whole body, tongue out.
        const w = sin(t * 19);
        const hop = abs(sin(t * 7.2)) * 0.24 * k;
        stand(p, hop);
        p.bx = w * 0.16 * k;
        p.tw = -w * 0.3 * k;
        p.wag = w * 2;
        p.tongue = k;
        p.mouth = 0.8 * k;
        p.earL = p.earR = hop * 3;
        p.hLy += hop * 2;
        p.hRy += hop * 2;
      } else {
        // One cool wave.
        const w = sin(t * 15);
        hand(p, "R", 1.12 + w * 0.12 * k, lerp(0.34, 1.6, k), 0.35, 1);
        p.bx = -0.2 * k;
        p.roll = 0.05 * k;
        p.lid = 0.35 * k;
        p.mouth = 0.2 * k;
        p.earR = 0.5 * k;
        p.wag = sin(t * 5) * 0.7;
      }
    },
  },

  // ───────── beaten (see hit.ts)
  down: {
    group: "hurt",
    deaf: true,
    fn(p, c) {
      // Topples sideways like a tree and lies there with crossed eyes while its soul peeks out.
      const th = fall(c.t, 0.05, 0.42) * 1.52;
      topple(p, th, "roll", -1);
      p.x = 0.6 * smooth(0, 1.5, th);
      p.ko = 1;
      p.mouth = 0.75 + sin(c.t * 5) * 0.1;
      p.tongue = 1;
      p.sq = sin(c.t * 4) * 0.025;
      p.earL = p.earR = -0.8;
      p.kz = 1.7;
      // Legs twitch now and then.
      const twitch = bump((c.t % 1.1) / 0.25) * (c.t % 1.1 < 0.25 ? 1 : 0);
      p.fRy += twitch * 0.14;
      p.fRx += twitch * 0.1;
      hand(p, "L", -1.15, 0.5, 0.3, 1);
      hand(p, "R", 1.2, 0.75 + twitch * 0.1, 0.25, 1);
      if (c.pass(0.43, c.t)) crash(c, -0.4, 0.2, 0.8);
      const up = smooth(0.7, 1.5, c.t) * smooth(3, 2.5, c.t);
      if (up) c.fx.ghost(vec.set(-0.75 + sin(c.t * 3) * 0.08, 1.2 + up * 0.7, 0.3), up * 0.8, sin(c.t * 3) * 0.2, 1);
    },
  },
  // Every wound it can have: it lies there as good as gone until it is revived. Meant to be funny, not sad: tongue
  // out, paws folded, a foot that still twitches, and its soul hovering above with a halo.
  gone: {
    group: "hurt",
    deaf: true,
    tall: 0.6,
    fn(p, c) {
      flat(p, c);
      const t = c.calm ? 0 : c.clock;
      p.sq = sin(t * 1.6) * 0.015;
      p.mouth = 0.6;
      hand(p, "L", -0.16, 0.08, 1.12, 1);
      hand(p, "R", 0.16, 0.04, 1.16, 1);
      p.fRy = bump((t % 5) / 0.4) * (t % 5 < 0.4 ? abs(sin(t * 30)) : 0) * 0.16;
      c.fx.ghost(vec.set(-0.95 + sin(t * 0.7) * 0.22, 2.3 + sin(t * 1.9) * 0.12, 0.4), 0.95, sin(t * 1.3) * 0.18);
    },
  },
  // Three ways to get up for each of them; `c.m.v` says which (0 to 2). The lines that go with them are in says.ts.
  getup: {
    group: "hurt",
    deaf: true,
    dur: 2.5,
    fn(p, c) {
      const who = c.ch.id as CharId;
      const v = c.m.v ?? 0;
      const t = c.t;
      const k = c.calm ? 0.3 : 1; // reduced motion: the same, with smaller swings
      const win = (from: number, to: number) => bump((t - from) / (to - from)); // 0, up to 1, and 0 again
      // Rises from the floor between `from` and `to`; back on its feet, the keyboard is where it was.
      const rise = (from: number, to: number) => {
        const r = smooth(from, to, t);
        topple(p, 1.52 * (1 - r), "roll", -1);
        p.x = 0.6 * smooth(0, 1.5, 1.52 * (1 - r));
        p.kz = lerp(1.7, 1.42, r);
        return r;
      };
      const arms = (k: number, x: number, y: number, z: number) => {
        hand(p, "L", lerp(p.hLx, -x, k), lerp(p.hLy, y, k), lerp(p.hLz, z, k), 1);
        hand(p, "R", lerp(p.hRx, x, k), lerp(p.hRy, y, k), lerp(p.hRz, z, k), 1);
      };
      p.ko = 1 - smooth(0.1, 0.4, t);
      if (who === "duck") {
        if (v === 0) {
          // Up with a jump, shakes the feathers, then pushes out its chest, a wing on each hip.
          rise(0.05, 0.4);
          const j = clamp((t - 0.15) / 0.5);
          stand(p, 4 * j * (1 - j) * 0.7 * k);
          const sh = win(0.75, 1.45);
          p.roll += sin(t * 38) * 0.09 * sh * k;
          p.bx += sin(t * 38 + 1) * 0.12 * sh * k;
          p.fRy += max(0, sin(t * 17)) * 0.08 * sh * k;
          const pride = smooth(1.45, 1.8, t) * smooth(2.5, 2.2, t);
          arms(max(pride, sh), 1.05, 0.5, 0.35);
          p.open = 1 - pride;
          p.bz -= 0.26 * pride;
          p.sq += 0.06 * pride;
          p.mouth = 0.2 * win(1.8, 2.3) + 0.5 * sh;
          p.tailUp = 0.8;
          if (c.pass(0.45, t)) c.fx.dust(0, 0, 0.3, 8, 1);
        } else if (v === 1) {
          // Props itself up on its wings, wobbles to its feet and stamps once.
          const r = rise(0.2, 1.0);
          p.roll += sin(t * 9) * 0.12 * (1 - r) * k;
          p.sq -= 0.08 * win(0.2, 1.0);
          arms(win(0.1, 1.1), 0.9, 0.2, 0.6);
          const st = win(1.0, 1.25);
          stand(p, st * 0.18 * k);
          p.fLy += st * 0.12 * k;
          if (c.pass(1.12, t)) {
            c.fx.dust(0, 0, 0.3, 10, 1.2);
            c.ch.kick("s", -4);
          }
          const way = win(1.3, 2.4);
          p.roll += sin(t * 8) * 0.1 * way * k;
          p.x += sin(t * 4) * 0.14 * way * k;
          p.brow = 1;
          p.browA = 1;
          p.mouth = 0.6 * win(1.0, 1.4);
          p.tailUp = 1;
        } else {
          // One eye opens; it sneaks up, wipes its bill with a wing and looks as if nothing happened.
          const r = rise(0.5, 1.4);
          p.lid = 0.7 * (1 - smooth(1.2, 1.6, t));
          p.happy = 0;
          p.pitch += 0.12 * (1 - r) * k;
          const wipe = win(1.45, 2.1);
          hand(p, "R", lerp(p.hRx, 0.3, wipe), lerp(p.hRy, 1.05, wipe), lerp(p.hRz, 0.9, wipe), 1);
          p.mouth = 0.15 * wipe;
          p.open = 1 - 0.5 * win(1.6, 2.4);
          p.bz -= 0.2 * smooth(1.9, 2.2, t) * smooth(2.5, 2.3, t);
          p.tailUp = 0.6;
        }
      } else if (who === "dog") {
        if (v === 0) {
          // Staggers up, shakes itself like a wet dog and wags its tail.
          const r = rise(0.2, 1.0);
          p.roll += sin(t * 9) * 0.16 * (1 - r) * win(0.2, 1.2) * k;
          p.lx = sin(t * 8) * 0.8 * (1 - r);
          p.lid = 0.3 * (1 - r);
          const sh = win(1.1, 1.9);
          p.yaw += sin(t * 40) * 0.38 * sh * k;
          p.roll += sin(t * 40 + 1.2) * 0.08 * sh * k;
          p.earL = p.earR = sin(t * 40) * 0.9 * sh;
          p.mouth = 0.4 * sh;
          const tail = smooth(1.8, 2.0, t);
          p.happy = tail;
          p.tongue = tail;
          p.mouth = max(p.mouth, 0.55 * tail);
          p.wag = sin(t * 24) * 1.5 * tail;
          p.tailUp = 0.5 * tail;
          if (c.pass(1.3, t) || c.pass(1.6, t)) c.fx.dust(0, 0.5, 0.5, 6, 1);
        } else if (v === 1) {
          // Up in a flash, bows with its bottom in the air, then bounces: play with me!
          rise(0.05, 0.4);
          const bow = win(0.45, 1.5);
          p.pitch += 0.55 * bow * k;
          p.y -= 0.12 * bow;
          arms(bow, 0.62, 0.2, 1.15);
          p.happy = 1;
          p.mouth = 0.55;
          p.tongue = 1;
          p.wag = sin(t * 26) * 1.6;
          p.tailUp = 0.8;
          stand(p, abs(sin(t * 10)) * 0.2 * smooth(1.5, 1.7, t) * k);
          p.earL = p.earR = 0.5;
        } else {
          // Sniffles, rubs its nose with a paw, perks up and hops about.
          const r = rise(0.3, 1.1);
          p.brow = 1;
          p.browA = -1;
          p.ly = 0.5 * (1 - smooth(1.4, 1.7, t));
          p.earL = p.earR = -0.8 * (1 - smooth(1.4, 1.8, t));
          p.sq += sin(t * 14) * 0.02 * (1 - r);
          const rub = win(0.9, 1.6);
          hand(p, "R", lerp(p.hRx, 0.25, rub), lerp(p.hRy, 0.9, rub), lerp(p.hRz, 1.0, rub), 1);
          const up = smooth(1.6, 1.8, t);
          p.happy = up;
          p.mouth = 0.55 * up;
          p.tongue = up;
          p.wag = sin(t * 24) * 1.4 * up;
          stand(p, abs(sin((t - 1.7) * 8)) * 0.24 * up * smooth(2.5, 2.2, t) * k);
        }
      } else {
        if (v === 0) {
          // Rises slowly, stretches long with a big yawn, then fixes you with a glare.
          const r = rise(0.3, 1.3);
          const st = win(0.9, 1.8);
          p.pitch += 0.5 * st * k;
          p.bz += 0.3 * st;
          p.y -= 0.1 * st;
          arms(st, 0.7, 0.25, 1.2);
          p.mouth = st;
          p.lid = max(0.6 * (1 - r), 0.8 * st);
          p.tailUp = 0.7 * st;
          const glare = smooth(1.8, 2.1, t);
          p.brow = glare;
          p.browA = glare;
          p.lid = max(p.lid - st * 0.2, 0.55 * glare);
          p.earL = p.earR = -1 * glare;
          p.tailUp = max(p.tailUp, glare);
          p.lx = p.ly = 0;
          p.mouth *= 1 - glare;
        } else if (v === 1) {
          // Sits up, licks a paw and washes its face as if it had meant to lie there; then turns away.
          rise(0.3, 0.9);
          const wash = win(0.9, 1.9);
          hand(p, "R", lerp(p.hRx, 0.3, wash), lerp(p.hRy, 1.0, wash), lerp(p.hRz, 0.95, wash), 1);
          p.sq += sin(t * 14) * 0.02 * wash;
          p.tongue = wash * (sin(t * 14) > 0 ? 1 : 0.3);
          p.lid = 0.5 * (1 - smooth(1.8, 2.1, t));
          p.yaw += 0.8 * smooth(1.9, 2.3, t);
          p.tailUp = 0.6 + 0.4 * smooth(1.9, 2.3, t);
          p.wag = sin(t * 6) * 0.4;
          p.brow = smooth(1.9, 2.2, t);
          p.browA = p.brow;
        } else {
          // Springs up with a twist and lands lightly, gloves up: round two.
          rise(0.1, 0.5);
          const j = clamp((t - 0.2) / 0.6);
          stand(p, 4 * j * (1 - j) * 0.85 * k);
          if (!c.calm) {
            p.fb = max(p.fb, win(0.15, 0.9));
            p.fy += PI * 2 * smooth(0.2, 0.8, t);
          }
          const up = smooth(0.9, 1.2, t) * smooth(2.5, 2.1, t);
          arms(up, 0.62, 0.78, 1.2);
          p.brow = p.browA = up;
          p.lid = 0.45 * up;
          p.earL = p.earR = -0.9 * up;
          p.tailUp = 1;
          if (c.pass(0.85, t)) c.fx.dust(0, 0, 0.3, 6, 0.8);
        }
      }
    },
  },
  // The puppy stays down and types on, sniffling.
  cry: {
    group: "hurt",
    fn(p, c) {
      const s = strike(c.ht);
      const sob = sin(c.t * 9) * smooth(0.2, 0.7, sin(c.t * 2.1));
      topple(p, 1.45, "roll", -1);
      p.x = 0.62;
      p.bx = 0.45 + sob * 0.03;
      p.sq = sob * 0.035 - s * 0.04;
      p.kz = 1.55;
      p.kx = 0.05;
      hand(p, "L", 0.1 + (c.hits % 3) * 0.18, 0.4 + (1 - s) * 0.22, 1.45);
      hand(p, "R", 0.8, 0.5, 0.7, 1);
      p.brow = 1;
      p.browA = -1;
      p.lid = 0.3;
      p.ly = -0.4;
      p.mouth = 0.25 + abs(sob) * 0.35;
      p.earL = p.earR = -0.7;
      p.tailUp = -0.8;
      if (c.every(0.22)) c.fx.tear(c.ch.bodyPoint(-0.45, 0.85, 0.85), -1);
    },
    key: (c) => [6, 7, 8][c.hits % 3],
  },
  // The duck pushes the keyboard away, turns its back and folds its wings: on strike.
  strike: {
    group: "hurt",
    deaf: true,
    fn(p, c) {
      const k = smooth(0.05, 0.55, c.t);
      const glance = bump(((c.t % 3.2) - 2.1) / 0.8);
      const toss = bump(((c.t % 3.2) - 0.7) / 0.45);
      p.yaw = (PI * 0.86 - glance * 0.75) * k;
      p.fLx = lerp(-0.42, 0.44, k);
      p.fRx = lerp(0.42, -0.44, k);
      p.fLz = p.fRz = 0.05 * (1 - 2 * k);
      p.fLw = p.yaw - 0.2;
      p.fRw = p.yaw + 0.2;
      p.fRy = max(0, sin(c.t * 9)) * 0.09 * (1 - glance);
      p.bz = -0.12 - toss * 0.2;
      p.sq = sin(c.t * 2) * 0.02 + toss * 0.07;
      hand(p, "L", -0.2, 0.62, 0.98, k);
      hand(p, "R", 0.2, 0.5, 1.02, k);
      p.open = glance > 0.4 ? 1 : 0;
      p.lid = 0.45;
      p.brow = 1;
      p.browA = 0.8;
      p.mouth = toss * 0.7;
      p.tailUp = 0.9;
      p.wag = sin(c.t * 14) * toss;
      p.kx = 1.1 * k;
      p.kz = lerp(1.42, 1.5, k);
      p.kw = 0.55 * k;
    },
  },
  // The cat leaves the keyboard where it is and puts its gloves up. brawl.ts draws the gloves.
  guard: {
    group: "hurt",
    deaf: true,
    fn(p, c) {
      const b = abs(sin(c.t * 7.5));
      const jab = strike(c.ht, 0.06, 0.22);
      stand(p, b * 0.07);
      p.sq = b * 0.05 - 0.06;
      p.x = sin(c.t * 3.75) * 0.14;
      p.bx = sin(c.t * 3.75) * -0.1;
      p.bz = 0.12;
      p.kz = 1.75;
      const j = c.side < 0 ? jab : 0,
        r = c.side > 0 ? jab : 0;
      hand(p, "L", -0.62 + j * 0.25, 0.72 + sin(c.t * 7.5) * 0.06, 1.2 + j * 0.8, 1);
      hand(p, "R", 0.62 - r * 0.25, 0.72 - sin(c.t * 7.5) * 0.06, 1.2 + r * 0.8, 1);
      p.brow = 1;
      p.browA = 1;
      p.lid = 0.4;
      p.earL = p.earR = -0.8;
      p.tailUp = 1;
      p.wag = sin(c.t * 5);
    },
  },

  // ───────── every 10,000 keys
  flip: {
    tall: 1,
    group: "party",
    dur: 3.6,
    fn(p, c) {
      const cyc = 1.2,
        n = floor(c.t / cyc),
        u = c.t - n * cyc,
        pre = bump(u / 0.22) * (u < 0.22 ? 1 : 0),
        j = clamp((u - 0.2) / 0.72),
        up = 4 * j * (1 - j) * 1.05;
      p.kz = 1.6;
      stand(p, up);
      p.sq = -pre * 0.24 + (j > 0 && j < 1 ? 0.08 : 0);
      p.fb = smooth(0, 0.08, j) * smooth(1, 0.9, j);
      if (p.fb > 0) {
        p.fLy = lerp(p.fLy, 0.12, p.fb);
        p.fRy = lerp(p.fRy, 0.12, p.fb);
      }
      const turn = -2 * PI * smooth(0.06, 0.94, j);
      if (n % 2) p.yaw = turn;
      else p.fx = turn;
      hand(p, "L", -1.12, 0.5 + 1.15 * smooth(0, 0.2, j), 0.1, 1);
      hand(p, "R", 1.12, 0.5 + 1.15 * smooth(0, 0.2, j), 0.1, 1);
      p.happy = 1;
      p.mouth = 1;
      p.wag = sin(c.t * 24);
      p.earL = p.earR = 0.5;
      if (c.pass(0.22, u)) {
        c.fx.party(c.t < 1 ? 80 : 26);
        c.fx.dust(0, 0, 0.2, 6);
      }
      if (c.pass(0.93, u)) {
        c.fx.dust(0, 0, 0.3, 9, 1.2);
        c.ch.kick("s", -4);
      }
    },
  },
  trophy: {
    tall: 1,
    group: "party",
    dur: 3.6,
    fn(p, c) {
      const k = smooth(0, 0.3, c.t);
      const w = c.t * 9;
      const b = abs(sin(w)) * 0.2 * k;
      stand(p, b);
      p.yaw = sin(c.t * 2.3) * 0.5;
      p.kw = p.yaw;
      p.kr = sin(w) * 0.12;
      p.x = sin(w) * 0.06;
      onHead(p, c, b * 0.4);
      p.sq = b * 0.5 - 0.05;
      p.bx = sin(w) * 0.12;
      p.fLp = p.fRp = b * 2;
      p.happy = 1;
      p.mouth = 1;
      p.wag = sin(c.t * 22);
      p.ly = 0.5;
      if (c.pass(0.25, c.t)) c.fx.party(80);
      if (c.t > 1 && c.every(0.7)) c.fx.party(18);
      if (c.every(0.25)) c.fx.hit(p.kx + rnd(0.8), p.ky + 0.4, 0.3, 2);
    },
  },
  disco: {
    group: "party",
    dur: 3.8,
    fn(p, c) {
      const w = c.t * 10.5,
        s = sin(w),
        q = floor(c.t / 0.95) % 2,
        b = abs(cos(w));
      p.kz = 1.65;
      p.x = s * 0.24;
      p.bx = -s * 0.36;
      p.roll = -s * 0.08;
      p.yaw = q ? PI * 0.82 : 0.1;
      p.sq = b * 0.07 - 0.05;
      p.tw = s * 0.35;
      p.fLy = max(0, s) * 0.16;
      p.fRy = max(0, -s) * 0.16;
      const C = q ? -1 : 1;
      p.fLx = -0.44 * C;
      p.fRx = 0.44 * C;
      p.fLw = p.yaw - 0.2;
      p.fRw = p.yaw + 0.2;
      p.fLz = p.fRz = 0.05 * C;
      const u = s > 0;
      hand(p, "L", -1.1, u ? 1.7 : 0.6, u ? 0.1 : 0.5, 1);
      hand(p, "R", 1.1, u ? 0.6 : 1.7, u ? 0.5 : 0.1, 1);
      p.happy = 1;
      p.mouth = 0.9;
      p.wag = s * 1.6;
      if (c.pass(0.1, c.t)) c.fx.party(80);
      if (c.t > 1 && c.every(0.9)) c.fx.party(16);
    },
  },
} satisfies Record<string, Motion>;
export type MotionId = keyof typeof defs;
export const MOTIONS: Record<MotionId, Motion> = defs;

// Short things the character does by itself while waiting. u runs from 0 to 1.
const env = (u: number, a = 0.18) => smooth(0, a, u) * smooth(1, 1 - a, u);
export interface Fidget {
  d: number;
  fn(p: Pose, u: number, c: Cue, side: number): void; // side: -1 or 1, one for the whole fidget
}
// 0 to 1 from a to b, back to 0 from c to d.
const span = (u: number, a: number, b: number, c: number, d: number) => smooth(a, b, u) * smooth(d, c, u);
// A hand on its way from wherever the motion has it to a place of its own.
const reachTo = (p: Pose, s: Side, k: number, x: number, y: number, z: number) =>
  hand(p, s, lerp(p[`h${s}x`], x, k), lerp(p[`h${s}y`], y, k), lerp(p[`h${s}z`], z, k), 1);
const fidgets = {
  stretch: {
    d: 2.4,
    fn(p, u) {
      const k = env(u, 0.25);
      p.sq += 0.15 * k - 0.1 * bump((u - 0.8) / 0.2) * (u > 0.8 ? 1 : 0);
      hand(p, "L", lerp(p.hLx, -0.95, k), lerp(p.hLy, 1.75, k), lerp(p.hLz, 0, k), 1);
      hand(p, "R", lerp(p.hRx, 0.95, k), lerp(p.hRy, 1.75, k), lerp(p.hRz, 0, k), 1);
      p.bx += sin(u * 9) * 0.16 * k;
      p.squint = k > 0.7 ? 1 : 0;
      p.mouth = 0.7 * k;
      p.fLp = p.fRp = 0.3 * k;
      p.fLy = p.fRy = 0.05 * k;
    },
  },
  yawn: {
    d: 2.2,
    fn(p, u) {
      const k = env(u, 0.3);
      p.mouth = k;
      p.bz -= 0.22 * k;
      p.lid = 0.45 * k;
      p.open = k > 0.8 ? 0 : 1;
      p.sq += 0.07 * k;
      hand(p, "R", lerp(p.hRx, 0.42, k), lerp(p.hRy, 0.6, k), lerp(p.hRz, 1.25, k), 1);
    },
  },
  tilt: {
    d: 2,
    fn(p, u) {
      const k = env(u, 0.14);
      p.bx += 0.4 * k;
      p.roll -= 0.08 * k;
      p.earR = 0.8 * k;
      p.earL = -0.2 * k;
      p.open = 1 + 0.15 * k;
      p.lx = -0.2;
    },
  },
  hop: {
    d: 1.5,
    fn(p, u, c) {
      // On the bottom edge of the screen it crouches, pushes off the ground and gives as it lands.
      const floor = (c.walls.bottom ?? 9) < 1.7;
      for (const s of [0, 0.5]) {
        if (floor) {
          const t = u - s;
          const j = clamp((t - 0.13) / 0.27),
            up = 4 * j * (1 - j) * 0.45;
          const give = bump(t / 0.14) + bump((t - 0.39) / 0.11);
          stand(p, up);
          p.sq += up * 0.25 - 0.17 * give;
          p.fLp += 0.5 * bump((t - 0.17) / 0.2);
          p.fRp += 0.5 * bump((t - 0.17) / 0.2);
          p.hLy += up * 2 - 0.1 * give;
          p.hRy += up * 2 - 0.1 * give;
          continue;
        }
        const j = clamp((u - s - 0.1) / 0.34),
          up = 4 * j * (1 - j) * 0.45;
        stand(p, up);
        p.sq += up * 0.25 - 0.14 * bump((u - s) / 0.12) * (u - s < 0.12 && u > s ? 1 : 0);
        p.hLy += up * 2;
        p.hRy += up * 2;
      }
      p.happy = 1;
      p.mouth = 0.5;
      p.wag = sin(c.t * 20);
    },
  },
  flap: {
    d: 1.3,
    fn(p, u, c) {
      const k = env(u, 0.12),
        f = sin(c.t * 34);
      p.hLy += k * (0.5 + f * 0.6);
      p.hRy += k * (0.5 + f * 0.6);
      p.hLx -= 0.14 * k;
      p.hRx += 0.14 * k;
      stand(p, 0.13 * k * (1 + f * 0.2));
      p.fLp = p.fRp = k * 0.6;
      p.sq += 0.06 * k;
      p.mouth = 0.6 * k;
      p.squint = k > 0.5 ? 1 : 0;
    },
  },
  shake: {
    d: 1.2,
    fn(p, u, c) {
      const k = env(u, 0.2),
        f = sin(c.t * 42);
      p.tw += f * 0.5 * k;
      p.roll += f * 0.05 * k;
      p.wag = f * k * 1.5;
      p.hLx -= 0.1 * k;
      p.hRx += 0.1 * k;
      p.squint = k > 0.4 ? 1 : 0;
      p.earL = 0.5 * k;
      p.earR = 0.5 * k;
    },
  },
  wash: {
    d: 2.6,
    fn(p, u, c) {
      const k = env(u, 0.15),
        f = sin(c.t * 11);
      hand(p, "R", lerp(p.hRx, 0.5, k), lerp(p.hRy, 0.84 + f * 0.16, k), lerp(p.hRz, 1.1, k), 1);
      p.bx += 0.15 * k;
      p.bz += 0.1 * k;
      p.open = k > 0.5 ? 0 : 1;
      p.earR = -0.35 * k * (0.5 + f * 0.5);
    },
  },
  peek: {
    d: 2.6,
    fn(p, u) {
      const k = env(u, 0.2);
      p.bz += 0.5 * k;
      p.ly = -0.6 * k;
      p.lx = sin(u * 12) * 0.6 * k;
      p.open = 1 + 0.12 * k;
      p.tailUp = 0.6 * k;
      p.hLz -= 0.4 * k;
      p.hRz -= 0.4 * k;
      p.hLx -= 0.1 * k;
      p.hRx += 0.1 * k;
    },
  },
  // Turns side on and gazes into the distance.
  profile: {
    d: 5,
    fn(p, u, c, side) {
      const k = env(u, 0.22);
      turn(p, side * 1.4 * k);
      p.bz += sin(u * 7) * 0.07 * k;
      p.lx = lerp(p.lx, 0, k);
      p.ly = lerp(p.ly, 0.35 + sin(u * 5) * 0.3, k);
      p.fRp += max(0, sin(c.t * 4.5)) * 0.25 * k;
      p.tailUp = 0.4 * k;
    },
  },
  // Turns its back on you to look at something, then peers over its shoulder.
  back: {
    d: 6,
    fn(p, u, c, side) {
      const k = env(u, 0.18);
      const over = smooth(0.52, 0.64, u) * smooth(0.86, 0.76, u);
      turn(p, side * (PI - 0.95 * over) * k);
      p.bx += sin(u * 11) * 0.09 * k * (1 - over);
      p.wag = sin(c.t * 7) * 0.9 * k;
      p.tailUp = 0.6 * k;
      p.lx = lerp(p.lx, -side * 0.9, over);
      p.ly = lerp(p.ly, 0.3, k);
      p.mouth = max(p.mouth, 0.35 * over);
    },
  },
  // Half turned away, leaning out to see what is over there.
  angle: {
    d: 4.2,
    fn(p, u, c, side) {
      const k = env(u, 0.22);
      turn(p, side * 0.72 * k);
      p.bx += side * 0.22 * k;
      p.roll -= side * 0.06 * k;
      p.lx = lerp(p.lx, side * 0.85, k);
      p.ly = lerp(p.ly, sin(u * 6) * 0.5, k);
      p.open = 1 + 0.12 * k;
      p.earL = p.earR = 0.45 * k;
      p.wag = sin(c.t * 3) * 0.5;
    },
  },
  // Can't keep still: shifts from foot to foot and wriggles.
  squirm: {
    d: 2.8,
    fn(p, u, c) {
      const k = env(u, 0.18),
        w = sin(u * 16);
      p.bx += w * 0.14 * k;
      p.tw += sin(u * 16 + 1) * 0.24 * k;
      p.sq += abs(w) * 0.06 * k - 0.03 * k;
      p.fLy += max(0, w) * 0.16 * k;
      p.fRy += max(0, -w) * 0.16 * k;
      p.fLp += max(0, w) * 0.4 * k;
      p.fRp += max(0, -w) * 0.4 * k;
      p.hLy += w * 0.22 * k;
      p.hRy -= w * 0.22 * k;
      p.hLz += 0.3 * k;
      p.hRz += 0.3 * k;
      p.wag = sin(c.t * 9) * k;
    },
  },
  // Rolls the stiffness out of its neck, then lifts its shoulders and lets them drop.
  neck: {
    d: 3.2,
    fn(p, u, _c, side) {
      const k = span(u, 0.04, 0.2, 0.5, 0.66);
      const a = smooth(0.06, 0.64, u) * PI * 2;
      p.bx += side * sin(a) * 0.3 * k;
      p.bz += cos(a) * 0.24 * k;
      p.roll -= side * sin(a - 0.5) * 0.07 * k;
      const up = span(u, 0.62, 0.74, 0.76, 0.83);
      p.sq += 0.04 * span(u, 0, 0.06, 0.08, 0.16) + 0.13 * up - 0.07 * bump((u - 0.8) / 0.14);
      p.hLy += 0.45 * up;
      p.hRy += 0.45 * up;
      const content = span(u, 0.8, 0.86, 0.92, 0.98);
      p.open = k > 0.5 || up > 0.5 ? 0 : 1;
      p.happy = content > 0.5 ? 1 : p.happy;
      p.mouth = max(p.mouth, 0.3 * content);
      p.earL = p.earR = -0.3 * k + 0.4 * up;
    },
  },
  // A small yawn, then both paws rub the sleep out of its eyes, and it blinks.
  rub: {
    d: 3.4,
    fn(p, u, c) {
      const yawn = span(u, 0.02, 0.12, 0.18, 0.28);
      const k = span(u, 0.2, 0.34, 0.64, 0.76);
      const f = c.t * 13;
      p.mouth = max(p.mouth, 0.8 * yawn);
      p.sq += 0.07 * yawn - 0.05 * k;
      p.bz += -0.12 * yawn + 0.16 * k;
      reachTo(p, "L", k, -0.46 + cos(f) * 0.07, 0.98 + sin(f) * 0.09, 1.22);
      reachTo(p, "R", smooth(0.02, 1, k), 0.46 - cos(f + 1) * 0.07, 0.98 + sin(f + 1) * 0.09, 1.22);
      const blink = bump((u - 0.77) / 0.07) + bump((u - 0.86) / 0.07);
      p.open = yawn > 0.6 || k > 0.3 || blink > 0.5 ? 0 : 1 + 0.15 * span(u, 0.92, 0.94, 0.96, 1);
      p.bx += sin(f * 0.5) * 0.04 * k;
      p.earL = p.earR = -0.35 * k;
    },
  },
  // Nods off, further each time, wakes with a jolt and looks about as if nothing had happened.
  doze: {
    d: 4.6,
    fn(p, u, c) {
      const awake = smooth(0.56, 0.6, u);
      const sink = (0.55 * span(u, 0.04, 0.22, 0.24, 0.32) + smooth(0.28, 0.54, u)) * (1 - awake);
      p.bz += 0.34 * sink;
      p.bx += 0.1 * smooth(0.3, 0.54, u) * (1 - awake);
      p.sq -= 0.07 * sink;
      p.hLy -= 0.12 * sink;
      p.hRy -= 0.12 * sink;
      p.lid = max(p.lid, 0.75 * smooth(0, 0.16, u) * (1 - awake));
      p.open = sink > 0.75 ? 0 : 1;
      if (c.pass(2.1, u * 4.6)) c.fx.snore(c.ch.bodyPoint(0.65, 1.5, 0.3));
      const jolt = span(u, 0.55, 0.59, 0.62, 0.7);
      stand(p, 0.2 * bump((u - 0.56) / 0.12));
      p.sq += 0.16 * jolt;
      p.hLx -= 0.25 * jolt;
      p.hRx += 0.25 * jolt;
      p.hLy += 0.5 * jolt;
      p.hRy += 0.5 * jolt;
      if (jolt > 0.3) p.open = 1.3;
      const left = span(u, 0.66, 0.71, 0.75, 0.8);
      const right = span(u, 0.77, 0.82, 0.87, 0.93);
      const see = right - left;
      p.lx = lerp(p.lx, see, max(left, right));
      p.tw += 0.3 * see;
      p.bx += 0.08 * see;
      p.mouth = max(p.mouth, 0.45 * jolt + 0.2 * max(left, right));
      p.earL = p.earR = -0.4 * sink + 0.7 * jolt;
    },
  },
  // Circles its wrists, pushes its paws out to loosen the fingers, and shakes them out.
  wrists: {
    d: 3.2,
    fn(p, u, c) {
      const k = span(u, 0.02, 0.16, 0.82, 0.96);
      const push = span(u, 0.46, 0.57, 0.65, 0.74);
      const flick = span(u, 0.7, 0.76, 0.82, 0.9);
      const a = smooth(0.12, 0.5, u) * PI * 4;
      const r = 0.17 * (1 - push);
      for (const [s, m] of [
        ["L", -1],
        ["R", 1],
      ] as const) {
        const x = m * lerp(0.55, 0.14, push) + m * cos(a) * r;
        const y = 0.62 + 0.12 * push + sin(a) * r + sin(c.t * 34 + m) * 0.12 * flick;
        reachTo(p, s, k, x, y, 1.3 + 0.35 * push);
      }
      p.bz += 0.08 * k - 0.24 * push;
      p.sq += 0.08 * push;
      p.ly = lerp(p.ly, -0.6, k * (1 - push));
      p.open = push > 0.5 ? 0 : p.open;
      p.mouth = max(p.mouth, 0.35 * push);
      p.bx += sin(a * 0.5) * 0.07 * k;
    },
  },
  // Scratches its head with one paw, head on one side, puzzling over something.
  scratch: {
    d: 2.8,
    fn(p, u, c, side) {
      const k = span(u, 0.04, 0.22, 0.74, 0.92);
      const rub = span(u, 0.22, 0.3, 0.62, 0.7);
      const f = sin(c.t * 21) * rub;
      const s = side < 0 ? "L" : "R";
      reachTo(p, s, k, side * (0.98 + f * 0.07), 1.55 + f * 0.13, 0.95);
      const tip = smooth(0.1, 0.32, u) * smooth(0.96, 0.78, u);
      p.bx -= side * 0.26 * tip - f * 0.012;
      p.roll += side * 0.06 * tip;
      p.lx = lerp(p.lx, -side * 0.6, tip);
      p.ly = lerp(p.ly, 0.7, tip);
      p.brow = max(p.brow, tip);
      p.browA = lerp(p.browA, -0.8, tip);
      p.mouth = max(p.mouth, 0.22 * tip);
      p[s === "L" ? "earL" : "earR"] = -0.5 * rub;
    },
  },
  // Pushes the keyboard aside, sits down and hums, kicking its feet and swaying.
  hum: {
    d: 4.6,
    fn(p, u, c, side) {
      const k = span(u, 0.02, 0.18, 0.82, 0.98);
      const on = span(u, 0.16, 0.26, 0.74, 0.84);
      const beat = c.t * 5.5;
      sit(p, k);
      p.kx = side * 1.3 * k;
      p.kz = lerp(p.kz, -0.15, k);
      p.ky += bump(k) * 0.5;
      p.kw = side * 0.6 * k;
      const l = max(0, sin(beat)) * on,
        r = max(0, -sin(beat)) * on;
      p.fLy += l * 0.42;
      p.fRy += r * 0.42;
      p.fLp -= l * 0.5;
      p.fRp -= r * 0.5;
      reachTo(p, "L", k, -1.15, 0.22, -0.15);
      reachTo(p, "R", k, 1.15, 0.22, -0.15);
      p.bx += sin(beat * 0.5 - 0.5) * 0.2 * on;
      p.roll += sin(beat * 0.5 - 0.9) * 0.06 * on;
      p.sq += abs(sin(beat)) * 0.04 * on - 0.03 * k;
      p.happy = on > 0.5 ? 1 : p.happy;
      p.mouth = max(p.mouth, (0.25 + 0.2 * abs(sin(beat * 2))) * on);
      p.wag = lerp(p.wag, sin(beat), on);
    },
  },
} satisfies Record<string, Fidget>;
type FidgetId = keyof typeof fidgets;
export const FIDGETS: Record<FidgetId, Fidget> = fidgets;
// Everyday things any of them does.
const DAILY: FidgetId[] = ["neck", "rub", "doze", "wrists", "scratch", "hum"];
export const FAVOURITES: Record<CharId, FidgetId[]> = {
  duck: [
    "flap",
    "flap",
    "tilt",
    "stretch",
    "hop",
    "shake",
    "peek",
    "yawn",
    "profile",
    "back",
    "angle",
    "squirm",
    ...DAILY,
  ],
  dog: ["shake", "tilt", "tilt", "hop", "stretch", "peek", "yawn", "profile", "back", "angle", "squirm", ...DAILY],
  cat: ["wash", "wash", "stretch", "yawn", "tilt", "shake", "peek", "profile", "back", "angle", "squirm", ...DAILY],
};

/** What it gets up to with the keyboard while it waits, and the ways it goes to sleep. */
export const PLAYS: MotionId[] = ["balance", "slot", "slide", "pluck"];
export const SLEEPS: MotionId[] = ["sleep", "mask", "pillow"];
/** Against a side or in a lower corner, seated and getting up. */
export const ASIDE: MotionId[] = ["lookAbout", "lookUp", "kick", "leanStretch", "peer", "hug", "knock", "reseat"];
export const WALL_PLAYS: MotionId[] = ["wallClimb", "wallKick", "wallHang", "wallStand", "wallPush", "wallSpy"];
