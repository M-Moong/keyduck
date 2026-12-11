// After a full rage gauge: the blow-up or the collapse, then twenty seconds of looking after itself. The backend
// (rage.rs) decides when and which; here it is only played, by the time left. The visit to the doctor, which the
// ambulance button calls, is played here too.
import {
  BoxGeometry,
  CapsuleGeometry,
  CatmullRomCurve3,
  ConeGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
  type Scene,
} from "three";
import { CHARS, plainSdf } from "./chars";
import type { Fx } from "./fx";
import type { Keyboard } from "./keyboard";
import { crash, hand, headPoint, MOTIONS, sit, stand, throwCaps, topple, type Cue, type MotionId } from "./motions";
import { REST, type Character, type Pose } from "./rig";
import { clamp, grad, lerp, march, smooth } from "./sdf";
import { VISIT_FROM } from "./wounds";

export interface Blown {
  boom: boolean;
  care: number; // 0 to 9
  hospital: boolean; // sent by ambulance: only the doctor's visit, with no blow-up before it
  until: number; // on the performance.now() clock
  preview?: boolean; // only shown: no mark, no record
}

const LONG = 20; // seconds, as REST in rage.rs
const POP = 1; // the moment it bursts
const BACK = 19; // gets up again
const careFrom = (b: Pick<Blown, "boom" | "hospital">) => (b.boom || b.hospital ? VISIT_FROM : 5.2);
const COLLAPSES: MotionId[] = ["faceplant", "puddle", "timber", "soul", "crawl", "beetle"];
const SMALL = 0.66; // patient and doctor side by side
const { sin, cos, abs, PI, max } = Math;
const bump = (u: number) => sin(PI * clamp(u));

export const mat = (color: string, roughness = 0.4, more: object = {}) =>
  new MeshPhysicalMaterial({ color, roughness, clearcoat: 0.5, clearcoatRoughness: 0.25, ...more });
export const ball = new SphereGeometry(1, 48, 32);
export function add(
  g: Group,
  geo: BufferGeometry,
  m: Material,
  pos: number[] = [0, 0, 0],
  scale: number[] = [1, 1, 1],
  rot: number[] = [0, 0, 0],
) {
  const o = new Mesh(geo, m);
  o.position.fromArray(pos);
  o.scale.fromArray(scale);
  o.rotation.set(rot[0], rot[1], rot[2]);
  o.castShadow = true;
  g.add(o);
  return o;
}
function plaster() {
  const g = new Group();
  const tan = mat("#f2bd85", 0.7),
    pad = mat("#ffe6c8", 0.8);
  const strip = new BoxGeometry(0.27, 0.115, 0.018);
  const end = new CylinderGeometry(0.0575, 0.0575, 0.018, 32);
  for (const turn of [0.75, -0.75]) {
    const one = new Group();
    add(one, strip, tan);
    for (const s of [-1, 1]) add(one, end, tan, [s * 0.135, 0, 0], [1, 1, 1], [Math.PI / 2, 0, 0]);
    add(one, new BoxGeometry(0.1, 0.1, 0.024), pad);
    one.rotation.z = turn;
    g.add(one);
  }
  return g;
}
const group = (...parts: Group[]) => {
  const g = new Group();
  g.add(...parts);
  return g;
};
const cable = (pts: number[][], r: number) =>
  new TubeGeometry(new CatmullRomCurve3(pts.map((p) => new Vector3().fromArray(p))), 64, r, 16);
export const cyl = (r: number, h: number, r2 = r) => new CylinderGeometry(r, r2, h, 48);
export const pill = (r: number, l: number) => new CapsuleGeometry(r, l, 10, 28);

