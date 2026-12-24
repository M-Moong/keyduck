// The rules of hitting the character: criticals, dodging, combos, dizziness, KO and the grudge after it.
// No drawing in here. Times are in seconds.
import type { CharId } from "./chars";

// "hand" is the palm; the id stays so that records of the bare hand carry on as the palm's.
export const WEAPONS = ["hand", "hammer", "cap", "rubber", "plunger"] as const;
export type Weapon = (typeof WEAPONS)[number];
/** Let go of rather than swung: any number can be in the air at once. */
export const THROWN: ReadonlySet<Weapon> = new Set<Weapon>(["cap", "rubber"]);

export const CRIT = 0.01;
/** A KO comes at a dizziness drawn from this range: a hit adds 1, a critical 3. */
export const KO_MIN = 30;
export const KO_MAX = 50;
export const COMBO_GAP = 1.5; // a longer pause ends the combo and lets the head clear
export const DOWN = 5; // lying after a KO by hitting (a keyboard down is DOWN_S in wounds.ts); nothing that happens in the meantime makes it longer
export const GRUDGE = 7; // this long after getting up all is forgiven, hit or not
const CLEARS = 10; // dizziness lost per second of peace

// "down": a hit on someone lying there; it is counted as a hit and does nothing else.
export type Outcome = "hit" | "crit" | "miss" | "block" | "counter" | "down";
export type Dizzy = "fine" | "wobbly" | "stars" | "ko";

// Chances of [block, counter, miss]; the cat on its guard after a KO has its own.
const DODGE: Record<CharId | "guard", [number, number, number]> = {
  duck: [0, 0, 0.07],
  dog: [0, 0, 0.04],
  cat: [0, 0.04, 0.12],
  guard: [0.25, 0.12, 0],
};

export class Hits {
  combo = 0;
  daze = 0;
  /** Dizziness that knocks out; drawn anew each time it gets up from a KO. */
  koAt: number;
  private random: () => number;
  private last = -99;
  private downUntil = 0;
  private grudgeUntil = 0;
  private countered = false; // no counter right after a counter

  constructor(random: () => number = Math.random) {
    this.random = random;
    this.koAt = this.draw();
  }

  private draw() {
    return KO_MIN + Math.floor(this.random() * (KO_MAX - KO_MIN + 1));
  }
  // Wobbly at a third of the way to the KO and seeing stars at two thirds, so that both still warn of it.
  get wobblyAt() {
    return Math.round(this.koAt / 3);
  }
  get starsAt() {
    return Math.round((this.koAt * 2) / 3);
  }
  get down() {
    return this.downUntil > 0;
  }
  get grudge() {
    return this.grudgeUntil > 0;
  }
  get dizzy(): Dizzy {
    return this.down ? "ko" : this.daze >= this.starsAt ? "stars" : this.daze >= this.wobblyAt ? "wobbly" : "fine";
  }

  hit(now: number, who: CharId, random = Math.random): { outcome: Outcome; combo: number; ko: boolean } {
    // Lying there, it is only nudged: no critical, no combo, no KO, and the time on the floor stays as it was.
    if (this.down) return { outcome: "down", combo: 0, ko: false };
    if (now - this.last > COMBO_GAP) this.combo = 0;
    this.last = now;
    const [block, counter, miss] = DODGE[who === "cat" && this.grudge ? "guard" : who];
    // Rolled when the blow starts, and before the dodge: a critical cannot be dodged, blocked or countered.
    const crit = random() < CRIT; // the same for every weapon
    const r = crit ? 1 : random();
    let dodge: Outcome | null =
      r < block ? "block" : r < block + counter ? "counter" : r < block + counter + miss ? "miss" : null;
    if (dodge === "counter" && this.countered) dodge = null;
    this.countered = dodge === "counter";
    if (dodge) return { outcome: dodge, combo: this.combo, ko: false };
    this.combo++;
    let ko = false;
    this.daze += crit ? 3 : 1;
    if (this.daze >= this.koAt) {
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
      this.koAt = this.draw();
      this.grudgeUntil = now + GRUDGE;
      return "up";
    }
    if (!this.down && this.grudge && now >= this.grudgeUntil) {
      this.grudgeUntil = 0;
      return "calm";
    }
    return null;
  }

  /** For another window to carry on from: the times as they stand from `now`. */
  save(now: number) {
    const left = (until: number) => (until > 0 ? until - now : 0);
    return {
      combo: this.combo,
      daze: this.daze,
      koAt: this.koAt,
      last: this.last - now,
      down: left(this.downUntil),
      grudge: left(this.grudgeUntil),
      countered: this.countered,
    };
  }
  load(now: number, s: ReturnType<Hits["save"]>) {
    this.combo = s.combo;
    this.daze = s.daze;
    this.koAt = s.koAt;
    this.last = now + s.last;
    this.downUntil = s.down && now + s.down;
    this.grudgeUntil = s.grudge && now + s.grudge;
    this.countered = s.countered;
  }

  /** Petting makes up at once; so does another character. */
  reset() {
    if (this.down) this.koAt = this.draw(); // petted up from a KO
    this.combo = this.daze = this.downUntil = this.grudgeUntil = 0;
    this.last = -99;
    this.countered = false;
  }
}
