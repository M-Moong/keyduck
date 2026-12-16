// Where each strike is aimed and the path the weapon takes there. A weapon's striking part is at its origin.
import { Vector3, type Group } from "three";
import { clamp, smooth } from "./sdf";
import type { Character } from "./rig";

export interface Path {
  g: Group;
  at: Vector3;
  from: number; // -1: comes from the left
  k: number; // 0 to 1 up to the landing
  u: number; // seconds since
  n: number; // which of a handful, 0 for the one that hits
}

const { sin, cos, abs, exp, floor, min, max, PI } = Math;
const bump = (u: number) => sin(PI * clamp(u));

/** The place a way of striking goes for; `click` where it was clicked. */
export function aim(style: string, ch: Character, x: number, from: number, click: Vector3): Vector3 {
  if (style === "cheek") return ch.bodyPoint(from * 0.55, 0.8, 1.05);
  if (style === "flick") return ch.bodyPoint(clamp(x, -1, 1) * 0.25, 1.2, 1.15);
  if (style === "flurry" || style === "slap") return ch.bodyPoint(0, 0.8, 1.05);
  if (style === "face") return ch.bodyPoint(0, 0.72, 1.35);
  if (style === "slam") {
    const top = ch.headTop();
    top.x += clamp(x, -1, 1) * 0.3;
    top.z += 0.2;
    return top;
  }
  return click;
}

// The hand's own size, mirrored for the left one; it gives way a moment as it smacks on.
function palm(g: Group, from: number, squash = 0, size = 1.4) {
  g.children[0].scale.set(from * size * (1 - squash * 0.2), size * (1 + squash * 0.05), size * (1 + squash * 0.08));
}

// Swung round from the side about a point under the wrist: wound back, smacked on, a little past it and away.
function slap(g: Group, at: Vector3, from: number, a: number, k: number) {
  const L = 0.7;
  g.position.set(at.x + from * (0.08 + L * sin(a)), at.y - L * (1 - cos(a)), at.z + 0.3);
  // Seen from the palm as it is wound back, turned onto the character as it lands, the fingers leading the swing.
  const turn = 0.72 + 0.5 * (1 - k);
  g.rotation.set(0, from < 0 ? -turn : turn, -from * (a - 0.45 * k), "XYZ");
}

// Swings down about the end of the hammer's handle; `a` is how far it is wound up.
function bonk(g: Group, at: Vector3, from: number, a: number, up = 1) {
  const L = 1.0;
  g.position.set(at.x + from * L * (1 - cos(a)), at.y + up * (0.3 + L * sin(a)), at.z + 0.15);
  g.rotation.set(0, from < 0 ? PI : 0, -a * up, "XYZ");
}

// Round about the end of the handle or the tail, level with the floor; `a` is the angle still to go.
function round(g: Group, at: Vector3, from: number, a: number, L: number, flat = 0) {
  g.position.set(at.x + from * (0.12 + L * (1 - cos(a))), at.y, at.z + 0.25 + L * sin(a));
  g.rotation.set(flat, from > 0 ? a : PI - a, 0, "YXZ");
}

// A thrown keycap: along an arc to the mark, then off it and down.
function thrown(p: Path, sx: number, sy: number, sz: number, arc: number) {
  const { g, at, from, k, u } = p;
  const q = 1 - k;
  g.position.set(
    at.x + from * (sx * q + 1.7 * u),
    at.y + arc * sin(PI * k) + sy * q + 2.4 * u - 9 * u * u,
    at.z + sz * q + 0.12 + 1.1 * u,
  );
  g.rotation.set(k * 7 + u * 14, from * k * 3, u * 9, "XYZ");
}

// A rubber duck: thrown the same way but turning lazily; it squeezes flat on the mark and pops up off it.
function squeak(p: Path, sx: number, sy: number, sz: number, arc: number) {
  const { g, at, from, k, u } = p;
  const q = 1 - k;
  g.position.set(
    at.x + from * (sx * q + 1.3 * u),
    at.y + arc * sin(PI * k) + sy * q + 4.6 * u - 9 * u * u,
    at.z + sz * q + 0.22 + 0.9 * u,
  );
  g.rotation.set(0, -from * 0.7 + u * 6, from * (q * 2.5 - u * 5), "XYZ");
  const flat = bump(u / 0.12) * 0.45 - bump((u - 0.12) / 0.18) * 0.22;
  g.children[0].scale.set(1 + flat * 0.7, 1 - flat, 1 + flat * 0.7);
}

// A tap that lifts and comes back, once per `every` seconds, `times` times; then it is drawn off.
const taps = (u: number, every: number, times: number) =>
  u < every * times ? abs(sin((PI * u) / every)) : smooth(0, 0.14, u - every * times);