/** The things each way of getting better uses, in the order of the care numbers. */
function makeProps() {
  const white = mat("#fbfbf8", 0.6),
    blue = mat("#69c3f2", 0.25),
    steel = mat("#aeb8c4", 0.25),
    red = mat("#ef4a5a"),
    wood = mat("#c78a4f", 0.7),
    dark = mat("#47505c", 0.35),
    green = mat("#4fd07a", 0.35, { emissive: "#1f8a46", emissiveIntensity: 0.4 });
  const one = (build: (g: Group) => void) => {
    const g = new Group();
    build(g);
    return g;
  };

  const plasters = group(plaster(), plaster(), plaster());

  const ice = one((g) => {
    add(g, ball, blue, [0, 0.14, 0], [0.46, 0.2, 0.4]);
    for (const [x, z] of [
      [-0.2, 0.1],
      [0.18, 0.14],
      [0.02, -0.16],
    ])
      add(g, ball, mat("#d8f3ff", 0.1), [x, 0.27, z], [0.11, 0.09, 0.11]);
    add(g, cyl(0.12, 0.12, 0.16), white, [0, 0.36, 0]);
    add(g, ball, red, [0, 0.45, 0], [0.15, 0.07, 0.15]);
  });

  const bandage = one((g) => {
    for (let i = 0; i < 5; i++)
      add(g, new TorusGeometry(0.2, 0.058, 16, 56), i % 2 ? white : mat("#f2eadb", 0.8), [0, 0, 0]);
  });

  const drip = one((g) => {
    add(g, cyl(0.035, 2.5), steel, [0, 1.25, 0]);
    add(g, cyl(0.28, 0.07), steel, [0, 0.04, 0]);
    add(g, cyl(0.03, 0.5), steel, [0.2, 2.48, 0], [1, 1, 1], [0, 0, PI / 2]);
    add(g, pill(0.19, 0.22), mat("#bfe8ff", 0.1, { transparent: true, opacity: 0.85 }), [0.4, 2.1, 0], [1, 1, 0.6]);
    add(g, ball, red, [0.4, 2.12, 0.13], [0.06, 0.06, 0.02]);
  });
  const dripLine = new Mesh(new TubeGeometry(), mat("#d6efff", 0.2));

  const medicine = one((g) => {
    add(g, cyl(0.24, 0.46), mat("#8a4b24", 0.2), [1.45, 0.23, 0.7]);
    add(g, cyl(0.15, 0.12), white, [1.45, 0.52, 0.7]);
    add(g, cyl(0.245, 0.2), white, [1.45, 0.22, 0.7]);
    add(g, ball, red, [1.45, 0.22, 0.95], [0.07, 0.07, 0.02]);
  });
  const tablet = one((g) => {
    add(g, pill(0.09, 0.13), red, [0.07, 0, 0], [1, 1, 1], [0, 0, PI / 2]);
    add(g, pill(0.09, 0.13), white, [-0.07, 0, 0], [1.02, 1, 1], [0, 0, PI / 2]);
  });

  const charger = one((g) => {
    add(
      g,
      cable(
        [
          [1.2, 0.5, 0.3],
          [1.5, 0.15, 0.45],
          [1.55, 0.06, 0.9],
          [1.25, 0.06, 1.35],
        ],
        0.05,
      ),
      dark,
    );
    add(g, pill(0.16, 0.18), white, [1.14, 0.5, 0.3], [1, 1, 1], [0, 0, PI / 2]);
    add(g, pill(0.17, 0.14), white, [1.15, 0.17, 1.4], [1, 1, 0.7]);
    // The battery beside it, four bars.
    add(g, pill(0.24, 0.5), dark, [-1.4, 0.55, 0.3], [1, 1, 0.55]);
    add(g, cyl(0.09, 0.1), dark, [-1.4, 1.08, 0.3]);
  });
  const bars = [0, 1, 2, 3].map((i) =>
    add(charger, pill(0.06, 0.2), green, [-1.4, 0.22 + i * 0.2, 0.45], [1, 1, 0.5], [0, 0, PI / 2]),
  );

  const pas = one(() => {});
  const patches = [0, 1].map(() => {
    const p = one((g) => {
      add(g, pill(0.15, 0.18), mat("#f7f4ee", 0.9), [0, 0, 0], [1, 1, 0.12], [0, 0, PI / 2]);
      add(g, pill(0.075, 0.14), mat("#9fd8ee", 0.7), [0, 0, 0.016], [1, 1, 0.12], [0, 0, PI / 2]);
    });
    pas.add(p);
    return p;
  });

  const tub = one((g) => {
    const side = new CylinderGeometry(1.55, 1.38, 0.82, 72, 1, true);
    add(g, side, mat("#c78a4f", 0.7, { side: DoubleSide }), [0, 0.41, 0]);
    for (const y of [0.2, 0.66])
      add(g, new TorusGeometry(1.44 + y * 0.14, 0.04, 14, 80), dark, [0, y, 0], [1, 1, 1], [PI / 2, 0, 0]);
    add(g, new TorusGeometry(1.55, 0.09, 20, 80), wood, [0, 0.82, 0], [1, 1, 1], [PI / 2, 0, 0]);
    add(g, cyl(1.5, 0.04), mat("#8fd8e8", 0.08, { transparent: true, opacity: 0.75 }), [0, 0.7, 0]);
  });
  const towel = one((g) => {
    add(g, pill(0.15, 0.4), white, [0, 0.1, 0], [1, 1, 1.2], [0, 0, PI / 2]);
    add(g, pill(0.155, 0.04), blue, [0.12, 0.1, 0], [1, 1, 1.2], [0, 0, PI / 2]);
  });

  const bowl = one((g) => {
    const shell = new SphereGeometry(0.46, 48, 24, 0, PI * 2, PI / 2, PI / 2);
    add(g, shell, mat("#4f86c6", 0.3, { side: DoubleSide }), [0, 0.34, 0], [1, 0.75, 1]);
    add(g, new TorusGeometry(0.46, 0.035, 16, 64), white, [0, 0.34, 0], [1, 1, 1], [PI / 2, 0, 0]);
    add(g, ball, mat("#fff3d6", 0.9), [0, 0.32, 0], [0.42, 0.1, 0.42]);
    add(g, ball, mat("#7fbf5a", 0.8), [0.08, 0.42, 0.05], [0.07, 0.03, 0.05]);
  });
  const spoon = one((g) => {
    add(g, ball, steel, [0, 0, 0], [0.11, 0.06, 0.13]);
    add(g, ball, mat("#fff3d6", 0.9), [0, 0.045, 0], [0.08, 0.05, 0.095]);
    add(g, pill(0.028, 0.34), wood, [0.25, 0.02, 0], [1, 1, 1], [0, 0, PI / 2]);
  });

  const halo = one((g) => {
    add(
      g,
      new TorusGeometry(0.42, 0.05, 18, 64),
      mat("#ffd24a", 0.4, { emissive: "#ffb300", emissiveIntensity: 0.5 }),
      [0, 0, 0],
      [1, 1, 1],
      [1.3, 0, 0],
    );
  });

  const all = [
    [plasters],
    [ice],
    [bandage],
    [drip, dripLine],
    [medicine, tablet],
    [charger],
    [pas],
    [tub, towel],
    [bowl, spoon],
    [halo],
  ];
  return { all, plasters, ice, bandage, drip, dripLine, tablet, bars, patches, tub, towel, spoon, bowl, halo };
}

