// Small pooled particles: dust, sweat, stars, confetti, hearts and Zs.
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
  Mesh,
  TorusGeometry,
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

/** A chubby five-pointed star of radius 1. */
export function starGeometry() {
  const st = new Outline();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.48 : 1,
      a = (i * Math.PI) / 5 + Math.PI / 2;
    st[i ? "lineTo" : "moveTo"](Math.cos(a) * r, Math.sin(a) * r);
  }
  return new ExtrudeGeometry(st, {
    depth: 0.2,
    bevelSize: 0.18,
    bevelThickness: 0.18,
    bevelSegments: 8,
    curveSegments: 2,
  });
}
function heartGeometry() {
  const h = new Outline();
  h.moveTo(0, -0.9);
  h.bezierCurveTo(-1.5, 0.1, -0.8, 1.2, 0, 0.45);
  h.bezierCurveTo(0.8, 1.2, 1.5, 0.1, 0, -0.9);
  return new ExtrudeGeometry(h, {
    depth: 0.2,
    bevelSize: 0.16,
    bevelThickness: 0.2,
    bevelSegments: 8,
    curveSegments: 24,
  });
}

/** A rounded cross, about 1 across: the sign of getting better. */
function plusGeometry() {
  const c = new Outline();
  const a = 0.32;
  [
    [-a, 1],
    [a, 1],
    [a, a],
    [1, a],
    [1, -a],
    [a, -a],
    [a, -1],
    [-a, -1],
    [-a, -a],
    [-1, -a],
    [-1, a],
    [-a, a],
  ].forEach(([x, y], i) => c[i ? "lineTo" : "moveTo"](x, y));
  return new ExtrudeGeometry(c, { depth: 0.2, bevelSize: 0.12, bevelThickness: 0.14, bevelSegments: 6 });
}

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

  add(o: Partial<Particle>, colour = "#fff") {
    const slot = this.i;
    this.i = (this.i + 1) % this.a.length;
    Object.assign(this.a[slot], still(), o);
    this.m.setColorAt(slot, new Color(colour));
    this.m.instanceColor!.needsUpdate = true;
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
  private heart: Pool;
  private plus: Pool;
  /** Everything the particles are drawn with. */
  readonly group = new Group();
  private soul = new Group();
  private haunted = false;
  /** Reduced motion: no particles except the sleeping Zs. */
  calm = false;

  constructor(scene: Scene, shapes: Record<string, Shape>) {
    const g = this.group;
    scene.add(g);
    const soft = (c: string, o: MeshPhysicalMaterialParameters = {}) =>
      new MeshPhysicalMaterial({ color: c, roughness: 0.6, ...o });
    this.puff = new Pool(
      g,
      new SphereGeometry(1, 28, 20),
      soft("#ffffff", {
        emissive: "#ffffff",
        emissiveIntensity: 0.25,
        transparent: true,
        opacity: 0.6,
        depthWrite: false,
      }),
      80,
    );
    this.drop = new Pool(
      g,
      geometry(shapes.drop),
      soft("#6fc8ff", { roughness: 0.1, clearcoat: 1, emissive: "#3aa8f0", emissiveIntensity: 0.25 }),
      32,
    );
    this.star = new Pool(
      g,
      starGeometry(),
      new MeshStandardMaterial({ color: "#fff", roughness: 0.4, emissive: "#ffb300", emissiveIntensity: 0.35 }),
      36,
    );
    this.conf = new Pool(
      g,
      geometry(shapes.confetti),
      new MeshStandardMaterial({ color: "#fff", roughness: 0.45 }),
      110,
    );
    this.zz = new Pool(g, geometry(shapes.z), soft("#2c8a5f"), 8);
    this.heart = new Pool(
      g,
      heartGeometry(),
      soft("#ff5d84", { roughness: 0.3, clearcoat: 1, emissive: "#ff2d62", emissiveIntensity: 0.2 }),
      16,
    );
    this.plus = new Pool(
      g,
      plusGeometry(),
      soft("#35c977", { roughness: 0.3, emissive: "#17a356", emissiveIntensity: 0.35 }),
      24,
    );
    const ink = new MeshStandardMaterial({ color: "#3b4a5c", roughness: 0.5 });
    const add = (geo: BufferGeometry, m: Material, x = 0, y = 0, z = 0, sx = 1, sy = 1) => {
      const o = new Mesh(geo, m);
      o.position.set(x, y, z);
      o.scale.set(sx, sy, 1);
      this.soul.add(o);
      return o;
    };
    add(
      geometry(shapes.ghost),
      soft("#f4fbff", {
        roughness: 0.3,
        emissive: "#cfeaff",
        emissiveIntensity: 0.45,
        transparent: true,
        opacity: 0.9,
      }),
    );
    for (const s of [-1, 1]) add(new SphereGeometry(0.036, 24, 16), ink, s * 0.1, 0.15, 0.215, 1, 1.4);
    add(new SphereGeometry(0.035, 24, 16), ink, 0, 0.045, 0.235, 1, 1.2);
    const halo = soft("#ffd24a", { emissive: "#ffb300", emissiveIntensity: 0.5 });
    add(new TorusGeometry(0.17, 0.026, 16, 56), halo, 0, 0.52, 0).rotation.x = 1.25;
    this.soul.visible = false;
    g.add(this.soul);
  }

  /** The soul, for this frame only. `size` 0 to 1; `lean` turns its tail back towards the body. */
  ghost(p: Vector3, size: number, lean: number, stretch = 1) {
    this.haunted = size > 0.02;
    this.soul.position.copy(p);
    this.soul.rotation.z = lean;
    this.soul.scale.set(size / Math.sqrt(stretch), size * stretch, size);
  }

  /** Rising puffs: white steam, or smoke in a darker colour. */
  steam(p: Vector3, k = 1, side = 0, colour?: string) {
    if (this.calm) return;
    this.puff.add(
      {
        p: V(p.x + rnd(0.1), p.y, p.z + rnd(0.1)),
        v: V(
          side * (2 + Math.random() * 0.8) * k + rnd(0.15),
          side ? 0.5 + rnd(0.2) : 1.3 + Math.random() * 0.5,
          rnd(0.15),
        ),
        drag: side ? 2.6 : 0.9,
        g: side ? -1.6 : 0,
        life: 0.75 + Math.random() * 0.25,
        s: (0.09 + Math.random() * 0.05) * k,
        grow: 1.4,
        sway: 0.3,
      },
      colour,
    );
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

  /** Water thrown up at one side. */
  spray(x: number, y: number, z: number, side: number) {
    if (this.calm) return;
    for (let i = 0; i < 4; i++)
      this.drop.add({
        p: V(x, y, z + rnd(0.3)),
        v: V(side * (0.6 + Math.random() * 1.3), 1.8 + Math.random() * 1.6, rnd(0.5)),
        g: 8,
        life: 0.55,
        s: 0.45 + Math.random() * 0.5,
        rz: -side * 0.7,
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

  /** A tear squirted out of an eye towards side `s`. */
  tear(p: Vector3, s: number) {
    if (this.calm) return;
    this.drop.add({
      p: V(p.x, p.y, p.z + 0.08),
      v: V(s * (0.9 + Math.random() * 0.8), 0.7 + Math.random() * 0.7, 0.4),
      g: 7,
      life: 0.6,
      s: 0.5 + Math.random() * 0.3,
      rz: -s * 0.8,
    });
  }

  /** Floats up gently, so it also shows with reduced motion. */
  love(p: Vector3) {
    this.heart.add({
      p: V(p.x + rnd(0.7), p.y + rnd(0.2), p.z + 0.45),
      v: V(rnd(0.3), 0.75 + Math.random() * 0.4, 0),
      life: 1.3,
      s: 0.11 + Math.random() * 0.07,
      sway: 0.5,
      rz: rnd(0.3),
    });
  }

  /** Green crosses rising off whatever is getting better; gentle, so reduced motion keeps them. */
  heal(p: Vector3, n = 1) {
    for (let i = 0; i < n; i++)
      this.plus.add({
        p: V(p.x + rnd(0.3), p.y + rnd(0.2), p.z + 0.2),
        v: V(rnd(0.25), 0.55 + Math.random() * 0.45, 0),
        life: 1.2,
        s: 0.09 + Math.random() * 0.05,
        sway: 0.2,
      });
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
    this.soul.visible = this.haunted;
    this.haunted = false;
    this.zz.step(dt);
    return (
      [this.puff, this.drop, this.star, this.conf, this.heart, this.plus].reduce((n, pool) => n + pool.step(dt), 0) > 0
    );
  }
}
