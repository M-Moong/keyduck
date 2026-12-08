// The rules of hitting the character: criticals, dodging, combos, dizziness, KO and the grudge after it.
// No drawing in here. Times are in seconds.
import type { CharId } from "./chars";

export const WEAPONS = ["hand", "hammer", "cap", "fish"] as const;
export type Weapon = (typeof WEAPONS)[number];

export const CRIT = { body: 0.03, head: 0.05 };
/** Dizziness from here on: a hit adds 1, a critical 3. */
export const WOBBLY_AT = 4;
export const STARS_AT = 8;
export const KO_AT = 12;
export const COMBO_GAP = 1.5; // a longer pause ends the combo and lets the head clear
export const DOWN = 3; // lying after a KO
export const GRUDGE = 7; // without a hit this long after a KO, all is forgiven
const CLEARS = 4; // dizziness lost per second of peace

export type Outcome = "hit" | "crit" | "miss" | "block" | "counter";
export type Dizzy = "fine" | "wobbly" | "stars" | "ko";

// Chances of [block, counter, miss]; the cat on its guard after a KO has its own.
const DODGE: Record<CharId | "guard", [number, number, number]> = {
  duck: [0, 0, 0.07],
  dog: [0, 0, 0.04],
  cat: [0, 0.08, 0.12],
  guard: [0.4, 0.3, 0],
};

export class Hits {
  combo = 0;
  daze = 0;
  private last = -99;
  private downUntil = 0;
  private grudgeUntil = 0;

  get down() {
    return this.downUntil > 0;
  }
  get grudge() {
    return this.grudgeUntil > 0;
  }
  get dizzy(): Dizzy {
    return this.down ? "ko" : this.daze >= STARS_AT ? "stars" : this.daze >= WOBBLY_AT ? "wobbly" : "fine";
  }

  hit(now: number, who: CharId, head: boolean, random = Math.random): { outcome: Outcome; combo: number; ko: boolean } {
    if (now - this.last > COMBO_GAP) this.combo = 0;
    this.last = now;
    if (this.grudge) this.grudgeUntil = now + GRUDGE;
    if (!this.down) {
      const [block, counter, miss] = DODGE[who === "cat" && this.grudge ? "guard" : who];
      const r = random();
      const dodge = r < block ? "block" : r < block + counter ? "counter" : r < block + counter + miss ? "miss" : null;
      if (dodge) return { outcome: dodge, combo: this.combo, ko: false };
    }
    const crit = !this.down && random() < (head ? CRIT.head : CRIT.body);
    this.combo++;
    let ko = false;
    if (!this.down) {
      this.daze += crit ? 3 : 1;
      if (this.daze >= KO_AT) {
        ko = true;
        this.daze = 0;
        this.downUntil = now + DOWN;
        this.grudgeUntil = now + GRUDGE;
      }
    }
    return { outcome: crit ? "crit" : "hit", combo: this.combo, ko };
  }

  /** "up": the KO is over. "calm": the grudge is over too. */
  step(now: number, dt: number): "up" | "calm" | null {
    if (now - this.last > COMBO_GAP) this.daze = Math.max(0, this.daze - CLEARS * dt);
    if (this.down && now >= this.downUntil) {
      this.downUntil = 0;
      return "up";
    }
    if (!this.down && this.grudge && now >= this.grudgeUntil) {
      this.grudgeUntil = 0;
      return "calm";
    }
    return null;
  }

  /** Petting makes up at once; so does another character. */
  reset() {
    this.combo = this.daze = this.downUntil = this.grudgeUntil = 0;
    this.last = -99;
  }
}