export class Rest {
  private fx: Fx;
  private root = new Group(); // carries the props along with the character
  private props = makeProps();
  private fur = new Group();
  private spikes: { o: Group; at: Vector3; n: Vector3 }[] = [];
  private furMat = mat("#5d5399", 0.7);
  private doc: Character | null = null;
  private kb: Keyboard | null = null;
  private last = -1;
  private tap = 9;
  private dripTo = new Vector3(9, 9, 9);

  constructor(
    private scene: Scene,
    fx: Fx,
  ) {
    this.fx = fx;
    this.root.matrixAutoUpdate = false;
    this.root.add(...this.props.all.flat(), this.fur);
    scene.add(this.root);
    this.makeFur();
    this.hide();
  }

  // Tufts that stand up round the cat's outline.
  private makeFur() {
    const f = plainSdf(CHARS.cat);
    const tuft = new ConeGeometry(0.095, 0.24, 20).rotateX(PI / 2).translate(0, 0, 0.06);
    const middle = [0, 0.8, -0.15];
    for (const [z, from, to, n] of [
      [-0.15, -0.35, PI + 0.35, 13],
      [-0.5, -0.1, PI + 0.1, 9],
    ])
      for (let i = 0; i < n; i++) {
        const a = lerp(from, to, i / (n - 1));
        const dir = [-cos(a), -sin(a), 0];
        const p = march(f, [cos(a) * 2.2, middle[1] + sin(a) * 2.2, z], dir);
        const g = grad(f, p);
        const o = new Group();
        o.matrixAutoUpdate = false;
        const cone = new Mesh(tuft, this.furMat);
        cone.scale.setScalar(0.8 + ((i * 7) % 3) * 0.2);
        o.add(cone);
        this.fur.add(o);
        this.spikes.push({ o, at: new Vector3().fromArray(p), n: new Vector3(g[0], g[1], g[2]) });
      }
  }

  doctor(ch: Character) {
    this.doc = ch;
    ch.root.visible = false;
    this.scene.add(ch.root);
  }

  /** When in the rest the mark sticks on. */
  attachAt(b: Blown) {
    return careFrom(b) + 3;
  }

