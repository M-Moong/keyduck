// Being hit and petted: the weapon's swing, how each character takes it, and what stays afterwards.
// The rules are in hit.ts. Reactions lie on top of the running motion, so typing never stops for them.
import { Matrix4, Mesh, MeshStandardMaterial, Vector3, type BufferGeometry, type Group, type Scene } from "three";
import type { CharId } from "./chars";
import { starGeometry, type Fx } from "./fx";
import { Hits, THROWN, WEAPONS, type Outcome, type Weapon } from "./hit";
import { MOTIONS, type Cue, type MotionId } from "./motions";
import type { Pose } from "./rig";
import { clamp, lerp, smooth } from "./sdf";
import type { Show } from "./show";
import { CRIT_SHOW, hitStop, pickStyle, STYLES, swingK, type Style } from "./strikes";
import { MOVES } from "./swing";
import { bruise, glove, makeWeapon, swelling } from "./weapons";

export type Report =
  | { type: "hit"; outcome: Outcome; weapon: Weapon; combo: number; ko: boolean; typing: boolean; x: number; y: number }
  | { type: "pet"; nth: number; makeup: boolean; area: "head" | "cheek" | "belly" } // nth: how many pats in this go; makeup: it had been beaten
  | { type: "stroked" } // the hand was lifted: one petting is over
  | { type: "up"; variant: number }
  | { type: "sulk" }
  | { type: "patient" } // a blow at someone who is resting: nothing happens
  | { type: "pop"; boom: boolean }
  | { type: "healed" } // looked after itself, and all marks came off
  | { type: "visited" }; // the doctor took them all off

const SULK: Record<CharId, MotionId> = { dog: "cry", duck: "strike", cat: "guard" };
const IMPACT = 0.2; // seconds of swing, unless its style takes another
const AFTER = 0.34; // the weapon stays this long after it landed
const AIR = 6; // copies of a thrown weapon; beyond that the oldest is thrown again
const FLIGHT = 1.15;
const DODGE_TIME = 0.75;
const MARKS = 14; // seconds a bump or bruise stays
const { sin, cos, abs, PI, max, min } = Math;
const bump = (u: number) => sin(PI * clamp(u));

interface Swing {
  g: Group;
  id: Weapon;
  n: number; // which of a handful, 0 for the one that hits
  t: number;
  from: number; // -1: comes from the left
  at: Vector3;
  style: Style;
  land: (() => void) | null;
  beats: number[]; // taps still to be felt
  stay: number;
}
interface Reaction {
  t: number;
  push: number; // -1 or 1: where the blow sends the body
  weapon?: Weapon;
  style?: Style;
  outcome: Outcome;
  combo: number;
  end?: "press" | "fly"; // a critical with its close-up: squashed, then off and back
}

export class Brawl {
  readonly hits = new Hits();
  onReport?: (r: Report) => void;
  calm = false;
  freeze = 0;
  // A critical on its way or being shown; `left` is in real seconds, `spot` where it presses and which way.
  private crit: {
    swing: Swing;
    ko: boolean;
    phase: "coming" | "press" | "end";
    left: number;
    spot: { p: Vector3; dir: Vector3; n: Vector3 }; // `n` the way out of the skin there
  } | null = null;
  private now = 0;
  private swings: Swing[] = []; // one swung weapon at a time, or any number of thrown ones
  private last: Partial<Record<Weapon, string>> = {}; // each weapon's latest style, not to be repeated
  private spare: Record<Weapon, Group[]>;
  private react: Reaction | null = null;
  // The petting hand is down on the character. `t` is how long it has stayed, `k` how much it is felt,
  // `x` where it is across the body (-1 to 1) and `vx` how fast it sweeps, in half bodies a second.
  private rub = {
    on: false,
    t: 0,
    k: 0,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    hx: 0,
    hy: 0,
    near: 0,
    nth: 0,
    heart: 0,
    area: "head" as "head" | "cheek" | "belly",
  };
  private dodge: { t: number; push: number } | null = null; // apart from react, so the next hit does not cut it short
  private tears = 0; // seconds of crying left
  private halo: Mesh[] = [];
  private gloves = [glove(-1), glove(1)];
  private gloved = 0; // seconds the gloves stay on after a block
  private lump = swelling();
  private patch = bruise();
  private lumpLeft = 0;
  private patchLeft = 0;
  private lumpX = 0;
  // Where on the body, as modelled (`p` and the way out `n`); saved marks from before have only a spot on the front face.
  private patchAt: { x: number; y: number } | { p: number[]; n: number[] } = { x: 0, y: 0 };
  private flew = false;

  constructor(
    private show: Show,
    scene: Scene,
    private fx: Fx,
    key: BufferGeometry,
  ) {
    this.spare = Object.fromEntries(
      WEAPONS.map((w) => [w, Array.from({ length: THROWN.has(w) ? AIR : 1 }, () => makeWeapon(w, key))]),
    ) as Record<Weapon, Group[]>;
    const star = starGeometry();
    const gold = new MeshStandardMaterial({
      color: "#ffd24a",
      roughness: 0.4,
      emissive: "#ffb300",
      emissiveIntensity: 0.45,
    });
    this.halo = [0, 1, 2, 3].map(() => new Mesh(star, gold));
    this.patch.matrixAutoUpdate = false;
    const all = [...Object.values(this.spare).flat(), ...this.halo, ...this.gloves, this.lump, this.patch];
    for (const o of all) {
      o.visible = false;
      scene.add(o);
    }
  }

