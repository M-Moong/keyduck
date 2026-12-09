// The marks that blow-ups and collapses leave: plasters, bandages, patches and ice packs, each at its own spot.
// When every spot has one the character is wrapped from top to toe. Which marks there are is wounds.ts's business.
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
  type Camera,
  type Material,
  type Scene,
} from "three";
import type { Character } from "./rig";
import { smooth, type P3 } from "./sdf";
import { wrapped, type Kind, type Spot, type Wound } from "./wounds";

const { PI, sin } = Math;
const mat = (color: string, roughness = 0.6) => new MeshPhysicalMaterial({ color, roughness, clearcoat: 0.25, clearcoatRoughness: 0.4 });
const ball = new SphereGeometry(1, 20, 14);
function add(g: Group, geo: BufferGeometry, m: Material, pos = [0, 0, 0], scale = [1, 1, 1], rot = [0, 0, 0]) {
  const o = new Mesh(geo, m);
  o.position.fromArray(pos);
  o.scale.fromArray(scale);
  o.rotation.set(rot[0], rot[1], rot[2]);
  o.castShadow = true;
  g.add(o);
  return o;
}

const tan = mat("#f2bd85", 0.7), pad = mat("#ffe6c8", 0.8), white = mat("#fbfbf8", 0.85), cream = mat("#efe6d3", 0.9), tape = mat("#e9dcc0", 0.8);

/** Two crossed strips, as a plaster. */
function plaster() {
  const g = new Group();
  const strip = new BoxGeometry(0.27, 0.115, 0.018), end = new CylinderGeometry(0.0575, 0.0575, 0.018, 18);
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
  add(g, new CapsuleGeometry(0.15, 0.18, 6, 14), white, [0, 0, 0], [1, 1, 0.12], [0, 0, PI / 2]);
  add(g, new CapsuleGeometry(0.075, 0.14, 6, 14), mat("#9fd8ee", 0.7), [0, 0, 0.016], [1, 1, 0.12], [0, 0, PI / 2]);
  return g;
}

// An ice pack stuck on: a flat blue bag with a white cap.
function ice() {
  const g = new Group();
  add(g, ball, mat("#69c3f2", 0.25), [0, 0, 0.05], [0.2, 0.17, 0.07]);
  for (const [x, y] of [[-0.08, 0.04], [0.07, -0.02]]) add(g, ball, mat("#d8f3ff", 0.1), [x, y, 0.11], [0.05, 0.04, 0.03]);
  add(g, new CylinderGeometry(0.045, 0.05, 0.05, 20), white, [0, 0.19, 0.04], [1, 1, 1]);
  add(g, ball, mat("#ef4a5a"), [0, 0.225, 0.04], [0.05, 0.025, 0.05]);
  return g;
}

// A gauze pad taped on, for a place a bandage cannot be wound round.
function gauze(k = 1) {
  const g = new Group();
  add(g, new BoxGeometry(0.28 * k, 0.28 * k, 0.04), white, [0, 0, 0.01]);
  for (const turn of [0.785, -0.785]) add(g, new BoxGeometry(0.4 * k, 0.07, 0.02), tape, [0, 0, 0.035], [1, 1, 1], [0, 0, turn]);
  return g;
}

// Turns of bandage round a limb that runs along z.
function wrap(r: number, turns = 4) {
  const g = new Group();
  for (let i = 0; i < turns; i++) add(g, new TorusGeometry(r, 0.052, 10, 28), i % 2 ? white : cream, [0, 0, (i - (turns - 1) / 2) * 0.07]);
  return g;
}

const PARTS: Record<Kind, () => Group> = { plaster, patch, ice, bandage: () => gauze() };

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
  tail: [{ name: "earR", at: 0.6 }, { name: "tuft", at: 0.45 }],
};
/** Where on the face side of the keycap the others lie, clear of the eyes, nose, bill and a hanging tongue. */
const FACE: Partial<Record<Spot, [number, number]>> = {
  head: [-0.43, 1.22],
  forehead: [0.02, 1.22],
  temple: [0.62, 1.2],
  // Between an eye and the edge of the keycap there is little room: these two are drawn smaller.
  sideL: [-0.74, 0.93],
  sideR: [0.8, 0.96],
  cheekL: [-0.74, 0.48],
  cheekR: [0.74, 0.48],
  belly: [-0.45, 0.24],
  hip: [0.45, 0.24],
};