  elapsed(b: Blown) {
    return clamp(LONG - (b.until - performance.now()) / 1000, 0, LONG);
  }

  /** A key came in while resting. */
  twitch() {
    if (this.tap > 0.3) this.tap = 0;
  }

  hide() {
    this.last = -1;
    for (const o of this.props.all.flat()) o.visible = false;
    this.fur.visible = false;
    if (this.doc) this.doc.root.visible = false;
    if (this.kb) this.kb.group.visible = this.kb.loose.visible = true;
  }

  /** Fills the pose for this moment of the rest. True on the one frame in which it bursts. */
  pose(p: Pose, c: Cue, b: Blown) {
    const t = this.elapsed(b);
    // Opened in the middle of a rest: nothing already past plays again.
    const was = this.last < 0 && t > POP + 0.5 ? t : this.last;
    this.last = t;
    const pass = (at: number) => was < at && t >= at;
    const who = c.ch.id;
    const from = careFrom(b);
    this.kb = c.kb;
    c.kb.group.visible = c.kb.loose.visible = t < from || t > BACK;
    this.tap += c.dt;

    if (t < POP) {
      // Swells up on the last key.
      const k = smooth(0.3, POP, t);
      const f = c.calm ? 0 : sin(t * 70);
      p.puff = k * (c.calm ? 0.3 : b.boom ? 1.1 : 0.7);
      p.hot = 1;
      p.x = f * 0.05 * k;
      p.roll = f * 0.03 * k;
      p.sq = -0.05 + k * 0.12;
      p.brow = 1;
      p.browA = 1;
      p.mouth = 0.4 + k * 0.6;
      p.earL = p.earR = who === "cat" ? -1 : 0.9 * k;
      hand(p, "L", -1.3, 0.5 + k * 0.7, 0.2, 1);
      hand(p, "R", 1.3, 0.5 + k * 0.7, 0.2, 1);
      if (who === "duck") {
        p.squint = 1;
        if (!c.calm && c.every(0.05))
          for (const s of [-1, 1]) this.fx.steam(c.ch.bodyPoint(s * 0.8, 1.25, 0), 1 + k * 0.6, s);
      } else if (who === "dog") {
        p.swirl = 1;
        p.browA = -1;
        p.tongue = 1;
        // Paws together: sorry.
        hand(p, "L", -0.14, 0.62, 1.28, 1);
        hand(p, "R", 0.14, 0.62, 1.28, 1);
      } else {
        p.open = 1.2;
        p.tailUp = 1;
        p.wag = f;
      }
      return false;
    }

    if (pass(POP)) {
      crash(c, 0, 0.2, b.boom ? 1.6 : 1);
      c.shake(b.boom ? 0.22 : 0.1);
      c.ch.kick("s", -7);
      c.ch.kick("rip", 4);
      throwCaps(c, b.boom ? 11 : 6, b.boom ? 1.35 : 0.9);
      this.fx.hit(0.5, 1.3, 1, 12);
      this.fx.hit(-0.5, 1.3, 1, 12);
      for (let i = 0; i < (b.boom ? 22 : 8); i++)
        this.fx.steam(
          c.ch.bodyPoint((Math.random() - 0.5) * 1.8, 0.3 + Math.random() * 1.2, 0.6),
          b.boom ? 2.2 : 1.4,
          0,
          b.boom && i % 3 ? "#767b81" : undefined,
        );
    }

    if (t < from) {
      if (b.boom) this.charred(p, c, t - POP, pass);
      else
        MOTIONS[COLLAPSES[b.care % COLLAPSES.length]].fn(p, {
          ...c,
          t: t - POP,
          pass: (at, u) => u >= at && u - c.dt < at,
          every: (s) => Math.floor((t - POP) / s) !== Math.floor((t - POP - c.dt) / s),
        });
    } else {
      if (b.hospital) this.patient(p, c, t - from);
      else this.care(p, c, b.care, t - from);
      if (b.boom) p.soot = smooth(from + 4, from, t);
      if (t > BACK) {
        const up = bump((t - BACK) / 0.6);
        stand(p, up * 0.5);
        p.sq += up * 0.2;
        p.happy = 1;
      }
    }
    if (this.tap < 0.3) {
      p.hRy += bump(this.tap / 0.3) * 0.22;
      p.hRz += bump(this.tap / 0.3) * 0.12;
    }
    return pass(POP);
  }