  reset() {
    this.hits.reset();
    this.clear();
    this.react = this.dodge = this.crit = null;
    this.show.ch?.unpress();
    this.rub.on = false;
    this.rub.k = this.rub.t = 0;
    this.tears = this.freeze = this.gloved = this.lumpLeft = this.patchLeft = 0;
  }

  /** What a blow has left behind, for another window to carry on from. */
  snapshot() {
    const { tears, gloved, lumpLeft, lumpX, patchLeft, patchAt } = this;
    return { hits: this.hits.save(this.now), tears, gloved, lumpLeft, lumpX, patchLeft, patchAt };
  }

  restore({ hits, ...left }: ReturnType<Brawl["snapshot"]>) {
    this.reset();
    this.hits.load(this.now, hits);
    Object.assign(this, left);
  }

  /** `x`, `y` as in Show.locate; `px`, `py` are only handed back for the words on screen. `only`: this style. */
  strike(weapon: Weapon, x: number, y: number, px: number, py: number, only?: string) {
    const { show } = this;
    if (this.locked) return;
    if (show.blown) return this.onReport?.({ type: "patient" });
    const ch = show.ch;
    if (MOTIONS[show.id].asleep) show.home();
    show.stir(0);
    // A photo keycap may move on the cat's body, but is no cat: it dodges as the duck does.
    const who = ch.own ? "duck" : (ch.id as CharId);
    const head = y > 0.35;
    // With every wound it can have, it only rocks a little.
    const r = show.full ? { outcome: "down" as const, combo: 0, ko: false } : this.hits.hit(this.now, who);
    const style = STYLES[weapon].find((s) => s.id === only) ?? pickStyle(weapon, x, y, r.combo, this.last[weapon]);
    this.last[weapon] = style.id;
    const from = abs(x) < 0.12 ? (Math.random() < 0.5 ? -1 : 1) : Math.sign(x);
    const closeUp = r.outcome === "crit" && !this.calm;
    // The point of the clicked pixel, carried along the camera's ray out to the front of the body.
    const base = ch.bodyPoint(0, 0.75, 0.5);
    const near = base.clone().add(new Vector3(x, y * 0.75, 0)); // as in Show.locate
    const ray = near.clone().sub(show.st.cam.position);
    const depth = ch.bodyPoint(0, 0.75, 1.05).sub(base);
    let click = near.clone().addScaledVector(ray, depth.length() / depth.normalize().dot(ray));
    // A critical is aimed at the skin itself, so that the press is under the weapon.
    if (closeUp) {
      const { p, n } = ch.contact(click, show.st.cam.position);
      click = ch.bodyPoint(...p.addScaledVector(n, 0.1).toArray());
    }
    const at = click; // every blow lands where it was clicked
    const typing = show.typing;
    // Out of the way while the weapon is still coming.
    if (r.outcome === "miss") {
      this.react = null;
      this.dodge = { t: 0, push: -from };
    }
    // A swung blow before is cut short, felt at once if it had not landed, and its time stop with it. Thrown ones
    // fly on beside a new throw, but not beside a critical: that one has the scene to itself.
    for (const s of [...this.swings])
      if (closeUp || !THROWN.has(s.id) || !THROWN.has(weapon)) {
        s.land?.();
        this.putAway(s);
      }
    this.freeze = 0;
    const g = this.take(weapon);
    const swing: Swing = {
      g,
      id: weapon,
      n: 0,
      t: 0,
      from,
      at,
      style,
      land: null,
      beats: [],
      stay: style.stay ?? AFTER,
    };
    swing.land = () => {
      const close = this.crit?.swing === swing ? this.crit : null;
      if (close) Object.assign(close, { phase: "press", left: CRIT_SHOW.press });
      if (r.outcome !== "miss")
        this.react = {
          t: 0,
          push: -from,
          weapon,
          style,
          outcome: r.outcome,
          combo: r.combo,
          end: close ? "press" : undefined,
        };
      if (r.outcome === "block" || r.outcome === "counter") this.gloved = this.hits.grudge ? 1.2 : 0;
      if (r.outcome === "hit" || r.outcome === "crit") {
        this.feel(weapon, style, -from, at, head, x, r.outcome === "crit", r.combo, typing);
        if (!THROWN.has(weapon) && !close) swing.beats = [...(style.beats ?? [])];
        // Stopping time for every plain hit of a barrage would stop all that is still flying, and it stutters. Those of
        // one click share `at`.
        const barrage = r.outcome === "hit" && !r.ko && this.swings.some((o) => o.at !== at);
        this.freeze = this.calm || barrage ? 0 : hitStop(r.outcome, r.ko);
      } else {
        if (r.outcome === "block") {
          ch.kick("belly", 1.5);
          this.fx.hit(at.x, at.y, at.z + 0.2, 4);
        } else if (r.outcome === "down") {
          // Lying there: a poke, as with a toe.
          ch.kick("belly", 2 * (this.calm ? 0.3 : 1));
          this.fx.hit(at.x, at.y, at.z + 0.2, 2);
        }
      }
      if (r.ko && !close) show.fall(); // else when it is let up
      this.onReport?.({ type: "hit", weapon, typing, x: px, y: py, ...r });
    };
    this.swings.push(swing);
    if (closeUp) {
      // In where it lands, tilted by the way the weapon comes (its path just before the landing).
      const spot = ch.contact(at, show.st.cam.position);
      const path = (k: number) => (MOVES[style.id]({ g, at, from, n: 0, k, u: 0 }), g.position.clone());
      const before = path(0.85);
      const come = ch.bodyDirection(path(1).sub(before).normalize());
      const dir = spot.n.clone().negate().addScaledVector(come, 0.3).normalize();
      this.crit = { swing, ko: r.ko, phase: "coming", left: 0, spot: { p: spot.p, dir, n: spot.n } };
    }
    // A handful: the others follow the first, which alone is the hit.
    if (THROWN.has(weapon))
      (style.beats ?? []).forEach((wait, i) => {
        if (!this.spare[weapon].length) return;
        this.swings.push({ ...swing, g: this.take(weapon), t: -wait, n: i + 1, land: null });
      });
  }

