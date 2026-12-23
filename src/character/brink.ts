// The brink: from 95% of the gauge the ending is settled (rage.rs) and shown coming. The skin boils and the body starts
// on what is about to happen, more and more up to the burst; when the keys stop, it all goes down with a sigh of relief.
import { hand, sit, stand, type Cue, type MotionId } from "./motions";
import type { Pose } from "./rig";
import { clamp, lerp, smooth } from "./sdf";

export interface Fate {
  boom: boolean;
  care: number; // a blow-up: 0 charred, 1 a balloon; else the way of the collapse
}
export const COLLAPSES: MotionId[] = ["faceplant", "puddle", "timber", "soul", "crawl", "beetle"];
export type Ending = "charred" | MotionId;
export const ending = ({ boom, care }: Fate): Ending =>
  boom ? (care % 2 ? "balloon" : "charred") : COLLAPSES[care % COLLAPSES.length];

const QUIET = 0.6; // seconds without a key that are a stop; keys 0.5 s apart are still typing
const { sin, cos, abs, PI, max, min } = Math;
const bump = (u: number) => sin(PI * clamp(u));

/** Moves a hand towards a point on the body by `k`. */
function reach(p: Pose, s: "L" | "R", x: number, y: number, z: number, k: number) {
  hand(p, s, lerp(p[`h${s}x`], x, k), lerp(p[`h${s}y`], y, k), lerp(p[`h${s}z`], z, k), lerp(p[`hb${s}`], 1, k));
}

/** What is coming, laid over the pose: `k` 0 to 1. With reduced motion it only swells a little. */
export function brace(p: Pose, c: Cue, how: Ending, k: number) {
  if (k <= 0) return;
  if (c.calm) {
    p.puff = max(p.puff, 0.3 * k);
    return;
  }
  const w = c.clock;
  p.boil = max(p.boil, k);
  p.brow = max(p.brow, k);
  if (how === "charred") {
    // Hops, and comes down less and less.
    const hop = abs(sin(w * 9));
    // Against the top of the screen there is less room to rise.
    stand(p, min(hop * 0.13 * k + 0.42 * k * k, (c.walls.top ?? 9) - 1.2));
    p.sq += (0.5 - hop) * 0.09 * k;
  } else if (how === "balloon") {
    p.puff = max(p.puff, 1.45 * k);
    p.sq = lerp(p.sq, 0.07, k);
    p.mouth *= 1 - k;
    p.squint = k > 0.65 ? 1 : p.squint;
    p.earL = p.earR = lerp(p.earL, 0.7, k);
    reach(p, "L", -1.35, 0.75, 0.2, k);
    reach(p, "R", 1.35, 0.75, 0.2, k);
  } else if (how === "faceplant") {
    // Tips forward, catches itself and tips again.
    const u = (w * 0.75) % 1;
    const lean = (0.22 + 0.3 * (smooth(0, 0.7, u) - smooth(0.74, 0.94, u))) * k;
    p.pitch += lean;
    p.bz += lean * 0.7;
    p.lid = max(p.lid, 0.45 * k);
  } else if (how === "puddle") {
    p.melt = k;
    p.sq -= 0.16 * k;
    p.bz = lerp(p.bz, -0.05, k); // bent forward too, the face would go under the keyboard
    p.tongue *= max(0, 1 - 1.5 * k); // out, the puppy's mouth line would sink into the spread below it
    p.tw += sin(w * 3.2) * 0.16 * k;
    p.fLx -= 0.24 * k;
    p.fRx += 0.24 * k;
    p.lid = max(p.lid, 0.55 * k);
    reach(p, "L", -1.4, 0.2, 0.6, 0.8 * k);
    reach(p, "R", 1.4, 0.2, 0.6, 0.8 * k);
  } else if (how === "timber") {
    p.roll += sin(w * 3.8) * 0.3 * k;
    p.sq = lerp(p.sq, 0.1, k);
    p.bx = lerp(p.bx, 0, k);
    p.tw = lerp(p.tw, 0, k);
    p.mouth *= 1 - k;
    reach(p, "L", -1.3, 0.45, 0.02, 0.85 * k);
    reach(p, "R", 1.3, 0.45, 0.02, 0.85 * k);
  } else if (how === "soul") {
    p.squint = p.swirl = 0;
    p.lid = max(p.lid, 0.55 * k);
    p.lx = lerp(p.lx, sin(w * 1.7) * 0.8, k);
    p.ly = lerp(p.ly, 0.8, k);
    p.mouth = max(p.mouth, 0.75 * k);
    p.bz -= 0.14 * k;
    // Out it peeps over the head, and back in.
    const peep = max(0, sin(w * 2.6));
    if (peep) {
      const at = c.ch.headTop();
      at.set(at.x + 0.3, at.y - 0.05 + 0.4 * peep * k, at.z + 0.25);
      c.fx.ghost(at, (0.2 + 0.45 * k) * peep, sin(w * 5) * 0.2 - 0.2);
    }
  } else if (how === "crawl") {
    // The legs give way, a little more each time.
    sit(p, k * (0.75 + 0.2 * sin(w * 2.4)));
    p.y -= k * (0.13 + 0.05 * sin(w * 2.4));
    p.roll += sin(w * 13) * 0.04 * k;
    p.sq -= 0.1 * k;
    reach(p, "L", -1.2, 0.12, 0.45, 0.8 * k);
    reach(p, "R", 1.2, 0.12, 0.45, 0.8 * k);
  } else {
    // beetle: over backwards, arms going round.
    stand(p, 0.12 * k);
    p.pitch -= 0.5 * k;
    p.bz -= 0.3 * k;
    for (const s of ["L", "R"] as const) {
      const m = s === "L" ? -1 : 1;
      const a = w * 13 + m * 1.6;
      reach(p, s, m * 1.4, 1 + sin(a) * 0.5, 0.35 + cos(a) * 0.45, min(1, 1.3 * k));
    }
  }
}