  // Thrown up, spinning, black; lands on its seat and smokes.
  private charred(p: Pose, c: Cue, u: number, pass: (at: number) => boolean) {
    const air = clamp(u / 1.3);
    const down = smooth(1.2, 1.5, u);
    p.soot = 1;
    sit(p, down);
    const up = 4 * air * (1 - air) * (c.calm ? 0.2 : 1.1);
    stand(p, up);
    p.fb = u < 1.3 ? 1 : 0;
    p.fz = c.calm ? 0 : PI * 2 * smooth(0, 1, air);
    p.ko = u < 2.4 ? 1 : 0;
    p.lid = 0.4;
    p.mouth = u < 1.3 ? 0.9 : 0.2 + abs(sin(u * 3)) * 0.1;
    p.sq = -0.1 * down + sin(u * 4) * 0.02;
    p.earL = p.earR = -0.7;
    p.tailUp = -0.6;
    hand(p, "L", -1.2, lerp(1.3, 0.12, down), 0.35, 1);
    hand(p, "R", 1.2, lerp(1.3, 0.12, down), 0.35, 1);
    if (pass(POP + 1.3)) crash(c, 0, 0.3, 1);
    if (u > 1.3 && c.every(0.18)) this.fx.steam(headPoint(c, (Math.random() - 0.5) * 0.6), 1, 0, "#8d9297");
    if (u > 2.4 && c.every(1.1)) this.fx.steam(c.ch.bodyPoint(0, 0.6, 1.2), 0.9, 0, "#5f6368");
  }

