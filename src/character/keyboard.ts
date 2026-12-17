// The keyboard prop: a soft case with thirteen loose keycaps that can be pressed, fly off and hop back.
import {
  Euler,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type Material,
} from "three";
import { PITCH } from "./props";
import type { Pose } from "./rig";
import { geometry } from "./scene";
import { clamp, type Shape } from "./sdf";

const enum Mode {
  Home,
  Flying,
  Returning,
  Held,
}
interface Key {
  o: Mesh;
  slot: Vector3;
  y: number;
  v: number;
  down: number;
  mode: Mode;
  t: number;
  wait: number;
  p: Vector3;
  q: Quaternion;
  vel: Vector3;
  spin: Vector3;
  from: Vector3;
  fq: Quaternion;
}
const SPACE = 11;

const turn = (q: Quaternion, x: number, y: number, z: number) => q.setFromEuler(new Euler(x, y, z));

export class Keyboard {
  readonly group = new Group();
  readonly loose = new Group();
  readonly keys: Key[] = [];
  private sq = 0;
  private vs = 0;
  private last = -1;
  /** Screen edges that thrown caps bounce off, as world coordinates. */
  walls = { left: -Infinity, right: Infinity, top: Infinity };

  constructor(shapes: Record<string, Shape>) {
    const mat = (c: string) =>
      new MeshPhysicalMaterial({ color: c, roughness: 0.42, clearcoat: 0.4, clearcoatRoughness: 0.3 });
    const add = (g: BufferGeometry, m: Material, to: Group) => {
      const o = new Mesh(g, m);
      o.castShadow = o.receiveShadow = true;
      to.add(o);
      return o;
    };
    add(geometry(shapes.case), mat("#2f9469"), this.group);
    const one = geometry(shapes.key),
      space = geometry(shapes.space),
      cream = mat("#fff6e6"),
      orange = mat("#ff6b35"),
      mint = mat("#8fdcbb"),
      yellow = mat("#ffcf4a");
    const key = (x: number, row: number, g: BufferGeometry, m: Material) => {
      const o = add(g, m, this.loose);
      this.keys.push({
        o,
        slot: new Vector3(x * PITCH, 0.12, (row - 1) * PITCH),
        y: 0,
        v: 0,
        down: 0,
        mode: Mode.Home,
        t: 0,
        wait: 0,
        p: new Vector3(),
        q: new Quaternion(),
        vel: new Vector3(),
        spin: new Vector3(),
        from: new Vector3(),
        fq: new Quaternion(),
      });
    };
    for (let r = 0; r < 2; r++)
      for (let i = 0; i < 5; i++)
        key(
          i - 2,
          r,
          one,
          r === 0 && i === 0 ? orange : r === 1 && i === 4 ? mint : r === 0 && i === 4 ? yellow : cream,
        );
    key(-2, 2, one, mint);
    key(0, 2, space, cream);
    key(2, 2, one, orange);
  }

  nearest(x: number, z: number) {
    let b = 0,
      d = 9;
    this.keys.forEach((k, i) => {
      const w = i === SPACE ? Math.max(Math.abs(k.slot.x - x) - PITCH, 0) : Math.abs(k.slot.x - x),
        e = Math.hypot(w, k.slot.z - z);
      if (e < d && k.mode === Mode.Home) {
        d = e;
        b = i;
      }
    });
    return b;
  }

  press(i?: number) {
    if (i === undefined) {
      do i = (Math.random() * 13) | 0;
      while (i === this.last);
    }
    this.last = i;
    const k = this.keys[i];
    k.down = 0.07;
    k.y = -0.09;
    k.v = 0;
    this.vs -= 1.1;
  }

  // Throw a cap into the air; it comes home after `wait` seconds.
  fly(i: number, vel: Vector3, wait: number) {
    const k = this.keys[i];
    if (k.mode !== Mode.Home) return;
    k.mode = Mode.Flying;
    k.t = 0;
    k.wait = wait;
    k.p.copy(k.o.position);
    k.q.copy(k.o.quaternion);
    k.vel.copy(vel);
    k.spin.set((Math.random() - 0.5) * 22, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 22);
  }