  /** A critical has the scene: further blows and petting are not taken. */
  get locked() {
    return !!this.crit;
  }

  /** In the slow part of a critical. */
  get slow() {
    const c = this.crit;
    return !!c && (c.phase === "press" || (c.phase === "coming" && this.untilSlow(c.swing) <= 0));
  }

  // Of the swing's own time, which runs slow through the last `lead` real seconds.
  private untilSlow(s: Swing) {
    return (s.style.hit ?? IMPACT) - CRIT_SHOW.lead * CRIT_SHOW.scale - s.t;
  }

  /** `dt` real seconds as the whole scene lives them: fewer through the slow part of a critical. */
  tempo(dt: number) {
    if (this.calm) this.crit = null;
    const c = this.crit;
    if (!c) return dt;
    if (c.phase === "end") {
      if ((c.left -= dt) <= 0) this.crit = null;
      return dt;
    }
    const slow = c.phase === "press" ? min(dt, c.left) : dt - clamp(this.untilSlow(c.swing), 0, dt);
    if (c.phase === "press" && (c.left -= slow) <= 1e-6) this.letUp(c);
    return dt - slow * (1 - CRIT_SHOW.scale);
  }

  // The press is over: at full speed again, on to the end.
  private letUp(c: NonNullable<Brawl["crit"]>) {
    c.phase = "end";
    c.left = CRIT_SHOW.end;
    if (this.react) Object.assign(this.react, { t: 0, end: "fly" });
    this.flew = false;
    if (c.ko) this.show.fall();
  }

  // A free one of the weapon, or else the oldest in the air, felt at once if it had not landed.
  private take(weapon: Weapon) {
    if (!this.spare[weapon].length) {
      const s = this.swings.find((s) => s.id === weapon)!;
      s.land?.();
      this.putAway(s);
    }
    const g = this.spare[weapon].pop()!;
    g.visible = true;
    g.scale.setScalar(1e-3); // not seen where the last blow left it
    return g;
  }

  private feel(
    weapon: Weapon,
    style: Style,
    push: number,
    at: Vector3,
    head: boolean,
    x: number,
    crit: boolean,
    combo: number,
    typing: boolean,
  ) {
    const k = (crit ? 1.4 : 1) * (this.calm ? 0.3 : 1);
    // Shake, stars and dust all grow with the blow and with the combo.
    const power = (crit ? 1.8 : 1) * (1 + min(combo, 10) * 0.08);
    this.jolt(style.kick, push, k * 1.3);
    this.show.ch.kick("s", -4 * k);
    this.show.ch.kick("belly", 1.5 * k);
    if (!this.calm) this.show.ch.flash();
    this.show.shake(0.03 * power);
    this.fx.dust(at.x, at.y - 0.1, at.z, Math.round((weapon === "hammer" ? 5 : 3) * power), 0.9);
    this.fx.hit(at.x, at.y, at.z + 0.15, Math.round(5 * power));
    if (typing) this.tears = 2.6;
    if (crit || combo % 4 === 0) {
      if (head) {
        this.lumpLeft = MARKS;
        this.lumpX = clamp(x, -0.6, 0.6);
      }
      // The bruise stays where it was hit, and follows the body from there.
      if (crit || !head) {
        // The press of a critical is on the same point.
        const { p, n } = this.crit?.spot ?? this.show.ch.contact(at);
        this.patchLeft = MARKS;
        this.patchAt = { p: p.toArray(), n: n.toArray() };
      }
    }
    if (crit) {
      this.flew = false;
      this.fx.hit(at.x, at.y, at.z + 0.4, 10);
    }
  }

  private jolt(kick: Style["kick"], push: number, k: number) {
    for (const [name, v] of Object.entries(kick) as [keyof Style["kick"], number][])
      this.show.ch.kick(name, v * k * (name === "bx" || name === "tw" ? push : 1));
  }

  // A further tap of the same blow: felt, but not counted.
  private tap(s: Swing) {
    s.beats.shift();
    const side = s.style.flip && ((s.style.beats?.length ?? 0) - s.beats.length) % 2 ? -s.from : s.from;
    this.jolt(s.style.kick, -side, this.calm ? 0.2 : 0.6);
    this.fx.hit(s.at.x, s.at.y, s.at.z + 0.15, 3);
    // Shoved again, the other way when it came from there; one that is flying flies on.
    const r = this.react;
    if (r && r.outcome === "hit") {
      r.t = 0;
      r.push = -side;
    }
  }