  private care(p: Pose, c: Cue, id: number, t: number) {
    const k = smooth(0, 0.5, t);
    const b = sin(c.clock * 2.4);
    sit(p, k);
    p.sq = b * 0.025 - 0.03;
    p.kz = 2;
    hand(p, "L", -1.18, 0.14, 0.45, 1);
    hand(p, "R", 1.18, 0.14, 0.45, 1);
    p.tailUp = 0.2;
    p.wag = sin(c.clock * 3) * 0.3;
    const every = (s: number) => c.every(s);
    if (id === 0) {
      // Pats one plaster after another into place.
      const n = Math.floor(t / 3.4);
      const press = n < 3 ? bump((t % 3.4) / 1.4) : 0;
      if (n % 2) hand(p, "L", lerp(-1.18, -0.7, press), lerp(0.14, 0.9, press), lerp(0.45, 1, press), 1);
      else hand(p, "R", lerp(1.18, 0.7, press), lerp(0.14, 1.1, press), lerp(0.45, 0.9, press), 1);
      p.happy = t > 10.5 ? 1 : 0;
      p.brow = t > 10.5 ? 0 : 1;
      p.browA = -1;
      p.mouth = 0.15 + press * 0.3;
    } else if (id === 1) {
      p.happy = 1;
      p.mouth = 0.2 + b * 0.05;
      p.bx = sin(c.clock * 1.1) * 0.05;
      p.earL = p.earR = -0.8;
    } else if (id === 2) {
      // Winds the bandage round its wrist.
      const wind = smooth(0.5, 1, t) * smooth(11, 10, t);
      const a = c.clock * 6;
      hand(p, "L", -0.7, 0.36, 1.45, 1);
      hand(
        p,
        "R",
        lerp(1.18, -0.34 + cos(a) * 0.26, wind),
        lerp(0.14, 0.36 + sin(a) * 0.24, wind),
        lerp(0.45, 1.45, wind),
        1,
      );
      p.ly = -0.6;
      p.lx = -0.5 * wind;
      p.tongue = 0.6 * wind;
      p.happy = t > 11 ? 1 : 0;
    } else if (id === 3) {
      // Lies down on its side with the drip in.
      const lie = smooth(0.2, 1, t);
      topple(p, 1.42 * lie, "roll", -1);
      p.x = 0.55 * lie;
      p.kz = 2;
      p.open = t > 2 ? 0 : 1;
      p.lid = 0.6;
      p.mouth = 0.15 + b * 0.08;
      p.sq = b * 0.04;
      hand(p, "L", -1.1, 0.8, 0.8, 1);
      hand(p, "R", 1.1, 0.5, 0.5, 1);
      if (t > 3 && every(1.8)) this.fx.snore(c.ch.bodyPoint(0.2, 1.5, 0.5));
    } else if (id === 4) {
      // The pill goes in, and it is bitter.
      const lift = smooth(0.8, 2.2, t) * smooth(3.6, 2.8, t);
      const bitter = smooth(2.8, 3, t) * smooth(8.5, 8, t);
      hand(p, "R", lerp(1.18, 0.22, lift), lerp(0.14, 0.66, lift), lerp(0.45, 1.4, lift), 1);
      p.mouth = t > 1.8 && t < 2.8 ? 0.9 : 0.15;
      p.squint = bitter > 0.5 ? 1 : 0;
      p.tongue = bitter;
      p.brow = bitter > 0.5 ? 1 : 0;
      p.browA = -1;
      p.x += c.calm ? 0 : sin(c.clock * 42) * 0.04 * bitter;
      p.earL = p.earR = -bitter;
      p.happy = t > 9.5 ? 1 : 0;
    } else if (id === 5) {
      const full = clamp(t / 13);
      p.happy = full > 0.85 ? 1 : 0;
      p.lid = 0.55 * (1 - full);
      p.mouth = 0.15 + full * 0.25;
      p.sq = -0.12 + full * 0.14 + b * 0.02;
      p.earL = p.earR = lerp(-0.8, 0.3, full);
      if (every(lerp(1.4, 0.5, full))) this.fx.hit(1.05, 0.6, 0.45, 3);
    } else if (id === 6) {
      const on = t > 2;
      const slap = bump((t - 1.4) / 0.9);
      hand(p, "R", lerp(1.18, 0.75, slap), lerp(0.14, 1.15, slap), lerp(0.45, 0.9, slap), 1);
      p.squint = t > 2 && t < 3.4 ? 1 : 0;
      p.happy = t > 3.4 ? 1 : 0;
      p.mouth = on ? 0.35 : 0.1;
      p.bx = on ? sin(c.clock * 1.4) * 0.12 : 0;
      if (on && every(1.3)) this.fx.breath(c.ch.bodyPoint(0, 0.6, 1.15));
    } else if (id === 7) {
      p.y = 0.04 + sin(c.clock * 1.6) * 0.03;
      p.happy = 1;
      p.mouth = 0.25;
      p.hot = 0.3;
      p.kz = 2;
      hand(p, "L", -1.3, 0.62, 0.55, 1);
      hand(p, "R", 1.3, 0.62, 0.55, 1);
      if (every(0.22)) this.fx.steam(new Vector3((Math.random() - 0.5) * 2.4, 0.75, (Math.random() - 0.2) * 1.2), 0.8);
    } else if (id === 8) {
      const u = (t % 2.6) / 2.6;
      const up = smooth(0.1, 0.45, u) * smooth(0.85, 0.65, u);
      hand(p, "R", lerp(0.7, 0.32, up), lerp(0.28, 0.68, up), lerp(1.5, 1.38, up), 1);
      hand(p, "L", -0.85, 0.2, 1.25, 1);
      p.mouth = up > 0.8 ? 0.7 : u > 0.65 ? 0.2 + abs(sin(t * 12)) * 0.2 : 0.1;
      p.happy = u > 0.65 ? 1 : 0;
      p.ly = -0.6 * (1 - up);
      p.bz = 0.1 * up;
      if (every(0.35)) this.fx.steam(new Vector3(0.05, 0.55, 1.65), 0.45);
    } else {
      // Floats cross-legged and stretches one wrist, then the other.
      const side = Math.floor(t / 3) % 2 ? 1 : -1;
      const reach = smooth(0, 0.5, t % 3) * smooth(3, 2.5, t % 3);
      const lift = c.calm ? 0 : (0.22 + sin(c.clock * 1.5) * 0.06) * k;
      stand(p, lift);
      p.open = 0;
      p.mouth = 0.12;
      hand(p, "L", -1.15, 0.5, 0.65, 1);
      hand(p, "R", 1.15, 0.5, 0.65, 1);
      const S = side < 0 ? "L" : "R",
        O = side < 0 ? "R" : "L";
      p[`h${S}x`] = lerp(p[`h${S}x`], side * 0.3, reach);
      p[`h${S}y`] = lerp(p[`h${S}y`], 0.42, reach);
      p[`h${S}z`] = lerp(p[`h${S}z`], 1.75, reach);
      p[`h${O}x`] = lerp(p[`h${O}x`], side * 0.42, reach);
      p[`h${O}y`] = lerp(p[`h${O}y`], 0.58, reach);
      p[`h${O}z`] = lerp(p[`h${O}z`], 1.55, reach);
      p.bx = -side * 0.08 * reach;
    }
  }

