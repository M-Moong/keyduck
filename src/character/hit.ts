// The rules of hitting the character: criticals, dodging, combos, dizziness, KO and the grudge after it.
// No drawing in here. Times are in seconds.
import type { CharId } from "./chars";

// "hand" is the palm; the id stays so that records of the bare hand carry on as the palm's.
export const WEAPONS = ["hand", "fist", "hammer", "cap", "fish"] as const;
export type Weapon = (typeof WEAPONS)[number];

export const CRIT = 0.02;
/** Dizziness from here on: a hit adds 1, a critical 3. */
export const WOBBLY_AT = 10;
export const STARS_AT = 20;
export const KO_AT = 30;
export const COMBO_GAP = 1.5; // a longer pause ends the combo and lets the head clear
export const DOWN = 10; // lying after a KO; nothing that happens in the meantime makes it longer
export const GRUDGE = 7; // without a hit this long after getting up, all is forgiven
const CLEARS = 10; // dizziness lost per second of peace

// "down": a hit on someone lying there; it is counted as a hit and does nothing else.
export type Outcome = "hit" | "crit" | "miss" | "block" | "counter" | "down";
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

  hit(now: number, who: CharId, random = Math.random): { outcome: Outcome; combo: number; ko: boolean } {
    // Lying there, it is only nudged: no critical, no combo, no KO, and the time on the floor stays as it was.
    if (this.down) return { outcome: "down", combo: 0, ko: false };
    if (now - this.last > COMBO_GAP) this.combo = 0;
    this.last = now;
    if (this.grudge) this.grudgeUntil = now + GRUDGE;
    const [block, counter, miss] = DODGE[who === "cat" && this.grudge ? "guard" : who];
    const r = random();
    const dodge = r < block ? "block" : r < block + counter ? "counter" : r < block + counter + miss ? "miss" : null;
    if (dodge) return { outcome: dodge, combo: this.combo, ko: false };
    const crit = random() < CRIT; // the same for every weapon
    this.combo++;
    let ko = false;
    this.daze += crit ? 3 : 1;
    if (this.daze >= KO_AT) {
      ko = true;
      this.daze = 0;
      this.downUntil = now + DOWN;
      this.grudgeUntil = now + DOWN + GRUDGE;
    }
    return { outcome: crit ? "crit" : "hit", combo: this.combo, ko };
  }

  /** "up": the KO is over. "calm": the grudge is over too. */
  step(now: number, dt: number): "up" | "calm" | null {
    if (now - this.last > COMBO_GAP) this.daze = Math.max(0, this.daze - CLEARS * dt);
    if (this.down && now >= this.downUntil) {
      this.downUntil = 0;
      this.grudgeUntil = now + GRUDGE;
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
