// The ambulance's visit: the patient trudges aside, the old goat and the desk fade in, it hops up on the stool, they
// talk it over across the desk, the goat pats it better, and all of it fades away as the patient walks back, cheered
// up. Times are seconds from the start of the visit; the talk (startVisit in main.ts) goes with them.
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
const { sin, cos, abs, exp, floor, log, PI, max, min } = Math;
const bump = (u: number) => sin(PI * clamp(u));
const UP = new Vector3(0, 1, 0);

// A value over the visit: from where it starts, on to each next one at its time, taking `d` seconds.
const track = (u: number, from: number, ...to: [at: number, value: number, d?: number][]) =>
  to.reduce((v, [at, x, d = 0.25]) => lerp(v, x, smooth(at, at + d, u)), from);
type Span = [number, number];
const during = (u: number, [from, to]: Span, soft = 0.06) =>
  smooth(from - soft, from + soft, u) * smooth(to + soft, to - soft, u);
const inside = (u: number, spans: Span[]) => spans.some(([from, to]) => u >= from && u < to);
// The eyes close while they change into happy arcs and back, so that they never just swap.
const blink = (u: number, spans: Span[]) => 1 - max(0, ...spans.flat().map((at) => smooth(0.11, 0.03, abs(u - at))));

// The walk there and back. The patient shrinks as it goes, so the way is measured in its own body lengths: a step is
// as long to its short legs at either end.
const WAY = (-APART / (1 - SIZE)) * log(SIZE);
const scaleAt = (s: number) => exp((-s * (1 - SIZE)) / APART);
const xAt = (s: number) => (APART * (1 - scaleAt(s))) / (1 - SIZE);
const GO = { from: 0.3, to: 2.6, steps: 4 };
const HOME = { from: 13.85, to: 15.6, steps: 5 };
const WALK = 1.2; // turned to where it walks, with the face still in sight
/** `d` is how far into the walk it is, `g` the same in steps, `s` where on the way the body is. */
function walk(u: number) {
  const way = u < 8 ? GO : HOME;
  const q = clamp((u - way.from) / (way.to - way.from));
  const r = 0.15; // of the time to get going, and to stop
  const e = q < r ? (q * q) / (2 * r) : q > 1 - r ? 1 - r - (1 - q) ** 2 / (2 * r) : q - r / 2;
  const d = (WAY * e) / (1 - r);
  const step = WAY / way.steps;
  const g = d / step;
  // Going there it drags: the body hangs back as a foot comes down.
  const body = way === GO ? d - 0.05 * step * sin(2 * PI * g) : WAY - d;
  const on = smooth(way.from, way.from + 0.2, u) * smooth(way.to + 0.1, way.to - 0.15, u);
  return { way, d, g, s: body, on, i: min(floor(g), way.steps - 1) };
}
/** Which way it faces `d` into a walk: from the front out to the side, or from the stool back round to the front. */
function heading(way: typeof GO, d: number) {
  const step = WAY / way.steps;
  if (way === GO) return WALK * smooth(0, 1.2 * step, d);
  return lerp(-FACE, -WALK, smooth(0, step, d)) * smooth(WAY, WAY - 1.2 * step, d);
}
/** Where one foot is, on the ground at one spot until it is its turn to swing on: it never slides. */
function foot(u: number, n: 0 | 1) {
  const { way, g, i } = walk(u);
  const lands = (j: number) => (j < 0 ? 0 : j >= way.steps - 2 ? WAY : ((j + 1.5) * WAY) / way.steps);
  const j = i - ((i - n) & 1); // the last step this foot has taken, or is taking
  const q = clamp((g - i - 0.08) / 0.84);
  const at = j < i ? lands(j) : lerp(lands(j - 2), lands(j), smooth(0, 1, q));
  const s = way === GO ? at : WAY - at;
  const turn = heading(way, at);
  const side = n ? 0.42 : -0.42;
  return {
    x: xAt(s) + scaleAt(s) * (cos(turn) * side + sin(turn) * 0.05),
    z: scaleAt(s) * (cos(turn) * 0.05 - sin(turn) * side),
    up: j < i ? 0 : sin(PI * q),
    turn,
  };
}