  /** A weapon is on its way, or the character still shows what a blow did to it. */
  get busy() {
    return !!(this.swings.length || this.react || this.dodge) || this.tears > 0 || this.hits.dizzy !== "fine";
  }

  /** How fast the hand sweeps over the character, in half bodies a second; 0 when it is not on it. */
  /** The body is still posed by the hand: stroked, or on its way back from it. */
  get rubbing() {
    return this.rub.k > 0.01;
  }

  get rubSpeed() {
    return this.rub.on ? Math.min(3, Math.hypot(this.rub.vx, this.rub.vy)) : 0;
  }

  /**
   * Called every frame with where the hand is on the character (-1 to 1 across the body and up it), or null.
   * Pressed on it, the character is stroked; floating over it, its eyes follow the hand.
   */
  touching(down: boolean, at: { x: number; y: number } | null, dt: number) {
    const { show } = this;
    const rub = this.rub;
    rub.hx = at ? at.x : rub.hx;
    rub.hy = at ? at.y : rub.hy;
    rub.near += ((at && !show.blown ? 1 : 0) - rub.near) * (1 - Math.exp(-dt * 8));
    // Stroking does not bring back one that cannot get up.
    if (down && at && !show.blown && !show.full && !this.locked) {
      if (!rub.on) {
        rub.on = true;
        rub.x = at.x;
        rub.y = at.y;
        rub.vx = rub.vy = rub.t = rub.heart = 0;
        rub.nth = 1;
        if (MOTIONS[show.id].asleep) show.home();
        show.stir(0);
        const makeup = this.hits.down || this.hits.grudge || this.hits.daze >= this.hits.wobblyAt || this.tears > 0;
        this.hits.reset();
        this.tears = this.lumpLeft = this.patchLeft = this.gloved = 0;
        this.react = null;
        show.ch.kick("s", 3);
        this.fx.love(show.ch.headTop());
        if (show.id === "down" || show.id === "cry" || show.id === "strike" || show.id === "guard") show.home();
        this.onReport?.({ type: "pet", nth: 1, makeup, area: this.area() });
      } else {
        const k = 1 - Math.exp(-dt * 12);
        rub.vx += ((at.x - rub.x) / Math.max(dt, 1e-3) - rub.vx) * k;
        rub.vy += ((at.y - rub.y) / Math.max(dt, 1e-3) - rub.vy) * k;
        rub.x = at.x;
        rub.y = at.y;
      }
    } else if (rub.on) {
      rub.on = false;
      this.onReport?.({ type: "stroked" });
    }
  }

  /** Which part the hand is on: the belly low down, a cheek to the side, otherwise the head. */
  private area(): "head" | "cheek" | "belly" {
    const { x, y } = this.rub;
    return y < -0.45 ? "belly" : y < 0.25 && Math.abs(x) > 0.4 ? "cheek" : "head";
  }

  /** A key came in. While the grudge lasts, the character takes it its own way; true then. */
  typed() {
    const { show } = this;
    if (!this.hits.grudge || show.away) return false;
    if (show.id === "held") return true; // carried: no sulking until it is put down
    if (show.id === "down" && show.age < 1.1) return true; // let the fall be seen first
    const want = SULK[show.ch.id as CharId];
    if (show.id !== want) {
      show.play(want);
      this.onReport?.({ type: "sulk" });
    }
    return true;
  }

  step(dt: number) {
    this.now += dt;
    const was = this.hits.step(this.now, dt);
    if (was === "up") {
      const variant = (Math.random() * 3) | 0;
      if (this.show.full) this.hits.reset(); // no grudge from one who stays down
      if (this.show.id === "down") this.show.getUp(variant);
      this.onReport?.({ type: "up", variant });
    } else if (was === "calm" && ["cry", "strike", "guard"].includes(this.show.id)) this.show.home();
    this.tears -= dt;
    this.gloved -= dt;
    this.lumpLeft -= dt;
    this.patchLeft -= dt;
    if (this.dodge && (this.dodge.t += dt) > DODGE_TIME + 0.4) this.dodge = null;
    const rub = this.rub;
    rub.k += ((rub.on ? 1 : 0) - rub.k) * (1 - Math.exp(-dt * (rub.on ? 9 : 4)));
    if (rub.on) {
      rub.t += dt;
      rub.vx *= Math.exp(-dt * 3); // a hand held still stops sweeping
      rub.vy *= Math.exp(-dt * 3);
      rub.area = this.area();
      // Only moving counts: the longer it is stroked, the more it melts.
      rub.t += dt * (Math.max(0.15, Math.min(1, Math.hypot(rub.vx, rub.vy) * 1.5)) - 1);
      if (rub.t > rub.nth * 1.1) this.onReport?.({ type: "pet", nth: ++rub.nth, makeup: false, area: rub.area });
    } else if (rub.k < 0.01) rub.k = rub.t = 0;
    if (this.react) {
      this.react.t += dt;
      if (this.react.t > (this.react.outcome === "crit" ? 2 : 1.4)) this.react = null;
    }
  }

