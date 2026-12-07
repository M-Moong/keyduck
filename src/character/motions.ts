// Every motion is a function that fills a pose. `c` carries time, key hits and helpers.
// Rule for all typing motions: the strike is at full reach within about 35 ms of the key press.
import { Vector3 } from "three";
import type { CharId } from "./chars";
import type { Fx } from "./fx";
import type { Keyboard } from "./keyboard";
import { KB } from "./props";
import type { Character, Pose } from "./rig";
import { clamp, lerp, smooth } from "./sdf";

export type Group = "idle" | "paused" | "slow" | "normal" | "fast" | "pant" | "party";
export interface Cue {
  ch: Character;
  kb: Keyboard;
  fx: Fx;
  calm: boolean; // reduced motion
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
  m: { a?: number; v?: number; p?: number }; // scratch values of the motion
  shake(k: number): void;
  every(seconds: number): boolean;
  pass(at: number, u: number): boolean;
}
export interface Motion {
  group: Group;
  on?: boolean; // stands on the keyboard
  tall?: number; // needs more headroom in the picture
  dur?: number;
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

const sit = (p: Pose, k = 1, y = 0) => {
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
const stand = (p: Pose, y: number) => {
  p.y += y;
  p.fLy += y;
  p.fRy += y;
};
const under = (p: Pose) => {
  p.kz = 0.14;
  p.fLz = p.fRz = 0.06;
  stand(p, T - 0.03);
};
const hand = (p: Pose, s: Side, x: number, y: number, z: number, b = 0) => {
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
const throwCaps = (c: Cue, n: number, k = 1) => {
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

const defs = {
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

  // ───────── counting is paused: sits with the keyboard on its lap and enjoys the break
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
  fn(p: Pose, u: number, c: Cue): void;
}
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
      for (const s of [0, 0.5]) {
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
} satisfies Record<string, Fidget>;
type FidgetId = keyof typeof fidgets;
export const FIDGETS: Record<FidgetId, Fidget> = fidgets;
export const FAVOURITES: Record<CharId, FidgetId[]> = {
  duck: ["flap", "flap", "tilt", "stretch", "hop", "shake", "peek", "yawn"],
  dog: ["shake", "tilt", "tilt", "hop", "stretch", "peek", "yawn"],
  cat: ["wash", "wash", "stretch", "yawn", "tilt", "shake", "peek"],
};
