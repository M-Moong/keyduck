// What the character holds or wears while counting is paused.
import { BoxGeometry, Group, Matrix4, Mesh, TorusGeometry, type Object3D, type Scene } from "three";
import { CHARS, type CharId } from "./chars";
import type { MotionId } from "./motions";
import { add, ball, cyl, mat, pill } from "./rest";
import type { Character } from "./rig";
import { smooth } from "./sdf";

const M = new Matrix4();

function make() {
  const dark = mat("#47505c", 0.35),
    white = mat("#fbfbf8", 0.6),
    red = mat("#ef4a5a"),
    purple = mat("#8a7bf0"),
    glass = mat("#1c2433", 0.08, { clearcoat: 1 });
  const pad = new Group();
  add(pad, pill(0.16, 0.34), purple, [0, 0, 0], [1, 1, 0.55], [0, 0, Math.PI / 2]);
  for (const s of [-1, 1]) add(pad, ball, purple, [s * 0.24, -0.08, 0], [0.13, 0.17, 0.1]);
  add(pad, new BoxGeometry(0.15, 0.045, 0.04), white, [-0.18, 0.03, 0.09]);
  add(pad, new BoxGeometry(0.045, 0.15, 0.04), white, [-0.18, 0.03, 0.09]);
  add(pad, ball, red, [0.2, 0.07, 0.09], [0.045, 0.045, 0.03]);
  add(pad, ball, mat("#ffcf4a"), [0.13, -0.01, 0.09], [0.045, 0.045, 0.03]);

  // Its back faces us: it is looking at the screen.
  const phone = new Group();
  add(phone, pill(0.2, 0.34), mat("#ff8fb0"), [0, 0, 0], [1, 1, 0.22]);
  add(phone, pill(0.06, 0.07), dark, [-0.07, 0.2, 0.045], [1, 1, 0.4]);
  for (const y of [0.235, 0.165]) add(phone, ball, glass, [-0.07, y, 0.07], [0.03, 0.03, 0.02]);

  const bucket = new Group();
  add(bucket, cyl(0.3, 0.46, 0.22), white);
  for (let i = 0; i < 5; i++) {
    const a = (i - 2) * 0.62;
    add(bucket, pill(0.035, 0.36), red, [Math.sin(a) * 0.255, 0, Math.cos(a) * 0.255], [1, 1, 0.5]);
  }
  const corn = mat("#fff0b8", 0.8);
  for (let i = 0; i < 14; i++) {
    const a = i * 2.4,
      r = 0.05 + (i % 3) * 0.08;
    const y = 0.25 + (i % 2) * 0.05 + (0.2 - r) * 0.3;
    add(bucket, ball, corn, [Math.cos(a) * r, y, Math.sin(a) * r], [0.085, 0.075, 0.085]);
  }
  const kernel = new Mesh(ball, corn);
  kernel.scale.setScalar(0.09);

  // Pinned to the face piece by piece, so it follows each head.
  const shades = new Group();
  const pinned = (build: (g: Group) => void) => {
    const g = new Group();
    build(g);
    g.matrixAutoUpdate = false;
    shades.add(g);
    return g;
  };
  const lens = (g: Group) => {
    add(g, ball, glass, [0, 0, 0], [0.23, 0.18, 0.06]);
    add(g, new TorusGeometry(1, 0.12, 12, 48), red, [0, 0, 0.01], [0.23, 0.18, 0.2]);
    add(g, ball, white, [-0.08, 0.06, 0.06], [0.045, 0.03, 0.01]);
  };
  const lenses = [pinned(lens), pinned(lens)];
  const bridge = pinned((g) => add(g, pill(0.028, 0.3), red, [0, 0, 0], [1, 1, 1], [0, 0, Math.PI / 2]));

  const bubble = new Mesh(ball, mat("#bfe8ff", 0.05, { transparent: true, opacity: 0.65, depthWrite: false }));

  return { pad, phone, bucket, kernel, shades, lenses, bridge, bubble };
}

export class PauseProps {
  readonly root = new Group();
  private o = make();

  constructor(scene: Scene) {
    const { pad, phone, bucket, kernel, shades, bubble } = this.o;
    this.root.add(pad, phone, bucket, kernel, shades, bubble);
    this.root.visible = false;
    scene.add(this.root);
  }

  /** After the character has its pose. `t`: seconds into the motion. */
  after(id: MotionId | null, ch: Character, t: number) {
    const { pad, phone, bucket, kernel, shades, lenses, bridge, bubble } = this.o;
    const shown: Object3D[] =
      id === "game"
        ? [pad]
        : id === "phone"
          ? [phone]
          : id === "popcorn"
            ? [bucket, kernel]
            : id === "tan"
              ? [shades]
              : id === "nap" && t > 0.8
                ? [bubble]
                : [];
    this.root.visible = shown.length > 0;
    for (const o of this.root.children) o.visible = shown.includes(o);
    if (!this.root.visible) return;
    const left = ch.hand(-1),
      right = ch.hand(1);
    // Takes a moment to get it out.
    const out = Math.max(smooth(0.35, 0.7, t), 1e-3);
    if (id === "game") {
      pad.position.lerpVectors(left, right, 0.5);
      pad.position.z += 0.14;
      pad.rotation.set(-0.35, 0, (right.y - left.y) * 0.6);
      pad.scale.setScalar(out * 1.25);
    } else if (id === "phone") {
      phone.position.set(right.x - 0.04, right.y + 0.18, right.z + 0.14);
      phone.rotation.set(-0.15, -0.3, -0.12);
      phone.scale.setScalar(out);
    } else if (id === "popcorn") {
      bucket.position.set(left.x + 0.2, left.y + 0.02, left.z + 0.18);
      bucket.scale.setScalar(out);
      kernel.visible = t % 1.8 < 0.55 && t > 0.7;
      kernel.position.set(right.x, right.y + 0.05, right.z + 0.18);
    } else if (id === "tan") {
      const { eye } = CHARS[ch.id as CharId];
      const pin = (o: Group, x: number) => {
        ch.surface(x, eye.y, o.matrix);
        o.matrix.multiply(M.makeTranslation(0, 0, 0.12)).multiply(M.makeScale(out, out, out));
        o.matrixWorldNeedsUpdate = true;
      };
      pin(lenses[0], -eye.x);
      pin(lenses[1], eye.x);
      pin(bridge, 0);
    } else {
      // The bubble grows with each breath out and pops.
      const k = (t % 3) / 3;
      bubble.position.copy(ch.bodyPoint(0.2, 0.75, 1.35));
      bubble.scale.setScalar(0.06 + (k < 0.9 ? k * 0.22 : 1e-3));
    }
  }
}
