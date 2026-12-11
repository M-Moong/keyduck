// The ambulance's visit: the patient trudges aside, the old goat and the desk fade in, they talk it over across it,
// the goat pats it better, and all of it fades away as the patient walks back, cheered up. Times are seconds from the
// start of the visit; the talk (startVisit in main.ts) goes with them.
import { Group, Mesh, TorusGeometry, Vector3, type Material, type Scene } from "three";
import type { Fx } from "./fx";
import { hand, sit, stand, type Cue } from "./motions";
import { add, ball, cyl, mat, pill } from "./rest";
import { REST, type Character, type Pose } from "./rig";
import { clamp, lerp, smooth } from "./sdf";

/** When the marks come off. */
export const CURE_AT = 12;
const PATS = [8.8, 9.8, 10.8];
const SIZE = 0.56; // patient and doctor, small enough for the desk between them
const APART = 1.04; // of each from the middle
const SEAT = 0.18;
const FACE = 0.95; // how far each turns to the other
const { sin, abs, PI, max } = Math;
const bump = (u: number) => sin(PI * clamp(u));
const UP = new Vector3(0, 1, 0);

/** 0 in the middle of the stage at full size, 1 on the stool across the desk. */
const gone = (u: number) => smooth(0, 2.8, u) * smooth(15.6, 13.8, u);
const seated = (u: number) => smooth(2.8, 3.4, u) * smooth(12.4, 12, u);
/** How the last pat is being felt: the start it gives, and the ease after it. */
function felt(u: number) {
  const d = u - max(-9, ...PATS.filter((at) => at <= u));
  return { start: bump(d / 0.35), ease: smooth(0.15, 0.35, d) * smooth(1.2, 0.9, d) };
}

function makeSet() {
  const wood = mat("#d79a62", 0.55),
    leg = mat("#b97b48", 0.6),
    white = mat("#fbfbf8", 0.6),
    red = mat("#ef4a5a"),
    cushion = mat("#8fd0c0", 0.7);
  const desk = new Group();
  add(desk, pill(0.09, 0.46), wood, [0, 0.33, 0], [1, 1, 2.1], [0, 0, PI / 2]);
  for (const x of [-0.22, 0.22]) for (const z of [-0.12, 0.12]) add(desk, pill(0.055, 0.2), leg, [x, 0.15, z]);
  // The chart, a pill bottle and a cross on the front.
  add(desk, pill(0.11, 0.1), white, [-0.12, 0.43, 0.03], [1, 0.12, 1], [0, 0.3, PI / 2]);
  add(desk, cyl(0.075, 0.15), mat("#8a4b24", 0.2), [0.16, 0.49, -0.02]);
  add(desk, cyl(0.05, 0.05), white, [0.16, 0.59, -0.02]);
  add(desk, ball, white, [0, 0.31, 0.19], [0.11, 0.1, 0.04]);
  add(desk, pill(0.022, 0.09), red, [0, 0.31, 0.23]);
  add(desk, pill(0.022, 0.09), red, [0, 0.31, 0.23], [1, 1, 1], [0, 0, PI / 2]);
  desk.position.set(0, 0, 0.3);
  const stools = [-1, 1].map((side) => {
    const g = new Group();
    add(g, ball, cushion, [0, SEAT - 0.04, 0], [0.38, 0.09, 0.34]);
    add(g, new TorusGeometry(0.2, 0.04, 14, 40), leg, [0, 0.05, 0], [1, 1, 1], [PI / 2, 0, 0]);
    add(g, cyl(0.07, 0.16), leg, [0, 0.08, 0]);
    g.position.set(side * APART, 0, 0.05);
    return g;
  });
  return [desk, ...stools];
}

// The doctor's own arms are too short to reach across: this longer one, in its sleeve, does the patting.
function makeArm() {
  const sleeve = new Group(),
    hoof = new Group();
  add(sleeve, cyl(0.11, 1), mat("#fbfaf6", 0.8));
  add(hoof, ball, mat("#8a6a50", 0.6), [0, 0, 0], [0.17, 0.11, 0.15]);
  add(hoof, ball, mat("#fbfaf6", 0.8), [-0.14, 0.03, 0], [0.09, 0.1, 0.1]);
  return { sleeve, hoof };
}

