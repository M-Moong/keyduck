// The marks that blow-ups and collapses leave: plasters, bandages, patches and ice packs, each at its own spot.
// When every spot has one the character is wrapped from top to toe. Which marks there are is wounds.ts's business.
// A mark stays at its own spot until it is treated: when the body, a paw or the floor is in front of it, the depth
// buffer hides it; it is never undrawn, moved or made again for that.
import {
  BoxGeometry,
  CapsuleGeometry,
  CylinderGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
  type Scene,
} from "three";
import type { Character } from "./rig";
import { smooth, type P3 } from "./sdf";
import { wrapped, type Kind, type Spot, type Wound } from "./wounds";

const { PI } = Math;
const mat = (color: string, roughness = 0.6) =>
  new MeshPhysicalMaterial({ color, roughness, clearcoat: 0.25, clearcoatRoughness: 0.4 });
const ball = new SphereGeometry(1, 32, 24);
function add(g: Group, geo: BufferGeometry, m: Material, pos = [0, 0, 0], scale = [1, 1, 1], rot = [0, 0, 0]) {
  const o = new Mesh(geo, m);
  o.position.fromArray(pos);
  o.scale.fromArray(scale);
  o.rotation.set(rot[0], rot[1], rot[2]);
  o.castShadow = true;
  g.add(o);
  return o;
}

const tan = mat("#f2bd85", 0.7),
  pad = mat("#ffe6c8", 0.8),
  white = mat("#fbfbf8", 0.85),
  cream = mat("#efe6d3", 0.9),
  tape = mat("#e9dcc0", 0.8);

/** Two crossed strips, as a plaster. */
function plaster() {
  const g = new Group();
  const strip = new BoxGeometry(0.27, 0.115, 0.018),
    end = new CylinderGeometry(0.0575, 0.0575, 0.018, 32);
  for (const turn of [0.75, -0.75]) {
    const one = new Group();
    add(one, strip, tan);
    for (const s of [-1, 1]) add(one, end, tan, [s * 0.135, 0, 0], [1, 1, 1], [PI / 2, 0, 0]);
    add(one, new BoxGeometry(0.1, 0.1, 0.024), pad);
    one.rotation.z = turn;
    g.add(one);
  }
  return g;
}

// A medicated patch: a white pill with a blue pad.
function patch() {
  const g = new Group();
  add(g, new CapsuleGeometry(0.15, 0.18, 10, 28), white, [0, 0, 0], [1, 1, 0.12], [0, 0, PI / 2]);
  add(g, new CapsuleGeometry(0.075, 0.14, 10, 28), mat("#9fd8ee", 0.7), [0, 0, 0.016], [1, 1, 0.12], [0, 0, PI / 2]);
  return g;
}

// An ice pack stuck on: a flat blue bag with a white cap.
function ice() {
  const g = new Group();
  add(g, ball, mat("#69c3f2", 0.25), [0, 0, 0.05], [0.2, 0.17, 0.07]);
  for (const [x, y] of [
    [-0.08, 0.04],
    [0.07, -0.02],
  ])
    add(g, ball, mat("#d8f3ff", 0.1), [x, y, 0.11], [0.05, 0.04, 0.03]);
  add(g, new CylinderGeometry(0.045, 0.05, 0.05, 32), white, [0, 0.19, 0.04], [1, 1, 1]);
  add(g, ball, mat("#ef4a5a"), [0, 0.225, 0.04], [0.05, 0.025, 0.05]);
  return g;
}

// A gauze pad taped on, for a place a bandage cannot be wound round.
function gauze(k = 1) {
  const g = new Group();
  add(g, new BoxGeometry(0.28 * k, 0.28 * k, 0.04), white, [0, 0, 0.01]);
  for (const turn of [0.785, -0.785])
    add(g, new BoxGeometry(0.4 * k, 0.07, 0.02), tape, [0, 0, 0.035], [1, 1, 1], [0, 0, turn]);
  return g;
}

