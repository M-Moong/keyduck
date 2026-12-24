// Each time it goes down (keyboard or mouse) leaves a mark on the character; with every spot taken it stays down.
// This file only decides and remembers which; marks.ts draws them.

export const SPOTS = [
  "head",
  "forehead",
  "temple",
  "sideL",
  "sideR",
  "cheekL",
  "cheekR",
  "belly",
  "hip",
  "handL",
  "handR",
  "tail",
] as const;
export type Spot = (typeof SPOTS)[number];
export const KINDS = ["plaster", "bandage", "patch", "ice"] as const;
export type Kind = (typeof KINDS)[number];
export interface Wound {
  spot: Spot;
  kind: Kind;
}

/** From this many the first-aid kit shows up, and from this many an ambulance takes its place. */
export const KIT_AT = 5;
export const AMBULANCE_AT = 10;
/** Seconds down after a full gauge (REST in rage.rs); a KO by hitting is shorter (DOWN in hit.ts), and seconds a revival takes. */
export const DOWN_S = 10;
export const REVIVE_S = 9.5;
/** The care for swollen hands: its own, never picked for the marks (stage.ts counts the others). */
export const HAND_CARE = 10;
export const HAND_S = 3; // the iced water: dip, cool off, hands out
/** Seconds into a rest at which the doctor's visit starts: the ambulance goes straight there. */
export const VISIT_FROM = 4.2;
/** And at which the looking after itself starts when no blow-up came before: the first-aid kit goes straight there. */
export const CARE_FROM = 5.2;

/** What a care sticks on: its own item when it has one, otherwise a plaster (the care ids are those of rest.ts). */
const OWN: Record<number, Kind> = { 1: "ice", 2: "bandage", 6: "patch" };
export const kindOf = (care: number): Kind => OWN[care] ?? "plaster";

/** A free spot, or null when all are taken. `roll` is Math.random. */
export function pickSpot(wounds: readonly Wound[], roll: () => number = Math.random): Spot | null {
  const free = SPOTS.filter((s) => !wounds.some((w) => w.spot === s));
  return free.length ? free[Math.floor(roll() * free.length) % free.length] : null;
}

/** The marks after one more; the same marks when there is no room left. */
export function add(wounds: readonly Wound[], care: number, roll: () => number = Math.random): Wound[] {
  const spot = pickSpot(wounds, roll);
  return spot ? [...wounds, { spot, kind: kindOf(care) }] : [...wounds];
}

/** Every spot has a mark: the whole body is wrapped. */
export const wrapped = (wounds: readonly Wound[]) => wounds.length >= SPOTS.length;

// The feet were behind the keyboard and the upper arms behind the body: marks saved there are shown at the spots that took their place.
const MOVED: Record<string, Spot> = { armL: "sideL", armR: "sideR", footL: "temple", footR: "hip" };

const key = (who: string) => `wounds.${who}`;

/** What was saved for a character; anything unreadable counts as none, and a spot is never taken twice. */
export function load(store: Pick<Storage, "getItem">, who: string): Wound[] {
  try {
    const list: unknown = JSON.parse(store.getItem(key(who)) ?? "[]");
    if (!Array.isArray(list)) return [];
    const out: Wound[] = [];
    for (const w of list as Partial<Wound>[]) {
      const spot = (MOVED[w?.spot as string] ?? w?.spot) as Spot;
      if (SPOTS.includes(spot) && KINDS.includes(w?.kind as Kind) && !out.some((o) => o.spot === spot))
        out.push({ spot, kind: w.kind! });
    }
    return out;
  } catch {
    return [];
  }
}

export function save(store: Pick<Storage, "setItem">, who: string, wounds: readonly Wound[]) {
  try {
    store.setItem(key(who), JSON.stringify(wounds));
  } catch {
    // no storage: the marks last until the window closes
  }
}

// Stroked long enough without a break, the latest mark comes off; and another after as long again.
export const MEND_S = 8;
/** A hand stopped or lifted for longer than this starts the count over. */
export const MEND_GAP_S = 1;
/** Counts `dt` of a hand that is `moving` over the character; true each time a mark is due. */
export function stroke(c: { t: number; gap: number }, moving: boolean, dt: number) {
  if (!moving) {
    if ((c.gap += dt) > MEND_GAP_S) c.t = 0;
    return false;
  }
  c.gap = 0;
  if ((c.t += dt) < MEND_S) return false;
  c.t -= MEND_S;
  return true;
}

