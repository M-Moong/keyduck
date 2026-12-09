// Each blow-up or collapse leaves a mark on the character. This file only decides and remembers which; marks.ts draws them.

export const SPOTS = ["head", "forehead", "cheekL", "cheekR", "armL", "armR", "handL", "handR", "belly", "footL", "footR", "tail"] as const;
export type Spot = (typeof SPOTS)[number];
export const KINDS = ["plaster", "bandage", "patch", "ice"] as const;
export type Kind = (typeof KINDS)[number];
export interface Wound {
  spot: Spot;
  kind: Kind;
}

/** From this many the first-aid kit shows up, and from this many it asks for attention. */
export const KIT_AT = 5;
export const KIT_LOUD_AT = 10;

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

const key = (who: string) => `wounds.${who}`;

/** What was saved for a character; anything unreadable counts as none, and a spot is never taken twice. */
export function load(store: Pick<Storage, "getItem">, who: string): Wound[] {
  try {
    const list: unknown = JSON.parse(store.getItem(key(who)) ?? "[]");
    if (!Array.isArray(list)) return [];
    const out: Wound[] = [];
    for (const w of list as Partial<Wound>[]) {
      if (SPOTS.includes(w?.spot as Spot) && KINDS.includes(w?.kind as Kind) && !out.some((o) => o.spot === w.spot)) out.push({ spot: w.spot!, kind: w.kind! });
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