  /** Lays the dizziness and the latest blow over the pose of the running motion. */
  pose(p: Pose, c: Cue) {
    const who = c.ch.id as CharId;
    const soft = this.calm ? 0.3 : 1;
    const hurt =
      this.show.id === "gone" ||
      this.show.id === "down" ||
      this.show.id === "cry" ||
      this.show.id === "strike" ||
      this.show.id === "guard";
    const typing = this.show.typing;
    const dizzy = this.hits.dizzy;
    if (!hurt && (dizzy === "wobbly" || dizzy === "stars")) {
      const k = (dizzy === "stars" ? 1 : 0.6) * soft;
      p.roll += sin(this.now * 6) * 0.13 * k;
      p.bx += sin(this.now * 6 - 0.8) * 0.22 * k;
      p.x += sin(this.now * 3) * 0.16 * k;
      p.bz += sin(this.now * 4.3) * 0.12 * k;
      p.lid = max(p.lid, dizzy === "stars" ? 0.5 : 0.25);
      p.lx = sin(this.now * 8) * (dizzy === "stars" ? 0.9 : 0.3);
      p.ly = cos(this.now * 8) * (dizzy === "stars" ? 0.7 : 0);
      p.mouth = max(p.mouth, 0.35);
    }
    if (this.rub.k > 0.01 && !hurt && !this.show.blown) this.rubbed(p, c, who, soft);
    else if (this.rub.near > 0.02 && !hurt) this.watch(p);
    if (this.dodge && !hurt) this.evade(p, this.dodge.t, this.dodge.push, who, soft);
    const r = this.react;
    if (r) this.takeIt(p, c, r, who, soft, hurt, typing);
    if (this.tears > 0 && !hurt) {
      // Crying, but the work goes on: only the face and a sniffle, never the hands or the keyboard.
      const sob = sin(this.now * 17);
      p.happy = 0;
      p.brow = 1;
      p.browA = -1;
      p.lid = max(p.lid, 0.25);
      p.mouth = 0.35 + abs(sob) * 0.3;
      p.sq += sob * 0.02;
      p.earL = min(p.earL, -0.5);
      p.earR = min(p.earR, -0.5);
      if (c.every(0.11)) for (const s of [-1, 1]) this.fx.tear(c.ch.bodyPoint(s * 0.45, 0.92, 0.85), s);
    }
  }

  /**
   * Being stroked: it is pressed under the hand, dragged along after it and springs back. Where the hand is decides
   * the rest: the head melts, a cheek is rubbed against the hand, the belly tickles. The longer it is stroked
   * slowly the more it melts; rubbed fast it only shakes.
   */
  private rubbed(p: Pose, c: Cue, who: CharId, soft: number) {
    const { x, vx, t, area } = this.rub;
    const k = this.rub.k * soft;
    const fast = smooth(1.3, 2.6, Math.hypot(this.rub.vx, this.rub.vy));
    const melt = smooth(1.5, 8, t) * (1 - fast); // 0 pleased, 1 melted
    const sweep = Math.max(-1.5, Math.min(1.5, vx)) * k;
    const side = x < 0 ? -1 : 1;
    // Dragged along by the hand, and eased back when it lets go.
    p.x += x * 0.1 * k;
    p.roll -= (x * 0.06 + sweep * 0.035) * k * (1 + melt * 0.5);
    p.bx += (x * 0.04 + sweep * 0.1) * k;
    p.y -= (0.05 + melt * 0.07) * k; // pressed down, and sinking as it melts
    p.sq += (0.05 + melt * 0.07) * k;
    p.pitch += melt * 0.1 * k;
    p.roll += sin(this.now * 19) * 0.05 * fast * k; // rubbed too fast: it is shaken
    p.happy = Math.max(p.happy, this.rub.k);
    p.squint = p.ko = p.brow = 0;
    p.mouth = who === "cat" ? 0.08 : 0.3 + melt * 0.25;
    p.blush = Math.max(p.blush, this.rub.k * (0.35 + melt * 0.65));
    // Fur and feathers lie down in the direction of the stroke.
    p.earL -= sweep * 0.45;
    p.earR -= sweep * 0.45;
    if (area === "cheek") {
      // Rubs its cheek against the hand.
      p.roll -= side * 0.16 * k;
      p.yaw -= side * 0.22 * k;
      p.bx += sin(this.now * 5) * 0.08 * k;
      p.mouth = 0.15;
    } else if (area === "belly") {
      // Ticklish: wriggles and laughs.
      p.tw += sin(this.now * 23) * 0.09 * k;
      p.sq += sin(this.now * 31) * 0.03 * k;
      p.y += Math.abs(sin(this.now * 11)) * 0.05 * k;
      p.mouth = 0.55 + abs(sin(this.now * 13)) * 0.35;
      p.mouth = who === "cat" ? 0.3 + abs(sin(this.now * 13)) * 0.2 : p.mouth;
    }
    if (who === "cat") {
      // Purring: a fast tremble that grows, a slow tail.
      p.sq += sin(this.now * 28) * (0.012 + melt * 0.02) * k;
      p.wag = sin(this.now * 2.4) * 0.5;
      p.tailUp = 0.5 + melt * 0.4;
      if (area === "belly") {
        // A little paw-punch every few seconds.
        const u = t % 3;
        const punch = bump(u / 0.4) * (u < 0.4 ? 1 : 0) * k;
        p.hRx = lerp(p.hRx, 0.1, punch);
        p.hRy = lerp(p.hRy, 1.0, punch);
        p.hRz = lerp(p.hRz, 2.4, punch);
        p.brow = punch > 0.3 ? 1 : 0;
        p.browA = 0.6;
        p.happy = lerp(p.happy, 0.3, punch);
      }
    } else if (who === "dog") {
      p.wag = sin(this.now * (16 + melt * 8)) * (0.9 + melt * 0.7) * k;
      p.tailUp = 0.7;
      p.tongue = Math.max(p.tongue, smooth(0.3, 0.6, melt));
      if (area === "belly") {
        // Rolls over to show its belly, paws in the air.
        const flop = smooth(0.2, 1.1, t) * k;
        p.pitch -= 0.35 * flop;
        p.y -= 0.08 * flop;
        for (const s of [-1, 1]) {
          const S = s < 0 ? "L" : "R";
          p[`h${S}x`] = lerp(p[`h${S}x`], s * 0.95, flop);
          p[`h${S}y`] = lerp(p[`h${S}y`], 1.15 + sin(this.now * 9 + s) * 0.12, flop);
          p[`h${S}z`] = lerp(p[`h${S}z`], 0.5, flop);
        }
        p.tongue = 1;
      }
    } else {
      // Feathers puff up, and the whole body wiggles a little. At first it puts on a brave face.
      p.puff = Math.max(p.puff, (0.05 + melt * 0.12) * k);
      p.wag = sin(this.now * 9) * 0.5 * k;
      p.tailUp = 0.5;
      const brave = (1 - smooth(1, 2.6, t)) * (area === "head" ? 1 : 0.5) * k;
      if (brave > 0.05) {
        p.happy = lerp(p.happy, 0.15, brave);
        p.brow = 1;
        p.browA = 0.8;
        p.lid = Math.max(p.lid, 0.3 * brave);
        p.mouth = 0;
        p.puff = Math.max(p.puff, 0.2 * brave);
      }
    }
    this.rub.heart -= c.dt;
    if (this.rub.heart <= 0 && this.rub.k > 0.5) {
      this.rub.heart = 1.8 - melt * 1.1;
      this.fx.love(c.ch.headTop());
    }
  }

