// Character rig: jelly body (bend, squash, twist) plus limbs aimed at targets. Skinning is done in the vertex shader.
import {
  Group,
  Mesh,
  Matrix4,
  Matrix3,
  Vector3,
  Vector2,
  Vector4,
  Quaternion,
  Euler,
  Color,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  MeshBasicMaterial,
  MeshDepthMaterial,
  RGBADepthPacking,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  CatmullRomCurve3,
  CanvasTexture,
  SRGBColorSpace,
  DoubleSide,
  type BufferGeometry,
  type IUniform,
  type Material,
  type Object3D,
} from "three";
import { Hat } from "./hat";
import type { HatId, Own } from "./look";
import { stickerShape } from "./sticker";
import { BRUISE, lay } from "./bruise";
import { bodySdf, CHARS, H, plainSdf, type BodyId, type CharSpec } from "./chars";
import { geometry } from "./scene";
import { clamp, grad, lerp, march, nearest, smooth, type P3, type Sdf, type Shape } from "./sdf";

// One frame of a motion. Positions are on the stage; angles in radians.
// x..roll: the body, fx..fz: flips about its middle, sq/bx/bz/tw: squash, bend and twist.
// h: hands (hb: 1 = relative to the body), f: feet (fb likewise), k: the keyboard.
export type Pose = typeof REST;

export const REST = {
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  pitch: 0,
  roll: 0,
  fx: 0,
  fy: 0,
  fz: 0,
  sq: 0,
  bx: 0,
  bz: 0,
  tw: 0,
  hLx: -1.22,
  hLy: 0.34,
  hLz: 0.16,
  hbL: 1,
  hRx: 1.22,
  hRy: 0.34,
  hRz: 0.16,
  hbR: 1,
  fLx: -0.42,
  fLy: 0,
  fLz: 0.05,
  fLp: 0,
  fLw: -0.22,
  fRx: 0.42,
  fRy: 0,
  fRz: 0.05,
  fRp: 0,
  fRw: 0.22,
  fb: 0,
  earL: 0,
  earR: 0,
  earF: 0,
  wag: 0,
  tailUp: 0,
  open: 1,
  happy: 0,
  squint: 0,
  ko: 0, // crossed-out eyes
  hot: 0, // red with effort
  blush: 0, // redder cheeks
  puff: 0, // blown up like a balloon
  boil: 0, // bumps rising and sinking all over, near a full gauge
  melt: 0, // the bottom spreading out
  soot: 0, // charred
  swirl: 0, // spinning eyes
  lid: 0,
  lx: 0,
  ly: 0,
  brow: 0,
  browA: 0,
  mouth: 0,
  tongue: 0,
  kx: 0,
  ky: 0,
  kz: 1.42,
  kp: 0,
  kw: 0,
  kr: 0,
  ks: 1, // the keyboard's size
  kd: 1, // and its depth on top of that: squeezed flat it fits over a pair of eyes
  size: 1, // the character's size, about the bottom of its body
};
export const LEG = 0.36;

const SWELL_REACH = 1.4; // squared
const BUBBLE_REACH = 0.19; // squared
// Where bumps rise (x, y, z as modelled) and how often each: round the outline, clear of the face.
const BUBBLES = [
  [-0.55, 1.45, 0.15, 1],
  [0.6, 1.4, -0.15, 1.31],
  [0, 1.5, -0.35, 0.83],
  [-0.9, 0.85, 0.05, 1.17],
  [0.92, 0.6, 0.1, 0.91],
  [-0.88, 0.3, 0.25, 1.43],
  [0.86, 1.12, 0.05, 1.07],
  [0.45, 0.15, 0.6, 0.77],
];
const GLSL = /* glsl */ `
uniform mat4 uB[17]; uniform vec4 uJ0; uniform vec4 uJ1;
uniform vec4 uHit; uniform vec4 uPush; uniform vec4 uFar;
// The swollen hand: uSw = (how far the skin swells out, how far along the arm, where the colour has faded out), uHCL/uHCR the hands' rest middles.
uniform vec3 uSw; uniform vec3 uHCL; uniform vec3 uHCR;
attribute vec3 aLimb;
// Near a full gauge: bumps rise and sink (uBub: centre, height) and the bottom spreads (uBoil.y), mostly sideways so
// that the face is not pushed down and out. Same as boiled().
uniform vec2 uBoil; uniform vec4 uBub[${BUBBLES.length}];
vec3 boil(vec3 p) {
  if (uBoil.x <= 0.0 && uBoil.y <= 0.0) return p;
  float h = 0.0;
  for (int i = 0; i < ${BUBBLES.length}; i++) { vec3 d = p - uBub[i].xyz; float a = max(0.0, 1.0 - dot(d, d) / ${BUBBLE_REACH.toFixed(3)}); h += uBub[i].w * a * a; }
  p += normalize(p - vec3(0.0, 0.7, 0.0)) * h;
  p.xz *= 1.0 + uBoil.y * vec2(0.5, 0.15) * (1.0 - smoothstep(0.0, 1.1, p.y));
  return p;
}
// A critical's press: hollow about the contact (uHit: point, reach), swelling on the far side. Same as Character.dent.
vec3 dent(vec3 p) {
  vec3 h = p - uHit.xyz, r = p - uFar.xyz;
  float a = max(0.0, 1.0 - dot(h, h) / (uHit.w * uHit.w)), b = max(0.0, 1.0 - dot(r, r) / ${SWELL_REACH.toFixed(3)});
  return p + uPush.xyz * (uPush.w * a * a) + (r - uPush.xyz * dot(r, uPush.xyz)) * (uFar.w * b * b);
}
vec3 jelly(vec3 p) {
  p = boil(p);
  float t = clamp(p.y / ${H.toFixed(3)}, -0.1, 1.25), a = uJ0.w * smoothstep(0.0, 1.1, t), c = cos(a), s = sin(a);
  p.xz = mat2(c, -s, s, c) * p.xz;
  float k = 1.0 + (pow(uJ0.x, -0.62) - 1.0) * (0.45 + 0.75 * sin(3.14159 * clamp(t * 0.8 + 0.12, 0.0, 1.0)));
  k += uJ1.z * sin(3.14159 * clamp(t * 1.15, 0.0, 1.0)) + uJ1.w * sin(t * 7.0 - 1.0) * 0.5;
  p.xz *= k; p.y *= uJ0.x; p.xz += uJ1.xy * sin(3.14159 * clamp(t, 0.0, 1.0));
  float th = length(uJ0.yz);
  if (th > 0.0005) { vec2 d = uJ0.yz / th; float u = dot(p.xz, d), R = ${H.toFixed(3)} * uJ0.x / th, f = p.y / R; vec2 r = p.xz - d * u; p.xz = r + d * (R - (R - u) * cos(f)); p.y = (R - u) * sin(f); }
  return p;
}`;
// How much an arm shades the body surface at p (normal n): like a capsule's ambient occlusion, strong and narrow where it touches, weak and wide further off.
const SHADE = /* glsl */ `
float armSeg(vec3 p, vec3 n, vec3 a, vec3 b, float ra, float rb) {
  vec3 ab = b - a; float f = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0);
  vec3 d = a + ab * f - p; float l = length(d) + 1e-4, r = mix(ra, rb, f), g = max(l - r, 0.0), k = r / (r + g * 0.9);
  return k * k * (0.45 + 0.55 * clamp(dot(n, d / l) * 1.3, 0.0, 1.0)) * (1.0 - smoothstep(0.1, 0.55, g));
}
float armAO(vec3 p, vec3 n) {
  float o = 0.0;
  for (int s = 0; s < 2; s++)
    o += (s == 0 ? uAK.x : uAK.y) * max(armSeg(p, n, uAP[s * 3], uAP[s * 3 + 1], 0.19, 0.19), armSeg(p, n, uAP[s * 3 + 1], uAP[s * 3 + 2], 0.19, 0.19 + uAK.z));
  return min(o, 1.0);
}`;
const REST_JELLY = { s: 1, bx: 0, bz: 0, tw: 0, mx: 0, mz: 0, belly: 0, rip: 0 };
function jellyCPU(j: typeof REST_JELLY, x: number, y: number, z: number, out: Vector3) {
  const t = clamp(y / H, -0.1, 1.25),
    a = j.tw * smooth(0, 1.1, t),
    c = Math.cos(a),
    s = Math.sin(a);
  [x, z] = [c * x + s * z, -s * x + c * z];
  let k = 1 + (j.s ** -0.62 - 1) * (0.45 + 0.75 * Math.sin(Math.PI * clamp(t * 0.8 + 0.12)));
  k += j.belly * Math.sin(Math.PI * clamp(t * 1.15)) + j.rip * Math.sin(t * 7 - 1) * 0.5;
  x *= k;
  z *= k;
  y *= j.s;
  const m = Math.sin(Math.PI * clamp(t));
  x += j.mx * m;
  z += j.mz * m;
  const th = Math.hypot(j.bx, j.bz);
  if (th > 0.0005) {
    const dx = j.bx / th,
      dz = j.bz / th,
      u = x * dx + z * dz,
      R = (H * j.s) / th,
      f = y / R,
      n = R - (R - u) * Math.cos(f);
    x += dx * (n - u);
    z += dz * (n - u);
    y = (R - u) * Math.sin(f);
  }
  return out.set(x, y, z);
}

