// Bringing back one that cannot get up: a shaft of light comes down, it is lifted up in it, the wounds go out into
// the light one by one, and it is set down again wide awake. rest.ts plays it as it does a treatment.
import {
  AdditiveBlending,
  CircleGeometry,
  BackSide,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  ShaderMaterial,
  Vector3,
  type Scene,
} from "three";
import { starGeometry } from "./fx";
import { flat, hand, stand, type Cue } from "./motions";
import type { Character, Pose } from "./rig";
import { clamp, smooth } from "./sdf";
import { REVIVE_S } from "./wounds";

/** Back on the floor: from here the record is cleared. */
export const REVIVED_AT = 8.3;
/** How far the wounds have gone out, 0 to 1. */
export const purified = (t: number) => clamp((t - 3.3) / 3);

const { sin, cos, PI } = Math;
const bump = (u: number) => sin(PI * clamp(u));
const vec = new Vector3();

export class Revive {
  /** The light. It is not in the way of anything. */
  readonly root = new Group();
  private glow = { value: 0 };
  private motes: Mesh[] = [];

  constructor(scene: Scene) {
    // The shaft is drawn behind the character only: over it, the gold would dull its own colours.
    const material = (vertex: string, fragment: string) =>
      new ShaderMaterial({
        uniforms: { k: this.glow },
        transparent: true,
        depthWrite: false,
        side: BackSide,
        vertexShader: vertex,
        fragmentShader: fragment,
      });
    // Soft at its sides (where it is seen edge on) and fading out upwards.
    const shaft = material(
      "varying vec3 n; varying vec3 v; varying float h; void main(){ vec4 p = modelViewMatrix * vec4(position, 1.); n = normalMatrix * normal; v = -p.xyz; h = uv.y; gl_Position = projectionMatrix * p; }",
      "uniform float k; varying vec3 n; varying vec3 v; varying float h; void main(){ float soft = pow(abs(dot(normalize(n), normalize(v))), 1.6); float a = k * soft * 0.5 * (1. - smoothstep(.22, .62, h)); gl_FragColor = vec4(1., .8, .22, a); }",
    );
    const pool = material(
      "varying vec2 q; void main(){ q = uv - .5; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
      "uniform float k; varying vec2 q; void main(){ gl_FragColor = vec4(1., .82, .25, k * .55 * (1. - smoothstep(.14, .5, length(q)))); }",
    );
    for (const [top, bottom] of [
      [0.85, 1.55],
      [0.4, 0.95],
    ]) {
      const cone = new Mesh(new CylinderGeometry(top, bottom, 8, 48, 1, true), shaft);
      cone.position.y = 4;
      this.root.add(cone);
    }
    const floor = new Mesh(new CircleGeometry(1.9, 48).rotateX(PI / 2), pool); // back side up, as the shaft
    floor.position.y = 0.015;
    this.root.add(floor);
    const star = starGeometry();
    const gold = new MeshBasicMaterial({ color: "#ffcf3f", transparent: true, blending: AdditiveBlending });
    const white = new MeshBasicMaterial({ color: "#fff3c4" });
    for (let i = 0; i < 18; i++) {
      const o = new Mesh(star, i % 3 ? gold : white);
      this.motes.push(o);
      this.root.add(o);
    }
    this.root.visible = false;
    scene.add(this.root);
  }

  /** `t` seconds into it. */
  pose(p: Pose, c: Cue, t: number) {
    const up = smooth(1.2, 3.4, t) * (1 - smooth(6.6, 8.2, t));
    const lying = 1 - smooth(1.1, 2.7, t);
    const wake = smooth(8.3, 8.5, t);
    const clock = c.calm ? 0 : t;
    // Floating upright, eyes shut in bliss, arms open and chest to the light.
    p.happy = 1;
    p.mouth = 0.15;
    p.sq = sin(clock * 2) * 0.02;
    p.bz = -0.16 * up;
    p.yaw = sin(clock * 1.1) * 0.3 * up;
    p.earL = p.earR = -0.5 * up;
    p.tailUp = 0.3;
    p.fb = 1;
    p.fLp = p.fRp = 0.55 * up;
    hand(p, "L", -1.5, 0.55 + 0.35 * up, 0.5, 1);
    hand(p, "R", 1.5, 0.55 + 0.35 * up, 0.5, 1);
    stand(p, ((c.calm ? 0.3 : 1) + sin(clock * 2.3) * 0.06) * up);
    // Feet hang loose below it in the air.
    p.fLy -= 0.16 * up;
    p.fRy -= 0.16 * up;
    p.fLz += 0.3 * up;
    p.fRz += 0.3 * up;
    // Lifted off the floor, not stood up: it rolls upright as it rises.
    flat(p, c, lying);
    if (wake) {
      // Eyes pop wide open, then shine.
      p.happy = t > 8.9 ? 1 : 0;
      p.open = 1.3;
      const hop = bump((t - 8.4) / 0.6);
      stand(p, hop * (c.calm ? 0.1 : 0.55));
      p.sq += hop * 0.14;
      p.mouth = 0.7;
      p.tongue = c.ch.id === "dog" ? 1 : 0;
      p.wag = sin(clock * 22) * 1.3;
      p.tailUp = 0.9;
      p.earL = p.earR = 0.5 * hop;
      hand(p, "L", -1.35, 1.35, 0.35, 1);
      hand(p, "R", 1.35, 1.35, 0.35, 1);
    }
    // The soul comes home first: from where it hovered down into its face.
    if (t < 1.5) {
      const home = smooth(0.35, 1.35, t);
      vec.set(-0.95 + 0.95 * home, 2.3 - 1.25 * home, 0.4 + 0.9 * home);
      c.fx.ghost(vec, 0.95 * (1 - smooth(1.1, 1.5, t)), -0.6 * home, 1 + bump((t - 0.8) / 0.7));
    }
    if (c.pass(1.4, c.t)) c.ch.kick("s", 4);
    if (c.pass(REVIVED_AT, c.t)) {
      c.ch.kick("s", -6);
      c.ch.kick("belly", 3);
      c.fx.dust(0, 0, 0.4, 10, 1.1);
    }
  }

  hide() {
    this.root.visible = false;
  }

  /** Places the light after the character has its pose; `t` null when nobody is being revived. */
  after(t: number | null, ch: Character, calm: boolean) {
    this.root.visible = t !== null && ch.root.visible;
    if (t === null) return;
    const k = smooth(0, 1, t) * (1 - smooth(8.5, REVIVE_S, t));
    // It brightens for a moment with every wound that goes out into it.
    const u = purified(t);
    this.glow.value = k * (calm || u <= 0 || u >= 1 ? 1 : 1 + 0.25 * Math.abs(sin(u * PI * 12)));
    this.motes.forEach((o, i) => {
      const rise = ((calm ? 0 : t * (0.22 + (i % 5) * 0.03)) + i * 0.137) % 1;
      const a = i * 2.4 + (calm ? 0 : t * 0.7);
      const r = 0.75 + (i % 4) * 0.2;
      o.position.set(cos(a) * r, rise * 3.6, sin(a) * r * 0.7);
      o.rotation.set(0, calm ? 0 : t * 2 + i, i);
      o.scale.setScalar(Math.max(1e-3, (0.035 + (i % 3) * 0.022) * bump(rise) * k));
    });
  }
}
