// The marks that blow-ups and collapses leave: plasters, bandages, patches and ice packs, each at its own spot.
// When every spot has one the character is wrapped from top to toe. Which marks there are is wounds.ts's business.
// A mark whose own spot cannot be seen (lying on it, turned away, behind a paw or a tub) is drawn where it can,
// never over the face: with no such place it is not drawn until there is one.
import {
  BoxGeometry,
  CapsuleGeometry,
  CylinderGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  Box3,
  CircleGeometry,
  MeshBasicMaterial,
  Object3D,
  Quaternion,
  SphereGeometry,
  SRGBColorSpace,
  Vector2,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
  type Camera,
  type Material,
  type PerspectiveCamera,
  type Scene,
  type WebGLRenderer,
} from "three";
import type { Character } from "./rig";
import { smooth, type P3 } from "./sdf";
import { wrapped, type Kind, type Spot, type Wound } from "./wounds";

const { PI, sin } = Math;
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

// Where a mark can go while its own spot is out of sight: rays that meet the keycap on its face side (the spots
// above), its flanks, its back and its top.
const AWAY: [P3, P3][] = [
  ...[
    ...Object.values(FACE),
    [0, 0.2],
    [-0.72, 0.24],
    [0.72, 0.24],
    [-0.76, 0.7],
    [0.78, 0.72],
    [-0.74, 1.2],
    [0.33, 1.25],
    [-0.55, 1.31],
    [-0.2, 1.31],
    [0.2, 1.31],
    [0.52, 1.31],
    [-0.82, 1.18],
    [0.86, 1.18],
    [-0.3, 1.31],
    [0.3, 1.31],
    [-0.62, 1.28],
    [0.66, 1.28],
  ].map(([x, y]): [P3, P3] => [
    [x, y, 1.6],
    [x, y, 0],
  ]),
  ...[-1.6, 1.6].flatMap((x) =>
    [
      [0.2, 0.35],
      [-0.3, 0.35],
      [0.2, 0.8],
      [-0.3, 0.8],
      [-0.05, 1.15],
      [0.55, 0.6],
      [-0.65, 0.6],
      [0.5, 1.1],
      [-0.6, 1.05],
      [0, 0.55],
      [0.55, 0.25],
    ].map(([z, y]): [P3, P3] => [
      [x, y, z],
      [0, y, z],
    ]),
  ),
  ...[
    [-0.45, 0.3],
    [0.45, 0.3],
    [0, 0.55],
    [-0.45, 0.8],
    [0.45, 0.8],
    [0, 1.02],
    [-0.4, 1.22],
    [0.4, 1.22],
  ].map(([x, y]): [P3, P3] => [
    [x, y, -1.6],
    [x, y, 0],
  ]),
  ...[
    [-0.42, 0.15],
    [0.42, 0.15],
    [-0.4, -0.3],
    [0.4, -0.3],
    [0, -0.65],
  ].map(([x, z]): [P3, P3] => [
    [x, 2.4, z],
    [x, 0, z],
  ]),
];
const HOME = Object.keys(FACE) as Spot[]; // the first of AWAY, in this order

const LOOK_EVERY = 0.25; // seconds between two looks at what can be seen
const LOOK_WAIT = 0.05; // seconds after which the pixels of a look are read, whether the GPU has said so or not
const SMALLER = 4; // the look is drawn this much smaller than the stage; 4 also makes 16 tiles, one for each mark alone
const DISC = 0.15; // as wide as a mark
const LEAVE = 0.15; // seconds a mark takes to shrink away before it pops up somewhere else
const OFF = 0.3; // seconds a mark that would cover the face stays out of sight, at least
const disc = new CircleGeometry(DISC, 14);
/** Flat colours that say which one a pixel belongs to. */
const ids = Array.from({ length: 64 }, (_, i) => {
  const m = new MeshBasicMaterial({ toneMapped: false, fog: false });
  m.color.setRGB((i * 4 + 2) / 255, 1, 0, SRGBColorSpace);
  return m;
});

const M = new Matrix4();
const T = new Matrix4();
const V = new Vector3();
const C = new Vector3();
const Z = new Vector3(0, 0, 1);
const Q = new Quaternion();

