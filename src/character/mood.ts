// How fast the user types, how tired that makes the character and when it gives up. No drawing in here.
// tray_pose.rs follows the same numbers.
export type Tier = "slow" | "normal" | "fast";

/** Tiredness counts in seconds of fast typing. From here on a stop ends in panting, then in a collapse. */
export const PANT_AT = 10;
export const COLLAPSE_AT = 20;
export const MAX_TIRED = 32;
// Normal typing tires half as much, so that ordinary writing gets there as well.
const EFFORT: Record<Tier, number> = { fast: 1, normal: 0.5, slow: -0.5 };
const BREAK = 1.5; // a shorter pause neither tires nor helps
const PANT_AFTER = 0.7;
const COLLAPSE_AFTER = 1;

export class Mood {
  tier: Tier | null = null;
  tired = 0;
  private stamps: number[] = [];
  private lastKey = -99;

  /** Keys per second over the last second or so. */
  rate(now: number) {
    const s = this.stamps;
    while (s.length && now - s[0] > 1.1) s.shift();
    return s.length < 2 ? 0 : (s.length - 1) / Math.max(s[s.length - 1] - s[0], 0.03);
  }

  press(now: number): Tier {
    this.stamps.push(now);
    this.lastKey = now;
    const r = this.rate(now);
    const was = this.tier;
    // After panting or a collapse the tier is still known, so the first key goes straight back to the same work.
    if (!was || this.stamps.length >= 4) {
      if (r > (was === "fast" ? 6 : 7)) this.tier = "fast";
      else this.tier = r > (was === "normal" || was === "fast" ? 2.6 : 3.2) ? "normal" : "slow";
    }
    return this.tier!;
  }

  /** What a working character should do now instead, if anything. */
  step(dt: number, now: number): "idle" | "pant" | "collapse" | null {
    const quiet = now - this.lastKey;
    const change = quiet > BREAK ? -1 : this.tier ? EFFORT[this.tier] * (quiet < 0.5 ? 1 : 0) : 0;
    this.tired = Math.min(MAX_TIRED, Math.max(0, this.tired + change * dt));
    if (this.tired >= COLLAPSE_AT) return quiet > COLLAPSE_AFTER ? "collapse" : null;
    if (this.tired >= PANT_AT) return quiet > PANT_AFTER ? "pant" : null;
    return quiet > BREAK ? "idle" : null;
  }

  /** Slept it off, or counting stopped. */
  reset() {
    this.tier = null;
    this.tired = 0;
    this.stamps = [];
  }
}

/** Gives every item once before any comes back, and never the same one twice in a row. */
export class Bag<T> {
  private left: T[] = [];
  private last?: T;
  private all: T[];
  constructor(all: T[]) {
    this.all = all;
  }

  next(): T {
    if (!this.left.length) {
      const a = (this.left = [...this.all]);
      for (let i = a.length - 1; i > 0; i--) {
        const j = (Math.random() * (i + 1)) | 0;
        [a[i], a[j]] = [a[j], a[i]];
      }
      if (a.length > 1 && a[a.length - 1] === this.last) a.unshift(a.pop()!);
    }
    return (this.last = this.left.pop()!);
  }
}