// A blow that lands hard leaves a bruise on the skin where it hit. It stays until a treatment takes it off; with too many
// it is never one that goes, the nearest one only goes deeper (bigger and darker) instead.
export interface Bruise {
  /** Where on the body, as modelled (`p` and the way out `n`). */
  p: number[];
  n: number[];
  /** 1 to BRUISE_DEEP. */
  level: number;
}
export const BRUISE_MAX = 8;
export const BRUISE_DEEP = 4;
/** A blow this close (stage units) to a bruise is on it. */
export const BRUISE_NEAR = 0.25;

/** The bruises after one more blow at `p`: a new one, or the nearest one deeper when it is on it or there is no room. */
export function bruise(list: readonly Bruise[], p: number[], n: number[]): Bruise[] {
  const far = (b: Bruise) => Math.hypot(b.p[0] - p[0], b.p[1] - p[1], b.p[2] - p[2]);
  const near = list.reduce((m, b, i) => (far(b) < far(list[m]) ? i : m), 0);
  if (!list.length || (far(list[near]) >= BRUISE_NEAR && list.length < BRUISE_MAX))
    return [...list, { p, n, level: 1 }];
  return list.map((b, i) => (i === near ? { ...b, level: Math.min(BRUISE_DEEP, b.level + 1) } : b));
}

const bruiseKey = (who: string) => `bruises.${who}`;
const vec = (v: unknown) => Array.isArray(v) && v.length === 3 && v.every((a) => Number.isFinite(a));

/** What was saved for a character; anything unreadable counts as none. */
export function loadBruises(store: Pick<Storage, "getItem">, who: string): Bruise[] {
  try {
    const list: unknown = JSON.parse(store.getItem(bruiseKey(who)) ?? "[]");
    if (!Array.isArray(list)) return [];
    return (list as Partial<Bruise>[])
      .filter((b) => vec(b?.p) && vec(b?.n))
      .slice(0, BRUISE_MAX)
      .map((b) => ({ p: b.p!, n: b.n!, level: Math.min(BRUISE_DEEP, Math.max(1, Math.round(Number(b.level)) || 1)) }));
  } catch {
    return [];
  }
}
export function saveBruises(store: Pick<Storage, "setItem">, who: string, list: readonly Bruise[]) {
  try {
    store.setItem(bruiseKey(who), JSON.stringify(list));
  } catch {
    // no storage: they last until the window closes
  }
}

// Hands swell with every keyboard down (a mouse down leaves marks instead): four steps, kept apart from the marks.
export const SWELL_MAX = 4;
/** Minutes of not typing after which a swelling of up to step 3 goes down one step; 4 only a hand treatment cures. */
export const SETTLE_MS = 30 * 60_000;
export interface Swell {
  level: number;
  /** When it last went up or the keys were last typed on. */
  at: number;
  /** It has gone down once since the last keyboard down: no further until the next one. */
  dropped: boolean;
}
export const CALM: Swell = { level: 0, at: 0, dropped: false };

export const swellUp = (s: Swell, now: number): Swell => ({
  level: Math.min(SWELL_MAX, s.level + 1),
  at: now,
  dropped: false,
});
/** Typing keeps it from going down. */
export const typed = (s: Swell, now: number): Swell => (s.level ? { ...s, at: now } : s);
export const settled = (s: Swell, now: number): Swell =>
  s.level >= 1 && s.level <= 3 && !s.dropped && now - s.at >= SETTLE_MS
    ? { level: s.level - 1, at: now, dropped: true }
    : s;

const swellKey = (who: string) => `swell.${who}`;
export function loadSwell(store: Pick<Storage, "getItem">, who: string): Swell {
  try {
    const s = JSON.parse(store.getItem(swellKey(who)) ?? "null");
    const level = Math.round(Number(s?.level));
    return level >= 1 && level <= SWELL_MAX ? { level, at: Number(s.at) || 0, dropped: !!s.dropped } : CALM;
  } catch {
    return CALM;
  }
}
export function saveSwell(store: Pick<Storage, "setItem">, who: string, s: Swell) {
  try {
    store.setItem(swellKey(who), JSON.stringify(s));
  } catch {
    // no storage: it lasts until the window closes
  }
}