const M = new Matrix4();
const T = new Matrix4();
const Z = new Vector3(0, 0, 1);
const Q = new Quaternion();

interface Item {
  spot: Spot;
  kind: Kind;
  g: Group;
  wrapped: boolean;
  age: number;
}

export class Marks {
  private root = new Group(); // follows the character
  private items = new Map<Spot, Item>();
  private straps = new Group(); // the wrapping across the body, when all spots are taken
  private held: Spot | null = null;
  private all = false;

  constructor(scene: Scene) {
    this.root.matrixAutoUpdate = false;
    this.root.add(this.straps);
    scene.add(this.root);
    // A band over the forehead and two crossed over the belly.
    for (const [x, y, w, turn] of [[0.05, 1.15, 1.0, 0.06], [0.05, 0.2, 0.95, 0.4], [0.05, 0.2, 0.95, -0.4]]) {
      const s = new Group();
      add(s, new BoxGeometry(w, 0.13, 0.03), white, [0, 0, 0]);
      add(s, new BoxGeometry(w, 0.025, 0.034), cream, [0, 0.045, 0]);
      s.userData = { x, y, turn };
      s.matrixAutoUpdate = false;
      this.straps.add(s);
    }
  }

  /** Shows these marks; `held` stays out of sight until `release`. */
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
      this.items.set(w.spot, { spot: w.spot, kind: w.kind, g, wrapped: false, age: 0 });
    }
  }

  release() {
    this.held = null;
  }

  /** The marks in sight and where each is in the world, for picking one. */
  centers() {
    this.root.updateWorldMatrix(true, true);
    return [...this.items.values()]
      .filter((it) => it.g.visible)
      .map((it) => ({ spot: it.spot, at: new Vector3().setFromMatrixPosition(it.g.matrixWorld) }));
  }

  /** The screen position (CSS pixels of the canvas) of the mark under this point, within `reach` pixels. */
  pick(cam: Camera, width: number, height: number, px: number, py: number, reach: number) {
    let best: { spot: Spot; d: number } | null = null;
    for (const { spot, at } of this.centers()) {
      const n = at.project(cam);
      const d = Math.hypot(((n.x + 1) / 2) * width - px, ((1 - n.y) / 2) * height - py);
      if (d <= reach && (!best || d < best.d)) best = { spot, d };
    }
    return best?.spot ?? null;
  }

  after(ch: Character, dt: number, visible: boolean) {
    ch.root.updateMatrix();
    this.root.matrix.copy(ch.root.matrix);
    this.root.matrixWorldNeedsUpdate = true;
    this.root.visible = visible;
    if (!visible) return;
    for (const it of this.items.values()) {
      const shown = it.spot !== this.held;
      it.g.visible = shown;
      if (!shown) {
        it.age = 0;
        continue;
      }
      it.age += dt;
      const round = LIMBS[it.spot]?.[0].wrap;
      const wantWrap = !!round && (this.all || it.kind === "bandage");
      if (wantWrap !== it.wrapped || !it.g.children.length) {
        it.g.clear();
        it.g.add(wantWrap ? wrap(round.r) : this.all ? gauze(1.15) : PARTS[it.kind]());
        it.wrapped = wantWrap;
      }
      this.place(ch, it, M);
      const k = smooth(0, 0.3, it.age) * (1 + sin(Math.min(it.age, 0.5) * PI * 2) * 0.12 * (it.age < 0.5 ? 1 : 0)) * (it.wrapped ? 1 : it.spot in LIMBS ? 0.75 : it.spot.startsWith("side") ? 0.75 : 1);
      it.g.matrix.copy(M).multiply(new Matrix4().makeScale(k, k, k));
      it.g.matrixWorldNeedsUpdate = true;
    }
    this.straps.visible = this.all;
    if (this.all)
      for (const s of this.straps.children) {
        const { x, y, turn } = s.userData as { x: number; y: number; turn: number };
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
      return out.multiply(T.makeTranslation(0, 0, 0.045));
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
