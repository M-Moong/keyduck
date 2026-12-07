// Director: turns key presses into motions, blends between them and decides how often to draw.
import { Vector3 } from "three";
import type { CharId } from "./chars";
import { Fx } from "./fx";
import { Keyboard } from "./keyboard";
import { FAVOURITES, FIDGETS, MOTIONS, type Cue, type Fidget, type Group, type MotionId } from "./motions";
import { KB } from "./props";
import { REST, type Character, type Pose } from "./rig";
import { makeStage } from "./scene";
import type { Shape } from "./sdf";

type Tier = "slow" | "normal" | "fast";
type PoseKey = keyof Pose;
const KEYS = Object.keys(REST) as PoseKey[];
const ANGLES = new Set<PoseKey>(["yaw", "fx", "fy", "fz", "fLw", "fRw", "kw"]);
const SNAP = new Set<PoseKey>(["happy", "squint"]);
const TAU = Math.PI * 2;
const RUSH = 10; // seconds of fast typing that end in panting
const REST_AFTER = 1.5;
const SLEEP_AFTER = 22;
const WORKING: Group[] = ["slow", "normal", "fast"];
const ease = (dt: number, speed: number) => 1 - Math.exp(-dt * speed);

/** The part of the canvas, in CSS pixels, that the character is framed in. The rest is room for confetti. */
export interface Frame {
  width: number;
  height: number;
  box: { x: number; y: number; width: number; height: number };
}

export class Show {
  readonly st;
  ch!: Character;
  id: MotionId = "idle";
  now = 0;
  private kb: Keyboard;
  private fx: Fx;
  private pose: Pose = { ...REST };
  private off = { ...REST };
  private rebase = false;
  private hop = 9;
  private stamps: number[] = [];
  private due: number[] = [];
  private lastKey = -99;
  private lastStir = 0;
  private tier: Tier | null = null;
  private dwell = 0;
  private rush = 0;
  private calmDown = 0;
  private bags: Partial<Record<Group, MotionId[]>> = {};
  private fid: (Fidget & { t: number }) | null = null;
  private fidNext = 3;
  private lookTo = { x: 0, y: 0 };
  private lookNext = 1;
  private quake = 0;
  private orbit = 0;
  orbitTo = 0;
  private tall = 0;
  private alive = false;
  private frame: Frame = { width: 1, height: 1, box: { x: 0, y: 0, width: 1, height: 1 } };
  private c: Cue;

  constructor(
    canvas: HTMLCanvasElement,
    props: Record<string, Shape>,
    private calm: boolean,
  ) {
    this.st = makeStage(canvas);
    this.kb = new Keyboard(props);
    this.fx = new Fx(this.st.scene, props);
    this.fx.calm = calm;
    this.st.scene.add(this.kb.group, this.kb.loose);
    const c: Cue = {
      ch: null as unknown as Character, // set by the first character()
      kb: this.kb,
      fx: this.fx,
      calm,
      look: { x: 0, y: 0 },
      t: 0,
      dt: 0,
      hits: 0,
      ht: 9,
      tL: 9,
      tR: 9,
      side: -1,
      rate: 0,
      hitNow: false,
      m: {},
      shake: (k) => {
        if (!this.calm) this.quake = Math.max(this.quake, k);
      },
      every: (s) => Math.floor(c.t / s) !== Math.floor((c.t - c.dt) / s),
      pass: (at, u) => u >= at && u - c.dt < at,
    };
    this.c = c;
  }

  character(ch: Character) {
    if (this.ch) this.st.scene.remove(this.ch.root);
    this.ch = this.c.ch = ch;
    ch.settle();
    this.st.scene.add(ch.root);
    this.lastStir = this.now;
    if (this.id === "sleep") this.play("idle");
    ch.kick("s", 4);
    ch.kick("tw", 5);
    this.fx.dust(0, 0, 0.2, 8, 1.1);
  }

  setCalm(calm: boolean) {
    this.calm = this.c.calm = this.fx.calm = calm;
  }

  setRunning(on: boolean) {
    this.due = [];
    this.tier = null;
    this.rush = 0;
    if (on === (this.id === "rest")) this.play(on ? "idle" : "rest");
  }

  play(id: MotionId) {
    const old = MOTIONS[this.id];
    const m = MOTIONS[id];
    old.exit?.(this.c);
    this.id = id;
    this.fid = null;
    Object.assign(this.c, { t: 0, hits: 0, ht: 9, tL: 9, tR: 9, side: -1, m: {}, hitNow: false, rate: this.rate() });
    this.rebase = true;
    if (!!old.on !== !!m.on || m.group === "party") this.hop = 0;
    this.dwell = 0;
    this.lastStir = this.now;
  }

