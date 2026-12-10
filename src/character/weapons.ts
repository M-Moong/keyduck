// What the character is hit with, the cat's boxing gloves, and the marks that stay for a while.
// Soft, chubby shapes from plain geometry. Each weapon's striking part is at its origin.
import {
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  SphereGeometry,
  TorusGeometry,
  type BufferGeometry,
} from "three";
import type { Weapon } from "./hit";

const soft = (color: string, roughness = 0.4) =>
  new MeshPhysicalMaterial({ color: new Color(color), roughness, clearcoat: 0.5, clearcoatRoughness: 0.25 });

function add(
  g: Group,
  geo: BufferGeometry,
  m: MeshPhysicalMaterial,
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
const ball = new SphereGeometry(1, 24, 18);

// An open palm that slaps flat: four fingers up and a thumb out, a puffy cuff behind. The palm faces -x.
function palm() {
  const g = new Group();
  const skin = soft("#ffe3c4", 0.5),
    pad = soft("#ffb9a0", 0.5);
  add(g, ball, skin, [0, -0.04, 0], [0.13, 0.3, 0.27]);
  add(g, ball, pad, [-0.1, -0.06, 0], [0.04, 0.17, 0.17]);
  [
    [-0.21, 0.32, 0.3],
    [-0.07, 0.4, 0.36],
    [0.07, 0.4, 0.36],
    [0.21, 0.32, 0.3],
  ].forEach(([z, y, h], i) => {
    add(g, new CapsuleGeometry(0.055, h, 6, 12), skin, [0, 0.1 + y / 2, z], [1, 1, 1], [-(z * 0.9), 0, 0]);
    add(g, ball, pad, [-0.05, 0.1 + y * 0.5 + (i % 3 === 0 ? 0 : 0.03), z], [0.012, 0.05, 0.035]);
  });
  add(g, new CapsuleGeometry(0.065, 0.22, 6, 12), skin, [0, -0.02, 0.34], [1, 1, 1], [-1.0, 0, 0]);
  add(g, new CylinderGeometry(0.2, 0.2, 0.17, 24), soft("#ff6b35"), [0.3, -0.04, 0], [1, 1, 0.9], [0, 0, Math.PI / 2]);
  add(g, new CapsuleGeometry(0.13, 0.4, 6, 14), soft("#2f9469"), [0.62, -0.04, 0], [1, 1, 1], [0, 0, Math.PI / 2]);
  return g;
}

// A clenched fist: a round block, four finger knuckles in a row at the front, the thumb folded over them. Knuckles to -x.
function fist() {
  const g = new Group();
  const skin = soft("#ffd9b3", 0.5),
    crease = soft("#e8a37a", 0.5);
  add(g, ball, skin, [0.02, 0, 0], [0.27, 0.27, 0.3]);
  for (let i = 0; i < 4; i++) {
    const z = -0.2 + i * 0.133;
    add(g, ball, skin, [-0.2, 0.1, z], [0.12, 0.1, 0.075]); // knuckle
    add(g, ball, crease, [-0.255, 0.0, z], [0.03, 0.12, 0.06]); // the curled finger's seam
    add(g, ball, skin, [-0.2, -0.1, z], [0.1, 0.09, 0.07]); // finger tip
  }
  add(g, new CapsuleGeometry(0.075, 0.3, 6, 12), skin, [-0.2, -0.17, 0], [1, 1, 1], [Math.PI / 2, 0, 0]);
  add(g, new CylinderGeometry(0.2, 0.2, 0.17, 24), soft("#ff6b35"), [0.34, 0, 0], [1, 1, 0.9], [0, 0, Math.PI / 2]);
  add(g, new CapsuleGeometry(0.13, 0.4, 6, 14), soft("#2f9469"), [0.66, 0, 0], [1, 1, 1], [0, 0, Math.PI / 2]);
  return g;
}

// The toy squeaky hammer: its head lies across, the handle goes to +x.
function hammer() {
  const g = new Group();
  const red = soft("#ff4d5e"),
    yellow = soft("#ffcf4a");
  add(g, new CylinderGeometry(0.24, 0.24, 0.34, 28), red);
  for (const s of [-1, 1]) {
    add(g, new TorusGeometry(0.23, 0.065, 12, 28), red, [0, s * 0.2, 0], [1, 1, 1], [Math.PI / 2, 0, 0]);
    add(g, ball, yellow, [0, s * 0.27, 0], [0.24, 0.1, 0.24]);
  }
  add(g, new CapsuleGeometry(0.075, 0.8, 6, 14), yellow, [0.62, 0, 0], [1, 1, 1], [0, 0, Math.PI / 2]);
  add(g, ball, red, [1.08, 0, 0], [0.11, 0.11, 0.11]);
  return g;
}

function keycap(key: BufferGeometry) {
  const g = new Group();
  add(g, key, soft("#ff6b35"), [0, -0.2, 0], [1.7, 1.9, 1.7]);
  return g;
}

// A fish as long as the character is wide, held by its tail towards +x.
function fish() {
  const g = new Group();
  const blue = soft("#5fb4ec", 0.3),
    pale = soft("#e8f7ff", 0.3),
    ink = soft("#1c2a3a", 0.2),
    pink = soft("#ff9db0");
  add(g, ball, blue, [0.05, 0, 0], [0.62, 0.3, 0.19]);
  add(g, ball, pale, [0, -0.08, 0], [0.55, 0.23, 0.2]);
  add(g, ball, blue, [0.62, 0, 0], [0.2, 0.09, 0.08]);
  for (const s of [-1, 1]) add(g, ball, blue, [0.86, s * 0.15, 0], [0.22, 0.1, 0.06], [0, 0, s * 0.65]);
  add(g, ball, blue, [0.12, 0.31, 0], [0.18, 0.1, 0.05], [0, 0, -0.35]);
  for (const s of [-1, 1]) {
    add(g, ball, pale, [-0.32, 0.07, s * 0.15], [0.095, 0.095, 0.055]);
    add(g, ball, ink, [-0.33, 0.07, s * 0.19], [0.05, 0.055, 0.035]);
  }
  add(g, ball, pink, [-0.55, -0.07, 0], [0.09, 0.055, 0.11]);
  return g;
}

// The hands are drawn bigger than a real one, so that they are seen against the character.
const big = (g: Group, k: number) => {
  g.scale.setScalar(k);
  return new Group().add(g);
};
export const makeWeapon = (id: Weapon, key: BufferGeometry): Group =>
  id === "hand"
    ? big(palm(), 1.4)
    : id === "fist"
      ? big(fist(), 1.4)
      : id === "hammer"
        ? hammer()
        : id === "cap"
          ? keycap(key)
          : fish();

/** A boxing glove, thumb towards the middle of the body (`s` -1 left, 1 right). */
export function glove(s: number) {
  const g = new Group();
  const red = soft("#ef3b4d", 0.3);
  add(g, ball, red, [0, 0.05, 0], [0.27, 0.29, 0.25]);
  add(g, ball, red, [-s * 0.2, -0.04, 0.08], [0.11, 0.15, 0.12]);
  add(g, new CylinderGeometry(0.18, 0.2, 0.15, 24), soft("#ffffff"), [0, -0.25, 0]);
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
