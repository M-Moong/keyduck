// What the character is hit with, the cat's boxing gloves, and the marks that stay for a while.
// Soft, chubby shapes from plain geometry. Each weapon's striking part is at its origin.
import {
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  LatheGeometry,
  Mesh,
  MeshPhysicalMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  type BufferGeometry,
} from "three";
import type { Weapon } from "./hit";
import { geometry } from "./scene";
import { cone, ellip, mesh, smin, smooth, sphere, type P3 } from "./sdf";

const soft = (color: string, roughness = 0.4) =>
  new MeshPhysicalMaterial({ color: new Color(color), roughness, clearcoat: 0.5, clearcoatRoughness: 0.25 });

function add(
  g: Group,
  geo: BufferGeometry,
  m: MeshPhysicalMaterial,
  pos: number[] = [0, 0, 0],
  scale: number[] = [1, 1, 1],
  rot: number[] = [0, 0, 0],
  shadow = true,
) {
  const o = new Mesh(geo, m);
  o.position.fromArray(pos);
  o.scale.fromArray(scale);
  o.rotation.set(rot[0], rot[1], rot[2]);
  o.castShadow = shadow;
  g.add(o);
  return o;
}
const ball = new SphereGeometry(1, 48, 32);
// The thrown ones are copied six times over and drawn twice (shadow too), so they get a coarser ball and share their
// materials: a duck was 68k triangles and 23 draw calls, six of them in the air 410k and 138.
const coarse = new SphereGeometry(1, 32, 20);
const speck = new SphereGeometry(1, 12, 8);

// An open palm that slaps flat: one soft piece with the fingers together and the thumb along the side, on a short
// wrist. Fingers go to +y, the thumb to +z, and the palm faces -x.
function handShape() {
  // Fingers from the thumb's side: [z, tip height].
  const fingers = [
    [0.168, 0.36],
    [0.056, 0.42],
    [-0.056, 0.39],
    [-0.165, 0.29],
  ];
  const f = (p: P3) => {
    // Barely blended with each other, so that the grooves between them stay and their edges are smooth.
    const four = fingers
      .map(([z, y]) => cone(p, [0, -0.02, z * 0.95], [-0.03, y, z * 1.08], 0.065, 0.055))
      .reduce((a, b) => smin(a, b, 0.025));
    let d = smin(ellip(p, [0, -0.07, 0], [0.105, 0.23, 0.23]), four, 0.07);
    d = smin(d, ellip(p, [-0.035, -0.12, 0.11], [0.09, 0.15, 0.12]), 0.07); // the ball of the thumb
    d = smin(d, cone(p, [-0.02, -0.15, 0.15], [-0.04, 0.12, 0.31], 0.085, 0.058), 0.045);
    return smin(d, cone([p[0] * 1.3, p[1], p[2]], [0, -0.2, 0], [0, -0.36, 0], 0.14, 0.13), 0.08);
  };
  const skin = new Color("#ffe0bd"),
    pink = new Color("#ffb09a");
  return geometry(
    mesh(
      f,
      [
        [-0.22, -0.55, -0.3],
        [0.2, 0.52, 0.42],
      ],
      0.013,
      (p, n) => {
        // Rosy on the palm side: the heel, the middle and the finger tips.
        const tips = Math.max(...fingers.map(([z, y]) => 1 - smooth(0.04, 0.13, sphere(p, [-0.05, y, z], 0))));
        const k = smooth(0.2, 0.9, -n[0]) * Math.max(tips, 1 - smooth(0.08, 0.24, sphere(p, [-0.1, -0.1, 0], 0)));
        const c = skin.clone().lerp(pink, k * 0.8);
        return { color: [c.r, c.g, c.b] };
      },
    ),
  );
}
let hand: BufferGeometry | null = null; // meshed once, shared by every copy

function palm() {
  const g = new Group();
  const skin = soft("#ffffff", 0.5);
  skin.vertexColors = true;
  add(g, (hand ??= handShape()), skin);
  add(g, new CylinderGeometry(0.135, 0.145, 0.13, 48), soft("#ff6b35"), [0, -0.39, 0], [0.82, 1, 1]);
  add(g, new CapsuleGeometry(0.115, 0.16, 10, 28), soft("#2f9469"), [0, -0.54, 0], [0.82, 1, 1]);
  return g;
}

// The toy squeaky hammer: its head lies across, the handle goes to +x.
function hammer() {
  const g = new Group();
  const red = soft("#ff4d5e"),
    yellow = soft("#ffcf4a");
  add(g, new CylinderGeometry(0.24, 0.24, 0.34, 48), red);
  for (const s of [-1, 1]) {
    add(g, new TorusGeometry(0.23, 0.065, 20, 56), red, [0, s * 0.2, 0], [1, 1, 1], [Math.PI / 2, 0, 0]);
    add(g, ball, yellow, [0, s * 0.27, 0], [0.24, 0.1, 0.24]);
  }
  add(g, new CapsuleGeometry(0.075, 0.8, 10, 28), yellow, [0.62, 0, 0], [1, 1, 1], [0, 0, Math.PI / 2]);
  add(g, ball, red, [1.08, 0, 0], [0.11, 0.11, 0.11]);
  return g;
}