// Turns of bandage round a limb that runs along z.
function wrap(r: number, turns = 4) {
  const g = new Group();
  for (let i = 0; i < turns; i++)
    add(g, new TorusGeometry(r, 0.052, 16, 56), i % 2 ? white : cream, [0, 0, (i - (turns - 1) / 2) * 0.07]);
  return g;
}

// A thin darker outline: each part again, a little bigger and lower, so that a mark reads against a yellow body.
const edge = mat("#8c5a34", 0.8);
function outlined(make: () => Group) {
  return () => {
    const g = make();
    const rims: Mesh[] = [];
    g.traverse((o) => {
      if (o instanceof Mesh) rims.push(o);
    });
    for (const o of rims) {
      const r = new Mesh(o.geometry, edge);
      r.position.copy(o.position).add(new Vector3(0, 0, -0.006));
      r.rotation.copy(o.rotation);
      r.scale.multiply(new Vector3(1.14, 1.14, 0.7)).multiply(o.scale);
      o.parent!.add(r);
    }
    return g;
  };
}

/** Marks are drawn this much bigger than first, so that how hurt it is can be told at the smallest size. */
const BIGGER = 1.1;
const PARTS: Record<Kind, () => Group> = {
  plaster: outlined(plaster),
  patch: outlined(patch),
  ice: outlined(ice),
  bandage: outlined(() => gauze()),
};

// Spots on a limb: which one and how far along it a mark lies, on the side that is turned to the viewer.
// The tail spot goes on an ear, or on the tuft of one with no ears: they are what can be seen. Too flat to wind round.
const SIDE: P3 = [0, 0.4, 1];
interface OnLimb {
  name: string;
  at: number;
  /** Thickness and place of a bandage wound round it; none where it is too flat for that. */
  wrap?: { r: number; at: number };
}
const LIMBS: Partial<Record<Spot, OnLimb[]>> = {
  handL: [{ name: "armL", at: 1, wrap: { r: 0.2, at: 0.85 } }],
  handR: [{ name: "armR", at: 1, wrap: { r: 0.2, at: 0.85 } }],
  tail: [
    { name: "earR", at: 0.6 },
    { name: "tuft", at: 0.45 },
  ],
};
/** Where on the face side of the keycap the others lie, clear of the eyes, nose, bill and a hanging tongue. */
const FACE: Partial<Record<Spot, [number, number]>> = {
  head: [-0.43, 1.22],
  forehead: [0.02, 1.155],
  temple: [0.43, 1.22],
  // Between an eye and the edge of the keycap there is little room: these two are drawn smaller.
  sideL: [-0.768, 0.945],
  sideR: [0.8, 0.96],
  cheekL: [-0.74, 0.48],
  cheekR: [0.74, 0.48],
  belly: [-0.45, 0.24],
  hip: [0.45, 0.24],
};

/** How far from a mark a bruise still counts as under it. */
const UNDER = 0.5;
/** The bruise under the mark at `spot`: the nearest one on the front within reach, or -1. */
export function under(spot: Spot, bruises: readonly { p: number[] }[]) {
  const at = FACE[spot];
  let best = -1,
    near = UNDER;
  if (at)
    bruises.forEach(({ p }, i) => {
      const d = Math.hypot(p[0] - at[0], p[1] - at[1]);
      if (p[2] > 0 && d < near) [best, near] = [i, d];
    });
  return best;
}

/** Seconds a mark takes to come off (its bruise fades as long), and of those how long one end lifts first. */
export const PEEL_S = 1.2;
const LIFT_S = 0.45;
/** Half the width of a mark: it hinges on one end. */
const END = 0.15;

const M = new Matrix4();
const T = new Matrix4();
const Z = new Vector3(0, 0, 1);
const Q = new Quaternion();

/** A mark lands this fast, without overshoot or sparkle. */
const LAND = 0.12;

interface Item {
  spot: Spot;
  kind: Kind;
  g: Group;
  wrapped: boolean;
  /** Seconds since it landed: only the one that has just been made starts at 0. */
  age: number;
}