/** Up on the stool. */
const perch = (u: number) => smooth(2.75, 3.1, u) * smooth(13.85, 13.55, u);
const seated = (u: number) => smooth(2.85, 3.2, u) * smooth(12.4, 12, u);
/** How the last pat is being felt: the start it gives, less each time, and the ease after it. */
function felt(u: number) {
  const n = PATS.filter((at) => at <= u).length;
  const d = u - (PATS[n - 1] ?? -9);
  return { start: bump(d / 0.35), hurt: [0, 1, 0.65, 0.2][n], ease: smooth(0.15, 0.35, d) * smooth(1.2, 0.9, d) };
}

// The patient's eyes: happy arcs, and the winces.
const GLAD: Span[] = [
  [9.3, 9.75],
  [10.15, 11.9],
  [12.4, 13.45],
  [14.4, 14.95],
  [15.5, 99],
];
const WINCE: Span[] = [
  [1.25, 1.5],
  [2.05, 2.25],
  [2.72, 3.05], // the effort of getting up there
];
const SHUT: Span[] = [
  [3.3, 3.8], // a sigh, sat down at last
  [5.35, 6.05], // a deep breath for the stethoscope
];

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
    const k = c.calm ? 0.3 : 1; // how much it bounces
    const { way, d, g, s, on, i } = walk(u);
    const home = way === HOME;
    const size = scaleAt(s);
    const here = xAt(s);
    const mid = sin(PI * (g - i)) * on; // halfway through a step
    const down = cos(2 * PI * g) * on; // a foot takes the weight
    const pass = (at: number) => u >= at && u - c.dt < at;
    const above = (y: number) => new Vector3(here + 0.15, SEAT * perch(u) + y * size, 0.2);

    for (const n of [0, 1] as const) {
      const f = foot(u, n),
        side = n ? "R" : "L";
      p[`f${side}x`] = (f.x - here) / size;
      p[`f${side}z`] = f.z / size;
      p[`f${side}y`] = f.up * (home ? 0.26 : 0.17);
      p[`f${side}p`] = f.up * 0.35;
      p[`f${side}w`] = f.turn + (n ? 0.22 : -0.22);
      // A little dust where the foot comes down.
      if (on > 0.5 && walk(u - c.dt).i !== i && n !== i % 2) c.fx.dust(f.x, 0, f.z, 3, 0.45);
    }
    const sat = seated(u);
    if (sat) sit(p, sat);

    // Heavy and dragging on the way there, a skip on the way home: it rocks over to the foot it stands on.
    p.y += on * 0.07 + mid * k * (home ? 0.12 : 0.06); // up off its feet a little, to show them
    p.roll = mid * k * (home ? 0.09 : 0.15) * (i % 2 ? 1 : -1);
    p.sq = track(u, 0, [0, -0.1, 0.35], [3.5, -0.06], [5.3, 0.06, 0.5], [6.1, -0.05, 0.5], [8.2, -0.1, 0.5], [9.3, -0.02, 0.6], [12, 0.02]); // prettier-ignore
    p.sq += sin(c.clock * 2.4) * 0.02 - down * k * (home ? 0.05 : 0.07);
    p.bz = track(u, 0, [0, 0.16, 0.35], [3.1, 0.12], [8.1, -0.04, 0.5], [9.3, 0.08, 0.5], [11.9, 0, 0.4], [13.6, -0.06]); // prettier-ignore
    p.bz += down * k * 0.06;
    // Up onto the stool with a turn in the air, and down off it: a crouch before, a squash after.
    stand(p, (bump((u - 2.72) / 0.4) * 0.35 + bump((u - 13.5) / 0.35) * 0.3) * k);
    p.sq -= k * (0.12 * bump((u - 2.55) / 0.2) + 0.07 * bump((u - 3.1) / 0.3));
    p.sq -= k * (0.14 * bump((u - 13.35) / 0.2) + 0.15 * bump((u - 13.83) / 0.25));

    // Which way it looks: where it walks, then at the doctor, and to the front again at home.
    p.yaw = home || u < 2.72 ? heading(way, d) : lerp(WALK, -FACE, smooth(2.75, 3.08, u));
    p.yaw *= 1 - 0.7 * smooth(8, 8.5, u) * smooth(12.6, 12, u); // to the front for the pats, so what it feels shows

    // Hands hang low and swing, fidget in the lap, go up with joy.
    const hx = track(u, 1.22, [0, 1.18, 0.3], [3.1, 0.55, 0.3], [12, 0.7, 0.15], [12.3, 1.3, 0.2], [15.4, 1.22]);
    const hy = track(u, 0.34, [0, 0.08, 0.35], [3.1, 0.25], [12, 0.75, 0.15], [12.3, 1.3, 0.2], [13.35, 0.5], [15.4, 0.34]); // prettier-ignore
    const hz = track(u, 0.16, [0, 0.2], [3.1, 1], [12, 1.15, 0.15], [12.3, 0.4, 0.2], [13.35, 0.2], [15.4, 0.16]);
    const swing = cos(PI * g) * on * (home ? 0.45 : 0.3); // against the legs
    hand(p, "L", -hx, hy, hz + swing, 1);
    hand(p, "R", hx, hy, hz - swing, 1);
    const tell = during(u, [6.7, 7.9], 0.2); // shows where it hurts
    p.hRx = lerp(p.hRx, 1.2, tell);
    p.hRy = lerp(p.hRy, 1.2, tell);
    p.hRz = lerp(p.hRz, 0.7, tell);
    // Nods along, and answers.
    p.bz += (bump((u - 4.2) / 0.5) + bump((u - 7.2) / 0.45) + bump((u - 7.7) / 0.45)) * 0.16;

    // The face: worn out on the way, on edge on the stool.
    // Over 1.05 the cat's own heavy lids come off: with them it would look asleep.
    p.open = track(u, 1, [0, 1.06], [3.75, 1.12], [8.1, 1.2], [12.05, 1.25, 0.15], [13.6, 1]) * blink(u, GLAD);
    for (const span of SHUT) p.open *= 1 - during(u, span);
    p.happy = inside(u, GLAD) ? 1 : 0;
    p.lid = track(u, 0, [0, 0.35, 0.3], [3.75, 0.05], [11.9, 0, 0.2]);
    p.lx = track(u, 0, [1.7, 0.35], [2.2, 0], [4.35, 0.8, 0.15], [4.95, 0, 0.15], [7.4, -0.6, 0.15], [7.95, 0, 0.15], [12, -0.8, 0.1], [12.15, 0.8, 0.1], [12.3, 0, 0.1]); // prettier-ignore
    p.ly = track(u, 0, [0, -0.7, 0.3], [3.8, 0.2], [4.6, -0.5], [5.1, 0.1], [6.1, 0.7], [6.7, 0.1], [8.15, 0.9], [11.9, -0.7, 0.15], [12.3, 0.1], [13.6, 0]); // prettier-ignore
    p.brow = track(u, 0, [0, 1, 0.3], [9.3, 0.3], [9.75, 1, 0.1], [10.15, 0, 0.4]);
    p.browA = -1;
    const pant = u < 2.7 ? on * (0.12 + 0.14 * cos(2 * PI * g)) : 0;
    p.mouth = track(u, 0.06, [3.3, 0.45, 0.1], [3.8, 0.04], [11.9, 0.55, 0.15], [12.3, 0.9, 0.15], [13.45, 0.35], [15.5, 0.45]) + pant; // prettier-ignore
    if (u > 6.6 && u < 8) p.mouth = abs(sin(c.clock * 11)) * 0.6;
    p.tongue = c.ch.id === "dog" ? on * (home ? 0.8 : 0.5) : 0;
    p.blush = track(u, 0, [9.2, 0.8, 0.4], [13, 0.6], [15.4, 0.3, 0.4]);
    p.earL = p.earR = track(u, 0, [0, -0.9, 0.3], [3.8, -0.5], [8.15, -0.95], [9.3, -0.3], [11.9, 0], [12.3, 0.45]);
    p.tailUp = track(u, 0, [0, -0.8, 0.3], [9.3, -0.2, 0.6], [12.2, 0.8]);
    p.wag = u > 12.3 ? sin(c.clock * 12) : 0;
    if (inside(u, WINCE)) {
      p.squint = 1;
      p.mouth = 0.35;
    }
    p.sq -= k * 0.08 * (bump((u - 1.25) / 0.25) + bump((u - 2.05) / 0.2));
    // Shrinks from the hoof coming at it.
    p.x += sin(u * 46) * 0.012 * k * during(u, [8.3, 8.75], 0.1);

    const { start, hurt, ease } = felt(u);
    if (start || ease) {
      const flinch = start * hurt;
      p.sq += -0.12 * flinch - 0.04 * start + 0.05 * ease;
      p.y -= 0.05 * flinch;
      if (flinch > 0.3) {
        p.squint = 1;
        p.mouth = 0.3;
      } else p.mouth = 0.1 + 0.25 * ease;
      p.hLy = lerp(p.hLy, 0.8, flinch);
      p.hRy = lerp(p.hRy, 0.8, flinch);
      p.roll += 0.16 * ease * k; // leans into the hand
      p.bz += 0.1 * ease;
    }
    // Cheered up: two hops.
    const hop = bump((u - CURE_AT - 0.35) / 0.55) + bump((u - CURE_AT - 0.9) / 0.5);
    stand(p, hop * 0.5 * k);
    p.sq += hop * 0.16 * k;

    // A sigh as it sets off and as it sits, a drop of sweat when it is too much.
    if (pass(0.15) || pass(3.35)) c.fx.breath(above(0.7));
    if (pass(1.3) || pass(2.2) || pass(8.45)) c.fx.sweat(above(1.5), 0.7);
  }

  /** Puts the patient, which has its pose, across the desk, and the doctor and the desk in their places. */
  place(dt: number, ch: Character, now: number, u: number) {
    const { s } = walk(u);
    const k = scaleAt(s);
    ch.root.scale.multiplyScalar(k);
    ch.root.position.multiplyScalar(k);
    ch.root.position.x += xAt(s);
    ch.root.position.y += SEAT * perch(u);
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
    const glad: Span[] = [
      [3.55, 4.1],
      [10.2, 11.9],
      [CURE_AT + 0.3, 99],
    ];
    sit(p, 1 - over);
    p.yaw = FACE - 0.3 * over;
    p.bz = 0.06 + sin(now * 1.3) * 0.03 + listen * 0.22 + over * 0.12 + bump((u - 3.6) / 0.7) * 0.2;
    p.sq = sin(now * 1.7) * 0.02;
    p.mouth = (u > 3.4 && u < 5) || (u > 6.6 && u < 9.8) ? abs(sin(now * 7)) * 0.6 : 0;
    // Over its chart until the patient turns up, then eyes on it; shut to hear it breathe.
    p.open = 1.1 * blink(u, glad) * (1 - during(u, [5.45, 6.2]));
    p.happy = inside(u, glad) ? 1 : 0;
    p.lid = track(u, 0.45, [3, 0.1], [8.2, 0.3], [CURE_AT, 0.1]);
    p.lx = track(u, -0.2, [3, 0.6], [13.9, 0.8, 0.4]);
    p.ly = track(u, -0.8, [3, -0.1], [5.1, -0.4], [6.6, 0], [8.3, 0.4], [11.9, 0]);
    p.brow = 1;
    p.browA = track(u, -0.6, [CURE_AT, -0.1]);
    hand(p, "L", -0.9, 0.3, 0.9, 1);
    hand(p, "R", 0.9, 0.3, 0.9, 1);
    // The stethoscope held out to the patient.
    p.hLx = lerp(p.hLx, -0.45, listen);
    p.hLy = lerp(p.hLy, 0.75, listen);
    p.hLz = lerp(p.hLz, 1.8, listen);
    p.hRx = lerp(p.hRx, 1.25, explain);
    p.hRy = lerp(p.hRy, 1.35 + sin(u * 11) * 0.12, explain);
    // Waves it off.
    const wave = during(u, [13.3, 14.4], 0.2);
    p.hRx = lerp(p.hRx, 1.35 + sin(u * 13) * 0.2, wave);
    p.hRy = lerp(p.hRy, 1.45, wave);
    p.hRz = lerp(p.hRz, 0.6, wave);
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
