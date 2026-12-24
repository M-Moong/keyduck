// The hat a character wears: it rides the head, hops as the body jumps, rattles near a full gauge, flies off at a
// critical and comes back, and is taken off while something else is where it goes. With reduced motion it only rides.
import { Box3, Matrix4, Mesh, Quaternion, Vector3 } from "three";
import type { BodyId } from "./chars";
import { BOW_N, bowPoint, hatModel, ORIGIN, TILT } from "./hats";
import type { HatId } from "./look";
import { clamp, smooth } from "./sdf";

const TOSS_S = 1.8;
const HOLD_S = 0.35; // off at least this long, so that it does not flicker on and off
const DOFF_S = 0.2;
/** How far the cat's ears lie out to the sides to make room. */
const EARS: Record<HatId, number> = {
  sprout: 0,
  egg: -0.8,
  tangerine: -0.3,
  beanie: -0.75,
  hardhat: -0.75,
  straw: -0.75,
  rubberduck: -0.3,
  crown: -0.55,
  bow: 0,
};

const P = new Vector3(),
  S = new Vector3(),
  Q = new Quaternion(),
  SPIN = new Quaternion(),
  X = new Vector3(1, 0, 0),
  Z = new Vector3(0, 0, 1),
  ONE = new Vector3(1, 1, 1),
  R = new Matrix4();

export class Hat {
  /** Drawn here: `matrix` is set by `place`. */
  readonly g;
  /** Where on the body it is pinned, and the way it faces there if not as the top does. */
  readonly anchor: Vector3;
  readonly normal?: Vector3;
  /** Where it sits when nothing moves it, in the character's space. */
  readonly seat = new Matrix4();
  /** 1 on the head, 0 taken off. */
  worn = 1;
  calm = false;
  /** 0 to 1: how much it rattles, near a full gauge. */
  rattle = 0;
  /** Raised by this much to rest on the floor rather than in it. */
  ground = 0;
  /** Points round it, in its own frame: what is looked at for something in its way. */
  readonly points: Vector3[];
  /** How far above the head it reaches. */
  private readonly tall: number;
  private hold = 0;
  private side = 1;
  private lift = 0;
  private fall = 0; // its speed up and down
  private time = 0;
  private tossed = TOSS_S;
  private dir = 1;
  private from: { p: Vector3; q: Quaternion } | null = null;

  constructor(
    readonly id: HatId,
    body: BodyId,
  ) {
    this.g = hatModel(body, id);
    this.g.matrixAutoUpdate = false;
    this.anchor = id === "bow" ? bowPoint(body) : ORIGIN;
    if (id === "bow") this.normal = BOW_N;
    const box = new Box3();
    for (const o of this.g.children) {
      (o as Mesh).geometry.computeBoundingBox();
      box.union((o as Mesh).geometry.boundingBox!);
    }
    const c = box.getCenter(new Vector3()),
      r = box.getSize(new Vector3()).multiplyScalar(0.5);
    // What lies in the dish is inside the head: from the rim up.
    const low = id === "bow" ? box.min.y : Math.max(box.min.y, 0);
    const ring = (k: number, y: number) =>
      Array.from({ length: 8 }, (_, i) => {
        const a = (i * Math.PI) / 4;
        return new Vector3(c.x + Math.cos(a) * r.x * k, y, c.z + Math.sin(a) * r.z * k);
      });
    this.points = [...ring(1, low), ...ring(0.6, (low + box.max.y) / 2), new Vector3(c.x, box.max.y, c.z)];
    this.tall = id === "bow" ? 0 : Math.max(0, box.max.y);
  }

  get ears() {
    return EARS[this.id] * this.worn;
  }

  get height() {
    return this.tall * this.worn;
  }

  /** A critical: it flies off towards `dir` and comes back. */
  knock(dir: number) {
    if (this.calm) return;
    this.tossed = 0;
    this.dir = dir;
    this.from = null;
  }

  /** Something is where it goes (the keyboard, the floor, the edge of the screen): it comes off until that has passed. */
  block() {
    if (this.tossed < TOSS_S * 0.65) return; // flying, it is in nothing's way
    if (this.worn === 1) this.side = Math.random() < 0.5 ? -1 : 1;
    this.hold = HOLD_S;
  }

  /** `ay`: how hard the body is thrown up along itself. */
  step(ay: number, dt: number) {
    this.time += dt;
    this.tossed += dt;
    this.hold -= dt;
    const to = this.hold > 0 ? 0 : 1;
    this.worn = this.calm ? to : clamp(this.worn + Math.sign(to - this.worn) * (dt / DOFF_S));
    if (this.calm) {
      this.lift = this.fall = 0;
      return;
    }
    // Loose on the head: as the body falls away under it, it floats, then settles with a little bounce.
    for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 1 / 240) {
      const h = Math.min(left, 1 / 240);
      this.fall += (-ay * 1.2 - 400 * this.lift - 14 * this.fall) * h;
      this.lift += this.fall * h;
      if (this.lift < 0) {
        this.lift = 0;
        this.fall *= -0.3;
      } else if (this.lift > 0.22) {
        this.lift = 0.22;
        this.fall = Math.min(this.fall, 0);
      }
    }
  }

  /** `head`: the matrix of the body at `anchor`, in the character's space. */
  place(head: Matrix4) {
    const seat = this.seat.copy(head);
    if (!this.normal) seat.multiply(R.makeRotationX(TILT));
    this.g.visible = this.worn > 0.02;
    const m = this.g.matrix.copy(seat);
    const k = smooth(0, 1, this.worn);
    const hop = this.lift + Math.abs(Math.sin(this.time * 13)) * 0.09 * this.rattle;
    if (hop) m.multiply(R.makeTranslation(0, hop, 0));
    if (this.rattle) m.multiply(R.makeRotationZ(Math.sin(this.time * 9.5) * 0.09 * this.rattle));
    if (this.tossed < TOSS_S) {
      const u = this.tossed / TOSS_S;
      m.decompose(P, Q, S);
      this.from ??= { p: P.clone(), q: Q.clone() };
      const arc = Math.sin(Math.PI * u) ** 0.6, // off with a jerk
        back = smooth(0.65, 1, u); // the same 0.65 as in block()
      SPIN.setFromAxisAngle(Z, -this.dir * Math.PI * 2 * smooth(0, 0.9, u));
      const p = this.from.p.clone();
      p.x += this.dir * 0.75 * arc;
      p.y += 0.8 * arc;
      // In the air it keeps its own shape; back on the head it gives with it again.
      m.compose(p.lerp(P, back), SPIN.multiply(this.from.q).slerp(Q, back), S.lerp(ONE, 1 - back));
    }
    const e = m.elements;
    e[12] += this.side * 0.5 * (1 - k);
    e[13] += 0.3 * (1 - k) + this.ground;
    if (k < 1) m.multiply(R.makeScale(k || 1e-3, k || 1e-3, k || 1e-3));
    // Leaning away as it goes and comes.
    if (k < 1) m.multiply(R.makeRotationAxis(X, -0.6 * (1 - k)));
    this.g.matrixWorldNeedsUpdate = true;
  }
}