export class Marks {
  private root = new Group(); // follows the character
  private items = new Map<Spot, Item>();
  private straps = new Group(); // the wrapping across the body, when all spots are taken
  private leaving: { it: Item; t: number }[] = []; // coming off
  private held: Spot | null = null;
  private all = false;

  constructor(scene: Scene) {
    this.root.matrixAutoUpdate = false;
    this.root.add(this.straps);
    scene.add(this.root);
    // A band over the forehead and two crossed over the belly.
    for (const [x, y, w, turn] of [
      [-0.36, 1.1, 0.46, 0.06],
      [0.05, 0.2, 0.95, 0.4],
      [0.05, 0.2, 0.95, -0.4],
    ]) {
      const s = new Group();
      add(s, new BoxGeometry(w, 0.13, 0.03), white, [0, 0, 0]);
      add(s, new BoxGeometry(w, 0.025, 0.034), cream, [0, 0.045, 0]);
      s.userData = { x, y, turn };
      s.matrixAutoUpdate = false;
      this.straps.add(s);
    }
  }

  /** Shows these marks; `held` stays out of sight until `release`. A mark that is already there is left alone. */
  set(wounds: readonly Wound[], held: Spot | null = null) {
    this.held = held;
    this.all = wrapped(wounds);
    for (const [spot, it] of this.items) {
      if (!wounds.some((w) => w.spot === spot)) {
        this.root.remove(it.g);
        this.items.delete(spot);
      }
    }
    for (const w of wounds) {
      const it = this.items.get(w.spot);
      if (it?.kind === w.kind) continue;
      if (it) this.root.remove(it.g);
      const g = new Group();
      g.matrixAutoUpdate = false;
      g.visible = false;
      this.root.add(g);
      // One that was there before (a window opened, a record read again) is simply there; only a new one lands.
      this.items.set(w.spot, { spot: w.spot, kind: w.kind, g, wrapped: false, age: w.spot === held ? 0 : LAND });
    }
  }

  release() {
    this.held = null;
  }