export const MOVES: Record<string, (p: Path) => void> = {
  cheek,
  flick({ g, at, from, k, u }) {
    // Held trembling in front of the forehead, then snapped onto it.
    const snap = k < 0.5 ? 0 : (k - 0.5) * 2;
    const off = 1 - snap + smooth(0.08, 0.3, u);
    g.position.set(at.x + sin(k * 60) * 0.025 * (1 - snap), at.y - 0.05, at.z + 0.2 + off * 0.55);
    g.rotation.set(0.5 * (1 - snap) - 0.7 * snap, from * (-PI / 2 + 0.5), 0, "XYZ");
    palm(g, from, bump(u / 0.1), 1.05);
  },
  flurry({ g, at, from, k: into, u }) {
    // There and back: every beat from the other side.
    const n = max(0, min(3, floor(u / 0.15 + 0.5)));
    const side = n % 2 ? -from : from;
    const gap = u > 0 ? abs(sin((PI * min(u, 0.45)) / 0.15)) : 0;
    const k = u > 0 ? 1 - gap * 0.6 : into;
    const a = u > 0 ? gap * 0.9 + smooth(0.48, 0.65, u) : 1.35 * (1 - k);
    slap(g, at.clone().setX(at.x + side * 0.45), side, a, k);
    palm(g, side, bump((u % 0.15) / 0.1));
  },
  bonk({ g, at, from, k, u }) {
    bonk(g, at, from, 1.5 * (1 - k) + bump(u / 0.3) * 0.55);
  },
  rapid({ g, at, from, k, u }) {
    bonk(g, at, from, u > 0 ? 0.7 * taps(u, 0.14, 2) + smooth(0.28, 0.5, u) * 0.5 : 1.2 * (1 - k));
  },
  sweep({ g, at, from, k, u }) {
    round(g, at, from, 2.1 * (1 - k * k) - (1 - exp(-u * 9)) * 0.9, 1, PI / 2);
  },
  lob: (p) => thrown(p, 1.1, -0.35, 2.6, 0.55),
  scatter: (p) => thrown(p, 1.1 + p.n * 0.5, -0.5 + p.n * 0.45, 2.6, 0.55 + p.n * 0.2),
  fast: (p) => thrown(p, 3.2, 0.15, 0.8, 0.05),
  drop: (p) => thrown(p, 0.25, 2.2, 0.2, 0),
  skip(p) {
    const { g, at, from, k, u } = p;
    if (u > 0) return thrown(p, 0, 0, 0, 0);
    // Down onto the floor in front, and up off it into the mark.
    const mid = 0.55;
    const y =
      k < mid ? at.y * (1 - (k / mid) ** 2) + 0.12 : 0.12 + (at.y - 0.12) * sin((PI / 2) * ((k - mid) / (1 - mid)));
    g.position.set(at.x + from * 2 * (1 - k), y, at.z + 1.4 * (1 - k) + 0.12);
    g.rotation.set(k * 12, from * k * 3, 0, "XYZ");
  },
  toss: (p) => squeak(p, 1.2, -0.3, 2.4, 0.6),
  plop: (p) => squeak(p, 0.25, 2.2, 0.3, 0),
  flock: (p) => squeak(p, 1.2 + p.n * 0.5, -0.45 + p.n * 0.45, 2.4, 0.6 + p.n * 0.2),
  jab({ g, at, from, k, u }) {
    const d = 0.1 + 1.6 * (1 - k) + 1.2 * smooth(0.17, 0.34, u);
    stuck(g, at, new Vector3(from * 0.75, 0.15, 0.65), d, sucked(u, 0.17));
  },
  face({ g, at, from, k, u }) {
    // Straight from the front.
    const d = 0.1 + 1.8 * (1 - k * k) + 1.2 * smooth(0.35, 0.5, u);
    stuck(g, at, new Vector3(from * 0.25, -0.1, 1), d, sucked(u, 0.35));
  },
  yank({ g, at, from, k, u }) {
    // Stuck on from the side and dragged back towards it.
    const drag = smooth(0.08, 0.45, u);
    const d = 0.1 + 1.5 * (1 - k) + 0.35 * drag + 1.2 * smooth(0.45, 0.62, u);
    stuck(g, at, new Vector3(from, 0.1, 0.5), d, sucked(u, 0.45));
  },
};

const X = new Vector3(1, 0, 0);
// The plunger, its handle along `dir`, `d` away from the mark; `flat` squashes the cup.
function stuck(g: Group, at: Vector3, dir: Vector3, d: number, flat: number) {
  g.position.copy(at).addScaledVector(dir.normalize(), d);
  g.quaternion.setFromUnitVectors(X, dir);
  g.children[0].children[0].scale.set(1 - 0.5 * flat, 1 + 0.2 * flat, 1 + 0.2 * flat);
}

// Squashed flat from the landing until it pops off at `pull`.
const sucked = (u: number, pull: number) =>
  u <= 0 ? 0 : 1 - smooth(0, pull, u) * 0.4 - smooth(pull, pull + 0.04, u) * 0.6;

function cheek({ g, at, from, k, u }: Path) {
  slap(g, at, from, 1.35 * (1 - k * k) - 0.22 * bump(u / 0.16) + 0.8 * smooth(0.14, 0.34, u), k * k);
  palm(g, from, bump(u / 0.1));
}
