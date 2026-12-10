// The petting hand: a soft, chubby glove in the same scene as the character, so that it has the same light and
// shadow. It sits exactly where the pointer is, hovers over the character and lies on it while the button is down.
import {
  CapsuleGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  SphereGeometry,
  Vector3,
  type Camera,
  type Scene,
} from "three";

const { exp, max, min, sin } = Math;
const HOVER = 0.75; // how far in front of the character it floats
const TOUCH = 0.1; // and how far when it lies on it
const white = new MeshPhysicalMaterial({ color: "#ffffff", roughness: 0.55, clearcoat: 0.4, clearcoatRoughness: 0.3 });
const cuff = new MeshPhysicalMaterial({ color: "#ff6b35", roughness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.25 });
const ball = new SphereGeometry(1, 48, 32);

function part(parent: Group, geo: Mesh["geometry"], m: MeshPhysicalMaterial, pos: number[], scale = [1, 1, 1]) {
  const o = new Mesh(geo, m);
  o.position.fromArray(pos);
  o.scale.fromArray(scale);
  o.castShadow = true;
  parent.add(o);
  return o;
}

export class PetHand {
  readonly root = new Group();
  private pose = new Group(); // lift, tilt and lean
  private fingers: { a: Group; b: Group }[] = [];
  private thumb = new Group();
  private scale = 0;
  private press = 0;
  private lean = 0;
  private curl = 0;
  private clock = 0;
  /** Pointer in canvas pixels, and whether it is within the panel. */
  px = 0;
  py = 0;
  inside = false;
  down = false;
  /** Whether the tool is the petting hand at all, and whether it is a time for it. */
  on = false;
  private last: { px: number; py: number } | null = null;
  private v = new Vector3();
  private o = new Vector3();
  private d = new Vector3();
  private dir = new Vector3();

  constructor(scene: Scene) {
    this.root.visible = false;
    this.root.add(this.pose);
    part(this.pose, ball, white, [0, 0, 0], [0.29, 0.27, 0.15]);
    [
      [-0.19, 0.3],
      [-0.065, 0.36],
      [0.065, 0.36],
      [0.19, 0.3],
    ].forEach(([x, h]) => {
      const a = new Group();
      a.position.set(x, 0.2, 0);
      const b = new Group();
      b.position.y = h * 0.6;
      part(a, new CapsuleGeometry(0.085, h * 0.55, 10, 24), white, [0, h * 0.28, 0]);
      part(b, new CapsuleGeometry(0.078, h * 0.4, 10, 24), white, [0, h * 0.22, 0]);
      a.add(b);
      this.pose.add(a);
      this.fingers.push({ a, b });
    });
    this.thumb.position.set(0.24, -0.03, 0.01);
    part(this.thumb, new CapsuleGeometry(0.09, 0.2, 10, 24), white, [0, 0.14, 0]);
    this.pose.add(this.thumb);
    part(this.pose, new CylinderGeometry(0.2, 0.22, 0.2, 48), cuff, [0, -0.3, 0]);
    part(this.pose, new CapsuleGeometry(0.15, 0.45, 10, 28), white, [0, -0.62, 0]);
    this.root.matrixAutoUpdate = false;
    scene.add(this.root);
  }

  /** Where the pointer is, in canvas pixels. */
  point(px: number, py: number, inside: boolean) {
    this.px = px;
    this.py = py;
    this.inside = inside;
  }

  get shown() {
    return this.root.visible;
  }

  /**
   * Places the hand. `depth` is the distance along the camera's axis of whatever is under the pointer;
   * the hand moves along the pointer's ray, so that it is always exactly under the pointer.
   * `calm`: no easing, no bend.
   */
  step(dt: number, cam: Camera, width: number, height: number, depth: number, calm: boolean, speed: number) {
    const want = this.on && this.inside;
    this.scale += ((want ? 1 : 0) - this.scale) * (calm ? 1 : 1 - exp(-dt * 14));
    this.root.visible = this.scale > 0.02;
    if (!this.root.visible) {
      this.last = null;
      return;
    }
    this.clock += dt;
    // The ray through the pointer.
    this.v.set((this.px / width) * 2 - 1, 1 - (this.py / height) * 2, 0.5).unproject(cam);
    this.o.copy(cam.position);
    this.dir.copy(this.v).sub(this.o).normalize();
    cam.getWorldDirection(this.d);
    const t = depth / max(0.2, this.dir.dot(this.d));
    // Height above the character: floating, or lying on it.
    this.press += ((this.down ? 1 : 0) - this.press) * (calm ? 1 : 1 - exp(-dt * 16));
    const lift = HOVER + (TOUCH - HOVER) * this.press;
    // The pointer's speed, in px a second, makes it lean and its fingers trail.
    const vx = this.last ? (this.px - this.last.px) / max(dt, 1e-3) : 0;
    this.last = { px: this.px, py: this.py };
    this.lean += (max(-1, min(1, vx / 900)) - this.lean) * (1 - exp(-dt * 10));
    this.curl += ((this.down ? 0.55 + min(1, speed) * 0.3 : 0.2) - this.curl) * (calm ? 1 : 1 - exp(-dt * 12));
    this.root.position.copy(this.o).addScaledVector(this.dir, t - lift);
    const k = this.scale;
    // Tilt: fingers lean away from the viewer, flat on the character when pressed.
    this.pose.rotation.set(-0.5 - this.press * 0.5, 0, calm ? 0 : -this.lean * 0.35);
    const size = 1.05 * k * (1 - this.press * 0.04);
    this.pose.scale.set(size * (1 + this.press * 0.06), size * (1 - this.press * 0.05), size);
    const wob = calm ? 0 : sin(this.clock * (this.down ? 14 : 2.2));
    this.fingers.forEach(({ a, b }, i) => {
      const trail = -this.lean * (0.25 + i * 0.05) * (calm ? 0 : 1);
      a.rotation.set(-this.curl * 0.55 - wob * 0.04 * speed, 0, trail);
      b.rotation.set(-this.curl * 0.9 - wob * 0.06 * speed * (i % 2 ? 1 : -1), 0, trail * 1.4);
    });
    this.thumb.rotation.set(-this.curl * 0.3, 0, -0.9 + this.press * 0.2);
    this.root.updateMatrix();
  }
}