  /** The mark at `spot` comes off by itself: one end lifts, then it drops away and fades. */
  peel(spot: Spot) {
    const it = this.items.get(spot);
    if (!it) return;
    this.items.delete(spot);
    if (!it.g.visible) {
      this.root.remove(it.g);
      return;
    }
    // Its own materials: the others share theirs and stay as they are.
    it.g.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.material = (o.material as Material).clone();
      o.material.transparent = true;
      o.castShadow = false;
    });
    this.leaving.push({ it, t: 0 });
  }

  /** Another character: nothing of the last one is left falling. */
  drop() {
    for (const l of this.leaving) this.discard(l.it);
    this.leaving = [];
  }

  private discard(it: Item) {
    this.root.remove(it.g);
    it.g.traverse((o) => o instanceof Mesh && (o.material as Material).dispose());
  }

  private fall(ch: Character, dt: number, calm: boolean) {
    this.leaving = this.leaving.filter((l) => {
      l.t += dt;
      if (l.t >= PEEL_S) {
        this.discard(l.it);
        return false;
      }
      const { it } = l;
      const k = this.size(it, it.wrapped);
      const down = calm ? 0 : smooth(LIFT_S, PEEL_S, l.t);
      this.place(ch, it, M);
      if (!calm)
        M.multiply(T.makeTranslation(END, 0, down * 0.2))
          .multiply(T.makeRotationY(smooth(0, LIFT_S, l.t) * 0.9))
          .multiply(T.makeTranslation(-END, 0, 0));
      it.g.matrix.copy(M).multiply(T.makeScale(k, k, k));
      it.g.matrix.elements[13] -= down * down * 0.35;
      it.g.matrixWorldNeedsUpdate = true;
      const opacity = 1 - smooth(calm ? 0 : LIFT_S, PEEL_S, l.t);
      it.g.traverse((o) => o instanceof Mesh && ((o.material as Material).opacity = opacity));
      return true;
    });
  }

  /** Where on the stage the mark at `spot` is, or null while it is not drawn. */
  where(spot: Spot) {
    const it = this.items.get(spot);
    return it?.g.visible ? new Vector3().setFromMatrixPosition(it.g.matrix).applyMatrix4(this.root.matrix) : null;
  }

  private pad(it: Item) {
    return this.all ? gauze(1.15) : PARTS[it.kind]();
  }

  private size(it: Item, wrapping: boolean) {
    // Pads that wrap everything, and the places with little room (limbs, flanks, cheeks under tears), keep their size; the outline is what they gain.
    const roomy =
      !this.all && !(it.spot in LIMBS) && it.spot !== "sideL" && !it.spot.startsWith("cheek") && it.spot !== "sideR";
    return wrapping ? 1 : (roomy ? BIGGER : 1) * this.fit(it, false);
  }

  private fit(it: Item, wrapping: boolean) {
    return wrapping
      ? 1
      : it.spot in LIMBS
        ? 0.75
        : !this.all && (it.spot === "head" || it.spot === "temple")
          ? 0.8 // next to the eyes: only the outline is added
          : it.spot === "sideL"
            ? this.all
              ? 0.62
              : 0.42
            : it.spot === "sideR"
              ? 0.78
              : it.spot === "forehead"
                ? this.all
                  ? 0.7
                  : 0.9
                : 1;
  }

  /** A mark stays at its own spot until it is treated; what the body is in front of is left to the depth buffer. */
  after(ch: Character, dt: number, visible: boolean, calm: boolean) {
    ch.root.updateMatrix();
    this.root.matrix.copy(ch.root.matrix);
    this.root.matrixWorldNeedsUpdate = true;
    this.root.visible = visible;
    if (!visible) return;
    this.fall(ch, dt, calm);
    for (const it of this.items.values()) {
      it.g.visible = it.spot !== this.held;
      if (!it.g.visible) {
        it.age = 0;
        continue;
      }
      it.age += dt;
      const round = LIMBS[it.spot]?.[0].wrap;
      const wantWrap = !!round && (this.all || it.kind === "bandage");
      if (wantWrap !== it.wrapped || !it.g.children.length) {
        it.g.clear();
        it.g.add(wantWrap ? wrap(round.r) : this.pad(it));
        it.wrapped = wantWrap;
      }
      this.place(ch, it, M);
      const k = smooth(0, LAND, it.age) * this.size(it, it.wrapped);
      it.g.matrix.copy(M).multiply(T.makeScale(k, k, k));
      it.g.matrixWorldNeedsUpdate = true;
    }
    this.straps.visible = this.all;
    if (this.all)
      for (const s of this.straps.children) {
        const { x, y, turn } = s.userData as { x: number; y: number; turn: number };
        s.visible = !ch.onSticker(x, y);
        ch.surface(x, y, (s as Group).matrix);
        (s as Group).matrix.multiply(M.makeTranslation(0, 0, 0.05)).multiply(M.makeRotationZ(turn));
        s.matrixWorldNeedsUpdate = true;
      }
  }

  // The matrix of a spot: z points out of the body, or along the limb for a wrap.
  private place(ch: Character, it: Item, out: Matrix4) {
    const face = FACE[it.spot];
    if (face) {
      ch.surface(face[0], face[1], out);
      return out.multiply(T.makeTranslation(0, 0, this.all || it.spot.startsWith("cheek") ? 0.045 : 0.035)); // the pads of a wrap-up are flat boxes: they need more room
    }
    const limb = LIMBS[it.spot]!.find((l) => ch.limbs[l.name]);
    if (!limb) return out.identity();
    if (it.wrapped) {
      const at = ch.limbAt(limb.name, limb.wrap!.at)!;
      return out.makeRotationFromQuaternion(Q.setFromUnitVectors(Z, at.dir)).setPosition(at.p);
    }
    ch.limbSurface(limb.name, limb.at, SIDE, out);
    return out.multiply(T.makeTranslation(0, 0, 0.03));
  }
}
