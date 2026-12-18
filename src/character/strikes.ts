// The ways each weapon strikes: which one a click gets, how the character takes it, and the timing of a blow. No drawing in here; the
// paths are in swing.ts and the rules of the hit itself in hit.ts.
import type { Outcome, Weapon } from "./hit";
import { clamp, smooth } from "./sdf";

export type Area = "head" | "body" | "side";
export const COMBO_STYLE = 3; // from this many blows in a row on, the flurries come too

export interface Style {
  id: string;
  /** Where on the character a click can bring it. */
  at: Area[];
  combo?: boolean; // only in a combo
  hit?: number; // seconds of swing
  stay?: number; // seconds the weapon stays after it landed
  beats?: number[]; // further taps, seconds after the landing; the picture only, one click is one hit
  flip?: boolean; // each beat comes from the other side
  /** Stuck on: when it pops off, and the tug then. */
  pull?: { after: number; kick: Style["kick"] };
  /** Impulses on the body's springs; bx and tw go the way the blow sends it. */
  kick: { bx?: number; tw?: number; belly?: number; s?: number; bz?: number; rip?: number };
  /** How the pose gives way. side, roll and yaw are times the plain shove; the rest are added. */
  give?: { side?: number; roll?: number; yaw?: number; sq?: number; pitch?: number; bz?: number; y?: number };
}

const SLAP = { bx: 7, tw: 5, belly: 1.2 };
const THUMP = { s: -8, belly: 3, rip: 1.5 };
const PELT = { bz: -6, bx: 3, rip: 2 };
const WHACK = { bx: 10, tw: 7, rip: 3 };
const SUCK = { s: -4, belly: -3 };
const POP = { bx: -9, belly: 4 };

export const STYLES: Record<Weapon, Style[]> = {
  hand: [
    { id: "cheek", at: ["side", "body"], kick: SLAP, give: { yaw: 2.2, roll: 0.6 } },
    {
      id: "flick",
      at: ["head", "body"],
      hit: 0.28,
      kick: { bz: -5, rip: 1 },
      give: { side: 0, roll: 0, yaw: 0, pitch: -0.28, bz: -0.2 },
    },
    {
      id: "flurry",
      at: ["head", "body", "side"],
      combo: true,
      stay: 0.65,
      beats: [0.15, 0.3, 0.45],
      flip: true,
      kick: SLAP,
      give: { yaw: 1.8 },
    },
  ],
  hammer: [
    { id: "bonk", at: ["head", "body"], kick: THUMP, give: { side: 0.3, roll: 0.3, yaw: 0, sq: 0.28 } },
    { id: "sweep", at: ["side", "body"], hit: 0.22, kick: WHACK, give: { side: 2, roll: 1.6 } },
    {
      id: "rapid",
      at: ["head", "body", "side"],
      combo: true,
      stay: 0.55,
      beats: [0.14, 0.28],
      kick: { s: -5, belly: 2 },
      give: { side: 0, roll: 0, yaw: 0, sq: 0.2 },
    },
  ],
  cap: [
    { id: "lob", at: ["head", "body", "side"], hit: 0.16, kick: PELT },
    { id: "fast", at: ["body", "side"], hit: 0.1, kick: { bx: 8, tw: 4, rip: 3 }, give: { side: 1.3 } },
    { id: "skip", at: ["body", "side"], hit: 0.3, kick: { s: 5, bz: -3 }, give: { y: 0.18, sq: -0.08 } },
    { id: "drop", at: ["head"], hit: 0.24, kick: { s: -6, rip: 1 }, give: { side: 0, roll: 0, yaw: 0, sq: 0.2 } },
    // beats: when the rest of the handful is let go
    { id: "scatter", at: ["head", "body", "side"], combo: true, hit: 0.16, beats: [0.07, 0.14], kick: PELT },
  ],
  rubber: [
    { id: "toss", at: ["head", "body", "side"], hit: 0.2, stay: 0.55, kick: PELT },
    { id: "plop", at: ["head"], hit: 0.26, stay: 0.55, kick: THUMP, give: { side: 0, roll: 0, yaw: 0, sq: 0.24 } },
    { id: "flock", at: ["head", "body", "side"], combo: true, hit: 0.2, stay: 0.55, beats: [0.08, 0.16], kick: PELT },
  ],
  plunger: [
    { id: "jab", at: ["head", "body", "side"], hit: 0.2, pull: { after: 0.17, kick: POP }, kick: SUCK },
    {
      id: "face",
      at: ["head", "body"],
      hit: 0.2,
      stay: 0.55,
      pull: { after: 0.35, kick: { bz: 8, belly: 3 } },
      kick: { bz: -7, belly: -2 },
      give: { side: 0, roll: 0, yaw: 0, pitch: -0.2, bz: -0.2 },
    },
    {
      id: "yank",
      at: ["side", "body"],
      hit: 0.2,
      stay: 0.65,
      pull: { after: 0.45, kick: { bx: -12, tw: -6 } },
      kick: SUCK,
      give: { side: -1.3, roll: 1.4, yaw: -0.5 },
    },
  ],
};

/** The click, as in Show.locate. */
export const areaOf = (x: number, y: number): Area => (y > 0.35 ? "head" : Math.abs(x) > 0.45 ? "side" : "body");

/** One of the weapon's ways for a click at x, y; never `last` again while there is another. */
export function pickStyle(
  weapon: Weapon,
  x: number,
  y: number,
  combo: number,
  last?: string,
  random: () => number = Math.random,
): Style {
  const area = areaOf(x, y);
  const fit = STYLES[weapon].filter((s) => s.at.includes(area) && (combo >= COMBO_STYLE || !s.combo));
  const other = fit.filter((s) => s.id !== last);
  const pool = other.length ? other : fit;
  return pool[Math.floor(random() * pool.length)];
}

const WINDUP = 0.65; // of the swing's time spent drawing back

/**
 * How far along its path the weapon is: `u` seconds after the landing, or before it while negative, with `hit`
 * seconds of swing. Drawn back slowly, then all the way in at once; after the landing it bounces off a little.
 */
export function swingK(u: number, hit: number) {
  if (u > 0) return 1 - 0.12 * Math.sin(Math.PI * clamp(u / 0.14));
  const t = clamp(1 + u / hit);
  return t < WINDUP ? 0.25 * (1 - smooth(0, WINDUP, t)) : (t - WINDUP) / (1 - WINDUP);
}

/** Seconds the stage stands still as a blow lands. */
export const hitStop = (outcome: Outcome, ko: boolean) =>
  outcome === "crit" ? 0.08 : ko ? 0.12 : outcome === "hit" ? 0.06 : 0;

/**
 * A critical's close-up, in real seconds: the scene runs at `scale` from `lead` before the landing, stands still for
 * its hitStop, and stays that slow for `press` while the character is squashed. After that one of the ends.
 */
export const CRIT_SHOW = { scale: 0.25, lead: 0.2, press: 0.6, end: { fly: 1.3, boing: 0.85 } };
export type CritEnd = keyof typeof CRIT_SHOW.end;