  // Every motion of a group is shown once before any comes back.
  private pick(g: Group): MotionId {
    const bag = this.bags[g];
    if (bag?.length) return bag.pop()!;
    const all = (Object.keys(MOTIONS) as MotionId[]).filter((k) => MOTIONS[k].group === g).sort(() => Math.random() - 0.5);
    if (all.length > 1 && all[all.length - 1] === this.id) all.unshift(all.pop()!);
    this.bags[g] = all;
    return all.pop()!;
  }

  private rate() {
    const s = this.stamps;
    while (s.length && this.now - s[0] > 1.1) s.shift();
    return s.length < 2 ? 0 : (s.length - 1) / Math.max(s[s.length - 1] - s[0], 0.03);
  }

  /** `n` keys typed during the last `span` seconds: the first shows at once, the others spread over the next span. */
  keys(n: number, span: number) {
    if (this.id === "rest") return;
    // Keys still waiting from the last report are late; show them now.
    for (const _ of this.due.splice(0)) this.press();
    this.press();
    for (let i = 1; i < n; i++) this.due.push(this.now + (i * span) / n);
  }

  private press() {
    const c = this.c;
    this.stamps.push(this.now);
    this.lastKey = this.lastStir = this.now;
    const r = this.rate();
    const was = this.tier;
    const group = MOTIONS[this.id].group;
    let tier: Tier = was ?? "slow";
    if (group === "pant") tier = "fast"; // straight back to the same work
    else if (this.stamps.length >= 4 || !was) {
      if (r > (was === "fast" ? 6 : 7)) tier = "fast";
      else tier = r > (was === "normal" || was === "fast" ? 2.6 : 3.2) ? "normal" : "slow";
    }
    if (group !== "party" && (!WORKING.includes(group) || tier !== group || this.dwell > 7))
      this.play(this.calm ? (tier === "slow" ? "hold" : "drum") : this.pick(tier));
    this.tier = tier;
    c.side = -c.side;
    c.hits++;
    c.ht = 0;
    c[c.side < 0 ? "tL" : "tR"] = 0;
    c.hitNow = true;
    c.rate = r;
    // Whatever is playing, the key goes down and the body jolts in this very frame.
    const m = MOTIONS[this.id];
    this.kb.press(m.key?.(c));
    m.hit?.(c);
    const k = tier === "fast" ? 1 : tier === "normal" ? 1.1 : 0.8;
    this.ch.kick("s", -1.1 * k);
    this.ch.kick("belly", 1.1 * k);
    this.ch.kick("rip", 0.7 * k);
    this.ch.kick("bx", c.side * 0.5 * k);
  }

  celebrate() {
    this.play(this.calm ? "trophy" : this.pick("party"));
  }

  /** Other input: keeps the character awake; `k` makes the belly wobble. */
  stir(k: number) {
    this.lastStir = this.now;
    if (this.id === "sleep") this.play("idle");
    if (k) this.ch.kick("belly", k);
  }

  // Carries on from the pose on screen, so a new motion never jumps.
  private blend(p: Pose, dt: number) {
    if (this.rebase) {
      for (const k of KEYS) {
        let d = SNAP.has(k) ? 0 : this.pose[k] - p[k];
        if (ANGLES.has(k)) d -= Math.round(d / TAU) * TAU;
        this.off[k] = d;
      }
      this.rebase = false;
    }
    const f = Math.exp(-dt * 13);
    for (const k of KEYS) {
      this.off[k] *= f;
      p[k] += this.off[k];
    }
    this.hop += dt;
    if (this.hop < 0.3) {
      const h = Math.sin((Math.PI * this.hop) / 0.3) * 0.42;
      p.y += h;
      p.fLy += h * 0.8;
      p.fRy += h * 0.8;
    }
  }

  // What happens when nobody types.
  private think(dt: number) {
    const quiet = this.now - this.lastKey;
    const m = MOTIONS[this.id];
    if (this.tier === "fast" && quiet < 0.5) {
      this.rush += dt;
      this.calmDown = 0;
    } else {
      this.calmDown += dt;
      if (this.calmDown > 4) this.rush = 0;
    }
    this.dwell += dt;
    if (m.dur && this.c.t > m.dur) this.play("idle");
    else if (WORKING.includes(m.group)) {
      if (this.rush >= RUSH && quiet > 0.55) {
        this.rush = 0;
        this.tier = null;
        this.play(this.pick("pant"));
      } else if (quiet > REST_AFTER) {
        this.tier = null;
        this.play("idle");
      }
    } else if (this.id === "idle" && this.now - this.lastStir > SLEEP_AFTER) this.play("sleep");
    if (this.now > this.lookNext) {
      this.lookTo = Math.random() < 0.4 ? { x: 0, y: 0 } : { x: (Math.random() - 0.5) * 2, y: (Math.random() - 0.4) * 1.1 };
      this.lookNext = this.now + 0.9 + Math.random() * 2.2;
    }
    const look = this.c.look;
    look.x += (this.lookTo.x - look.x) * ease(dt, 11);
    look.y += (this.lookTo.y - look.y) * ease(dt, 11);
    if (this.id === "idle" && !this.calm && !this.fid && this.c.t > this.fidNext) {
      const all = FAVOURITES[this.ch.id as CharId];
      this.fid = { ...FIDGETS[all[(Math.random() * all.length) | 0]], t: 0 };
    }
  }