  private patient(p: Pose, c: Cue, t: number) {
    const b = sin(c.clock * 2.4);
    sit(p, smooth(0, 0.4, t));
    p.sq = b * 0.025 - 0.03;
    p.yaw = -0.35;
    p.lx = -0.8;
    p.ly = 0.15;
    hand(p, "L", -1.1, 0.2, 0.55, 1);
    hand(p, "R", 1.1, 0.2, 0.55, 1);
    // Answers when the talk (see startVisit in main.ts) gets to it.
    const since = VISIT_FROM + t;
    const talking = since > 11.5 && since < 14.5;
    p.mouth = talking ? abs(sin(c.clock * 11)) * 0.7 : 0.1;
    if (c.ch.id === "duck") {
      p.bz = talking ? -0.18 : 0;
      p.lid = 0.4;
    } else if (c.ch.id === "dog") {
      p.brow = 1;
      p.browA = -1;
      p.earL = p.earR = -0.8;
      p.tailUp = -0.5;
    } else {
      p.yaw = talking ? 0.45 : -0.2;
      p.lid = 0.55;
      p.earL = p.earR = -0.5;
    }
  }

  // The old goat: shuffles in, nods and holds the stethoscope out.
  private visit(dt: number, now: number, since: number, from: number) {
    const doc = this.doc!;
    const come = smooth(from, from + 1.2, since);
    const p = { ...REST };
    const talk = (since > 4.5 && since < 7) || (since > 8 && since < 10.8) || (since > 15 && since < 17.8);
    const listen = smooth(8, 8.6, since) * smooth(11.4, 10.8, since);
    p.yaw = 0.42;
    p.bz = 0.08 + sin(now * 1.3) * 0.04 + listen * 0.14;
    p.sq = sin(now * 1.7) * 0.02;
    p.mouth = talk ? abs(sin(now * 7)) * 0.6 : 0;
    p.lid = 0.35;
    p.ly = -0.2;
    p.lx = 0.5;
    p.brow = 1;
    p.browA = -0.6;
    hand(p, "L", -0.9, 0.35, 0.8, 1);
    hand(p, "R", lerp(0.95, 1.55, listen), lerp(0.35, 0.8, listen), lerp(0.75, 0.55, listen), 1);
    const walk = come < 1 ? abs(sin(since * 9)) * 0.09 : 0;
    stand(p, walk);
    p.roll = come < 1 ? sin(since * 9) * 0.07 : 0;
    doc.apply(p, dt);
    doc.root.visible = true;
    doc.root.scale.setScalar(SMALL * 1.02);
    doc.root.position.set(lerp(-3, -0.88, come), 0, 0.1);
  }