interface Program {
  uniforms: Record<string, IUniform>;
  vertexShader: string;
}
function inject(shader: Program, u: Record<string, IUniform>, colours: boolean, bump = colours) {
  Object.assign(shader.uniforms, u);
  shader.vertexShader = shader.vertexShader
    .replace(
      "#include <common>",
      `#include <common>\n${GLSL}\n${colours ? "attribute vec4 aMask; attribute float aTop; varying vec4 vMask; varying float vTop; varying float vUp; varying float vHand; varying float vLw; varying vec3 vLoc; varying vec3 vON;" : ""}\n${bump ? "attribute float aBump; uniform float uFlat;" : ""}`,
    )
    .replace(
      "#include <begin_vertex>",
      /* glsl */ `
      vec3 pos = position; ${bump ? "pos.z -= aBump * uFlat;" : ""}
      int bi = int(aLimb.x + 0.5);
      mat4 m1 = uB[bi], m2 = uB[bi + 1];
      // A swollen hand: the skin of the paw itself swells out along its normal, most at the middle and less towards the wrist.
      vec3 ph = position; float hw = 0.0;
      if (aLimb.x < 3.5 && uSw.x > 0.0) {
        float hd = length(position - (position.x < 0.0 ? uHCL : uHCR));
        ph += normal * (uSw.x * (1.0 - smoothstep(0.12, uSw.y, hd)));
        hw = (1.0 - smoothstep(0.08, uSw.z, hd)) * smoothstep(0.3, 0.9, aLimb.y);
      }
      vec4 pL = mix(m1 * vec4(ph, 1.0), m2 * vec4(ph, 1.0), aLimb.z);
      vec3 transformed = dent(mix((uB[0] * vec4(jelly(pos), 1.0)).xyz, pL.xyz, aLimb.y));
      ${colours ? "vMask = aMask; vTop = aTop; vUp = position.y; vHand = hw; vLw = aLimb.y; vLoc = transformed;" : ""}`,
    );
  if (shader.vertexShader.includes("#include <beginnormal_vertex>"))
    shader.vertexShader = shader.vertexShader.replace(
      "#include <beginnormal_vertex>",
      /* glsl */ `
      vec3 t1 = normalize(abs(normal.y) < 0.9 ? cross(normal, vec3(0., 1., 0.)) : cross(normal, vec3(1., 0., 0.))), t2 = cross(normal, t1);
      vec3 jp = dent((uB[0] * vec4(jelly(position), 1.0)).xyz);
      vec3 nB = normalize(cross(dent((uB[0] * vec4(jelly(position + t1 * 0.01), 1.0)).xyz) - jp, dent((uB[0] * vec4(jelly(position + t2 * 0.01), 1.0)).xyz) - jp));
      int bn = int(aLimb.x + 0.5);
      vec3 nL = normalize(mix(mat3(uB[bn]) * normal, mat3(uB[bn + 1]) * normal, aLimb.z));
      vec3 objectNormal = normalize(mix(nB, nL, aLimb.y));
      ${colours ? "vON = objectNormal;" : ""}`,
    );
}

const WORD_COLOR: Record<BodyId, string> = { duck: "#a85a00", dog: "#b5672f", cat: "#5d5399", goat: "#6b5848" };
const wordMaps: Partial<Record<BodyId, CanvasTexture>> = {};
/** The word on top of a head. */
export function word(id: BodyId) {
  let map = wordMaps[id];
  if (!map) {
    const cv = document.createElement("canvas");
    cv.width = cv.height = 256;
    const x = cv.getContext("2d")!;
    x.fillStyle = "#fff";
    x.font = '800 170px system-ui, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.fillText(CHARS[id].legend, 128, 138);
    map = wordMaps[id] = new CanvasTexture(cv);
    map.anisotropy = 8;
  }
  return { map, color: WORD_COLOR[id] };
}

const ink = (c: string) =>
  new MeshPhysicalMaterial({ color: c, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.08 });
const tube = (pts: P3[], r: number) =>
  new TubeGeometry(new CatmullRomCurve3(pts.map((p) => new Vector3().fromArray(p))), 40, r, 16, false);
function capped(pts: P3[], r: number, mat: Material) {
  const g = new Group();
  g.add(new Mesh(tube(pts, r), mat));
  for (const p of [pts[0], pts[pts.length - 1]]) {
    const s = new Mesh(new SphereGeometry(r, 24, 16), mat);
    s.position.fromArray(p);
    g.add(s);
  }
  return g;
}
const arc = (w: number, h: number): P3[] =>
  Array.from({ length: 9 }, (_, i) => {
    const t = i / 4 - 1;
    return [t * w, h * (1 - t * t) - h / 2, 0];
  });

const v = () => new Vector3(),
  m4 = () => new Matrix4();
const A = v(),
  Bv = v(),
  C = v(),
  q1 = new Quaternion(),
  e1 = new Euler(0, 0, 0, "YXZ"),
  M = m4(),
  N = m4(),
  HEAD = m4();
const stretch = (a: Vector3, k: number, o: Matrix4, l = Math.min(1.35, 1 / Math.sqrt(k))) => {
  const d = k - l;
  return o.set(
    l + d * a.x * a.x,
    d * a.x * a.y,
    d * a.x * a.z,
    0,
    d * a.x * a.y,
    l + d * a.y * a.y,
    d * a.y * a.z,
    0,
    d * a.x * a.z,
    d * a.y * a.z,
    l + d * a.z * a.z,
    0,
    0,
    0,
    0,
    1,
  );
};

/** The size (how far the skin swells out, how far along the arm) and colour (how far it reaches, its depth) of each swelling step: from the skin's own colour through red to purple. */
const SWELL_LOOK = [
  { out: 0.016, reach: 0.42, tint: 0.46, mix: 0.7, color: new Color("#f0645c") },
  { out: 0.027, reach: 0.45, tint: 0.5, mix: 0.76, color: new Color("#e44a6a") },
  { out: 0.038, reach: 0.48, tint: 0.55, mix: 0.82, color: new Color("#cc4088") },
  { out: 0.05, reach: 0.51, tint: 0.6, mix: 0.86, color: new Color("#b044a4") },
];
const HOT = new Color("#f0432c");
const SOOT = new Color("#2a2420");

class Spring {
  v = 0;
  constructor(public x = 0) {}
  // f: frequency in Hz, z: damping.
  step(to: number, f: number, z: number, dt: number) {
    const w = f * 6.2832;
    this.v += (w * w * (to - this.x) - 2 * z * w * this.v) * dt;
    this.x += this.v * dt;
    return this.x;
  }
}

interface Limb {
  i: number; // first of its two bones
  r: Vector3;
  m: Vector3;
  t: Vector3;
  d1: Vector3;
  d2: Vector3;
  d: Vector3;
  P: Vector3 | null;
  Q: Vector3 | null;
  vP: Vector3;
  vQ: Vector3;
}
interface Eye {
  s: number;
  g: Group;
  open: Group;
  lid: Mesh<BufferGeometry, MeshPhysicalMaterial>;
  shut: Group;
  happy: Group;
  sq: Group;
  ko: Group;
  swirl: Group;
  brow: Group;
  spots: Mesh[];
  skin: Color;
}
interface Bone {
  i: number;
  d: Vector3;
  o: Vector3;
}
const shadows = (g: Object3D, cast: boolean, receive = cast) =>
  g.traverse((o) => {
    o.castShadow = cast;
    o.receiveShadow = receive;
  });