export class Visit {
  private set = makeSet();
  private arm = makeArm();
  private doc: Character | null = null;
  private solid = new Map<Material, { opacity: number; transparent: boolean }>();
  private last = 0;

  constructor(
    private scene: Scene,
    private fx: Fx,
  ) {
    scene.add(...this.set, this.arm.sleeve, this.arm.hoof);
    this.note([...this.set, this.arm.sleeve, this.arm.hoof]);
    this.hide();
  }

  doctor(ch: Character) {
    this.doc = ch;
    ch.root.visible = false;
    this.scene.add(ch.root);
    this.note([ch.root]);
  }

  // Their materials are their own, so fading them fades nothing else.
  private note(roots: { traverse: (fn: (o: object) => void) => void }[]) {
    for (const root of roots)
      root.traverse((o) => {
        if (o instanceof Mesh)
          for (const m of [o.material].flat() as Material[])
            if (!this.solid.has(m)) this.solid.set(m, { opacity: m.opacity, transparent: m.transparent });
      });
  }

  private fade(k: number) {
    for (const o of [...this.set, ...(this.doc ? [this.doc.root] : [])]) o.visible = k > 0.01;
    for (const [m, was] of this.solid) {
      const transparent = was.transparent || k < 1;
      if (m.transparent !== transparent) {
        m.transparent = transparent;
        m.needsUpdate = true;
      }
      m.opacity = was.opacity * k;
    }
  }

  hide() {
    this.last = 0;
    this.arm.sleeve.visible = this.arm.hoof.visible = false;
    this.fade(0);
  }

  /** The patient's pose. */
  pose(p: Pose, c: Cue, u: number) {
    const sat = seated(u);
    sit(p, sat);
    const walking = u < 2.8 || u > 13.8;
    const step = walking ? sin(u * (u < 2.8 ? 6 : 10)) : 0;
    if (walking) {
      p.fLy = max(0, step) * 0.2;
      p.fRy = max(0, -step) * 0.2;
      p.roll = step * 0.08;
    }
    // Which way it looks: where it walks, then at the doctor, and to the front again at home.
    p.yaw = FACE * (smooth(0, 0.4, u) - 2 * smooth(2.6, 3.2, u) + smooth(15.3, 15.8, u));
    p.yaw *= 1 - 0.7 * smooth(8, 8.5, u) * smooth(12.6, 12, u); // to the front for the pats, so what it feels shows
    // Worn out until the pats take it away: shoulders hanging, head down.
    const tired = 1 - 0.75 * smooth(8, 8.7, u) - 0.25 * smooth(11.8, 12.2, u); // lifts its head to be seen to
    p.bz = 0.42 * tired;
    p.sq = -0.13 * tired + sin(c.clock * 2.4) * 0.02;
    p.lid = 0.7 * tired;
    p.ly = -0.8 * tired;
    p.brow = tired > 0.5 ? 1 : 0;
    p.browA = -1;
    p.earL = p.earR = -0.9 * tired;
    p.tailUp = -0.8 * tired;
    hand(p, "L", -0.95, 0.04, 0.7, 1);
    hand(p, "R", 0.95, 0.04, 0.7, 1);
    // Nods along, and answers.
    p.bz += (bump((u - 4.2) / 0.5) + bump((u - 7.2) / 0.45) + bump((u - 7.7) / 0.45)) * 0.22;
    p.mouth = u > 6.6 && u < 8 ? abs(sin(c.clock * 11)) * 0.6 : 0.08;
    const { start, ease } = felt(u);
    if (start || ease) {
      p.sq += -0.2 * start + 0.05 * ease;
      p.y -= 0.05 * start;
      p.squint = start > 0.3 ? 1 : 0;
      p.happy = start <= 0.3 && ease > 0.3 ? 1 : 0;
      p.blush = max(start, ease);
      p.earL = p.earR = -1;
      p.brow = 0;
      p.lid = 0;
      p.roll = 0.16 * ease; // leans into the hand
      p.bz += 0.1 * ease;
      p.mouth = 0.1 + 0.25 * ease;
    }
    // Cheered up.
    if (u > CURE_AT) {
      const hop = bump((u - CURE_AT - 0.1) / 0.6) + bump((u - CURE_AT - 0.8) / 0.6);
      stand(p, hop * 0.5 + (walking ? abs(step) * 0.14 : 0));
      p.sq += hop * 0.16;
      p.happy = 1;
      p.mouth = 0.5;
      p.tailUp = 0.8;
      p.wag = sin(c.clock * 12);
      p.earL = p.earR = 0.4;
      const up = smooth(CURE_AT, CURE_AT + 0.3, u) * smooth(13.8, 13.4, u);
      hand(p, "L", lerp(-1.04, -1.3, up), lerp(0.08, 1.3, up), 0.4, 1);
      hand(p, "R", lerp(1.04, 1.3, up), lerp(0.08, 1.3, up), 0.4, 1);
    }
  }