/** Where the face is on the screen, in cells about two pixels wide. */
const ACROSS = 160;
const DOWN = 320;
const taken = new Uint8Array(ACROSS * DOWN);
const cell = (v: number, n: number) => Math.floor(((v + 1) / 2) * n);

function findFace(ch: Character, cam: Camera) {
  taken.fill(0);
  const face = ch.faceGroup;
  if (!face.visible) {
    // A sticker is worn instead, and all of it is the face.
    for (const p of ch.stickerPoints()) {
      p.applyMatrix4(ch.root.matrixWorld).project(cam);
      const x = cell(p.x, ACROSS);
      const y = cell(p.y, DOWN);
      if (x >= 0 && x < ACROSS && y >= 0 && y < DOWN) taken[y * ACROSS + x] = 1;
    }
    return;
  }
  for (const part of face.children) {
    // Not what is on the far side of the body: marks seen there cover nothing.
    const out = C.setFromMatrixColumn(part.matrixWorld, 2).normalize();
    if (!part.visible || out.dot(V.setFromMatrixPosition(part.matrixWorld).sub(cam.position).normalize()) > 0.7)
      continue;
    part.traverseVisible((o) => {
      if (!(o instanceof Mesh)) return;
      const at = o.geometry.attributes.position;
      for (let i = 0; i < at.count; i++) {
        V.fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld).project(cam);
        const x = cell(V.x, ACROSS);
        const y = cell(V.y, DOWN);
        if (x >= 0 && x < ACROSS && y >= 0 && y < DOWN) taken[y * ACROSS + x] = 1;
      }
    });
  }
}

/** Whether `shape`, put at `at` in the world, would lie on the face; `room` is how many cells it has to keep clear. */
function onFace(shape: Object3D, at: Matrix4, cam: Camera, room: number) {
  const box = new Box3();
  const walk = (o: Object3D, parent: Matrix4): boolean => {
    o.updateMatrix();
    const here = parent.clone().multiply(o.matrix);
    if (o instanceof Mesh) {
      o.geometry.boundingBox ?? o.geometry.computeBoundingBox();
      const { min, max } = o.geometry.boundingBox!;
      box.makeEmpty();
      for (let i = 0; i < 8; i++)
        box.expandByPoint(
          V.set((i & 1 ? max : min).x, (i & 2 ? max : min).y, (i & 4 ? max : min).z)
            .applyMatrix4(here)
            .project(cam),
        );
      const to = Math.min(DOWN - 1, cell(box.max.y, DOWN) + room);
      for (let y = Math.max(0, cell(box.min.y, DOWN) - room); y <= to; y++)
        for (
          let x = Math.max(0, cell(box.min.x, ACROSS) - room);
          x <= Math.min(ACROSS - 1, cell(box.max.x, ACROSS) + room);
          x++
        )
          if (taken[y * ACROSS + x]) return true;
    }
    return o.children.some((c) => walk(c, here));
  };
  return shape.children.some((c) => walk(c, at));
}

interface Item {
  spot: Spot;
  kind: Kind;
  g: Group;
  wrapped: boolean;
  age: number;
  /** Where in AWAY it is while its own spot is out of sight. */
  away?: number;
  /** Seconds it has been shrinking where it is, on its way to `to`. */
  leave?: number;
  to?: number;
  /** Seconds it is still not drawn, because it would cover the face. */
  off: number;
  /** Where it is at its full size, in the body. */
  at: Matrix4;
  /** How many looks in a row, about, it has been out of sight. */
  hid: number;
}

/** Pixels on their way back from the GPU, and what the marks were like when they were drawn. */
interface Pending {
  sync: WebGLSync;
  items: { it: Item; away: number | undefined; moving: boolean; off: boolean }[];
  /** Bytes of what each of the three readings holds. */
  sizes: number[];
  /** Pixels of a disc that faces the camera squarely, at each probe's distance. */
  full: number[];
}