let orange: MeshPhysicalMaterial | null = null; // shared by every copy
function keycap(key: BufferGeometry) {
  const g = new Group();
  add(g, key, (orange ??= soft("#ff6b35")), [0, -0.2, 0], [1.7, 1.9, 1.7]);
  return g;
}

// A chubby bath duck, looking towards +z, its middle at the origin.
let paint: Record<"yellow" | "orange" | "ink" | "shine", MeshPhysicalMaterial> | null = null;
function rubber() {
  const g = new Group();
  const { yellow, orange, ink, shine } = (paint ??= {
    yellow: soft("#ffd42e", 0.3),
    orange: soft("#ff8a2a", 0.3),
    ink: soft("#1c2a3a", 0.2),
    shine: soft("#ffffff", 0.2),
  });
  add(g, coarse, yellow, [0, -0.09, -0.02], [0.27, 0.21, 0.32]);
  add(g, coarse, yellow, [0, 0.19, 0.11], [0.21, 0.2, 0.2]);
  add(g, coarse, yellow, [0, 0.02, -0.31], [0.11, 0.1, 0.14], [-0.7, 0, 0]);
  add(g, coarse, orange, [0, 0.14, 0.31], [0.12, 0.055, 0.11]);
  for (const s of [-1, 1]) {
    add(g, coarse, yellow, [s * 0.25, -0.06, -0.04], [0.07, 0.11, 0.18], [-0.3, 0, 0]);
    // The eyes are too small to throw a shadow of their own.
    add(g, speck, ink, [s * 0.095, 0.25, 0.28], [0.038, 0.048, 0.03], [0, 0, 0], false);
    add(g, speck, shine, [s * 0.095 - 0.012, 0.268, 0.306], [0.013, 0.013, 0.008], [0, 0, 0], false);
  }
  return g;
}

// A toilet plunger: the rubber cup opens to -x, the wooden handle goes to +x.
function plunger() {
  const cup = new Group();
  const rubber = soft("#f0606c", 0.35);
  rubber.side = DoubleSide;
  const profile = [
    [0.31, 0],
    [0.29, 0.1],
    [0.22, 0.19],
    [0.1, 0.24],
    [0.07, 0.31],
    [0, 0.32],
  ].map(([x, y]) => new Vector2(x, y));
  add(cup, new LatheGeometry(profile, 48), rubber, [0, 0, 0], [1, 1, 1], [0, 0, -Math.PI / 2]);
  add(cup, new TorusGeometry(0.31, 0.045, 16, 56), rubber, [0, 0, 0], [1, 1, 1], [0, Math.PI / 2, 0]);
  const g = new Group().add(cup);
  const wood = soft("#e2a766", 0.6);
  add(g, new CapsuleGeometry(0.055, 0.85, 10, 28), wood, [0.76, 0, 0], [1, 1, 1], [0, 0, Math.PI / 2]);
  add(g, ball, wood, [1.25, 0, 0], [0.1, 0.1, 0.1]);
  return g;
}

// The hand is drawn bigger than a real one, so that it is seen against the character.
const big = (g: Group, k: number) => {
  g.scale.setScalar(k);
  return new Group().add(g);
};
export const makeWeapon = (id: Weapon, key: BufferGeometry): Group =>
  id === "hand"
    ? big(palm(), 1.4)
    : id === "hammer"
      ? hammer()
      : id === "cap"
        ? keycap(key)
        : id === "rubber"
          ? big(rubber(), 1.15)
          : big(plunger(), 1.15);

/** A boxing glove, thumb towards the middle of the body (`s` -1 left, 1 right). */
export function glove(s: number) {
  const g = new Group();
  const red = soft("#ef3b4d", 0.3);
  add(g, ball, red, [0, 0.05, 0], [0.27, 0.29, 0.25]);
  add(g, ball, red, [-s * 0.2, -0.04, 0.08], [0.11, 0.15, 0.12]);
  add(g, new CylinderGeometry(0.18, 0.2, 0.15, 48), soft("#ffffff"), [0, -0.25, 0]);
  return g;
}

/** A swelling on the head. */
export function swelling() {
  const g = new Group();
  add(g, ball, soft("#ff8c86", 0.35), [0, 0.02, 0], [0.2, 0.23, 0.2]);
  add(g, ball, soft("#ffd0c9", 0.35), [-0.06, 0.15, 0.08], [0.06, 0.07, 0.05]);
  return g;
}

/** A bruise on the body: a purple blotch with a green-yellow rim and two little stars beside it, lying in the xy plane. */
export function bruise() {
  const g = new Group();
  add(g, ball, soft("#c9a24a", 0.6), [0, 0, 0], [0.24, 0.17, 0.012]);
  add(g, ball, soft("#8a5fc4", 0.55), [0.01, 0, 0.008], [0.17, 0.115, 0.012]);
  add(g, ball, soft("#5b3a9c", 0.55), [0.02, 0.01, 0.014], [0.09, 0.06, 0.01]);
  const star = soft("#ffd24a", 0.4);
  for (const [x, y, r] of [
    [-0.2, 0.17, 0.3],
    [0.22, -0.14, -0.2],
  ]) {
    for (let i = 0; i < 2; i++) add(g, ball, star, [x, y, 0.02], [0.075, 0.02, 0.012], [0, 0, r + i * 1.0472 * 1.5]);
    add(g, ball, star, [x, y, 0.02], [0.03, 0.03, 0.012]);
  }
  return g;
}