  // Before it is touched its eyes follow the hand, as it comes near.
  private watch(p: Pose) {
    const n = this.rub.near * (1 - this.rub.k);
    p.lx = lerp(p.lx, Math.max(-1, Math.min(1, this.rub.hx)) * 0.9, n);
    p.ly = lerp(p.ly, Math.max(-1, Math.min(1, this.rub.hy - 0.2)) * 0.6, n);
  }

  /** The duck ducks, the dog hops over it, the cat twirls aside; then each looks pleased with itself. */
  private evade(p: Pose, t: number, d: number, who: CharId, soft: number) {
    const k = smooth(0, 0.1, t) * smooth(DODGE_TIME, 0.45, t) * soft;
    if (who === "duck") {
      shift(p, d * 0.35 * k, 0);
      p.sq -= 0.26 * k;
      p.roll -= d * 0.12 * k;
    } else if (who === "dog") {
      p.fb = 1;
      shift(p, d * 0.45 * k, 1.1 * bump(t / DODGE_TIME) * soft);
      p.roll -= d * 0.3 * k;
    } else {
      shift(p, d * 0.6 * k, 0.15 * k);
      p.roll -= d * 0.15 * k;
      if (!this.calm) {
        p.fb = 1;
        p.fy += d * PI * 2 * smooth(0, 0.6, t);
      }
    }
    p.happy = who === "dog" ? 1 : 0;
    p.squint = 0;
    p.lid = who === "dog" ? 0 : 0.55;
    p.lx = -d * 0.8;
    p.mouth = who === "duck" ? 0.5 * bump((t - 0.4) / 0.6) : 0.15;
    p.tongue = who === "cat" ? 0.6 : 0;
  }