export class Character {
  readonly root = new Group();
  readonly bones = Array.from({ length: 17 }, m4);
  readonly limbs: Record<string, Limb>;
  readonly sp = {
    s: new Spring(1),
    bx: new Spring(),
    bz: new Spring(),
    tw: new Spring(),
    mx: new Spring(),
    mz: new Spring(),
    belly: new Spring(),
    rip: new Spring(),
    mouth: new Spring(),
    tong: new Spring(),
  };
  readonly j = { ...REST_JELLY };
  // A critical's press: the contact and the way in (both as modelled), and what is left of the body along it.
  private blow: { at: Vector3; dir: Vector3 } | null = null;
  readonly squash = new Spring(1);
  private held = false;
  /** How far the press has carried the contact, on the stage. */
  readonly sink = new Vector3();
  nextBlink = 1.5;
  private c: CharSpec;
  private colors: Record<"base" | "a" | "b" | "blush", Color>;
  private u = {
    uB: { value: this.bones },
    uJ0: { value: new Vector4(1, 0, 0, 0) },
    uJ1: { value: new Vector4() },
    uHit: { value: new Vector4(0, 0, 0, 1) },
    uPush: { value: new Vector4() },
    uFar: { value: new Vector4() },
    uFlat: { value: 0 },
    uHot: { value: 0 },
    uFlash: { value: 0 },
    uBlush: { value: 0 },
    uSoot: { value: 0 },
    uSw: { value: new Vector3() },
    uHCL: { value: new Vector3() },
    uHCR: { value: new Vector3() },
    uSwC: { value: new Vector4() },
    uBoil: { value: new Vector2() },
    uBub: { value: BUBBLES.map(() => new Vector4()) },
    uAP: { value: Array.from({ length: 6 }, () => new Vector3()) },
    uAK: { value: new Vector3() },
  };
  private f: Sdf;
  private plain: Sdf;
  private body = m4();
  private prev: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    vx: number;
    vy: number;
    vz: number;
    vw: number;
  } | null = null;
  private time = 0;
  private bubbling = 0;
  private blinkT = 9;
  readonly faceGroup = new Group();
  private eyes: Eye[] = [];
  private tongue!: Group;
  private hole!: Group;
  private up?: Group;
  private low?: Group;
  private nose?: Group;
  private smile?: Group;
  // The puppy's mouth line, bent over its muzzle: the parts of each half, and where each vertex is when flat.
  private lip: { x: number; parts: { mesh: Mesh; flat: Float32Array }[] }[] = [];
  private lipAt = [NaN, NaN];
  private whisk: { g: Group; x: number; y: number }[] = [];
  private stem!: Group;
  private sticker?: {
    mesh: Mesh<BufferGeometry, MeshPhysicalMaterial>;
    on: ReturnType<typeof stickerShape>;
  };
  /** The hat on its head, if any. */
  hat?: Hat;

  constructor(
    readonly id: BodyId,
    private shapes: Record<string, Shape>,
    earless = false,
  ) {
    const spec = CHARS[id];
    this.root.userData.u = this.u; // what show.ts watches to know when the shadow must be drawn again
    // The ears are the last limbs, so leaving them out moves no other limb's bones.
    const c = (this.c = earless ? { ...spec, limbs: spec.limbs.filter((l) => !l.name.startsWith("ear")) } : spec);
    this.f = bodySdf(c);
    this.plain = plainSdf(c);
    const col = c.colors;
    this.colors = { base: new Color(col.base), a: new Color(col.a), b: new Color(col.b), blush: new Color(col.blush) };
    const mat = new MeshPhysicalMaterial({
      color: "#fff",
      roughness: 0.46,
      clearcoat: 0.35,
      clearcoatRoughness: 0.35,
      sheen: 0.35,
      sheenRoughness: 0.6,
      sheenColor: new Color(col.base).lerp(new Color("#fff"), 0.5),
    });
    mat.onBeforeCompile = (s) => {
      inject(s, this.u, true);
      for (const k of ["base", "a", "b", "blush"] as const) s.uniforms["c_" + k] = { value: this.colors[k] };
      s.fragmentShader = s.fragmentShader
        .replace(
          "#include <common>",
          "#include <common>\nvarying vec4 vMask; varying float vTop; varying float vUp; uniform float uHot; uniform float uFlash; uniform float uBlush; uniform float uSoot; uniform vec3 c_base, c_a, c_b, c_blush; varying float vHand; varying float vLw; varying vec3 vLoc; varying vec3 vON; uniform vec4 uSwC; uniform vec3 uAP[6]; uniform vec3 uAK;\n" +
            SHADE,
        )
        .replace(
          "#include <color_fragment>",
          /* glsl */ `
          float wa = fwidth(vMask.x) + 0.006, wb = fwidth(vMask.y) + 0.006;
          vec3 cc = mix(c_a, c_base, smoothstep(-wa, wa, vMask.x)); cc = mix(c_b, cc, smoothstep(-wb, wb, vMask.y));
          float wt = fwidth(vTop) + 0.012; cc = mix(mix(cc, vec3(1.0, 0.99, 0.95), 0.5), cc, smoothstep(-wt, wt, vTop));
          cc = mix(cc, mix(c_blush, vec3(1.0, 0.38, 0.5), uBlush * 0.6), clamp(vMask.z * (0.8 + uBlush * 1.4), 0.0, 1.0));
          // Red climbs from the chin to the top, as in a thermometer.
          cc = mix(cc, cc * vec3(0.45, 0.1, 0.08) + vec3(0.55, 0.035, 0.015), min(uHot, 1.0) * 0.85 * smoothstep(1.35 - uHot * 1.3, 1.95 - uHot * 1.3, vUp));
          // Charred: dark all over, a little less so under the chin.
          cc = mix(cc, vec3(0.045, 0.038, 0.035), uSoot * (0.78 + 0.14 * smoothstep(0.2, 1.2, vUp)));
          // A swollen hand: red to purple from the middle of the hand, fading out towards the wrist.
          cc = mix(cc, uSwC.rgb, clamp(vHand * 1.7, 0.0, 1.0) * uSwC.a);
          // The arms' contact shadow on the body underneath.
          cc *= 1.0 - 0.55 * min(armAO(vLoc, normalize(vON)) * 2.0, 1.0) * (1.0 - smoothstep(0.75, 1.0, vLw));
          // Cavities get a warmer, more saturated tone instead of grey.
          diffuseColor.rgb = cc * mix(pow(cc, vec3(0.9)) * 0.5, vec3(1.0), vMask.w);`,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          // The deepest steps shine a little, as tight swollen skin does.
          "#include <roughnessmap_fragment>\nroughnessFactor *= 1.0 - 0.4 * vHand * smoothstep(0.85, 1.0, uSwC.a);",
        )
        .replace(
          "#include <emissivemap_fragment>",
          /* glsl */ `#include <emissivemap_fragment>
          float rim = pow(1.0 - saturate(dot(normalize(vViewPosition), normal)), 2.5);
          totalEmissiveRadiance += cc * (0.05 + 0.16 * rim) * vMask.w + vec3(uFlash);`,
        );
    };
    const mesh = new Mesh(geometry(shapes.body), mat);
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = true;
    const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
    depth.onBeforeCompile = (s) => inject(s, this.u, false, true);
    mesh.customDepthMaterial = depth;
    this.root.add(mesh);
    this.limbs = Object.fromEntries(
      c.limbs.map((l, i) => {
        const [r, m, t] = [l.root, l.mid, l.tip].map((p) => new Vector3().fromArray(p));
        return [
          l.name,
          {
            i: i * 2 + 1,
            r,
            m,
            t,
            d1: m.clone().sub(r),
            d2: t.clone().sub(m),
            d: t.clone().sub(r),
            P: null,
            Q: null,
            vP: v(),
            vQ: v(),
          },
        ];
      }),
    );
    this.u.uHCL.value.copy(this.limbs.armL.t);
    this.u.uHCR.value.copy(this.limbs.armR.t);
    this.root.add(this.faceGroup);
    this.makeFace();
    this.makeLegend();
    this.stem = this.part(this.root);
    this.stem.add(
      new Mesh(
        geometry(shapes.stem),
        new MeshStandardMaterial({ color: new Color(c.colors.base).multiplyScalar(0.75), roughness: 0.6 }),
      ),
    );
    this.apply({ ...REST }, 1 / 60);
  }

  // `pull`: for the face, which may look past the outline (marks have their own way, see surface).
  private anchor(x: number, y: number, f: Sdf, pull = false) {
    let p = march(f, [x, y, 1.6], [0, 0, -1]);
    // Past the outline the ray meets nothing: the first place towards the middle where it does.
    for (let k = 0.95; pull && k > 0 && f(p) > 0.01; k -= 0.05)
      p = march(f, [x * k, 0.75 + (y - 0.75) * k, 1.6], [0, 0, -1]);
    const g = grad(f, p);
    return { p, n: new Vector3(g[0], g[1], g[2]) };
  }

  private part(parent = this.faceGroup) {
    const g = new Group();
    g.matrixAutoUpdate = false;
    parent.add(g);
    return g;
  }

  private makeFace() {
    const { c } = this,
      col = c.colors,
      dark = ink(col.ink),
      white = new MeshBasicMaterial({ color: "#fff" });
    this.eyes = [-1, 1].map((s) => {
      const g = this.part(),
        open = new Group(),
        ball = new Mesh(new SphereGeometry(1, 48, 32), dark);
      open.scale.set(...c.eye.r);
      open.add(ball);
      const spot = (x: number, y: number, r: number) => {
        const m = new Mesh(new SphereGeometry(r, 24, 16), white);
        m.position.set(x, y, 0.86);
        m.scale.set((1 / c.eye.r[0]) * 0.13, (1 / c.eye.r[1]) * 0.13, 0.4);
        open.add(m);
        return m;
      };
      const spots = [spot(0.3, 0.4, 0.31), spot(-0.28, -0.4, 0.15)];
      const patchy = this.id === "dog" && s > 0;
      const lid = new Mesh(
        new SphereGeometry(1.05, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2),
        new MeshPhysicalMaterial({
          color: patchy ? col.a : col.base,
          roughness: 0.5,
          clearcoat: 0.3,
          side: DoubleSide,
        }),
      );
      open.add(lid);
      const shut = capped(arc(c.eye.r[0] * 1.05, -0.09), 0.03, dark),
        happy = capped(arc(c.eye.r[0] * 1.1, 0.15), 0.034, dark);
      const w = c.eye.r[0] * 0.9,
        sq = new Group();
      sq.add(
        capped(
          [
            [s * w, 0.11, 0],
            [0, 0.055, 0],
            [-s * w, 0, 0],
          ],
          0.032,
          dark,
        ),
        capped(
          [
            [s * w, -0.11, 0],
            [0, -0.055, 0],
            [-s * w, 0, 0],
          ],
          0.032,
          dark,
        ),
      );
      const ko = new Group();
      for (const k of [-1, 1])
        ko.add(
          capped(
            [
              [-w * 0.95, k * 0.12, 0],
              [0, 0, 0.01],
              [w * 0.95, -k * 0.12, 0],
            ],
            0.034,
            dark,
          ),
        );
      const brow = this.part();
      brow.add(capped(arc(0.12, 0.035), 0.033, dark));
      const swirl = new Group();
      const turns: P3[] = Array.from({ length: 40 }, (_, i) => {
        const a = (i / 39) * Math.PI * 4.6,
          r = 0.012 + (i / 39) * c.eye.r[1] * 0.95;
        return [Math.cos(a) * r * s, Math.sin(a) * r, 0.02];
      });
      swirl.add(capped(turns, 0.022, dark));
      g.add(open, shut, happy, sq, ko, swirl);
      return { s, g, open, lid, shut, happy, sq, ko, swirl, brow, spots, skin: lid.material.color.clone() };
    });
    const tongueMat = new MeshPhysicalMaterial({ color: "#ff6f86", roughness: 0.35, clearcoat: 0.6 });
    this.tongue = this.part();
    this.tongue.add(new Mesh(geometry(this.shapes.tongue), tongueMat));
    const red = new MeshPhysicalMaterial({ color: "#7a1f2b", roughness: 0.6 });
    if (this.id === "duck") {
      const orange = new MeshPhysicalMaterial({
        color: col.b,
        roughness: 0.36,
        clearcoat: 0.55,
        clearcoatRoughness: 0.25,
      });
      this.up = this.part();
      this.up.add(new Mesh(geometry(this.shapes.billUp), orange));
      for (const s of [-1, 1]) {
        const n = new Mesh(
          new SphereGeometry(1, 48, 32),
          new MeshStandardMaterial({ color: "#b84c00", roughness: 0.7 }),
        );
        n.position.set(s * 0.065, 0.185, 0.13);
        n.scale.set(0.017, 0.012, 0.032);
        n.rotation.x = 0.42;
        this.up.add(n);
      }
      this.low = this.part();
      this.low.add(new Mesh(geometry(this.shapes.billLow), orange));
      this.hole = this.part();
      const h = new Mesh(new SphereGeometry(1, 48, 32), red);
      h.scale.set(0.2, 1, 0.26);
      this.hole.add(h);
    } else {
      const dog = this.id === "dog";
      this.nose = this.part();
      const n = new Mesh(
        geometry(this.shapes.nose),
        dog ? dark : new MeshPhysicalMaterial({ color: "#ff7f9f", roughness: 0.3, clearcoat: 0.7 }),
      );
      this.nose.add(n);
      const w = dog ? 0.13 : 0.1,
        d = dog ? -0.085 : -0.075;
      this.smile = this.part();
      for (const s of [-1, 1]) {
        const a = capped(arc(w, d), 0.021, dark);
        a.position.x = s * w;
        this.smile.add(a);
        if (dog) {
          const parts = (a.children as Mesh[]).map((mesh) => {
            mesh.updateMatrix();
            mesh.geometry.applyMatrix4(mesh.matrix);
            mesh.position.set(0, 0, 0);
            return { mesh, flat: mesh.geometry.attributes.position.array.slice() as Float32Array };
          });
          this.lip.push({ x: s * w, parts });
        }
      }
      this.hole = this.part();
      const h = new Mesh(new SphereGeometry(1, 48, 32), red);
      h.scale.set(dog ? 0.15 : 0.115, 1, 0.06);
      this.hole.add(h);
      if (this.id === "cat") {
        const wm = new MeshStandardMaterial({ color: "#fff", roughness: 0.5 });
        for (const s of [-1, 1])
          for (const k of [0, 1]) {
            const g = this.part();
            g.add(
              capped(
                [
                  [0, 0, 0],
                  [s * 0.16, 0.015 - k * 0.02, 0.05],
                  [s * 0.32, 0.03 - k * 0.07, 0.04],
                ],
                0.0125,
                wm,
              ),
            );
            this.whisk.push({ g, x: s * 0.6, y: 0.74 - k * 0.11 });
          }
      }
    }
    shadows(this.faceGroup, false);
    for (const g of [this.up, this.low, this.nose]) if (g) shadows(g, true);
    if (this.id === "goat") this.dressDoctor();
  }

  // What makes the goat a doctor, each piece pinned to a point of the soft body.
  private doctor: { g: Group; at: Vector3; n: Vector3 }[] = [];

  private dressDoctor() {
    const mat = (color: string, roughness = 0.5) => new MeshPhysicalMaterial({ color, roughness, clearcoat: 0.4 });
    const horn = mat("#a8845c"),
      white = mat("#fbfaf6", 0.8),
      steel = mat("#4b5563", 0.3),
      frame = mat("#7a5a1e", 0.3);
    const ball = new SphereGeometry(1, 32, 24);
    const piece = (x: number, y: number, z: number) => {
      const g = this.part(this.root);
      this.doctor.push({ g, at: new Vector3(x, y, z), n: new Vector3(0, 0, 1) });
      return g;
    };
    const blob = (g: Group, m: Material, p: P3, s: P3) => {
      const o = new Mesh(ball, m);
      o.position.fromArray(p);
      o.scale.fromArray(s);
      o.castShadow = true;
      g.add(o);
      return o;
    };
    // Curled horns: a spiral of shrinking beads from the top of the head, out, down and forwards.
    for (const s of [-1, 1]) {
      const g = piece(s * 0.5, 1.4, -0.12);
      for (let i = 0; i <= 26; i++) {
        // It stops short of a full curl: the tip would come back in and stick out through the dished top.
        const u = ((i / 26) * 20) / 26,
          a = Math.PI / 2 - u * 5.2,
          R = 0.34 - u * 0.18,
          r = 0.15 - u * 0.095;
        blob(g, horn, [s * (0.06 + Math.cos(a) * R + u * 0.1), Math.sin(a) * R - 0.2 + 0.1, u * 0.22], [r, r, r]);
      }
    }
    // The long white beard, hanging from under the mouth.
    const beard = piece(0, 0.46, 0.93);
    for (let i = 0; i < 6; i++) {
      const u = i / 5;
      blob(
        beard,
        white,
        [0, -u * 0.46, 0.03 + Math.sin(u * 2.4) * 0.07],
        [0.19 * (1 - u * 0.72), 0.13, 0.1 * (1 - u * 0.5)],
      );
    }
    for (const s of [-1, 1]) blob(beard, white, [s * 0.15, 0.04, -0.01], [0.13, 0.09, 0.07]).rotation.z = s * 0.5;
    // Reading glasses low on the nose.
    const specs = piece(0, 0.82, 1.14);
    for (const s of [-1, 1]) {
      const o = new Mesh(new TorusGeometry(0.15, 0.022, 16, 56), frame);
      o.position.set(s * 0.22, 0, 0);
      specs.add(o);
      specs.add(
        capped(
          [
            [s * 0.36, 0.03, 0],
            [s * 0.52, 0.12, -0.2],
            [s * 0.62, 0.16, -0.4],
          ],
          0.016,
          frame,
        ),
      );
    }
    specs.add(
      capped(
        [
          [-0.07, 0.03, 0],
          [0, 0.07, 0.01],
          [0.07, 0.03, 0],
        ],
        0.016,
        frame,
      ),
    );
    // Stethoscope round the neck, its chest piece on the coat.
    const steth = piece(0, 0.4, 1.0);
    for (const s of [-1, 1])
      steth.add(
        capped(
          [
            [s * 0.55, 0.28, -0.1],
            [s * 0.42, 0.0, 0.04],
            [s * 0.3, -0.12, 0.07],
          ],
          0.028,
          steel,
        ),
      );
    steth.add(
      capped(
        [
          [0.3, -0.12, 0.07],
          [0.42, -0.2, 0.07],
          [0.46, -0.08, 0.1],
        ],
        0.028,
        steel,
      ),
    );
    blob(steth, mat("#cfd6df", 0.2), [0.47, -0.04, 0.12], [0.1, 0.1, 0.05]);
  }

  private skinPatch<M extends Material>(shape: Shape, material: M) {
    material.onBeforeCompile = (s) => inject(s, this.u, false);
    material.customProgramCacheKey = () => "patch";
    const m = new Mesh(geometry(shape), material);
    m.frustumCulled = false;
    m.receiveShadow = true;
    this.root.add(m);
    return m;
  }

  legend!: Mesh<BufferGeometry, MeshStandardMaterial>;

  /** Writes another character's word on the head: the chosen one's, while this one leaves. */
  setWord(id: BodyId) {
    const { map, color } = word(id);
    this.legend.material.map = this.legend.material.alphaMap = map;
    this.legend.material.color.set(color);
  }

  private makeLegend() {
    const { map, color } = word(this.id);
    this.legend = this.skinPatch(
      this.shapes.legend,
      new MeshStandardMaterial({
        color,
        alphaMap: map,
        map,
        transparent: true,
        roughness: 0.6,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    );
  }

  /** The bruises blows have left: each is skin of its own on the body, shown while `stick` lays it. */
  bruises: Mesh<BufferGeometry, MeshPhysicalMaterial>[] = [];
  private stuck: { p: P3; n: P3; scale: number }[] = [];

  // Made when first needed: only a blow leaves one.
  private makeBruise() {
    const n = BRUISE.count * 3;
    const mesh = this.skinPatch(
      {
        attrs: {
          position: { data: new Float32Array(n), size: 3 },
          normal: { data: new Float32Array(n), size: 3 },
          color: { data: BRUISE.colors, size: 4 },
          aLimb: { data: new Float32Array(n), size: 3 },
        },
        index: BRUISE.index,
      },
      new MeshPhysicalMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        roughness: 0.55,
        clearcoat: 0.5,
        clearcoatRoughness: 0.25,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    );
    this.bruises.push(mesh);
    return mesh;
  }

  /** Puts the skin of bruise `from` at `to`, so that neither it nor the ones after have to be laid again. */
  moveBruise(from: number, to: number) {
    if (from >= this.bruises.length) return;
    this.bruises.splice(to, 0, ...this.bruises.splice(from, 1));
    this.stuck.splice(to, 0, ...this.stuck.splice(from, 1));
  }

  /** Lays bruise `i` on the skin at `p`, facing `n` (as modelled), `scale` of its usual size and `opacity` deep; it follows the body from there. */
  stick(i: number, p: P3, n: P3, scale: number, opacity: number) {
    while (this.bruises.length <= i) this.makeBruise();
    const bruise = this.bruises[i];
    bruise.visible = true;
    bruise.material.opacity = opacity;
    const was = this.stuck[i];
    if (was && was.scale === scale && was.p.every((a, k) => a === p[k]) && was.n.every((a, k) => a === n[k])) return;
    const { position, normal } = bruise.geometry.attributes;
    lay(this.plain, p, n, scale, position.array as Float32Array, normal.array as Float32Array);
    position.needsUpdate = normal.needsUpdate = true;
    this.stuck[i] = { p, n, scale };
  }

  /** No face at all, for the pictures that get one drawn on later (tools/render.ts). */
  bare() {
    this.faceGroup.visible = false;
    this.u.uFlat.value = 1;
  }

  /** What the character wears of the user's own, or null. */
  own: Own | null = null;

  /** Puts on the hat `id`, or takes it off with "". */
  setHat(id: HatId | "") {
    if (id === (this.hat?.id ?? "")) return;
    if (this.hat) this.root.remove(this.hat.g);
    this.hat = id ? new Hat(id, this.id) : undefined;
    if (this.hat) this.root.add(this.hat.g);
    this.legend.material.visible = !this.own && !this.hat;
  }

  /** Puts the sticker on the front of the keycap instead of the face, in its body colour. */
  wear(own: Own | null) {
    if (own?.image !== this.own?.image) {
      if (this.sticker) {
        this.root.remove(this.sticker.mesh);
        this.sticker.mesh.geometry.dispose();
        this.sticker.mesh.material.map?.dispose();
        this.sticker.mesh.material.dispose();
        this.sticker = undefined;
      }
      if (own) {
        const map = new CanvasTexture(own.image);
        map.colorSpace = SRGBColorSpace;
        map.anisotropy = 8;
        const on = stickerShape(own.image, this.plain);
        const mesh = this.skinPatch(
          on.shape,
          new MeshPhysicalMaterial({ map, alphaTest: 0.5, roughness: 0.38, clearcoat: 0.7, clearcoatRoughness: 0.2 }),
        );
        mesh.geometry.computeVertexNormals();
        this.sticker = { mesh, on };
      }
    }
    this.own = own;
    const col = this.c.colors;
    this.colors.base.set(own?.color ?? col.base);
    this.colors.a.set(own?.color ?? col.a);
    if (own) this.colors.a.multiplyScalar(0.55); // floppy ears, a shade darker
    this.colors.b.set(own?.color ?? col.b);
    (this.stem.children[0] as Mesh<BufferGeometry, MeshStandardMaterial>).material.color
      .copy(this.colors.base)
      .multiplyScalar(0.75);
    this.faceGroup.visible = !own;
    this.u.uFlat.value = own ? 1 : 0;
    // The photo keycap has no animal's word, whatever its ears.
    this.legend.material.visible = !own && !this.hat;
  }

  /** Whether a sticker is over this point of the body's front. */
  onSticker(x: number, y: number) {
    return this.sticker?.on.front(x, y) != null;
  }

  // A point of the body (as modelled) where the soft body has it now, on the stage.
  private skin(x: number, y: number, z: number, out: Vector3) {
    return this.dent(jellyCPU(this.j, ...this.boiled(x, y, z), out).applyMatrix4(this.body));
  }

  // The shader's boil().
  private boiled(x: number, y: number, z: number): [number, number, number] {
    const { x: on, y: melt } = this.u.uBoil.value;
    if (on <= 0 && melt <= 0) return [x, y, z];
    let h = 0;
    for (const b of this.u.uBub.value) {
      const a = Math.max(0, 1 - ((x - b.x) ** 2 + (y - b.y) ** 2 + (z - b.z) ** 2) / BUBBLE_REACH);
      h += b.w * a * a;
    }
    const k = h / (Math.hypot(x, y - 0.7, z) || 1);
    x += x * k;
    y += (y - 0.7) * k;
    z += z * k;
    const low = melt * (1 - smooth(0, 1.1, y));
    return [x * (1 + 0.5 * low), y, z * (1 + 0.15 * low)];
  }

  // Each bump comes up and goes down, then another near the same place.
  private bubble(boil: number, melt: number, dt: number) {
    const on = boil > 0.005 ? Math.min(boil, 1) : 0;
    this.u.uBoil.value.set(on, melt > 0.005 ? Math.min(melt, 1) : 0);
    this.bubbling += dt * (1.3 + 2.2 * on);
    this.u.uBub.value.forEach((b, i) => {
      const [x, y, z, often] = BUBBLES[i];
      const at = this.bubbling * often + i * 0.37,
        n = Math.floor(at);
      b.set(
        x + 0.14 * Math.sin(n * 2.4 + i),
        y + 0.14 * Math.sin(n * 1.7 + i * 2),
        z + 0.1 * Math.sin(n * 3.1 + i),
        0.24 * on * Math.sin(Math.PI * (at - n)),
      );
    });
  }

  // The shader's dent(), for what is pinned to the skin.
  private dent(p: Vector3) {
    const { x: dx, y: dy, z: dz, w: push } = this.u.uPush.value,
      h = this.u.uHit.value,
      f = this.u.uFar.value;
    if (!push && !f.w) return p;
    const a = Math.max(0, 1 - ((p.x - h.x) ** 2 + (p.y - h.y) ** 2 + (p.z - h.z) ** 2) / h.w ** 2),
      rx = p.x - f.x,
      ry = p.y - f.y,
      rz = p.z - f.z,
      b = Math.max(0, 1 - (rx * rx + ry * ry + rz * rz) / SWELL_REACH),
      along = rx * dx + ry * dy + rz * dz,
      s = f.w * b * b,
      k = push * a * a;
    return p.set(
      p.x + dx * k + (rx - dx * along) * s,
      p.y + dy * k + (ry - dy * along) * s,
      p.z + dz * k + (rz - dz * along) * s,
    );
  }

  /** Where on the body a blow at `at` (on the stage) lands, and the way out of it there; both as modelled. */
  contact(at: Vector3, eye?: Vector3) {
    const inv = N.copy(this.body).invert();
    const { x, y, z } = at.clone().applyMatrix4(inv),
      side = Math.sign(x) || 1;
    // Looking through the clicked pixel: the very point of the skin under it, when the ray meets any.
    if (eye) {
      const e = eye.clone().applyMatrix4(inv),
        t = at.clone().applyMatrix4(inv);
      const hit = this.keycapPoint(e.toArray() as P3, t.toArray() as P3);
      if (this.plain(hit.p.toArray() as P3) < 0.01) return hit;
    }
    // From above on the head, from the side on a flank, otherwise from the front.
    const hit =
      y > 0.98
        ? this.keycapPoint([x, 3, 0.15], [x, 0, 0.15])
        : Math.abs(x) > 0.34
          ? this.keycapPoint([side * 3, y, 0.1], [0, y, 0.1])
          : this.keycapPoint([x, y, 3], [x, y, 0]);
    if (this.plain(hit.p.toArray() as P3) < 0.01) return hit;
    // A ray that passes beside the body (an ear, an arm, past the corner) never stops: the skin nearest the blow instead.
    const p = nearest(this.plain, [x, y, z]);
    return { p: new Vector3().fromArray(p), n: new Vector3().fromArray(grad(this.plain, p)) };
  }

  /** A direction on the stage, as modelled. */
  bodyDirection(d: Vector3) {
    return d.transformDirection(N.copy(this.body).invert());
  }

  /** Holds the body pressed in at `at` going `dir` (see contact), `tall` of its depth left; it springs back after. */
  press(at: Vector3, dir: Vector3, tall: number) {
    this.blow = { at, dir };
    this.squash.x = tall;
    this.squash.v = 0;
    this.held = true;
  }

  unpress() {
    this.blow = null;
    this.squash.x = 1;
    this.squash.v = 0;
  }

  // Flattens the posed body along the blow, the far side and the feet staying put, and dents it at the contact.
  private pressIn() {
    this.sink.set(0, 0, 0);
    const k = 1 - this.squash.x;
    if (!this.blow) return;
    if (!this.held && Math.abs(k) < 0.004 && Math.abs(this.squash.v) < 0.05) return this.unpress();
    this.held = false;
    const { at, dir } = this.blow,
      B = this.body,
      d = dir.clone().transformDirection(B),
      up = new Vector3(0, 1, 0).transformDirection(B),
      low = H / 2 + LEG,
      reach = Math.abs(dir.x) * 0.95 + Math.abs(dir.y) * low + Math.abs(dir.z) * 0.85;
    const contact = jellyCPU(this.j, ...this.boiled(at.x, at.y, at.z), new Vector3()).applyMatrix4(B),
      was = contact.clone();
    const far = this.bodyPoint(0, H / 2, 0).addScaledVector(d, reach);
    const pivot = up.clone().multiplyScalar(-1).addScaledVector(d, up.dot(d)).multiplyScalar(low).add(far);
    // From the front the depth it loses is not seen: there it spreads sideways and does not grow upwards.
    const front = Math.abs(dir.z),
      wide = 1 + k * (0.4 + 0.3 * front);
    const flat = stretch(d, this.squash.x, m4(), wide);
    const rise = up.clone().addScaledVector(d, -up.dot(d)).normalize();
    flat.premultiply(stretch(rise, 1 - front * (1 - (1 - 0.15 * k) / wide), M, 1));
    flat.premultiply(N.makeTranslation(pivot.x, pivot.y, pivot.z));
    flat.multiply(N.makeTranslation(-pivot.x, -pivot.y, -pivot.z));
    B.premultiply(flat);
    this.bones[0].premultiply(flat);
    for (const l of Object.values(this.limbs)) {
      this.bones[l.i].premultiply(flat);
      this.bones[l.i + 1].premultiply(flat);
    }
    contact.applyMatrix4(flat);
    far.applyMatrix4(flat);
    this.u.uHit.value.set(contact.x, contact.y, contact.z, 0.65);
    this.u.uPush.value.set(d.x, d.y, d.z, 0.55 * k);
    this.u.uFar.value.set(far.x, far.y, far.z, 0.3 * k);
    this.sink.copy(this.dent(contact)).sub(was);
  }

  // Matrix of the deformed body at a point given in body space.
  // `square`, for the face: z stands on the deformed skin (marks keep the plain deformation of the normal).
  private frame(p: Vector3, out: Matrix4, normal?: Vector3, square = false) {
    const e = 0.02;
    const o = C.copy(this.skin(p.x, p.y, p.z, A));
    const cols: number[] = [];
    for (let i = 0; i < 3; i++) {
      this.skin(p.x + (i === 0 ? e : 0), p.y + (i === 1 ? e : 0), p.z + (i === 2 ? e : 0), A);
      cols.push((A.x - o.x) / e, (A.y - o.y) / e, (A.z - o.z) / e);
    }
    out.set(cols[0], cols[3], cols[6], o.x, cols[1], cols[4], cols[7], o.y, cols[2], cols[5], cols[8], o.z, 0, 0, 0, 1);
    if (normal) {
      const n = normal,
        x = Bv.set(0, 1, 0).cross(n).normalize(),
        y = A.copy(n).cross(x);
      M.makeBasis(x.clone(), y.clone(), n);
      out.multiply(M);
      // Normals do not follow the deformation the way tangents do (a shear tips them over).
      if (square) {
        const el = out.elements,
          t = new Vector3(el[0], el[1], el[2]).cross(new Vector3(el[4], el[5], el[6])).normalize(),
          l = Math.hypot(el[8], el[9], el[10]);
        if (t.x * el[8] + t.y * el[9] + t.z * el[10] < 0) t.negate();
        [el[8], el[9], el[10]] = [t.x * l, t.y * l, t.z * l];
      }
    }
    return out;
  }

  private hull?: number[];
  private edge = new Vector3();
  private inner = new Vector3();
  private outer = new Vector3();
  private placed = m4();
  // The vertices that can be furthest out in any pose: of the body and of each half of each limb, the furthest in 26
  // directions, as [x, y, z, bone, how much of the limb, how much of its outer half].
  private hullOf(shape: Shape) {
    const at = shape.attrs.position.data,
      limb = shape.attrs.aLimb.data;
    const dirs: P3[] = [];
    for (const x of [-1, 0, 1])
      for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) if (x || y || z) dirs.push([x, y, z]);
    const best = new Map<string, [number, number]>(); // part and direction: how far, which vertex
    for (let i = 0; i < at.length; i += 3) {
      const part = limb[i + 1] < 0.5 ? "" : `${limb[i]}${limb[i + 2] > 0.5}`;
      dirs.forEach(([x, y, z], d) => {
        const far = at[i] * x + at[i + 1] * y + at[i + 2] * z;
        const was = best.get(`${part} ${d}`);
        if (!was || far > was[0]) best.set(`${part} ${d}`, [far, i]);
      });
    }
    return [...new Set([...best.values()].map((b) => b[1]))].flatMap((i) => [
      at[i],
      at[i + 1],
      at[i + 2],
      limb[i],
      limb[i + 1],
      limb[i + 2],
    ]);
  }

  /** Points of its outline, and of its hat, where they are on the stage now (the shader's skinning). */
  outline(each: (p: Vector3) => void) {
    const hull = (this.hull ??= this.hullOf(this.shapes.body));
    const { edge: p, inner, outer } = this;
    this.root.updateMatrix();
    for (let i = 0; i < hull.length; i += 6) {
      const x = hull[i],
        y = hull[i + 1],
        z = hull[i + 2],
        bone = hull[i + 3],
        w = hull[i + 4];
      this.skin(x, y, z, p);
      if (w > 0) {
        outer.set(x, y, z).applyMatrix4(this.bones[bone + 1]);
        inner.set(x, y, z).applyMatrix4(this.bones[bone]);
        p.lerp(inner.lerp(outer, hull[i + 5]), w);
      }
      each(p.applyMatrix4(this.root.matrix));
    }
    // The beak or snout stands out of the body: its boxes' corners.
    // (their place in the character, not `matrixWorld`: that still has where it stood in the frame drawn before)
    this.faceGroup.traverseVisible((o) => {
      const g = (o as Mesh).geometry;
      if (!g) return;
      if (!g.boundingBox) g.computeBoundingBox();
      const { min, max } = g.boundingBox!;
      const to = this.placed.copy(o.matrix);
      for (let n = o.parent; n; n = n === this.root ? null : n.parent) to.premultiply(n.matrix);
      for (let i = 0; i < 8; i++)
        each(p.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).applyMatrix4(to));
    });
    const hat = this.hat;
    if (hat?.g.visible && hat.worn > 0.9)
      for (const point of hat.points) each(p.copy(point).applyMatrix4(hat.g.matrix).applyMatrix4(this.root.matrix));
  }

  bodyPoint(x: number, y: number, z: number) {
    return new Vector3(x, y, z).applyMatrix4(this.body);
  }

  // Aims a bone from its attachment towards `to`, stretching it between kMin and kMax.
  private limbFrom(F: Matrix4, to: Vector3, b: Bone, kMin: number, kMax: number) {
    const pos = new Vector3().setFromMatrixPosition(F),
      R = new Quaternion().setFromRotationMatrix(N.extractRotation(F));
    const d0 = b.d,
      dir = to.clone().sub(pos),
      len = dir.length() || 1e-3;
    dir.divideScalar(len);
    const a = d0.clone().normalize(),
      from = a.clone().applyQuaternion(R),
      k = clamp(len / d0.length(), kMin, kMax);
    R.premultiply(q1.setFromUnitVectors(from, dir));
    const X = this.bones[b.i].makeRotationFromQuaternion(R).setPosition(pos);
    X.multiply(stretch(a, k, M));
    X.multiply(M.makeTranslation(-b.o.x, -b.o.y, -b.o.z));
    return R;
  }

  // Ears, tail and tuft: two points on springs. reach: how far one may stray from its rest place, in limb lengths.
  private floppy(
    name: string,
    offset: Quaternion,
    tipOffset: Quaternion,
    freq: number,
    damp: number,
    dt: number,
    lag = 0.8,
    reach = 2,
  ) {
    const l = this.limbs[name];
    if (!l) return;
    const F = this.frame(l.r, m4()),
      pos = new Vector3().setFromMatrixPosition(F),
      R = new Quaternion().setFromRotationMatrix(N.extractRotation(F)).multiply(offset);
    const tm = l.d1.clone().applyQuaternion(R).add(pos),
      tt = l.d2.clone().applyQuaternion(R.clone().multiply(tipOffset));
    const P = (l.P ??= tm.clone());
    const Q = (l.Q ??= tm.clone().add(tt));
    const spr = (P: Vector3, V: Vector3, to: Vector3, f: number) => {
      const w = f * 6.2832;
      V.x += (w * w * (to.x - P.x) - 2 * damp * w * V.x) * dt;
      V.y += (w * w * (to.y - P.y) - 2 * damp * w * V.y) * dt;
      V.z += (w * w * (to.z - P.z) - 2 * damp * w * V.z) * dt;
      P.addScaledVector(V, dt);
    };
    const leash = (P: Vector3, to: Vector3, L: number) => {
      const d = P.clone().sub(to);
      if (d.length() > L * reach) P.copy(to).add(d.setLength(L * reach));
    };
    spr(P, l.vP, tm, freq);
    leash(P, tm, l.d1.length());
    const L1 = l.d1.length(),
      dP = P.clone().sub(pos);
    {
      const n = dP.length(),
        k = clamp(n, L1 * 0.8, L1 * 1.2);
      P.copy(pos).addScaledVector(dP, k / (n || 1));
    }
    const R1 = this.limbFrom(F, P, { i: l.i, d: l.d1, o: l.r }, 0.8, 1.2);
    const mid = l.m.clone().applyMatrix4(this.bones[l.i]);
    spr(Q, l.vQ, tt.add(mid), freq * lag);
    leash(Q, tt, l.d2.length());
    const L2 = l.d2.length(),
      dQ = Q.clone().sub(mid);
    {
      const n = dQ.length(),
        k = clamp(n, L2 * 0.8, L2 * 1.25);
      Q.copy(mid).addScaledVector(dQ, k / (n || 1));
    }
    const F2 = m4().makeRotationFromQuaternion(R1).setPosition(mid);
    this.limbFrom(F2, Q, { i: l.i + 1, d: l.d2, o: l.m }, 0.8, 1.25);
  }

  kick(k: keyof Character["sp"], amount: number) {
    this.sp[k].v += amount;
  }

  /** White for an instant, as a blow lands. */
  flash() {
    this.u.uFlash.value = 0.7;
  }

  /** Where something carried on the head lies. */
  headTop() {
    return new Vector3().setFromMatrixPosition(this.frame(new Vector3(0, H, 0), m4()));
  }

  /** Matrix on the surface of the face side at a point of the body, z pointing out of it. */
  surface(x: number, y: number, out: Matrix4) {
    // Higher up a ray from the front passes over the dish and meets nothing.
    y = Math.min(y, 1.33);
    let a = this.anchor(x, y, this.plain);
    // Past the outline it meets nothing either: the first place towards the middle where it does.
    for (let k = 0.95; k > 0 && !(Math.abs(a.p[2]) < 2); k -= 0.05)
      a = this.anchor(x * k, 0.75 + (y - 0.75) * k, this.plain);
    // On a sticker, what is stuck to the face is stuck to the sticker.
    a.p[2] = Math.max(a.p[2], this.sticker?.on.front(x, y) ?? -9);
    return this.frame(new Vector3().fromArray(a.p), out, a.n);
  }

  /** The point of the keycap (as modelled) that a ray from `from` towards `to` meets, and the way out of it there. */
  keycapPoint(from: P3, to: P3) {
    const d = Bv.fromArray(to).sub(A.fromArray(from)).normalize().toArray();
    const p = march(this.plain, from, d);
    return { p: new Vector3().fromArray(p), n: new Vector3().fromArray(grad(this.plain, p)) };
  }

  /**
   * Matrix on the skin of a limb, `f` along it (0 at its root, 1 at its tip), z pointing out of it. `to` says which
   * side of the limb, as modelled. Follows the limb as the shader bends it; null when it has no such limb.
   */
  limbSurface(name: string, f: number, to: P3, out: Matrix4) {
    const l = this.limbs[name];
    if (!l) return null;
    const { sdf } = this.c.limbs[(l.i - 1) / 2];
    const axis = f < 0.5 ? l.r.clone().lerp(l.m, f * 2) : l.m.clone().lerp(l.t, (f - 0.5) * 2);
    const d = Bv.fromArray(to).normalize().toArray();
    const at = march(
      sdf,
      axis.toArray().map((a, i) => a + d[i] * 0.6),
      d.map((a) => -a),
    );
    const p = new Vector3().fromArray(at);
    const w = smooth(0.3, 0.85, p.clone().sub(l.r).dot(l.d) / l.d.lengthSq()); // as in the mesh (see buildBody)
    const [one, two] = [this.bones[l.i], this.bones[l.i + 1]];
    const n = new Vector3().fromArray(grad(sdf, at));
    const z = n.clone().transformDirection(one).lerp(n.transformDirection(two), w).normalize();
    const x = A.set(0, 1, 0).cross(z).normalize().clone();
    out.makeBasis(x, z.clone().cross(x), z);
    return out.setPosition(this.dent(p.clone().applyMatrix4(one).lerp(p.applyMatrix4(two), w)));
  }

  /** How swollen the hands are, 0 to 4: the paw's own skin swells, each step more and redder, then purple, than the one before. */
  setSwell(level: number) {
    const k = SWELL_LOOK[level - 1];
    this.u.uSw.value.set(k?.out ?? 0, k?.reach ?? 0, k?.tint ?? 0);
    if (k) this.u.uSwC.value.set(k.color.r, k.color.g, k.color.b, k.mix);
  }

  // The arms' places for the shadow they cast on the body: only an arm that has left its spread-out rest direction casts one.
  private armShade() {
    const { uAP, uAK } = this.u;
    for (const [i, s] of (["armL", "armR"] as const).entries()) {
      const l = this.limbs[s],
        [r, m, t] = [uAP.value[i * 3], uAP.value[i * 3 + 1], uAP.value[i * 3 + 2]];
      r.copy(l.r).applyMatrix4(this.bones[l.i]);
      m.copy(l.m).applyMatrix4(this.bones[l.i]);
      t.copy(l.t).applyMatrix4(this.bones[l.i + 1]);
      const away = 1 - t.clone().sub(r).normalize().dot(l.d.clone().transformDirection(this.bones[0]));
      uAK.value.setComponent(i, smooth(0.3, 0.7, away));
    }
    uAK.value.z = this.u.uSw.value.x;
  }

  /** Where a hand is now; `s` -1 left, 1 right. */
  hand(s: number) {
    const l = this.limbs[s < 0 ? "armL" : "armR"];
    return this.dent(l.t.clone().applyMatrix4(this.bones[l.i + 1]));
  }

  /** A point along a limb (`f` 0 at its root, 1 at its tip) and the way the limb runs there; null when it has no such limb. */
  limbAt(name: string, f: number) {
    const l = this.limbs[name];
    if (!l) return null;
    const a = l.r.clone().applyMatrix4(this.bones[l.i]),
      m = l.m.clone().applyMatrix4(this.bones[l.i]),
      b = m.clone(),
      t = l.t.clone().applyMatrix4(this.bones[l.i + 1]);
    if (f < 0.5) return { p: a.lerp(m, f * 2), dir: m.sub(a).normalize() };
    return { p: b.lerp(t, (f - 0.5) * 2), dir: t.sub(b).normalize() };
  }

  /** Forgets how the body moved, so that a newly placed character is not flung about. */
  settle() {
    this.prev = null;
  }

  apply(p: Pose, dt: number) {
    this.time += dt;
    this.u.uPush.value.w = this.u.uFar.value.w = 0; // limbs and ears are posed unpressed
    // Rigid body matrix: tilt about the base, flips about the middle.
    const B = this.body,
      cy = H * 0.5;
    B.makeRotationFromEuler(e1.set(p.pitch, p.yaw, p.roll));
    if (p.fx || p.fy || p.fz) {
      M.makeRotationFromEuler(e1.set(p.fx, p.fy, p.fz));
      N.makeTranslation(0, cy, 0)
        .multiply(M)
        .multiply(M.clone().makeTranslation(0, -cy, 0));
      B.multiply(N);
    }
    B.setPosition(A.setFromMatrixPosition(B).add(Bv.set(p.x, p.y + LEG, p.z)));
    // Soft body: springs follow the pose and react to how the body is thrown around.
    const centre = this.bodyPoint(0, 0.9, 0),
      prev = this.prev,
      S = this.sp,
      j = this.j,
      b = this.c.bounce;
    let ax = 0,
      ay = 0,
      az = 0,
      aw = 0;
    if (prev && dt > 0) {
      const vx = (centre.x - prev.x) / dt,
        vy = (centre.y - prev.y) / dt,
        vz = (centre.z - prev.z) / dt,
        vw = (p.yaw - prev.yaw) / dt;
      ax = clamp((vx - prev.vx) / dt, -160, 160);
      ay = clamp((vy - prev.vy) / dt, -160, 160);
      az = clamp((vz - prev.vz) / dt, -160, 160);
      aw = clamp((vw - prev.vw) / dt, -200, 200);
      this.prev = { x: centre.x, y: centre.y, z: centre.z, yaw: p.yaw, vx, vy, vz, vw };
    } else this.prev = { x: centre.x, y: centre.y, z: centre.z, yaw: p.yaw, vx: 0, vy: 0, vz: 0, vw: 0 };
    const local = new Vector3(ax, ay, az).applyMatrix3(new Matrix3().setFromMatrix4(B).transpose());
    const n = Math.max(1, Math.ceil(dt * 240)),
      h = dt / n;
    for (let i = 0; i < n; i++) {
      S.s.v -= local.y * 0.085 * b * h;
      S.bx.v -= local.x * 0.11 * b * h;
      S.bz.v -= local.z * 0.1 * b * h;
      S.tw.v -= aw * 0.14 * b * h;
      S.s.step(1 + p.sq, 4.6, 0.2, h);
      S.bx.step(p.bx, 3.6, 0.2, h);
      S.bz.step(p.bz, 3.6, 0.22, h);
      S.tw.step(p.tw, 4, 0.22, h);
      S.mx.v += local.x * 0.02 * h;
      S.mz.v += local.z * 0.02 * h;
      S.mx.step(0, 6, 0.14, h);
      S.mz.step(0, 6, 0.14, h);
      S.belly.step(0, 6.5, 0.13, h);
      S.rip.step(0, 9, 0.12, h);
      if (!this.held) this.squash.step(1, 4.6, 0.2, h);
    }
    j.s = S.s.x = clamp(S.s.x, 0.4, 1.5);
    j.bx = clamp(S.bx.x, -0.95, 0.95);
    j.bz = clamp(S.bz.x, -0.95, 1.15);
    j.tw = clamp(S.tw.x, -1.2, 1.2);
    j.mx = clamp(S.mx.x, -0.16, 0.16);
    j.mz = clamp(S.mz.x, -0.16, 0.16);
    j.belly = clamp(S.belly.x, -0.14, 0.18);
    j.rip = clamp(S.rip.x, -0.1, 0.1);
    this.u.uJ0.value.set(j.s, j.bx, j.bz, j.tw);
    this.u.uJ1.value.set(j.mx, j.mz, j.belly, j.rip);
    this.bubble(p.boil, p.melt, dt);
    this.u.uHot.value = clamp(p.hot);
    this.u.uFlash.value *= Math.exp(-dt * 25);
    this.u.uBlush.value = clamp(p.blush);
    this.u.uSoot.value = clamp(p.soot);
    this.sticker?.mesh.material.color
      .set("#fff")
      .lerp(HOT, clamp(p.hot) * 0.45)
      .lerp(SOOT, clamp(p.soot) * 0.8);
    this.bones[0].copy(B);

    // Arms and legs reach for targets given on the stage or on the body.
    for (const s of ["L", "R"] as const) {
      const a = this.limbs["arm" + s],
        t = v().set(p[`h${s}x`], p[`h${s}y`], p[`h${s}z`]),
        tb = t.clone().applyMatrix4(B);
      t.lerp(tb, p[`hb${s}`]);
      const F = this.frame(a.r, m4());
      const R = this.limbFrom(F, t, { i: a.i, d: a.d, o: a.r }, 0.5, 2.7);
      const mid = a.m.clone().applyMatrix4(this.bones[a.i]),
        tip = a.t.clone().applyMatrix4(this.bones[a.i]);
      // The outer half trails behind a fast hand.
      if (!a.Q) a.Q = tip.clone();
      const follow = 1 - Math.exp(-dt * 34);
      a.Q.lerp(tip, follow);
      const trail = a.Q.clone().sub(tip).clampLength(0, 0.2);
      this.limbFrom(
        m4().makeRotationFromQuaternion(R).setPosition(mid),
        tip.add(trail),
        { i: a.i + 1, d: a.d2, o: a.m },
        0.6,
        1.6,
      );

      const l = this.limbs["leg" + s],
        f = v().set(p[`f${s}x`], p[`f${s}y`], p[`f${s}z`]),
        fb = f.clone();
      fb.y -= LEG;
      fb.applyMatrix4(B);
      f.lerp(fb, p.fb);
      q1.setFromEuler(e1.set(p[`f${s}p`], p[`f${s}w`], 0));
      const QB = new Quaternion().setFromRotationMatrix(N.extractRotation(B)).multiply(q1),
        Q = q1.clone().slerp(QB, p.fb);
      if (f.y < 0.005 && p.fb < 0.5) f.y = 0.005;
      const X = this.bones[l.i + 1].makeRotationFromQuaternion(Q).setPosition(f);
      X.multiply(M.makeTranslation(-l.t.x, -l.t.y, -l.t.z));
      const ankle = l.m.clone().applyMatrix4(X);
      this.limbFrom(this.frame(l.r, m4()), ankle, { i: l.i, d: l.d1, o: l.r }, 0.45, 3.2);
    }
    const Q = (x: number, y: number, z: number) => new Quaternion().setFromEuler(new Euler(x, y, z));
    const fd = Math.min(dt, 1 / 30),
      sub = Math.max(1, Math.ceil(fd * 120));
    for (let i = 0; i < sub; i++) {
      const d = fd / sub;
      if (this.id === "dog")
        for (const s of [-1, 1]) {
          const e = s < 0 ? p.earL : p.earR,
            q = Q(0, s * -0.12 + p.earF * s * -0.4, s * (-0.72 + e * 1.1));
          this.floppy(s < 0 ? "earL" : "earR", q, Q(0, 0, s * (-0.55 + e * 0.5)), 2.9, 0.2, d);
        }
      if (this.id === "cat")
        for (const s of [-1, 1]) {
          let e = s < 0 ? p.earL : p.earR;
          // Under a hat the ears lie out to its sides, but never so flat that they sink into the head.
          if (this.hat?.ears) e = Math.max(e + this.hat.ears, Math.min(e, -1));
          const q = Q(p.earF * 0.6, 0, s * (Math.min(e, 0) * 1.0 + Math.max(e, 0) * 0.15));
          this.floppy(s < 0 ? "earL" : "earR", q, Q(0, 0, 0), 9, 0.3, d, 0.95, 0.6);
        }
      // The tuft lies down when both ears would, for example under a keyboard carried on the head.
      const down = Math.min(p.earL, p.earR, 0);
      this.floppy(
        "tuft",
        Q(p.earF * -0.5 + down * 1.5, 0, p.earL * 0.3 - p.earR * 0.3),
        Q(down * 0.5, 0, 0),
        5,
        0.2,
        d,
        0.95,
        0.5,
      );
      const cat = this.id === "cat",
        w = this.time;
      const tail = Q(cat ? p.tailUp * -0.4 : p.tailUp * 0.5, p.wag * 0.5, p.wag * (cat ? 0.5 : 0.9));
      const tip = cat ? Q(Math.sin(w * 1.3) * 0.22, 0, Math.sin(w * 1.7) * 0.4 + p.wag * 0.5) : Q(0, 0, p.wag * 0.6);
      this.floppy("tail", tail, tip, cat ? 2.2 : 4.5, cat ? 0.3 : 0.18, d);
    }
    this.pressIn();
    this.armShade();
    this.face(p, dt);
    for (const d of this.doctor) {
      this.frame(d.at, d.g.matrix);
      d.g.matrixWorldNeedsUpdate = true;
    }
    if (this.id === "goat")
      for (const s of [-1, 1])
        this.floppy(s < 0 ? "earL" : "earR", new Quaternion(), new Quaternion(), 4, 0.25, Math.min(dt, 1 / 60));
    if (this.hat) this.wearHat(this.hat, local.y, dt);
    this.stem.matrix.copy(this.frame(A.set(0, 0.12, 0).clone(), m4()));
  }

  private wearHat(hat: Hat, ay: number, dt: number) {
    hat.step(ay, dt);
    hat.place(this.frame(hat.anchor, HEAD, hat.normal));
    // Under a hat the word on top and the duck's tuft are not seen.
    this.legend.material.visible = !this.own && hat.worn < 0.5;
    const tuft = this.limbs.tuft;
    if (!tuft) return;
    const k = 1 - 0.95 * hat.worn,
      r = tuft.r;
    N.makeTranslation(r.x, r.y - 0.3 * hat.worn, r.z)
      .multiply(M.makeScale(k, k, k))
      .multiply(M.makeTranslation(-r.x, -r.y, -r.z));
    this.bones[tuft.i].multiply(N);
    this.bones[tuft.i + 1].multiply(N);
  }

  private face(p: Pose, dt: number) {
    // Blinking happens here so that every motion has it.
    this.blinkT += dt;
    if (this.time > this.nextBlink) {
      this.blinkT = 0;
      this.nextBlink = this.time + (Math.random() < 0.2 ? 0.28 : 1.8 + Math.random() * 3.2);
    }
    const bl = this.blinkT < 0.16 ? Math.abs(this.blinkT / 0.08 - 1) : 1,
      open = p.open * bl,
      e = this.c.eye,
      dx = p.lx * 0.13,
      dy = p.ly * 0.1;
    this.sp.mouth.step(p.mouth, 7, 0.45, Math.min(dt, 1 / 60));
    const mo = clamp(this.sp.mouth.x, 0, 1.25);
    const onMuzzle = [this.nose, this.hole, this.smile, this.tongue];
    const put = (g: Group, x: number, y: number, fn: (m: Matrix4) => void) => {
      const a = this.anchor(x, y, onMuzzle.includes(g) ? this.f : this.plain, true);
      fn(g.matrix.copy(this.frame(new Vector3().fromArray(a.p), m4(), a.n, true)));
    };
    const loc = (m: Matrix4, x: number, y: number, z: number, rx = 0, rz = 0, sx = 1, sy = sx, sz = sx) => {
      m.multiply(M.compose(A.set(x, y, z), q1.setFromEuler(new Euler(rx, 0, rz)), Bv.set(sx, sy, sz)));
    };
    for (const E of this.eyes) {
      put(E.g, E.s * e.x + dx, e.y + dy, (m) => loc(m, 0, 0, 0.012));
      const hap = p.happy > 0.5,
        sq = p.squint > 0.5,
        shut = open < 0.12,
        ko = p.ko > 0.5;
      const swirl = p.swirl > 0.5 && !ko;
      E.swirl.visible = swirl;
      E.swirl.rotation.z = -this.time * 11 * E.s;
      E.ko.visible = ko;
      E.happy.visible = hap && !sq && !ko && !swirl;
      E.sq.visible = sq && !ko && !swirl;
      E.shut.visible = shut && !hap && !sq && !ko && !swirl;
      E.open.visible = !hap && !sq && !shut && !ko && !swirl;
      E.open.scale.set(e.r[0] * lerp(1.1, 1, clamp(open)), e.r[1] * Math.max(0.12, Math.min(open, 1.3)), e.r[2]);
      const lid = clamp(e.lid * (p.open > 1.05 ? 0 : 1) + p.lid * (e.lid ? 0.55 : 1));
      E.lid.visible = lid > 0.02;
      E.lid.material.color.copy(E.skin).lerp(HOT, this.u.uHot.value * 0.6);
      E.lid.rotation.x = lerp(-Math.PI / 2, Math.PI / 2, lerp(0.22, 0.95, lid));
      E.spots[0].position.y = lid > 0.2 ? -0.12 : 0.4;
      E.brow.visible = p.brow > 0.05 && !ko;
      put(E.brow, E.s * (e.x - 0.01) + dx, e.y + dy + e.r[1] + 0.1 + p.browA * 0.02, (m) =>
        loc(m, 0, 0, 0.015, 0, E.s * p.browA * 0.55, clamp(p.brow)),
      );
    }
    if (this.up && this.low) {
      const y = 0.69 + dy * 0.8,
        X = dx * 1.1;
      put(this.up, X, y, (m) => loc(m, 0, 0.02, 0, -mo * 0.3));
      put(this.low, X, y, (m) => loc(m, 0, -0.04 - mo * 0.03, -0.01, mo * 0.72));
      this.hole.visible = mo > 0.06;
      put(this.hole, X, y, (m) => loc(m, 0, -0.03, 0.02, mo * 0.2, 0, 1, 0.02 + mo * 0.12, 0.8));
      this.tongue.visible = p.tongue > 0.04;
      // It comes out between the bills: its root rides inside the lower one.
      put(this.tongue, X, y, (m) => {
        loc(m, 0, -0.04 - mo * 0.03, -0.01, mo * 0.72);
        loc(m, 0, 0.04, 0.07, 0, 0, 0.9);
        loc(m, 0, 0, 0, this.tongueSwing(dt) - 1.15, 0, 0.95, p.tongue, 1);
      });
    } else if (this.nose && this.smile) {
      const dog = this.id === "dog" || this.id === "goat",
        y = dog ? 0.74 : 0.765,
        X = dx * 1.2,
        Y = y + dy;
      put(this.nose, X, Y, (m) => loc(m, 0, 0, dog ? 0.03 : 0.012));
      const my = dog ? 0.585 : 0.675;
      this.bendLip(X, my + dy);
      // The puppy's tongue goes in right under the smile line: the line lies over its top, with no dark hole between.
      const out = dog ? clamp(p.tongue * 3) : 0;
      put(this.smile, X, my + dy, (m) => loc(m, 0, 0, 0.008 + out * 0.06));
      this.hole.visible = mo > 0.05 && out < 1;
      const hy = my + dy - 0.05 - mo * 0.075;
      put(this.hole, X, hy, (m) =>
        loc(m, 0, 0, 0.0, 0, 0, (0.8 + mo * 0.35) * (1 - out), (0.01 + mo * (dog ? 0.15 : 0.12)) * (1 - out), 1),
      );
      this.tongue.visible = p.tongue > 0.04;
      // Its root sits under the smile line, so the lips overlap it.
      put(this.tongue, X, hy - mo * 0.03, (m) => {
        loc(m, 0, dog ? mo * 0.075 + 0.022 : -0.025, dog ? 0.015 : 0.035, 0, 0, dog ? 1.0 : 0.8);
        // Never swung back into the muzzle, which would poke through its middle.
        loc(m, 0, 0, 0, Math.min(this.tongueSwing(dt) - 0.4, -0.45), 0, 1, p.tongue * 1.15, 1);
      });
      this.whisk.forEach((w, i) =>
        put(w.g, w.x + dx * 0.5, w.y + dy * 0.5, (m) =>
          loc(m, 0, 0, 0, 0, Math.sin(this.time * 3 + i) * 0.03 + this.sp.s.v * 0.05),
        ),
      );
    }
  }

  // A flat line would sink into one side of the muzzle as the face looks around, and break in two.
  private bendLip(x: number, y: number) {
    if (!this.lip.length || (Math.abs(x - this.lipAt[0]) < 0.002 && Math.abs(y - this.lipAt[1]) < 0.002)) return;
    this.lipAt = [x, y];
    const { p, n } = this.anchor(x, y, this.f, true),
      w = 0.13,
      d = -0.085;
    for (const half of this.lip) {
      // How far the surface is from the flat face of the line, at nine points along this half.
      const rise = arc(w, d).map(([ax, ay]) => {
        const q = march(this.f, [x + half.x + ax, y + ay, 1.6], [0, 0, -1]);
        return (q[0] - p[0]) * n.x + (q[1] - p[1]) * n.y + (q[2] - p[2]) * n.z;
      });
      for (const { mesh, flat } of half.parts) {
        const at = mesh.geometry.attributes.position;
        for (let i = 0; i < at.count; i++) {
          const t = clamp((flat[i * 3] / w + 1) * 4, 0, 7.999),
            k = Math.floor(t);
          at.setZ(i, flat[i * 3 + 2] + lerp(rise[k], rise[k + 1], t - k));
        }
        at.needsUpdate = true;
        mesh.geometry.computeBoundingSphere();
      }
    }
  }

  private tongueSwing(dt: number) {
    const s = this.sp.tong;
    s.v += this.sp.s.v * 2 * Math.min(dt, 1 / 60);
    s.step(-0.1, 3, 0.2, Math.min(dt, 1 / 60));
    return clamp(s.x, -0.8, 0.5);
  }
}