  hold(i: number, p: Vector3, rx: number, rz: number) {
    const k = this.keys[i];
    if (k.mode !== Mode.Held) {
      k.mode = Mode.Held;
      k.t = 0;
      k.from.copy(k.o.position);
    }
    k.p.copy(p);
    turn(k.q, rx, 0, rz);
  }

  release() {
    for (const k of this.keys)
      if (k.mode === Mode.Held) {
        k.mode = Mode.Returning;
        k.t = 0;
        k.from.copy(k.o.position);
        k.fq.copy(k.o.quaternion);
      }
  }

  apply(p: Pose, dt: number) {
    const g = this.group,
      n = Math.max(1, Math.ceil(dt * 240)),
      h = dt / n;
    for (let i = 0; i < n; i++) {
      this.vs += (-900 * this.sq - 18 * this.vs) * h;
      this.sq += this.vs * h;
    }
    this.sq = clamp(this.sq, -0.2, 0.2);
    g.position.set(p.kx, p.ky, p.kz);
    g.rotation.set(p.kp, p.kw, p.kr, "YXZ");
    g.scale.set(1 - this.sq * 0.35, 1 + this.sq, (1 - this.sq * 0.35) * p.kd).multiplyScalar(p.ks);
    g.updateMatrix();
    const home = new Vector3(),
      q = g.quaternion;
    for (const k of this.keys) {
      k.o.scale.set(p.ks, p.ks, p.ks * p.kd);
      k.t += dt;
      k.down -= dt;
      for (let i = 0; i < n; i++) {
        const to = k.down > 0 ? -0.1 : 0;
        k.v += ((to - k.y) * 2600 - k.v * 34) * h;
        k.y += k.v * h;
      }
      k.y = clamp(k.y, -0.11, 0.12);
      home.copy(k.slot);
      home.y += k.y;
      home.applyMatrix4(g.matrix);
      if (k.mode === Mode.Home) {
        k.o.position.copy(home);
        k.o.quaternion.copy(q);
      } else if (k.mode === Mode.Flying) {
        k.vel.y -= 13 * dt;
        k.p.addScaledVector(k.vel, dt);
        if (k.p.y < 0.03) {
          k.p.y = 0.03;
          const fell = -k.vel.y;
          if (k.vel.y < 0) k.vel.y *= -0.5;
          // An impact slows it once; lying on the floor it is slowed by the time, at any frame rate.
          const hits = fell > 0.5 ? 1 : dt * 60;
          k.vel.x *= 0.7 ** hits;
          k.vel.z *= 0.7 ** hits;
          k.spin.multiplyScalar(0.6 ** hits);
        }
        const { left, right, top } = this.walls;
        if (k.p.x < left || k.p.x > right) {
          k.p.x = clamp(k.p.x, left, right);
          k.vel.x *= -0.75;
          k.spin.multiplyScalar(-1);
        }
        if (k.p.y > top && k.vel.y > 0) {
          k.p.y = top;
          k.vel.y *= -0.5;
        }
        const dq = turn(new Quaternion(), k.spin.x * dt, k.spin.y * dt, k.spin.z * dt);
        k.q.premultiply(dq);
        k.o.position.copy(k.p);
        k.o.quaternion.copy(k.q);
        if (k.t > k.wait) {
          k.mode = Mode.Returning;
          k.t = 0;
          k.from.copy(k.p);
          k.fq.copy(k.q);
        }
      } else if (k.mode === Mode.Returning) {
        const t = clamp(k.t / 0.34),
          e = t * t * (3 - 2 * t);
        k.o.position.lerpVectors(k.from, home, e);
        k.o.position.y += Math.sin(Math.PI * t) * 0.75;
        k.o.quaternion.copy(k.fq).slerp(q, e);
        if (t >= 1) {
          k.mode = Mode.Home;
          k.y = -0.1;
          k.v = 0;
          this.vs -= 0.6;
        }
      } else {
        const t = clamp(k.t / 0.16);
        k.o.position.lerpVectors(k.from, k.p, t);
        k.o.quaternion.slerp(k.q, 1 - 0.5 ** (dt * 60));
      }
    }
  }
}