  private takeIt(p: Pose, c: Cue, r: Reaction, who: CharId, soft: number, hurt: boolean, typing: boolean) {
    const t = r.t,
      d = r.push;
    const fade = smooth(1.4, 0.9, t);
    if (r.outcome === "down") {
      // Prodded on the floor: it hops a little and settles again.
      const u = bump(t / 0.32) * soft;
      p.y += 0.07 * u;
      p.roll += d * 0.04 * u;
      p.bx += d * 0.1 * u;
      return;
    }
    if (r.outcome === "block" || r.outcome === "counter") {
      // Gloves or paws up in front of the face; a counter shoots one out at the viewer.
      const k = smooth(0, 0.07, t) * smooth(0.9, 0.6, t);
      const swipe = r.outcome === "counter" ? bump((t - 0.12) / 0.42) : 0;
      for (const s of [-1, 1]) {
        const S = s < 0 ? "L" : "R";
        const punch = s === -d ? swipe : 0;
        p[`h${S}x`] = lerp(p[`h${S}x`], s * lerp(0.36, 0.1, punch), k);
        p[`h${S}y`] = lerp(p[`h${S}y`], lerp(0.82, 1.0, punch), k);
        p[`h${S}z`] = lerp(p[`h${S}z`], lerp(1.2, 2.4, punch), k);
        p[`hb${S}`] = lerp(p[`hb${S}`], 1, k);
      }
      p.bz += (swipe * 0.45 - (1 - swipe) * 0.1) * k * soft;
      if (k > 0.3) {
        p.happy = 0;
        p.brow = 1;
        p.browA = 1;
        p.lid = 0.35;
        p.mouth = swipe * 0.8;
        p.earL = p.earR = -0.8;
      }
      return;
    }

    if (r.end === "press") {
      // Pressed in where it was hit: further and further, trembling at the end. It is held there, so that it
      // bounces back when let go.
      const u = 1 - this.crit!.left / CRIT_SHOW.press;
      const tall = lerp(0.78, 0.48, smooth(0, 0.8, u)) + sin(u * 90) * 0.012 * smooth(0.6, 1, u);
      const { spot } = this.crit!;
      c.ch.press(spot.p, spot.dir, tall);
      p.roll -= d * 0.08 * smooth(0, 0.5, u);
      p.happy = p.tongue = 0;
      p.squint = p.mouth = 1;
      p.earL = p.earR = -0.6;
      return;
    }

    const crit = r.outcome === "crit";
    const strong = crit || r.combo >= 5;
    const ow = t < (crit ? 0.5 : 0.28);
    const flying = crit && !this.calm && t < FLIGHT;
    // In the air the feet go with the body; set before any shift, or they would stay behind like rubber bands.
    if (flying) p.fb = 1;
    // Shoved to the other side and back.
    const shove = smooth(0, 0.05, t) * smooth(crit ? 0.9 : 0.6, 0.05, t) * soft;
    const give = r.style?.give ?? {};
    shift(p, d * 0.28 * shove * (give.side ?? 1), shove * (give.y ?? 0));
    p.roll -= d * 0.2 * shove * (give.roll ?? 1);
    p.yaw += d * 0.3 * shove * (give.yaw ?? 1);
    p.sq += shove * (give.sq ?? 0);
    p.pitch += shove * (give.pitch ?? 0);
    p.bz += shove * (give.bz ?? 0);
    if (flying) {
      // Off into the distance, spinning, and back again.
      const u = t / FLIGHT;
      const arc = sin(PI * u);
      shift(p, d * 0.4 * arc, 1.3 * sin(PI * min(1, u * 1.15)));
      p.z -= 2.8 * arc;
      p.fz -= d * PI * 2 * smooth(0.02, 0.9, u);
      if (!hurt && !typing) {
        p.hLy = p.hRy = 1.4;
        p.hLx = -1.25;
        p.hRx = 1.25;
        p.hbL = p.hbR = 1;
      }
    }
    if (crit && !this.calm && !this.flew && t >= FLIGHT) {
      this.flew = true;
      c.fx.dust(p.x, 0, 0.3, 14, 1.4);
      c.ch.kick("s", -5);
      c.shake(0.08);
    }
    if (hurt) return;
    if (ow || (crit && t < FLIGHT)) {
      p.happy = 0;
      p.squint = 1;
      p.mouth = crit ? 1 : 0.75;
      p.tongue = 0;
      p.earL = p.earR = d * 0.3 - 0.2;
      return;
    }
    if (t > 1.4 + (crit ? 0.6 : 0) || fade <= 0 || this.hits.dizzy === "stars" || this.tears > 0) return;
    p.happy = 0;
    if (who === "duck") {
      if (!crit && r.combo < 3) {
        // "Didn't hurt": chest out, chin up, eyes shut, one wing on the hip.
        p.open = 0;
        p.bz -= 0.26 * fade * soft;
        p.sq += 0.06 * fade;
        p.mouth = 0.2 * bump((t - 0.5) / 0.4);
        p.tailUp = 0.8;
        if (!typing) {
          hand(p, -1, -1.05, 0.5, 0.35);
          hand(p, 1, 1.05, 0.5, 0.35);
        }
      } else {
        // Loses its temper: red, stamping and flapping.
        const f = sin(this.now * 32);
        p.hot = max(p.hot, 0.8 * fade);
        p.brow = 1;
        p.browA = 1;
        p.mouth = 0.6 + f * 0.35;
        p.tailUp = 1;
        p.fRy += max(0, sin(this.now * 17)) * 0.18 * fade * soft;
        if (!typing) {
          hand(p, -1, -1.25, 0.8 + f * 0.45, 0.2);
          hand(p, 1, 1.25, 0.8 + f * 0.45, 0.2);
        }
      }
    } else if (who === "dog") {
      if (!strong) {
        // Thinks it is a game.
        p.happy = 1;
        p.mouth = 0.55;
        p.tongue = 1;
        p.wag = sin(this.now * 24) * 1.5;
        p.earL = p.earR = 0.5;
        p.tailUp = 0.5;
        p.y += abs(sin(this.now * 11)) * 0.1 * fade * soft;
        p.bz += 0.14 * fade * soft;
      } else {
        // Crestfallen: ears and tail down, looking up from below.
        p.brow = 1;
        p.browA = -1;
        p.ly = 0.7;
        p.open = 1.2;
        p.mouth = 0.12;
        p.earL = p.earR = -0.9;
        p.tailUp = -1;
        p.wag = 0;
        p.bz += 0.28 * fade * soft;
        p.sq -= 0.08 * fade;
      }
    } else {
      // The cat glares straight at you with flat ears and a puffed tail.
      p.brow = 1;
      p.browA = 1;
      p.lid = 0.55;
      p.lx = p.ly = 0;
      p.mouth = strong ? 0.4 : 0;
      p.earL = p.earR = -1;
      p.tailUp = 1;
      p.wag = sin(this.now * 9) * 0.5;
      p.yaw -= p.yaw * fade;
      p.bz += 0.2 * fade * soft;
    }
  }