export class Marks {
  private root = new Group(); // follows the character
  private items = new Map<Spot, Item>();
  private straps = new Group(); // the wrapping across the body, when all spots are taken
  private held: Spot | null = null;
  private all = false;
  private probes = new Group(); // discs on the places a mark could go, drawn only for a look
  private looked = 0;
  private pose = "";
  private pending: Pending | null = null;
  private packs: WebGLBuffer[] = [];
  private places = new WeakMap<Character, { p: Vector3; n: Vector3 }[]>();

  constructor(scene: Scene) {
    this.root.matrixAutoUpdate = false;
    this.root.add(this.straps);
    scene.add(this.root);
    this.probes.matrixAutoUpdate = false;
    AWAY.forEach((_, i) => {
      const o = new Mesh(disc, ids[i]);
      o.matrixAutoUpdate = false;
      this.probes.add(o);
    });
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
      this.items.set(w.spot, {
        spot: w.spot,
        kind: w.kind,
        g,
        wrapped: false,
        age: 0,
        hid: 0,
        off: 0,
        at: new Matrix4(),
      });
    }
  }

  release() {
    this.held = null;
  }

  /** Where on the stage the mark at `spot` is, or null while it is not drawn. */
  where(spot: Spot) {
    const it = this.items.get(spot);
    return it?.g.visible ? new Vector3().setFromMatrixPosition(it.g.matrix).applyMatrix4(this.root.matrix) : null;
  }

  /**
   * Draws the stage small, in a corner of the canvas that the next frame paints over, to see which marks show: one
   * that stays out of sight moves to the nearest free place that shows. With a new `pose` all start at home again.
   * Every time, a moved one that the body has carried onto the face is taken off the picture.
   * The pixels are not waited for (that would hold up the frame): a later call judges them.
   * `passing` is what does not count as in the way: particles, thrown keycaps and the viewer's own petting hand.
   */
  look(
    r: WebGLRenderer,
    scene: Scene,
    cam: PerspectiveCamera,
    ch: Character,
    pose: string,
    now: number,
    passing: Object3D[],
  ) {
    if (pose !== this.pose) {
      this.pose = pose;
      this.looked = now; // not while the body is still on its way into the pose
      this.pending = null;
      for (const it of this.items.values()) this.move(it, undefined);
    }
    if (!this.items.size || !this.root.visible) return;
    const due = Math.abs(now - this.looked) >= LOOK_EVERY;
    const moved = [...this.items.values()].filter((it) => it.away !== undefined && it.g.visible);
    const gl = r.getContext() as WebGL2RenderingContext;
    // After that long they are there, and reading them holds up nothing. Steps driven in one go, as by the tests, never
    // hear from the GPU: only the time tells.
    const back =
      !!this.pending &&
      (Math.abs(now - this.looked) >= LOOK_WAIT ||
        gl.getSyncParameter(this.pending.sync, gl.SYNC_STATUS) === gl.SIGNALED);
    if (!due && !back && !moved.length) return;
    scene.updateMatrixWorld();
    cam.updateMatrixWorld();
    findFace(ch, cam);
    for (const it of moved) {
      if (!onFace(it.g, M.multiplyMatrices(this.root.matrix, it.at), cam, 1)) continue;
      it.off = OFF;
      it.g.visible = false;
    }
    if (back) this.judge(gl, cam, ch);
    if (!due) return;
    this.looked = now;
    const size = r.getSize(new Vector2());
    const w = Math.floor(size.x / SMALLER);
    const h = Math.floor(size.y / SMALLER);
    if (w < 8 || h < 8) return;
    const items = [...this.items.values()].filter((it) => it.g.visible || it.off > 0);

    // A disc on every place.
    const places = this.placesOf(ch);
    this.probes.matrix.copy(this.root.matrix);
    places.forEach(({ p, n }, i) => {
      ch.pin(p, n, this.probes.children[i].matrix).multiply(T.makeTranslation(0, 0, 0.045));
    });
    this.probes.updateMatrixWorld(true);

    const kept = new Map<Mesh, Material | Material[]>();
    items.forEach((it, i) =>
      it.g.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        kept.set(o, o.material);
        o.material = ids[i];
      }),
    );
    const hidden = [this.root, ...passing].filter((o) => o.visible);
    const [pw, ph] = [w, h].map((n) => Math.floor(n * r.getPixelRatio()));
    const sizes: number[] = [];
    // Into a buffer on the GPU: the call returns at once.
    const read = (across = 1) => {
      const bytes = 4 * pw * ph * across ** 2;
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, (this.packs[sizes.length] ??= gl.createBuffer()));
      gl.bufferData(gl.PIXEL_PACK_BUFFER, bytes, gl.STREAM_READ);
      gl.readPixels(0, 0, pw * across, ph * across, gl.RGBA, gl.UNSIGNED_BYTE, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      sizes.push(bytes);
    };
    const shadows = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    r.setViewport(0, 0, w, h);
    for (const o of hidden) o.visible = false;
    r.render(scene, cam); // what is in the way
    r.autoClear = false;
    r.clearColor();
    for (const o of hidden) o.visible = true;
    r.render(this.root, cam);
    read(); // seen
    for (const o of hidden) o.visible = false;
    r.autoClear = true;
    r.render(scene, cam);
    r.autoClear = false;
    r.clearColor();
    r.render(this.probes, cam);
    read(); // open: behind nothing of the stage; other marks are minded by their distance
    for (const o of hidden) o.visible = true;
    r.clear();
    items.forEach((it, i) => {
      r.setViewport((i % SMALLER) * w, Math.floor(i / SMALLER) * h, w, h);
      r.render(it.g, cam); // alone: not even another mark in the way
    });
    read(SMALLER); // whole
    r.autoClear = true;
    r.setViewport(0, 0, size.x, size.y);
    r.shadowMap.autoUpdate = shadows;
    for (const [o, m] of kept) o.material = m;

    // Pixels of a disc that faces the camera squarely, at each probe's distance.
    const tall = 2 * Math.tan((cam.fov * PI) / 360);
    const full = this.probes.children.map((o) => {
      const d = V.setFromMatrixPosition(o.matrixWorld).distanceTo(cam.position);
      return PI * (((DISC * this.root.matrix.getMaxScaleOnAxis()) / (d * tall)) * ph) ** 2;
    });
    if (this.pending) gl.deleteSync(this.pending.sync);
    this.pending = {
      sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!,
      items: items.map((it) => ({ it, away: it.away, moving: it.leave !== undefined, off: it.off > 0 })),
      sizes,
      full,
    };
    gl.flush();
  }

  private placesOf(ch: Character) {
    let places = this.places.get(ch);
    if (!places) this.places.set(ch, (places = AWAY.map(([from, to]) => ch.keycapPoint(from, to))));
    return places;
  }

  // What the last look saw: a mark that has been out of sight for long enough moves.
  private judge(gl: WebGL2RenderingContext, cam: PerspectiveCamera, ch: Character) {
    const { sync, items: drawn, sizes, full } = this.pending!;
    this.pending = null;
    gl.deleteSync(sync);
    /** Pixels of each id colour. */
    const [seen, open, whole] = sizes.map((bytes, k) => {
      const buf = new Uint8Array(bytes);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.packs[k]);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, buf);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      const n = new Array<number>(ids.length).fill(0);
      for (let i = 0; i < buf.length; i += 4)
        if (buf[i + 1] === 255 && buf[i + 2] === 0 && buf[i + 3] === 255 && buf[i] % 4 === 2) n[buf[i] >> 2]++;
      return n;
    });
    const places = this.placesOf(ch);
    const items = drawn.map((d) => d.it).filter((it) => this.items.get(it.spot) === it);
    const shows = full.map((n, i) => open[i] / n);
    const going = (it: Item) => (it.leave === undefined ? it.away : it.to);
    const at = (it: Item) => {
      const k = going(it) ?? HOME.indexOf(it.spot);
      return k < 0 ? null : places[k].p;
    };
    drawn.forEach(({ it, away, moving, off }, i) => {
      // Not one that is gone or on its way elsewhere since it was drawn.
      if (moving || it.leave !== undefined || it.away !== away || this.items.get(it.spot) !== it) return;
      // Off the face, covered, or only an edge-on sliver left (a wrap has a far side that never shows).
      const covered =
        seen[i] <= Math.max(whole[i] * (it.wrapped ? 0.28 : 0.4), full[0] * 0.2) ||
        // A sticker reaches further than a face does: what would lie on it at home goes elsewhere.
        (!!ch.own &&
          away === undefined &&
          it.spot in FACE &&
          onFace(it.g, M.multiplyMatrices(this.root.matrix, it.at), cam, 0));
      // Turned away or edge-on to the camera, the body hides it by depth alone: no new place, no pop-up again.
      M.multiplyMatrices(this.root.matrix, it.at);
      if (
        !it.wrapped &&
        C.setFromMatrixColumn(M, 2).normalize().dot(V.setFromMatrixPosition(M).sub(cam.position).normalize()) > -0.35
      ) {
        it.hid = 0;
        return;
      }
      it.hid = off ? 2 : covered ? it.hid + 1 : Math.max(0, it.hid - 0.5); // a swinging glove uncovers it now and then
      if (it.hid < 2) return;
      const own = HOME.indexOf(it.spot);
      const from = own >= 0 ? places[own].p : V.setFromMatrixPosition(it.at).clone();
      const shape = it.wrapped ? new Group().add(this.pad(it)) : it.g;
      let best = -1;
      let score = -Infinity;
      places.forEach(({ p, n }, k) => {
        if (k === it.away || shows[k] < 0.1) return;
        const near = Math.min(9, ...items.map((o) => (o === it ? 9 : (at(o)?.distanceTo(p) ?? 9))));
        if (near < 0.12) return;
        // Better to overlap another mark than to stay unseen.
        const s = Math.min(shows[k], 0.7) * 10 - from.distanceTo(p) - Math.max(0, 0.34 - near) * 30;
        if (s <= score) return;
        ch.pin(p, n, M).multiply(T.makeTranslation(0, 0, 0.065));
        M.premultiply(this.root.matrix).scale(C.setScalar(this.size(it, false)));
        if (!onFace(shape, M, cam, 3)) [best, score] = [k, s];
      });
      if (best >= 0) this.move(it, best);
    });
  }

  private move(it: Item, to: number | undefined) {
    if (to === HOME.indexOf(it.spot)) to = undefined;
    it.hid = to === undefined ? 0 : 1; // a new place that turns out to be hidden is left at the next look
    it.to = to;
    if (to === it.away) it.leave = undefined;
    else it.leave ??= 0;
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

  after(ch: Character, dt: number, visible: boolean) {
    ch.root.updateMatrix();
    this.root.matrix.copy(ch.root.matrix);
    this.root.matrixWorldNeedsUpdate = true;
    this.root.visible = visible;
    if (!visible) return;
    for (const it of this.items.values()) {
      const shown = it.spot !== this.held;
      if (it.leave !== undefined && (it.leave += dt) >= LEAVE) {
        it.away = it.to;
        it.leave = undefined;
        it.age = it.off = 0;
      }
      it.off = Math.max(0, it.off - dt);
      it.g.visible = shown && !it.off;
      // Whatever has been out of sight pops up again.
      if (!it.g.visible) it.age = 0;
      if (!shown) continue;
      if (!it.off) it.age += dt;
      const round = LIMBS[it.spot]?.[0].wrap;
      const wantWrap = !!round && it.away === undefined && (this.all || it.kind === "bandage");
      if (wantWrap !== it.wrapped || !it.g.children.length) {
        it.g.clear();
        it.g.add(wantWrap ? wrap(round.r) : this.pad(it));
        it.wrapped = wantWrap;
      }
      this.place(ch, it, M);
      const size = this.size(it, it.wrapped);
      it.at.copy(M).scale(C.setScalar(size));
      const k =
        smooth(0, 0.3, it.age) *
        (1 + sin(Math.min(it.age, 0.5) * PI * 2) * 0.12 * (it.age < 0.5 ? 1 : 0)) *
        size *
        (it.leave === undefined ? 1 : 1 - it.leave / LEAVE);
      it.g.matrix.copy(M).multiply(new Matrix4().makeScale(k, k, k));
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
    if (it.away !== undefined) {
      const { p, n } = this.placesOf(ch)[it.away];
      return ch.pin(p, n, out).multiply(T.makeTranslation(0, 0, 0.065)); // over a mark it overlaps
    }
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
