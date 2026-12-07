// Small pooled particles: dust, sweat, stars, confetti and Zs.
import {
  InstancedMesh,
  Matrix4,
  Vector3,
  Quaternion,
  Euler,
  Color,
  SphereGeometry,
  ExtrudeGeometry,
  Shape as Outline,
  type BufferGeometry,
  type Material,
  type MeshPhysicalMaterialParameters,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Group,
  type Scene,
  DynamicDrawUsage,
} from "three";
import { geometry } from "./scene";
import type { Shape } from "./sdf";

interface Particle {
  p: Vector3;
  v: Vector3;
  life: number;
  t: number;
  g: number;
  drag: number;
  s: number;
  grow: number;
  sx: number;
  sz: number;
  rx: number;
  rz: number;
  floor: boolean;
  sway: number;
}
const still = (): Particle => ({
  p: new Vector3(),
  v: new Vector3(),
  life: 0,
  t: 0,
  g: 0,
  drag: 0,
  s: 1,
  grow: 0,
  sx: 0,
  sz: 0,
  rx: 0,
  rz: 0,
  floor: false,
  sway: 0,
});

class Pool {
  private m: InstancedMesh;
  private a: Particle[];
  private i = 0;
  private n = 0;

  constructor(parent: Group, geo: BufferGeometry, mat: Material, n: number) {
    this.m = new InstancedMesh(geo, mat, n);
    this.m.frustumCulled = false;
    this.m.castShadow = false;
    this.m.instanceMatrix.setUsage(DynamicDrawUsage);
    for (let i = 0; i < n; i++) this.m.setColorAt(i, new Color("#fff"));
    this.a = Array.from({ length: n }, still);
    parent.add(this.m);
  }

  add(o: Partial<Particle>, colour?: string) {
    const slot = this.i;
    this.i = (this.i + 1) % this.a.length;
    Object.assign(this.a[slot], still(), o);
    if (colour) {
      this.m.setColorAt(slot, new Color(colour));
      this.m.instanceColor!.needsUpdate = true;
    }
  }

  step(dt: number) {
    let n = 0;
    const M = new Matrix4(),
      q = new Quaternion(),
      e = new Euler(),
      s = new Vector3();
    this.a.forEach((p, i) => {
      if (p.life > 0) {
        p.t += dt;
        if (p.t >= p.life) p.life = 0;
        p.v.y -= p.g * dt;
        p.v.multiplyScalar(Math.exp(-p.drag * dt));
        p.p.addScaledVector(p.v, dt);
        if (p.sway) p.p.x += Math.sin(p.t * 5 + i) * p.sway * dt;
        if (p.floor && p.p.y < 0.03) {
          p.p.y = 0.03;
          p.v.set(0, 0, 0);
          p.sx = p.sz = 0;
          p.rx = Math.PI / 2;
        }
        p.rx += p.sx * dt;
        p.rz += p.sz * dt;
      }
      if (p.life > 0) {
        n++;
        const u = p.t / p.life,
          k = p.s * Math.min(1, u * 9) * (1 + p.grow * u) * (u > 0.6 ? 1 - (u - 0.6) / 0.4 : 1);
        M.compose(p.p, q.setFromEuler(e.set(p.rx, 0, p.rz)), s.setScalar(Math.max(k, 1e-4)));
      } else M.makeScale(0, 0, 0);
      if (n || this.n) this.m.setMatrixAt(i, M);
    });
    if (n || this.n) this.m.instanceMatrix.needsUpdate = true;
    this.n = n;
    this.m.visible = n > 0;
    return n;
  }
}
const V = (x: number, y: number, z: number) => new Vector3(x, y, z),
  rnd = (a = 1) => (Math.random() - 0.5) * 2 * a;

export class Fx {
  private puff: Pool;
  private drop: Pool;
  private star: Pool;
  private conf: Pool;
  private zz: Pool;
  /** Reduced motion: no particles except the sleeping Zs. */
  calm = false;

