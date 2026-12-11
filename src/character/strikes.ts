// The ways each weapon strikes: which one a click gets, and how the character takes it. No drawing in here; the
// paths are in swing.ts and the rules of the hit itself in hit.ts.
import type { Weapon } from "./hit";

export type Area = "head" | "body" | "side";
export const COMBO_STYLE = 3; // from this many blows in a row on, the flurries come too

export interface Style {
  id: string;
  /** Where on the character a click can bring it. */
  at: Area[];
  combo?: boolean; // only in a combo
  side?: -1 | 1; // always comes from this side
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
    { id: "cheekL", at: ["side", "body"], side: -1, kick: SLAP, give: { yaw: 2.2, roll: 0.6 } },
    { id: "cheekR", at: ["side", "body"], side: 1, kick: SLAP, give: { yaw: 2.2, roll: 0.6 } },
    {
      id: "flick",
      at: ["head", "body"],
      hit: 0.28,
      kick: { bz: -5, rip: 1 },
      give: { side: 0, roll: 0, yaw: 0, pitch: -0.28, bz: -0.2 },
    },
    {
      id: "pat",
      at: ["head"],
      stay: 0.55,
      beats: [0.18, 0.36],
      kick: { s: -3, belly: 0.8 },
      give: { side: 0, roll: 0, yaw: 0, sq: 0.12 },
    },
    {
      id: "back",
      at: ["side", "body"],
      hit: 0.22,
      kick: { bz: 7, s: -4, belly: 2, rip: 2 },
      give: { side: 0.5, yaw: 0.3, pitch: 0.28, bz: 0.35 },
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
    { id: "sweep", at: ["side", "body"], hit: 0.18, kick: WHACK, give: { side: 2, roll: 1.6 } },
    {
      id: "rapid",
      at: ["head", "body", "side"],
      combo: true,
      stay: 0.55,
      beats: [0.14, 0.28],
      kick: { s: -5, belly: 2 },
      give: { side: 0, roll: 0, yaw: 0, sq: 0.2 },
    },
    {
      id: "spin",
      at: ["head", "side"],
      hit: 0.34,
      kick: { tw: 14, bx: 8, rip: 2 },
      give: { side: 1.4, yaw: 3.5 },
    },
    {
      id: "upper",
      at: ["body", "side"],
      hit: 0.17,
      kick: { s: 8, belly: 2 },
      give: { side: 0.3, yaw: 0, sq: -0.18, y: 0.32, pitch: -0.15 },
    },
  ],
  cap: [
    { id: "lob", at: ["head", "body", "side"], hit: 0.16, kick: PELT },
    { id: "fast", at: ["body", "side"], hit: 0.1, kick: { bx: 8, tw: 4, rip: 3 }, give: { side: 1.3 } },
    { id: "skip", at: ["body", "side"], hit: 0.3, kick: { s: 5, bz: -3 }, give: { y: 0.18, sq: -0.08 } },
    { id: "drop", at: ["head"], hit: 0.24, kick: { s: -6, rip: 1 }, give: { side: 0, roll: 0, yaw: 0, sq: 0.2 } },
    { id: "scatter", at: ["head", "body", "side"], combo: true, hit: 0.16, beats: [0.07, 0.14], kick: PELT },
  ],
  fish: [
    { id: "swing", at: ["side", "body"], kick: WHACK, give: { side: 1.4, roll: 1.2 } },
    {
      id: "slap",
      at: ["head", "side"],
      stay: 0.5,
      beats: [0.2],
      flip: true,
      kick: SLAP,
      give: { yaw: 2.4, roll: 0.8 },
    },
    {
      id: "mouth",
      at: ["head", "body"],
      hit: 0.22,
      stay: 1.1,
      kick: { bz: -4, belly: 1.5 },
      give: { side: 0, roll: 0, yaw: 0, pitch: -0.18 },
    },
    {
      id: "slam",
      at: ["head"],
      hit: 0.2,
      kick: { s: -9, belly: 3, rip: 3 },
      give: { side: 0.2, roll: 0.2, yaw: 0, sq: 0.32 },
    },
    { id: "poke", at: ["body", "side"], kick: { bz: -7, belly: 2 }, give: { side: 0.6, yaw: 0.5, bz: -0.28 } },
  ],
  plunger: [
    { id: "jab", at: ["head", "body", "side"], hit: 0.14, pull: { after: 0.17, kick: POP }, kick: SUCK },
    {
      id: "face",
      at: ["head", "body"],
      hit: 0.16,
      stay: 0.55,
      pull: { after: 0.35, kick: { bz: 8, belly: 3 } },
      kick: { bz: -7, belly: -2 },
      give: { side: 0, roll: 0, yaw: 0, pitch: -0.2, bz: -0.2 },
    },
    {
      id: "hat",
      at: ["head"],
      hit: 0.22,
      stay: 0.95,
      pull: { after: 0.7, kick: { s: 10 } },
      kick: { s: -7, belly: 2 },
      give: { side: 0, roll: 0, yaw: 0, sq: 0.22 },
    },
    {
      id: "yank",
      at: ["side", "body"],
      hit: 0.14,
      stay: 0.65,
      pull: { after: 0.45, kick: { bx: -12, tw: -6 } },
      kick: SUCK,
      give: { side: -1.3, roll: 1.4, yaw: -0.5 },
    },
    {
      id: "double",
      at: ["head", "body", "side"],
      combo: true,
      hit: 0.12,
      stay: 0.6,
      beats: [0.2, 0.4],
      flip: true,
      kick: SUCK,
      give: { side: 0.5 },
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
  const quick = combo >= COMBO_STYLE;
  const fit = STYLES[weapon].filter(
    (s) => s.at.includes(area) && (quick || !s.combo) && (!s.side || Math.abs(x) < 0.12 || Math.sign(x) === s.side),
  );
  const other = fit.filter((s) => s.id !== last);
  // A flurry is twice as likely as any other once the blows come quickly.
  const pool = (other.length ? other : fit).flatMap((s) => (s.combo ? [s, s] : [s]));
  return pool[Math.floor(random() * pool.length)];
}