  /** Puts the props, the fur and the doctor in place, after the character has its pose. */
  after(dt: number, ch: Character, now: number, b: Blown | null, heat: number, calm: boolean) {
    const t = b ? this.elapsed(b) : 0;
    const from = b ? careFrom(b) : LONG;
    const caring = !!b && t >= from && t <= BACK;
    const { props } = this;
    const visiting = caring && b!.hospital && !!this.doc;
    if (this.doc && !visiting) this.doc.root.visible = false;
    if (visiting) {
      // Both stand smaller, so that they fit side by side.
      const k = lerp(1, SMALL, smooth(from, from + 0.6, t));
      ch.root.scale.multiplyScalar(k);
      ch.root.position.multiplyScalar(k);
      ch.root.position.x += (0.9 * (1 - k)) / (1 - SMALL);
      this.visit(dt, now, t, from);
    }
    ch.root.updateMatrix();
    this.root.matrix.copy(ch.root.matrix);
    this.root.matrixWorldNeedsUpdate = true;
    this.root.visible = ch.root.visible;

    this.fur.visible = ch.id === "cat" && ((!b && heat >= 60) || (!!b && t < POP + 0.2));
    if (this.fur.visible) {
      const grow = b ? 1.3 : heat >= 85 ? 1.15 : 0.7;
      this.furMat.color.set("#5d5399").lerp(RED, b ? 0.55 : heat >= 85 ? 0.45 : 0.2);
      for (const s of this.spikes) {
        ch.pin(s.at, s.n, s.o.matrix);
        s.o.matrix.multiply(M.makeScale(grow, grow, grow * (1 + (calm ? 0 : sin(now * 40 + s.at.x * 9) * 0.07))));
        s.o.matrixWorldNeedsUpdate = true;
      }
    }

    const id = caring && !b!.hospital ? b!.care : -1;
    props.all.forEach((set, i) => set.forEach((o) => (o.visible = i === id)));
    if (id < 0) return;
    const u = t - from;
    const top = ch.headTop();
    const pop = (o: { scale: Vector3 }, at: number, size = 1) =>
      o.scale.setScalar(max(1e-3, size * smooth(at, at + 0.25, u) * (1 + bump((u - at - 0.15) / 0.3) * 0.25)));
    const stick = (o: Group, x: number, y: number, tilt: number) => {
      o.matrixAutoUpdate = false;
      ch.surface(x, y, o.matrix);
      o.matrix.multiply(M.makeTranslation(0, 0, 0.05)).multiply(M.makeRotationZ(tilt));
      o.matrixWorldNeedsUpdate = true;
    };
    const place = (o: { matrix: Matrix4 }, at: number) => {
      const k = max(1e-3, smooth(at, at + 0.2, u)) * 1.35;
      o.matrix.multiply(M.makeScale(k, k, k));
    };
    if (id === 0)
      [
        [-0.55, 1.2, 0.1],
        [0.62, 0.45, -0.35],
        [-0.6, 0.42, 0.5],
      ].forEach(([x, y, a], i) => {
        const o = props.plasters.children[i] as Group;
        o.visible = u > 0.7 + i * 3.4;
        stick(o, x, y, a);
        place(o, 0.7 + i * 3.4);
      });
    else if (id === 1) {
      props.ice.position.set(top.x, top.y - 0.12 + bump(u / 0.5) * 0.5, top.z);
      props.ice.rotation.z = sin(now * 1.3) * 0.08;
      pop(props.ice, 0.1);
    } else if (id === 2) {
      const wrist = ch.hand(-1);
      const inward = ch.bodyPoint(-0.8, 0.74, 0.05).sub(wrist).normalize();
      props.bandage.children.forEach((o, i) => {
        o.visible = u > 1.5 + i * 1.7;
        o.position.copy(wrist).addScaledVector(inward, 0.1 + i * 0.075);
        o.lookAt(o.position.clone().add(inward).applyMatrix4(ch.root.matrix));
      });
    } else if (id === 3) {
      props.drip.position.set(-1.45, 0, 0.2);
      pop(props.drip, 0.1);
      const to = ch.hand(-1);
      // The tube is rebuilt only when the hand has moved enough to show.
      if (to.distanceTo(this.dripTo) > 0.03) {
        this.dripTo.copy(to);
        props.dripLine.geometry.dispose();
        props.dripLine.geometry = cable(
          [
            [-1.05, 1.85, 0.2],
            [-1.2, 1.2, 0.7],
            [(to.x - 1.1) / 2, to.y * 0.5, to.z + 0.4],
            [to.x, to.y + 0.05, to.z + 0.12],
          ],
          0.022,
        );
      }
    } else if (id === 4) {
      const at = ch.hand(1);
      props.tablet.visible = u > 0.8 && u < 2.7;
      props.tablet.position.set(at.x, at.y + 0.12, at.z + 0.16);
      props.tablet.rotation.z = now * 2;
      props.tablet.scale.setScalar(1.3);
    } else if (id === 5) {
      props.bars.forEach((o, i) => (o.visible = u > i * 3 + 1 || (u > i * 3 && sin(u * 14) > 0)));
    } else if (id === 6) {
      stick(props.patches[0], -0.5, 1.22, 0.25);
      stick(props.patches[1], 0.66, 0.45, -0.5);
      props.patches.forEach((o, i) => {
        o.visible = u > 2 + i * 0.5;
        place(o, 2 + i * 0.5);
      });
    } else if (id === 7) {
      pop(props.tub, 0);
      props.towel.position.set(top.x, top.y - 0.08, top.z);
      props.towel.rotation.z = 0.12;
      pop(props.towel, 0.5);
    } else if (id === 8) {
      props.bowl.position.set(0.05, 0, 1.65);
      pop(props.bowl, 0.1);
      const at = ch.hand(1);
      props.spoon.position.set(at.x - 0.28, at.y + 0.06, at.z + 0.14);
      props.spoon.rotation.z = -0.15;
    } else {
      props.halo.position.set(top.x, top.y + 0.42 + sin(now * 1.5) * 0.05, top.z);
      pop(props.halo, 0.6);
      if (Math.floor(now / 0.9) !== Math.floor((now - dt) / 0.9)) this.fx.love(top);
    }
  }
}

const M = new Matrix4();
const RED = new Color("#e8402c");