  constructor(scene: Scene, shapes: Record<string, Shape>) {
    const g = new Group();
    scene.add(g);
    const soft = (c: string, o: MeshPhysicalMaterialParameters = {}) =>
      new MeshPhysicalMaterial({ color: c, roughness: 0.6, ...o });
    this.puff = new Pool(
      g,
      new SphereGeometry(1, 16, 12),
      soft("#ffffff", { emissive: "#ffffff", emissiveIntensity: 0.25, transparent: true, opacity: 0.6, depthWrite: false }),
      48,
    );
    this.drop = new Pool(
      g,
      geometry(shapes.drop),
      soft("#6fc8ff", { roughness: 0.1, clearcoat: 1, emissive: "#3aa8f0", emissiveIntensity: 0.25 }),
      32,
    );
    const st = new Outline();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 0.48 : 1,
        a = (i * Math.PI) / 5 + Math.PI / 2;
      st[i ? "lineTo" : "moveTo"](Math.cos(a) * r, Math.sin(a) * r);
    }
    this.star = new Pool(
      g,
      new ExtrudeGeometry(st, { depth: 0.2, bevelSize: 0.18, bevelThickness: 0.18, bevelSegments: 4, curveSegments: 2 }),
      new MeshStandardMaterial({ color: "#fff", roughness: 0.4, emissive: "#ffb300", emissiveIntensity: 0.35 }),
      36,
    );
    this.conf = new Pool(g, geometry(shapes.confetti), new MeshStandardMaterial({ color: "#fff", roughness: 0.45 }), 110);
    this.zz = new Pool(g, geometry(shapes.z), soft("#2c8a5f"), 8);
  }

  dust(x: number, y: number, z: number, n = 5, k = 1) {
    if (this.calm) return;
    const r = n > 5 ? 0.75 : 0.28;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + rnd(0.4);
      this.puff.add({
        p: V(x + Math.cos(a) * r, y + 0.06, z + Math.sin(a) * r * 0.5),
        v: V(Math.cos(a) * 1.6 * k, 0.5 + Math.random() * 0.5, Math.sin(a) * 1.2 * k),
        drag: 4,
        life: 0.36 + Math.random() * 0.2,
        s: 0.07 * k + Math.random() * 0.06,
        grow: 1,
      });
    }
  }

  hit(x: number, y: number, z: number, n = 3) {
    if (this.calm) return;
    for (let i = 0; i < n; i++)
      this.star.add(
        {
          p: V(x, y, z),
          v: V(Math.sign(x) * (0.8 + Math.random() * 2.2), 1.4 + Math.random() * 1.8, 0.4 + Math.random() * 1.6),
          g: 8,
          drag: 1,
          life: 0.5,
          s: 0.07 + Math.random() * 0.06,
          sz: rnd(9),
        },
        ["#ffd24a", "#ff7a3d", "#ffffff"][i % 3],
      );
  }

  sweat(p: Vector3, k = 1) {
    if (this.calm) return;
    const s = Math.random() < 0.5 ? -1 : 1;
    this.drop.add({
      p: V(p.x + s * (0.5 + Math.random() * 0.2), p.y, p.z + 0.3),
      v: V(s * (0.8 + Math.random()) * k, 1.6 * k + Math.random(), 0.3),
      g: 7,
      life: 0.65,
      s: 0.6 + Math.random() * 0.4,
      rz: -s * 0.6,
    });
  }

  breath(p: Vector3) {
    if (this.calm) return;
    for (const s of [-1, 1])
      for (const k of [1, 0.65])
        this.puff.add({
          p: p.clone().add(V(s * 0.42, 0, 0)),
          v: V(s * (1.5 * k + 0.4), -0.1 + k * 0.3, 0.5),
          drag: 2.6,
          life: 0.5,
          s: 0.08 * k,
          grow: 1.3,
        });
  }

  snore(p: Vector3) {
    this.zz.add({ p: p.clone(), v: V(0.22, 0.42, 0.1), life: 2.6, s: 0.8, grow: 0.9, sway: 0.25, rz: -0.15 });
  }

  party(n: number) {
    if (this.calm) return;
    const c = ["#f0622f", "#ffc63c", "#39b27c", "#8fdcbb", "#ffffff", "#ff8fb0"];
    for (let i = 0; i < n; i++) {
      const s = i % 2 ? 1 : -1;
      this.conf.add(
        {
          p: V(s * 1.9, 0.3, rnd(0.8) - 0.2),
          v: V(-s * (0.6 + Math.random() * 2.6), 5 + Math.random() * 4, rnd(1.5)),
          g: 6,
          drag: 0.9,
          life: 2.4 + Math.random(),
          s: 0.6 + Math.random() * 0.5,
          sx: rnd(11),
          sz: rnd(9),
          sway: 1,
          floor: true,
        },
        c[i % 6],
      );
    }
  }

  /** Advances everything and tells whether something is still in the air. */
  step(dt: number) {
    this.zz.step(dt);
    return [this.puff, this.drop, this.star, this.conf].reduce((n, pool) => n + pool.step(dt), 0) > 0;
  }
}