  private putAway(s: Swing) {
    const i = this.swings.indexOf(s);
    if (i < 0) return;
    this.swings.splice(i, 1);
    s.g.visible = false;
    this.spare[s.id].push(s.g);
  }

  private clear() {
    for (const s of [...this.swings]) this.putAway(s);
  }

  /** Moves the weapons, stars, gloves and marks, after the character has its pose. */
  after(dt: number) {
    for (const s of [...this.swings]) {
      s.t += dt;
      const hit = s.style.hit ?? IMPACT;
      const u = s.t - hit;
      // A throw flies evenly; a swing draws back first.
      const k = THROWN.has(s.id) ? clamp(s.t / hit) : swingK(u, hit);
      // Under a critical's press a swung weapon stays down on it, and whatever hit sinks with what it hit.
      const press = this.crit?.phase === "press" && s.style === this.crit.swing.style;
      const held = press && !THROWN.has(s.id);
      MOVES[s.style.id]({ g: s.g, at: s.at, from: s.from, n: s.n, k: held ? 1 : k, u: held ? 0 : max(0, u) });
      if (press) s.g.position.add(this.show.ch.sink);
      if (s.land && u >= 0) {
        const land = s.land;
        s.land = null;
        land();
      }
      if (s.beats.length && u >= s.beats[0]) this.tap(s);
      const pull = s.style.pull;
      if (pull && u >= pull.after && u - dt < pull.after) {
        this.jolt(pull.kick, -s.from, this.calm ? 0.3 : 1);
        this.fx.hit(s.at.x, s.at.y, s.at.z + 0.2, 6);
      }
      s.g.scale.setScalar(smooth(0, 0.03, s.t) * (1 - smooth(s.stay - 0.14, s.stay, u)) + 1e-3);
      if (u >= s.stay) this.putAway(s);
    }

    const ch = this.show.ch;
    const shown = ch.root.visible && !this.show.away;
    const top = ch.headTop();
    const stars = shown && (this.hits.dizzy === "stars" || this.hits.down || this.show.id === "cry");
    this.halo.forEach((o, i) => {
      o.visible = stars;
      if (!stars) return;
      const a = this.now * (this.calm ? 1 : 3.6) + (i * PI) / 2;
      o.position.set(top.x + cos(a) * 0.72, top.y + 0.26 + sin(a * 2) * 0.05, top.z + sin(a) * 0.4);
      o.rotation.y = -a;
      o.rotation.z = a * 0.7;
      o.scale.setScalar(0.12);
    });

    const gloves = shown && ch.id === "cat" && (this.show.id === "guard" || this.gloved > 0);
    this.gloves.forEach((o, i) => {
      o.visible = gloves;
      if (gloves) o.position.copy(ch.hand(i ? 1 : -1));
    });

    this.lump.visible = shown && this.lumpLeft > 0;
    if (this.lump.visible) {
      // Pops up, throbs and goes down again.
      const grow = smooth(0, 0.35, MARKS - this.lumpLeft) * smooth(0, 1.5, this.lumpLeft);
      this.lump.position.copy(top);
      this.lump.position.x += this.lumpX;
      this.lump.position.y += 0.02;
      this.lump.position.z += 0.15;
      this.lump.scale.setScalar(grow * (1 + sin(this.now * 6) * 0.05));
    }
    this.patch.visible = shown && this.patchLeft > 0;
    if (this.patch.visible) {
      const k = smooth(0, 1, this.patchLeft);
      const w = this.patchAt;
      if ("p" in w) ch.pin(new Vector3().fromArray(w.p), new Vector3().fromArray(w.n), this.patch.matrix);
      else ch.surface(w.x, w.y, this.patch.matrix);
      this.patch.matrix.multiply(M.makeTranslation(0, 0, 0.045)).multiply(M.makeScale(k, k, k));
      this.patch.matrixWorldNeedsUpdate = true;
    }
  }
}

const M = new Matrix4();

// Moves the whole act: body, and whatever hands, feet and keyboard are placed on the stage rather than on the body.
function shift(p: Pose, x: number, y: number) {
  p.x += x;
  p.y += y;
  for (const s of ["L", "R"] as const) {
    p[`h${s}x`] += x * (1 - p[`hb${s}`]);
    p[`h${s}y`] += y * (1 - p[`hb${s}`]);
    p[`f${s}x`] += x * (1 - p.fb);
    p[`f${s}y`] += y * (1 - p.fb);
  }
  p.kx += x * 0.35;
  p.ky += y * 0.5;
}

const hand = (p: Pose, s: number, x: number, y: number, z: number) => {
  const S = s < 0 ? "L" : "R";
  p[`h${S}x`] = x;
  p[`h${S}y`] = y;
  p[`h${S}z`] = z;
  p[`hb${S}`] = 1;
};