export class Brink {
  /** The ending the backend has settled on, while the gauge is past 95%. */
  next: Fate | null = null;
  /** How much of it shows, 0 to 1. */
  level = 0;
  /** What is shown, kept while it settles. */
  how: Ending = "charred";
  /** 0 to 1: stopped short of it, so the trembling of a near-full gauge holds still too. */
  hush = 0;
  private on = false;
  private sigh = 9;

  /** `quiet`: seconds since the last key. Says when it starts, and when the keys stop short of the burst. */
  step(dt: number, heat: number, quiet: number): "brink" | "phew" | undefined {
    const want = !!this.next && quiet < QUIET;
    let said: "brink" | "phew" | undefined;
    if (this.next) this.how = ending(this.next);
    if (want !== this.on) {
      this.on = want;
      said = want ? "brink" : this.next ? "phew" : undefined;
      this.sigh = said === "phew" ? 0 : 9;
    }
    // The gauge comes in whole percents: 95 starts small, 99 is all of it.
    const goal = want ? lerp(0.3, 1, clamp((heat - 95) / 4)) : 0;
    this.level += (goal - this.level) * (1 - Math.exp(-dt * (want ? 6 : 11)));
    if (!want && this.level < 0.01) this.level = 0;
    this.hush += ((this.next && !want ? 1 : 0) - this.hush) * (1 - Math.exp(-dt * 8));
    this.sigh += dt;
    return said;
  }

  pose(p: Pose, c: Cue) {
    brace(p, c, this.how, this.level);
    const t = this.sigh;
    if (c.calm || t > 1.2) return;
    // Phew: a deep breath in, and a long one out.
    const out = bump((t - 0.4) / 0.75);
    p.sq += bump(t / 0.45) * 0.12 - out * 0.12;
    p.bz += out * 0.14;
    p.mouth = max(p.mouth, out * 0.7);
    if (t > 0.4) {
      p.happy = 1;
      p.squint = p.swirl = 0;
    }
    if (c.pass(0.45, t)) c.fx.breath(c.ch.bodyPoint(0, 0.6, 1.2));
  }

  reset() {
    this.level = this.hush = 0;
    this.on = false;
    this.sigh = 9;
  }
}