  /** Puts the patient, which has its pose, across the desk, and the doctor and the desk in their places. */
  place(dt: number, ch: Character, now: number, u: number) {
    const w = gone(u);
    const k = lerp(1, SIZE, w);
    ch.root.scale.multiplyScalar(k);
    ch.root.position.multiplyScalar(k);
    ch.root.position.x += APART * w;
    ch.root.position.y += SEAT * seated(u);
    ch.root.updateMatrix();
    const shown = smooth(2, 3.2, u) * smooth(14.4, 13.4, u);
    this.fade(shown);
    const pat = PATS.some((at) => this.last < at && u >= at);
    this.last = u;
    const head = ch.headTop().applyMatrix4(ch.root.matrix);
    head.x -= 0.12; // the doctor's side of it
    head.z += 0.2;
    if (pat) this.fx.love(head);
    if (this.doc && shown) this.doctorAt(dt, now, u, head);
  }

  // Greets, listens with the stethoscope, explains with a raised hand, then comes over and pats.
  private doctorAt(dt: number, now: number, u: number, head: Vector3) {
    const doc = this.doc!;
    const p = { ...REST };
    const over = smooth(8, 8.5, u) * smooth(12.4, 11.8, u);
    const listen = smooth(5, 5.5, u) * smooth(6.8, 6.3, u);
    const explain = smooth(6.6, 7, u) * smooth(8.2, 7.8, u);
    sit(p, 1 - over);
    p.yaw = FACE - 0.3 * over;
    p.bz = 0.06 + sin(now * 1.3) * 0.03 + listen * 0.22 + over * 0.12 + bump((u - 3.6) / 0.7) * 0.2;
    p.sq = sin(now * 1.7) * 0.02;
    p.mouth = (u > 3.4 && u < 5) || (u > 6.6 && u < 9.8) ? abs(sin(now * 7)) * 0.6 : 0;
    p.lid = 0.35;
    p.ly = -0.2;
    p.brow = 1;
    p.browA = -0.6;
    p.happy = u > CURE_AT ? 1 : 0;
    hand(p, "L", -0.9, 0.3, 0.9, 1);
    hand(p, "R", 0.9, 0.3, 0.9, 1);
    // The stethoscope held out to the patient.
    p.hLx = lerp(p.hLx, -0.45, listen);
    p.hLy = lerp(p.hLy, 0.75, listen);
    p.hLz = lerp(p.hLz, 1.8, listen);
    p.hRx = lerp(p.hRx, 1.25, explain);
    p.hRy = lerp(p.hRy, 1.35 + sin(u * 11) * 0.12, explain);
    doc.root.scale.setScalar(SIZE * 1.02);
    doc.root.position.set(lerp(-APART, -0.3, over), lerp(SEAT, 0.34, over), 0.05); // up behind the desk
    doc.apply(p, dt);
    const reach = smooth(8.2, 8.6, u) * smooth(11.9, 11.4, u);
    const { sleeve, hoof } = this.arm;
    sleeve.visible = hoof.visible = reach > 0.01;
    if (!sleeve.visible) return;
    const near = max(...PATS.map((at) => clamp(1 - abs(u - at) / 0.4)));
    const from = doc.root.position.clone().add(new Vector3(0.25, 0.45, 0.2));
    hoof.position.copy(head).y += 0.08 + 0.5 * (1 - near);
    hoof.position.lerpVectors(from, hoof.position, reach);
    hoof.rotation.z = 0.35 * (1 - near);
    const along = hoof.position.clone().sub(from);
    sleeve.position.copy(from).addScaledVector(along, 0.5);
    sleeve.scale.y = along.length() || 1e-3;
    sleeve.quaternion.setFromUnitVectors(UP, along.normalize());
  }
}
