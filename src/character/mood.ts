// How fast the user types and what a pause looks like. No drawing in here.
// How worked up the character is comes from the backend (rage.rs), which tray_pose.rs follows as well.
import type { CharId } from "./chars";

export type Tier = "slow" | "normal" | "fast";

/** What it can do while counting is paused (motions.ts), and how often each character does it. */
export const PAUSES = ["rest", "game", "nap", "phone", "bleh", "bigyawn", "wiggle", "popcorn", "huff", "tan"] as const;
export type Pause = (typeof PAUSES)[number];
// In the order of PAUSES. The duck is cheeky, the puppy plays and eats, the cat dozes and looks away.
export const PAUSE_ODDS: Record<CharId, number[]> = {
  duck: [2, 1, 1, 1, 3, 1, 3, 1, 2, 1],
  dog: [2, 3, 1, 1, 2, 1, 2, 3, 0.5, 0.5],
  cat: [1, 1, 3, 2, 0.5, 2, 0.5, 0.5, 3, 2.5],
};

/** One by the character's odds, never the one it did last time. */
export function pickPause(who: CharId, last: Pause | null, random = Math.random): Pause {
  const odds = PAUSE_ODDS[who].map((w, i) => (PAUSES[i] === last ? 0 : w));
  let left = random() * odds.reduce((a, b) => a + b);
  const i = odds.findIndex((w) => (left -= w) < 0);
  return PAUSES[i < 0 ? 0 : i];
}

/** Percent of a full gauge: sweating, huffing, about to burst. */
export const WARM = 30;
export const HOT = 60;
export const BOILING = 85;
/** 0 to 3. */
export const level = (heat: number) => [WARM, HOT, BOILING].filter((at) => heat >= at).length;

/** Steam comes in bursts of `STEAM_ON` seconds every `STEAM_EVERY`, and thins out once the keys stop. */
export const STEAM_EVERY = 4;
export const STEAM_ON = 1.4;
/** 0 to 1, from the seconds since the last key. Gone by 1.8: a puff lives a second at most, so none is left at 3. */
export const steam = (quiet: number, now: number) =>
  now % STEAM_EVERY < STEAM_ON ? Math.min(Math.max((1.8 - quiet) / 1.3, 0), 1) : 0;

const BREAK = 1.5; // a shorter pause changes nothing
const PANT_AFTER = 0.7;

export class Mood {
  tier: Tier | null = null;
  private stamps: number[] = [];
  private lastKey = -99;

  /** Keys per second over the last second or so. */
  rate(now: number) {
    const s = this.stamps;
    while (s.length && now - s[0] > 1.1) s.shift();
    return s.length < 2 ? 0 : (s.length - 1) / Math.max(s[s.length - 1] - s[0], 0.03);
  }

  /** How strongly the heat makes it steam now (`steam`). */
  steam(now: number) {
    return steam(now - this.lastKey, now);
  }

  press(now: number): Tier {
    this.stamps.push(now);
    this.lastKey = now;
    const r = this.rate(now);
    const was = this.tier;
    // After panting the tier is still known, so the first key goes straight back to the same work.
    if (!was || this.stamps.length >= 4) {
      if (r > (was === "fast" ? 6 : 7)) this.tier = "fast";
      else this.tier = r > (was === "normal" || was === "fast" ? 2.6 : 3.2) ? "normal" : "slow";
    }
    return this.tier!;
  }

  /** What a working character should do now instead, if anything. */
  step(now: number, heat: number): "idle" | "pant" | null {
    const quiet = now - this.lastKey;
    if (heat >= HOT) return quiet > PANT_AFTER ? "pant" : null;
    return quiet > BREAK ? "idle" : null;
  }

  /** Counting stopped. */
  reset() {
    this.tier = null;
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