  step(dt: number) {
    const c = this.c;
    this.now += dt;
    while (this.due.length && this.due[0] <= this.now) {
      this.due.shift();
      this.press();
    }
    c.dt = dt;
    c.t += dt;
    c.ht += dt;
    c.tL += dt;
    c.tR += dt;
    this.think(dt);
    const p = { ...REST };
    MOTIONS[this.id].fn(p, c);
    if (this.fid) {
      this.fid.t += dt;
      const u = this.fid.t / this.fid.d;
      if (u < 1) this.fid.fn(p, u, c);
      else {
        this.fid = null;
        this.fidNext = c.t + 2 + Math.random() * 3.5;
      }
    }
    c.hitNow = false;
    this.blend(p, dt);
    this.pose = p;
    this.ch.apply(p, dt);
    this.kb.apply(p, dt);
    this.alive = this.fx.step(dt);
    this.shadows(p);
    this.tall += ((MOTIONS[this.id].tall ?? 0) - this.tall) * ease(dt, 7);
    this.quake *= Math.exp(-dt * 9);
    this.orbit += (this.orbitTo - this.orbit) * ease(dt, 9);
  }

  private shadows(p: Pose) {
    const { blobs, shape } = this.st;
    const body = this.ch.bodyPoint(0, 0.5, 0);
    blobs[0].set(body.x, body.z, Math.max(body.y - 0.72, 0) + 0.12, 1.05);
    shape[0].set(1 + (Math.min(Math.abs(p.pitch), 1.4) / 1.4) * 0.2, 1, 0, 0);
    [this.ch.limbs.legL, this.ch.limbs.legR].forEach((l, i) => {
      const foot = new Vector3(l.t.x, l.t.y, l.t.z + 0.08).applyMatrix4(this.ch.bones[l.i + 1]);
      blobs[i + 1].set(foot.x, foot.z, foot.y, 0.36);
    });
    blobs[3].set(p.kx, p.kz, Math.max(p.ky, 0), 1);
    shape[3].set(KB.w * 0.6, KB.d * 0.64, p.kw, 0);
  }

  resize(frame: Frame, dpr: number) {
    this.frame = frame;
    this.st.r.setPixelRatio(dpr);
    this.st.r.setSize(frame.width, frame.height, false);
    this.st.cam.aspect = frame.width / frame.height;
    const { x, y, width, height } = frame.box;
    this.st.cam.setViewOffset(
      frame.width,
      frame.height,
      frame.width / 2 - x - width / 2,
      frame.height / 2 - y - height / 2,
      frame.width,
      frame.height,
    );
  }

  draw() {
    const { width, height, box } = this.frame;
    const cam = this.st.cam;
    const t = 2 * Math.tan((cam.fov * Math.PI) / 360); // canvas height in world units at distance 1
    const tallest = ((3.0 + this.tall * 0.95) * height) / box.height;
    const widest = (3.5 * width) / box.width / cam.aspect;
    const d = Math.max(tallest, widest) / t + 1;
    const a = 0.13 + this.orbit;
    const e = 0.25;
    const y = 0.9 + this.tall * 0.36 + Math.sin(this.now * 90) * this.quake;
    this.st.look(
      [Math.sin(a) * Math.cos(e) * d, y + Math.sin(e) * d, Math.cos(a) * Math.cos(e) * d + 0.3],
      [Math.cos(this.now * 70) * this.quake * 0.4, y, 0.3],
    );
    this.st.r.render(this.st.scene, cam);
  }

  /** Frames per second worth drawing now. */
  want() {
    const resting = this.id === "idle" || this.id === "sleep" || this.id === "rest";
    const busy = this.alive || this.fid || !resting || this.now - this.lastKey < 2.5 || this.c.t < 1.5;
    if (busy || this.kb.busy() || Math.abs(this.orbit - this.orbitTo) > 0.002) return 60;
    return this.calm ? 4 : this.id === "idle" ? 30 : 20;
  }
}
