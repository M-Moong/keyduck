// Director: turns key presses into motions and blends between them.
import {
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Vector3,
  WebGLRenderTarget,
  type Light,
} from "three";
import { PetHand } from "./pethand";
import { Brawl } from "./brawl";
import { Brink, ending } from "./brink";
import { Change } from "./change";
import { CHARS, type CharId } from "./chars";
import { Fx } from "./fx";
import { Keyboard } from "./keyboard";
import {
  ASIDE,
  FAVOURITES,
  FIDGETS,
  HANG_TYPE,
  HANGING,
  MOTIONS,
  PLAYS,
  SLEEPS,
  WALL_PLAYS,
  wear,
  type Cue,
  type Fidget,
  type Group,
  type MotionId,
  type Walls,
} from "./motions";
import { Bag, Mood, pickPause, type Pause } from "./mood";
import { PauseProps } from "./pause";
import { Marks, PEEL_S, under } from "./marks";
import { Rest, type Blown } from "./rest";
import * as wounds from "./wounds";
import { KB } from "./props";
import type { BufferAttribute, BufferGeometry } from "three";
import { LEG, REST, word, type Character, type Pose } from "./rig";
import { geometry, makeStage } from "./scene";
import { smooth } from "./sdf";
import type { Hat } from "./hat";
import type { Shape } from "./sdf";

type PoseKey = keyof Pose;
const KEYS = Object.keys(REST) as PoseKey[];
const ANGLES = new Set<PoseKey>(["yaw", "fx", "fy", "fz", "fLw", "fRw", "kw"]);
const SNAP = new Set<PoseKey>(["happy", "squint", "ko"]);
const TAU = Math.PI * 2;
const SLEEP_AFTER = 22;
const PAUSE_DOZE = 10; // seconds into a pause after which only the breathing is left to draw
const SHADOW_WAIT_S = 0.066; // at least this long between shadow maps while it only waits
const SHADOW_EPS = 0.01; // how far what casts a shadow may change before the shadow map is drawn again (a texel is 0.009)
const TWIRL = 0.5; // seconds for one turn when the face changes
const PLASTER_AT = 0.9; // seconds into getting up
const GETTING_UP = 1.6; // seconds in which keys do not cut it off
const WORKING: Group[] = ["slow", "normal", "fast"];
// At the bottom edge of the screen these stand on it. Not the held one, nor the rage rest (it has wider reach).
const FLOORED: Group[] = ["idle", "paused", "slow", "normal", "fast", "pant", "party", "greet", "hurt"];
// How far in front of its middle what touches the ground is drawn: standing on its feet, or sat with them out.
const STAND_Z = 0.55;
const SIT_Z = 1.25;
const ELEVATION = 0.25; // of the camera
// These turn their heads to the window in front.
const TURNS: Group[] = ["idle", "paused", "slow", "normal", "fast", "pant"];
const OWN_EYES: MotionId[] = ["lookAbout", "lookUp", "peer"]; // what these look at is the point of them
// Without storage the marks last until the window closes.
const memory = new Map<string, string>();
const kept = {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, v),
};
const storage = (): Pick<Storage, "getItem" | "setItem"> => {
  try {
    return localStorage;
  } catch {
    return kept;
  }
};
const TOUCH_M = new Matrix4();
const HAT_M = new Matrix4();
const KB_M = new Matrix4();
const V = new Vector3();
const D = new Vector3();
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
  readonly brawl: Brawl;
  readonly rest: Rest;
  readonly brink = new Brink();
  private marks: Marks;
  /** The petting hand in the scene; `tool` says whether the petting hand is the chosen tool. */
  readonly pet: PetHand;
  petTool = false;
  /** The marks this character carries: kept for each apart, over days and restarts. */
  marked: wounds.Wound[] = [];
  /** Where blows left a bruise: kept like the marks, until a treatment takes them off. */
  bruised: wounds.Bruise[] = [];
  /** How swollen the hands are, from keyboard downs: apart from the marks. */
  swell: wounds.Swell = wounds.CALM;
  private fresh: wounds.Spot | null = null;
  /** The bruise fading away under a mark that was stroked off. */
  healing: { bruise: wounds.Bruise; t: number } | null = null;
  private stroked = { t: 0, gap: 0 };
  private hand = { x: 0, y: 0, still: 1 }; // where the petting hand last moved, and seconds since
  /** Who is being treated and still has the marks on. */
  patient: string | null = null;
  private mended = 0; // marks the running treatment has taken off the picture
  readonly walls: Walls = {};
  private wasHanging = false;
  private perched: MotionId | null = null;
  private alone = false; // doing something by itself at an edge (see wander)
  private aloneAt = 0;
  private sink = 0; // how far the ground is brought down to the bottom edge of the screen
  private footUp = 0; // how high both feet were in the last frame
  private nudge = 0; // how far the games with the wall move it sideways, to meet the screen's edge
  /** Percent of the rage gauge. */
  heat = 0;
  private resting: Blown | null = null;
  /** The character is on the other window: what happens to it is that window's to keep. */
  elsewhere = false;
  /** Seconds without input before it dozes off. */
  sleepAfter = SLEEP_AFTER;
  private held = false;
  private running = true;
  private pause: Pause = "rest";
  private pauseProps: PauseProps;
  private pose: Pose = { ...REST };
  private off = { ...REST };
  private rebase = false;
  private hop = 9;
  private mood = new Mood();
  private due: number[] = [];
  private lastKey = -99;
  private lastStir = 0;
  private dwell = 0;
  private bags: Partial<Record<Group, Bag<MotionId>>> = {};
  private sideBags: Partial<Record<MotionId, Bag<MotionId>>> = {};
  private wallBag = new Bag(WALL_PLAYS);
  private wallTurn = false; // the next thing at a side is a game with the wall
  private change = new Change<Character>();
  private cap: Mesh<BufferGeometry, MeshPhysicalMaterial>;
  // The head's word while the keycap stands in for the head; the same size as on the head.
  private capWord = new Mesh(
    new PlaneGeometry(0.56, 0.78),
    new MeshStandardMaterial({ transparent: true, depthWrite: false, roughness: 0.6 }),
  );
  private chosen: CharId = "duck";
  /** The colour of a chosen photo keycap; the keycap of a change then carries no animal's word. */
  private ownColor: string | null = null;
  private turn = 0; // of the character or its keycap on the spot
  private spin = 0; // how fast, in radians per second
  private land = 0; // the turn at which a new character stops
  private hopCap = 9;
  private face: { swap: (() => void) | null; t: number; half: boolean } | null = null;
  private fid: (Fidget & { t: number; side: number }) | null = null;
  private fidNext = 3;
  private playNext = 7;
  private lookTo = { x: 0, y: 0 };
  private lookNext = 1;
  private front: { x: number; y: number } | null = null; // the look that is at the window in front
  private watching = false; // at it now, not elsewhere
  private watchNext = 0;
  private turned = 0; // 0 to 1: how far the head has gone round to it
  private head = { x: 0, y: 0 }; // follows the eyes, slower
  private quake = 0;
  private airborne = false; // particles, other than the sleeper's Zs
  private orbit = 0;
  orbitTo = 0;
  private tall = 0;
  /** How close a critical's close-up comes; less over the desktop, where the window is small. */
  closeUp = 1.15;
  private zoom = 1;
  /** How fast the scene runs against the clock: under 1 in the slow part of a critical. */
  timeScale = 1;
  private frame: Frame = { width: 1, height: 1, box: { x: 0, y: 0, width: 1, height: 1 } };
  private sized = "";
  private c: Cue;

  constructor(
    canvas: HTMLCanvasElement,
    props: Record<string, Shape>,
    private calm: boolean,
  ) {
    this.st = makeStage(canvas);
    this.st.r.shadowMap.autoUpdate = false; // drawn again only when `shadowStale` says so
    this.kb = new Keyboard(props);
    this.fx = new Fx(this.st.scene, props);
    this.fx.calm = calm;
    this.st.scene.add(this.kb.group, this.kb.loose);
    this.cap = new Mesh(
      geometry(props.key),
      new MeshPhysicalMaterial({ roughness: 0.42, clearcoat: 0.4, clearcoatRoughness: 0.3 }),
    );
    this.cap.castShadow = true;
    this.cap.visible = false;
    this.capWord.visible = false;
    this.st.scene.add(this.cap, this.capWord);
    this.brawl = new Brawl(this, this.st.scene, this.fx, geometry(props.key));
    this.brawl.calm = calm;
    this.rest = new Rest(this.st.scene, this.fx);
    this.marks = new Marks(this.st.scene);
    this.pet = new PetHand(this.st.scene);
    this.pauseProps = new PauseProps(this.st.scene);
    const c: Cue = {
      ch: null as unknown as Character, // set by the first character()
      kb: this.kb,
      fx: this.fx,
      walls: this.walls,
      calm,
      clock: 0,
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
      shake: (k) => this.shake(k),
      every: (s) => Math.floor(c.t / s) !== Math.floor((c.t - c.dt) / s),
      pass: (at, u) => u >= at && u - c.dt < at,
    };
    this.c = c;
  }

  shake(k: number) {
    if (!this.calm) this.quake = Math.max(this.quake, k);
  }

  character(ch: Character) {
    if (this.ch) this.st.scene.remove(this.ch.root);
    this.ch = this.c.ch = ch;
    ch.settle();
    ch.setWord(ch.id as CharId);
    this.st.scene.add(ch.root);
    this.lastStir = this.now;
    this.brawl.reset();
    this.fresh = null;
    this.healing = null;
    this.stroked.t = 0;
    this.marks.drop();
    this.marked = wounds.load(storage(), ch.id);
    this.bruised = wounds.loadBruises(storage(), ch.id);
    this.marks.set(this.marked);
    this.loadSwell();
    if (this.full || this.id === "sleep" || MOTIONS[this.id].group === "hurt") this.home();
    ch.kick("s", 4);
  }

  /** Another character was chosen: the one on the stage turns into a spinning keycap until `arrive`. */
  leave(id: CharId, ownColor: string | null = null) {
    this.chosen = id;
    this.ownColor = ownColor;
    if (!ownColor) this.ch.setWord(id);
    this.change.leave();
    this.brawl.reset();
    if (this.id !== this.pause && this.id !== "idle") this.home();
  }

  /** Nobody is on the stage but the keycap, or soon will be. */
  get away() {
    return this.change.phase === "out" || this.change.phase === "cap";
  }

  arrive(ch: Character) {
    this.chosen = ch.id as CharId;
    this.ownColor = ch.own?.color ?? null;
    ch.setWord(this.chosen);
    this.change.arrive(ch);
  }

  /** Turns the character once; `swap` changes its face while its back is to the viewer. */
  twirl(swap: () => void) {
    if (this.away) swap();
    else if (this.face) this.face.swap = swap;
    else this.face = { swap, t: 0, half: false };
  }

  setCalm(calm: boolean) {
    this.calm = this.c.calm = this.fx.calm = this.brawl.calm = calm;
  }

  /** The backend's word on the gauge; `resting` while it recovers from a full one. */
  rage(heat: number, resting: Blown | null) {
    this.heat = heat;
    const was = this.resting;
    this.resting = resting;
    // A treatment given up half way leaves every mark where it was.
    if (this.mended && (!resting || resting !== was)) {
      this.mended = 0;
      this.marks.set(this.marked);
    }
    // A real blow-up in the middle of a preview starts over.
    if (resting && (!was || (was.preview && !resting.preview))) {
      // Lying there with every wound it can have, it cannot go down any further.
      if (!resting.cure && this.id === "gone") {
        this.resting = null;
        return;
      }
      if (was) this.rest.hide();
      this.patient = null;
      // Not when the window was opened in the middle of one: that mark is already there.
      if (!this.elsewhere && !resting.preview && this.rest.elapsed(resting) < 2) this.swellUp();
      this.brawl.reset();
      this.due = [];
      this.held = false;
      // A treatment asked for plays while counting is stopped too.
      if ((this.running || resting.cure) && !this.away) {
        // The key that did it goes down, and everything stops on it.
        this.kb.press();
        this.play("blown");
      }
    } else if (!resting && was) {
      this.patient = null;
      this.rest.hide();
      this.mood.reset();
      if (this.id !== "blown") return;
      if (!was.cure) return this.getUp();
      this.home();
      this.hop = 0;
      this.ch.kick("s", 5);
    }
  }

  /** The time on the floor is over: back on its feet, or, with every spot taken, not. */
  getUp(variant = (Math.random() * 3) | 0) {
    this.play(this.full ? "gone" : "getup", variant);
  }

  /** Knocked out: the mark is taken down now and shows when it gets up. */
  fall() {
    this.mark();
    this.play("down");
  }

  private loadSwell() {
    this.swell = wounds.loadSwell(storage(), this.ch.id);
    this.ch.setSwell(this.swell.level);
  }

  private setSwell(s: wounds.Swell) {
    this.swell = s;
    wounds.saveSwell(storage(), this.ch.id, s);
    this.ch.setSwell(s.level);
  }

  // A keyboard down leaves no mark: the hands swell one step more.
  private swellUp() {
    this.setSwell(wounds.swellUp(this.swell, Date.now()));
  }

  /** Called now and then: a slight swelling goes down one step after a long rest from typing. */
  settleSwell(now = Date.now()) {
    if (this.elsewhere) return;
    const next = wounds.settled(this.swell, now);
    if (next !== this.swell) this.setSwell(next);
  }

  // One more mark, at a spot that is free. It shows as it gets up.
  private mark() {
    const next = wounds.add(this.marked, 0); // a plaster
    if (next.length === this.marked.length) return;
    this.marked = next;
    wounds.save(storage(), this.ch.id, next);
    this.fresh = next[next.length - 1].spot;
    this.marks.set(next, this.fresh);
  }

  // Stroked long enough: the latest mark comes off, and the bruise under it fades. The swelling is for the ice.
  private mendOne() {
    const last = this.marked[this.marked.length - 1];
    if (!last) return;
    this.marked = this.marked.slice(0, -1);
    wounds.save(storage(), this.ch.id, this.marked);
    if (this.fresh === last.spot) this.fresh = null;
    this.marks.peel(last.spot);
    this.marks.set(this.marked, this.fresh);
    const i = under(last.spot, this.bruised);
    if (i >= 0) {
      this.healing = { bruise: this.bruised[i], t: 0 };
      this.bruised = this.bruised.filter((_, k) => k !== i);
      wounds.saveBruises(storage(), this.ch.id, this.bruised);
      this.ch.moveBruise(i, this.bruised.length);
    }
    this.brawl.soothe();
    this.brawl.onReport?.({ type: "mended" });
  }

  /** A hard blow at `p` (facing `n`) leaves a bruise, or deepens the one there. */
  bruise(p: number[], n: number[]) {
    this.bruised = wounds.bruise(this.bruised, p, n);
    wounds.saveBruises(storage(), this.ch.id, this.bruised);
  }

  // The marks go one by one as the treatment works; the record is cleared only when it is done.
  private mend(b: Blown) {
    if (!b.cure || b.hand || this.elsewhere || this.patient !== this.ch.id) return;
    const n = Math.floor(this.rest.healed(b) * this.marked.length);
    if (n <= this.mended) return;
    // Revived, each goes out in a burst of light where it was.
    for (const w of b.revive ? this.marked.slice(this.mended, n) : []) {
      const at = this.marks.where(w.spot);
      if (at) this.fx.hit(at.x, at.y, at.z + 0.15, 6);
    }
    this.mended = n;
    this.marks.set(this.marked.slice(n));
    this.ch.kick("s", b.revive ? 1.2 : 2.2);
    if (!b.revive) this.fx.heal(this.ch.headTop(), 4);
  }

  /** The treatment takes everything off, once, if the one on the stage is the one it was for. */
  cure() {
    if (this.elsewhere || this.patient !== this.ch.id) return;
    this.patient = null;
    if (this.resting?.hand) {
      this.setSwell(wounds.CALM);
      this.ch.kick("s", 3.5);
      this.fx.party(36);
      this.fx.love(this.ch.headTop());
      this.brawl.onReport?.({ type: "healed", hand: true });
      return;
    }
    this.marked = this.bruised = [];
    wounds.save(storage(), this.ch.id, this.marked);
    wounds.saveBruises(storage(), this.ch.id, this.bruised);
    this.marks.set(this.marked);
    this.ch.kick("s", 3.5);
    this.fx.party(36);
    this.fx.love(this.ch.headTop());
    this.brawl.onReport?.({ type: this.resting?.hospital ? "visited" : "healed" });
  }

  /** Recovering from a full gauge: no typing, no hitting. */
  get blown() {
    return !!this.resting;
  }

  /** Every spot has a mark: once it is down it does not get up again until it is revived. */
  get full() {
    return wounds.wrapped(this.marked);
  }

  /** More is moving than the quiet breathing of waiting or pausing. */
  get lively() {
    const { group } = MOTIONS[this.id];
    return (
      (group !== "idle" && group !== "paused" && this.id !== "gone") ||
      !!this.fid ||
      !!this.face ||
      this.change.phase !== "done" ||
      this.airborne ||
      this.brawl.busy ||
      this.pet.shown
    );
  }

  /** `lively`, or a play or a walk of its own: what the character over the desktop draws at 60 a second for. The
   *  slow things it does sat against a side are smooth enough at the waiting rate. */
  get acting() {
    return this.lively || (!!MOTIONS[this.id].dur && !ASIDE.includes(this.id));
  }

  /** Nothing but slow breathing left to draw, and no input for a while. */
  get dozing() {
    const { group } = MOTIONS[this.id];
    // Paused, the edge it sits at (a corner, a ledge) dozes as soon as a pause pose would: nobody is there to type.
    const after = group === "paused" || !this.running ? Math.min(PAUSE_DOZE, this.sleepAfter) : this.sleepAfter;
    const still =
      !!MOTIONS[this.id].asleep ||
      ((group === "paused" || (group === "idle" && !MOTIONS[this.id].dur) || this.id === "gone") &&
        this.now - this.lastStir > after);
    return still && !this.fid && !this.face && this.change.phase === "done" && !this.airborne && !this.pet.shown;
  }

  /** The screen edges the character can feel. Over the desktop only; a dashboard has none. */
  setWalls(walls: Walls) {
    Object.assign(this.walls, { left: undefined, right: undefined, top: undefined, bottom: undefined }, walls);
    const { left, right, top } = this.walls;
    this.kb.walls = { left: -(left ?? Infinity), right: right ?? Infinity, top: 0.9 + (top ?? Infinity) };
  }

  // Which edge it has been put against: near enough that what it reaches (overlay.rs REACH) touches it.
  private get edge(): { id: MotionId; side?: number } | null {
    const { top = 9, bottom = 9 } = this.walls;
    if (top < 1.73) return this.side ? { id: "ceil", side: this.side } : { id: "hang" };
    // In a lower corner it sits or lies side on, and squeezes in to sleep (see think).
    if (bottom < 1.7)
      return this.side ? { id: this.id === "corner" ? "corner" : "nook", side: this.side } : { id: "perch" };
    return this.side ? { id: "wall", side: this.side } : null;
  }

  private get side() {
    const { left = 9, right = 9 } = this.walls;
    return left < 1.62 ? -1 : right < 1.62 ? 1 : 0;
  }

  // With nothing to do, it makes use of the edge it is at; away from it again, it gets on as usual.
  private settle() {
    const { group } = MOTIONS[this.id];
    if (MOTIONS[this.id].asleep || (group !== "idle" && group !== "paused") || this.alone) return;
    const want = this.edge;
    if (want?.id === this.id && (want.side === undefined || want.side === this.c.m.v)) return;
    const stirred = this.lastStir;
    // Only what an edge put it into ends with the edge: a motion played by hand stays.
    if (want) this.play((this.perched = want.id), want.side);
    else if (this.perched === this.id) this.home();
    else return;
    this.lastStir = stirred; // nobody touched it: sleep comes when it would have
  }

  /** A blow while it hangs from the top makes it lose its grip. */
  knockOff() {
    if (this.hanging) this.play("drop");
  }

  private get hanging() {
    return this.id === "hang" || this.id === "ceil";
  }

  /** Picked up over the desktop, or put down again. A resting one is carried as it is. */
  lift(on: boolean) {
    if (on) {
      this.wasHanging = this.hanging;
      if (!this.resting && !this.away && !this.full) this.play("held");
    } else if (this.id === "held") {
      if (this.brawl.hits.down) {
        this.play("down");
        this.c.t = 1.5; // it has fallen already
      } else if (this.wasHanging && this.edge?.id !== "hang" && this.edge?.id !== "ceil") this.play("drop");
      else this.home();
      this.ch.kick("s", 5);
    }
  }

  /** Where `px`, `py` of the canvas is on the character itself or its keyboard. Draws one pixel aside to see. */
  solid(px: number, py: number) {
    const { r, cam } = this.st;
    const { width, height } = this.frame;
    if (px < 0 || py < 0 || px >= width || py >= height) return false;
    const view = { ...cam.view! };
    const target = r.getRenderTarget();
    const clear = r.autoClear;
    cam.setViewOffset(view.fullWidth, view.fullHeight, view.offsetX + px, view.offsetY + py, 1, 1);
    r.setRenderTarget((this.probe ??= new WebGLRenderTarget(1, 1)));
    r.clear();
    r.autoClear = false;
    r.render(this.ch.root, cam);
    r.render(this.kb.group, cam);
    const at = new Uint8Array(4);
    r.readRenderTargetPixels(this.probe, 0, 0, 1, 1, at);
    r.autoClear = clear;
    r.setRenderTarget(target);
    cam.setViewOffset(view.fullWidth, view.fullHeight, view.offsetX, view.offsetY, view.width, view.height);
    return at[3] > 127;
  }
  private probe?: WebGLRenderTarget;

  /** What another window needs to carry on with this character. */
  snapshot() {
    return {
      who: this.ch.id,
      marked: this.marked,
      bruised: this.bruised,
      swell: this.swell,
      fresh: this.fresh,
      patient: this.patient,
      // Lying, sulking or crying goes on where it was.
      hurt: MOTIONS[this.id].group === "hurt" ? { id: this.id, age: this.c.t } : null,
      brawl: this.brawl.snapshot(),
    };
  }

  restore(s: ReturnType<Show["snapshot"]>) {
    if (s.who !== this.ch.id) return this.reload();
    this.marked = s.marked;
    this.bruised = s.bruised;
    wounds.save(storage(), this.ch.id, s.marked);
    wounds.saveBruises(storage(), this.ch.id, s.bruised);
    // One just made shows as it gets up, as it does where it was made.
    this.fresh = s.fresh;
    this.mended = 0;
    this.marks.set(s.marked, s.fresh);
    this.setSwell(s.swell);
    this.patient = s.patient;
    this.brawl.restore(s.brawl);
    if (s.hurt) {
      this.play(s.hurt.id);
      this.c.t = s.hurt.age;
    } else if (MOTIONS[this.id].group === "hurt") this.home();
  }

  /** The marks as last saved: another window may have added or taken off some. */
  reload() {
    this.marked = wounds.load(storage(), this.ch.id);
    this.bruised = wounds.loadBruises(storage(), this.ch.id);
    this.marks.set(this.marked);
    this.loadSwell();
    if (this.id === "gone" && !this.full) this.home();
  }

  /** Back to what it does when left alone. */
  home() {
    this.play(this.full ? "gone" : this.running ? "idle" : this.pause);
  }

  /** Seconds since the motion started. */
  get age() {
    return this.c.t;
  }

  /** Keys are coming in right now. */
  get typing() {
    return this.running && this.now - this.lastKey < 1.2;
  }

  /**
   * Where a point of the canvas (CSS pixels) is on the character: x -1 to 1 across the body, y -1 to 1
   * from its bottom to its top. Null when it is nowhere near it.
   */
  locate(px: number, py: number) {
    if (this.change.phase !== "done") return null;
    const { width, height } = this.frame;
    const at = (x: number, y: number) => {
      const v = this.ch.bodyPoint(0, 0.75, 0.5);
      v.x += x;
      v.y += y;
      v.project(this.st.cam);
      return [((v.x + 1) / 2) * width, ((1 - v.y) / 2) * height];
    };
    const [cx, cy] = at(0, 0);
    const x = (px - cx) / (at(1, 0)[0] - cx);
    const y = (cy - py) / (cy - at(0, 0.75)[1]);
    // A click on a tall hat is a click on the character.
    return Math.abs(x) <= 1.35 && y <= 1.7 + (this.ch.hat?.height ?? 0) / 0.75 && y >= -1.5 ? { x, y } : null;
  }

  // The petting hand: where it is, whether it floats or lies on the character, and what the character feels.
  private touch(dt: number) {
    const h = this.pet;
    const { cam } = this.st;
    h.on = this.petTool && !this.resting && !this.away;
    const at = h.on && h.inside ? this.locate(h.px, h.py) : null;
    const by = at ? 0.75 + 0.75 * at.y : 0;
    const to = at ? this.ch.surface(at.x, by, TOUCH_M) : null;
    const target = to ? V.setFromMatrixPosition(to) : this.ch.bodyPoint(0, 0.75, 0.6);
    cam.getWorldDirection(D);
    const depth = D.dot(target.sub(cam.position));
    const touching = !!at && h.down && h.on;
    this.brawl.touching(touching, at, dt);
    // Only a hand on the move counts: the pointer itself, as the character stirs under a hand that is held still.
    const last = this.hand;
    last.still = h.px === last.x && h.py === last.y ? last.still + dt : 0;
    last.x = h.px;
    last.y = h.py;
    if (wounds.stroke(this.stroked, this.brawl.rubbing && last.still < 0.25, dt)) this.mendOne();
    if (this.healing && (this.healing.t += dt) >= PEEL_S) this.healing = null;
    h.step(dt, cam, this.frame.width, this.frame.height, depth, this.calm, this.brawl.rubSpeed);
  }

  setRunning(on: boolean) {
    this.running = on;
    this.due = [];
    this.mood.reset();
    // Still being built, with nobody on it yet: Stage says it again once there is.
    if (!this.ch || on !== (MOTIONS[this.id].group === "paused")) return;
    // Another one every time counting stops; with reduced motion only the quiet sit.
    if (!on) this.pause = this.calm ? "rest" : pickPause(this.ch.id as CharId, this.pause);
    this.home();
  }

  /** `variant` is for motions that have several ways to go; they read it from `c.m.v`. */
  play(id: MotionId, variant?: number) {
    const old = MOTIONS[this.id];
    const m = MOTIONS[id];
    old.exit?.(this.c);
    this.id = id;
    this.alone = false;
    this.fid = null;
    Object.assign(this.c, {
      t: 0,
      hits: 0,
      ht: 9,
      tL: 9,
      tR: 9,
      side: -1,
      m: variant === undefined ? {} : { v: variant },
      hitNow: false,
      rate: this.mood.rate(this.now),
    });
    this.rebase = true;
    if (!!old.on !== !!m.on || m.group === "party") this.hop = 0;
    this.dwell = 0;
    this.lastStir = this.now;
  }

  private pick(g: Group): MotionId {
    const all = () => (Object.keys(MOTIONS) as MotionId[]).filter((k) => MOTIONS[k].group === g && k !== "wallslam");
    return (this.bags[g] ??= new Bag(all())).next();
  }

  /** `n` keys typed during the last `span` seconds: the first shows at once, the others spread over the next span. */
  keys(n: number, span: number) {
    // Lying knocked out, it does not type: the keys are counted elsewhere and the body stays as it is.
    if (!this.running || this.brawl.hits.down || this.id === "gone") return;
    if (!this.elsewhere && this.swell.level && !this.swell.dropped) {
      const now = Date.now();
      const stale = now - this.swell.at > 60_000; // saved now and then, not on every key
      this.swell = wounds.typed(this.swell, now);
      if (stale) wounds.saveSwell(storage(), this.ch.id, this.swell);
    }
    if (this.resting) {
      // Only a finger lifts.
      this.lastKey = this.lastStir = this.now;
      if (!this.resting.revive) this.rest.twitch();
      return;
    }
    // Keys still waiting from the last report are late; show them now.
    for (const _ of this.due.splice(0)) this.press();
    this.press();
    for (let i = 1; i < n; i++) this.due.push(this.now + (i * span) / n);
  }

  private press() {
    if (this.brawl.hits.down || this.id === "gone") return; // keys that were already waiting when it went down
    // Nor is it cut off while it gets up and the plaster goes on.
    if (this.id === "getup" && this.c.t < GETTING_UP) return;
    const c = this.c;
    this.lastKey = this.lastStir = this.now;
    const group = MOTIONS[this.id].group;
    const tier = this.mood.press(this.now);
    this.hopCap = 0;
    // The keycap just hops; the work goes on with the next key after the change.
    const beaten = this.brawl.typed();
    // Hung from the wall, it answers up there for a moment before it comes down.
    const hung = this.id === "wallHang" && c.t > HANGING[0] && c.t < HANGING[1];
    if (!beaten && !this.away && hung && !this.brink.next && !this.calm) this.play("wallHangType", c.m.v);
    else if (
      !beaten &&
      !(this.id === "wallHangType" && c.t < HANG_TYPE) &&
      !this.away &&
      group !== "party" &&
      group !== "held" &&
      (this.brink.next ? this.id !== "drum" : !WORKING.includes(group) || tier !== group || this.dwell > 7)
    ) {
      const slam = tier === "fast" && this.side && Math.random() < 0.35;
      // At the brink no tricks: they would hide what is coming.
      if (this.brink.next) this.play("drum");
      else if (this.calm) this.play(tier === "slow" ? "hold" : "drum");
      else if (slam) this.play("wallslam", this.side);
      else this.play(this.pick(tier));
    }
    c.side = -c.side;
    c.hits++;
    c.ht = 0;
    c[c.side < 0 ? "tL" : "tR"] = 0;
    c.hitNow = true;
    c.rate = this.mood.rate(this.now);
    // Whatever is playing, the key goes down and the body jolts in this very frame.
    const m = MOTIONS[this.id];
    if (!m.deaf) this.kb.press(m.key?.(c));
    m.hit?.(c);
    const k = tier === "fast" ? 1 : tier === "normal" ? 1.1 : 0.8;
    this.ch.kick("s", -1.1 * k);
    this.ch.kick("belly", 1.1 * k);
    this.ch.kick("rip", 0.7 * k);
    this.ch.kick("bx", c.side * 0.5 * k);
  }

  celebrate() {
    if (this.resting || this.id === "gone") return;
    this.play(this.calm ? "trophy" : this.pick("party"));
  }

  /** Where the window in front is, in points from the middle of the character. True when it is somewhere new. */
  lookToward(to: [number, number] | null) {
    const was = this.front;
    const clamp = (v: number) => Math.max(-1, Math.min(1, v));
    this.front = to && { x: clamp(to[0] / 450), y: clamp(-to[1] / 350) };
    if (!this.front) {
      this.watching = false;
      return !!was;
    }
    if (was && Math.hypot(was.x - this.front.x, was.y - this.front.y) < 0.15) return false;
    // Another app, or the window was moved: it looks at once.
    this.watching = true;
    this.watchNext = this.now + 4 + Math.random() * 6;
    this.lookNext = 0;
    return true;
  }

  // Turns head and eyes to the window in front, on top of what it is doing.
  private turnHead(p: Pose, group: Group, dt: number) {
    const m = MOTIONS[this.id];
    const to =
      this.watching &&
      !this.calm &&
      !this.fid &&
      !this.brawl.busy &&
      !this.pet.shown &&
      TURNS.includes(group) &&
      !m.asleep &&
      this.id !== "corner" &&
      !OWN_EYES.includes(this.id) &&
      // A game with the keyboard has its eyes on the keyboard.
      (group !== "idle" || !m.dur || this.alone);
    this.turned += ((to ? 1 : 0) - this.turned) * ease(dt, 4);
    const { head } = this;
    head.x += (this.c.look.x - head.x) * ease(dt, 4);
    head.y += (this.c.look.y - head.y) * ease(dt, 4);
    // Typing, it only half turns from its keys.
    const k = this.turned * (WORKING.includes(group) ? 0.6 : 1);
    if (k < 0.01) return;
    const mix = (from: number, goal: number) => from + (Math.max(-1, Math.min(1, goal)) - from) * k;
    // In the middle of something of its own it only glances; else the head goes round too.
    if (!this.alone) {
      // Sat side on, it first has to turn back from where the body faces. A moving body keeps its own turn.
      if (group === "idle") p.tw = mix(p.tw, Math.max(-0.7, Math.min(0.7, head.x * 0.65 - p.yaw)));
      else p.tw += head.x * 0.35 * k;
      p.bz -= head.y * 0.14 * k;
      p.bx += head.x * 0.07 * k;
    }
    p.lx = mix(p.lx, this.c.look.x - (group === "idle" ? (p.yaw + p.tw) * 0.5 : 0));
    p.ly = mix(p.ly, this.c.look.y);
  }

  /** Other input: keeps the character awake; `k` makes the belly wobble. */
  stir(k: number) {
    if (this.brawl.hits.down || this.id === "gone") return;
    this.lastStir = this.now;
    if (MOTIONS[this.id].asleep || this.id === "corner") this.play("idle");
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
    const m = MOTIONS[this.id];
    const next = this.mood.step(this.now, this.heat);
    this.dwell += dt;
    // Whatever else happened (another character, a pause), the rest goes on.
    if (this.resting && (this.running || this.resting.cure) && this.id !== "blown" && this.id !== "held" && !this.away)
      this.play("blown");
    // Every spot taken and the fall over: it stays down, as after a restart or a change of character.
    if (this.full && !this.resting && !this.brawl.hits.down && !this.away && this.id !== "gone") this.play("gone");
    else if (m.dur && this.c.t > m.dur) {
      const stirred = this.lastStir;
      this.home();
      if (m.group === "idle") this.lastStir = stirred; // it was only playing: sleep comes when it would have
    } else if (WORKING.includes(m.group) && next) {
      if (next === "idle") this.mood.tier = null;
      this.play(next === "idle" ? "idle" : this.calm ? "pant" : this.pick("pant"));
    } else if (m.group === "idle" && !m.asleep && !m.bed && !m.dur && this.now - this.lastStir > this.sleepAfter)
      if (this.id === "nook") this.play((this.perched = "corner"), this.c.m.v);
      else this.play(this.calm || this.edge ? "sleep" : SLEEPS[(Math.random() * SLEEPS.length) | 0]);
    this.settle();
    this.wander();
    if (this.id === "idle" && !this.calm && !this.fid && this.c.t > this.playNext && this.free) {
      const stirred = this.lastStir;
      this.play((this.bags.idle ??= new Bag(PLAYS)).next());
      this.lastStir = stirred;
      this.playNext = 5 + Math.random() * 6;
    }
    // With a window in front it looks there for a while, somewhere else for a moment, and back.
    if (this.front && this.now > this.watchNext) {
      this.watching = !this.watching;
      this.watchNext = this.now + (this.watching ? 4 + Math.random() * 6 : 1.5 + Math.random() * 2.5);
      this.lookNext = 0;
    }
    if (this.watching) this.lookTo = this.front!;
    else if (this.now > this.lookNext) {
      this.lookTo =
        Math.random() < 0.4 ? { x: 0, y: 0 } : { x: (Math.random() - 0.5) * 2, y: (Math.random() - 0.4) * 1.1 };
      this.lookNext = this.now + 0.9 + Math.random() * 2.2;
    }
    const look = this.c.look;
    look.x += (this.lookTo.x - look.x) * ease(dt, 11);
    look.y += (this.lookTo.y - look.y) * ease(dt, 11);
    if (this.id === "idle" && !this.calm && !this.fid && this.c.t > this.fidNext) {
      const all = FAVOURITES[this.ch.id as CharId];
      this.fid = { ...FIDGETS[all[(Math.random() * all.length) | 0]], t: 0, side: Math.random() < 0.5 ? -1 : 1 };
    }
  }

  /** At an edge, now and then it gets up and does something by itself, and goes back to the edge pose after. */
  private wander() {
    const edge = this.edge;
    if (this.alone) {
      // Whatever needs it takes over at once.
      if (this.pet.shown || this.petTool || this.brawl.busy || this.resting || this.away || !this.running) this.home();
      return;
    }
    if (!edge || this.id !== edge.id || edge.id === "hang" || edge.id === "ceil" || this.id === "corner" || this.calm)
      return;
    if (this.c.t < 3 || this.now < this.aloneAt || this.fid || this.face || this.brawl.busy || this.pet.shown) return;
    if (this.petTool || this.resting || this.away || !this.running || this.change.phase !== "done") return;
    // Along the floor: from the pose's own place to the far side, as far as the window and the screen allow.
    const x0 = edge.side ? edge.side * ((edge.side < 0 ? this.walls.left : this.walls.right)! - 1.02) : 0; // as in wall
    const half = ((this.frame.width / 2) * 3.5) / this.frame.box.width - 1.1;
    const room = (d: number) =>
      d * Math.min(d < 0 ? (this.walls.left ?? 9) - 1.1 : (this.walls.right ?? 9) - 1.1, half);
    const d = edge.side ? -edge.side : Math.abs(room(-1) - x0) > Math.abs(room(1) - x0) ? -1 : 1;
    const far = Math.min(Math.abs(room(d) - x0), 2.4);
    // Sat against a side it keeps changing what it does, getting up in between; on the ledge it mostly walks.
    const side = edge.id === "wall" || edge.id === "nook";
    let id: MotionId;
    if (side) {
      // Turn and turn about, on and off the wall: a game with it (with the headroom for one), then something else.
      this.wallTurn = !this.wallTurn && (this.walls.top ?? 9) > 2.6;
      const all: MotionId[] = [...ASIDE, "stroll", "glance", "bounce", ...(edge.id === "wall" ? PLAYS : [])];
      id = this.wallTurn ? this.wallBag.next() : (this.sideBags[edge.id] ??= new Bag(all)).next();
      if (id === "stroll" && far <= 0.8) id = "glance";
    } else {
      const picks: MotionId[] = ["glance", "reach", "bounce"];
      if (far > 0.8) picks.push("stroll", "stroll", "stroll");
      id = picks[(Math.random() * picks.length) | 0];
    }
    // Not so late that it would put off falling asleep.
    if (this.now - this.lastStir + (MOTIONS[id].dur ?? 5) > this.sleepAfter) return;
    const stirred = this.lastStir;
    // For the `aside` ones and the wall games `v` is the side it is against, not the way it walks: the other side is out of the window.
    this.play(id, ASIDE.includes(id) || WALL_PLAYS.includes(id) ? edge.side : d);
    Object.assign(this.c.m, { a: x0, p: x0 + d * far });
    this.alone = true;
    this.lastStir = stirred;
    this.aloneAt = this.now + (MOTIONS[id].dur ?? 5) + (side ? 1 : 4) + Math.random() * 9;
  }

  // Nothing else is going on that a game with the keyboard would get in the way of.
  private get free() {
    return !this.edge && !this.away && !this.face && !this.brawl.busy && !this.pet.shown && !this.petTool;
  }

  step(dt: number) {
    const c = this.c;
    // A blow that lands stops time for a moment.
    if (this.brawl.freeze > 0) {
      this.brawl.freeze -= dt;
      return;
    }
    // Everything below lives in the scene's own time.
    this.zoom += ((this.brawl.slow ? this.closeUp : 1) - this.zoom) * ease(dt, 14);
    const real = dt;
    dt = this.brawl.tempo(real);
    this.timeScale = dt / real;
    const since = this.id === "blown" ? this.rest.elapsed(this.resting!) : -1;
    // A third of a second with everything stopped on the last key.
    if (since >= 0 && since < 0.3 && this.held) return;
    this.held = since >= 0 && since < 0.3;
    this.now += dt;
    this.brawl.step(dt);
    while (this.due.length && this.due[0] <= this.now) {
      this.due.shift();
      this.press();
    }
    c.dt = dt;
    c.clock = this.now;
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
      if (u < 1) this.fid.fn(p, u, c, this.fid.side);
      else {
        this.fid = null;
        this.fidNext = c.t + 2 + Math.random() * 3.5;
      }
    }
    const group = MOTIONS[this.id].group;
    const wears = WORKING.includes(group) || group === "idle" || group === "pant";
    if (wears) wear(p, c, this.heat, this.mood.steam(this.now), this.brink.hush);
    this.turnHead(p, group, dt);
    // After the head's turn: where the eyes go at the brink is part of what is coming.
    if (this.resting) this.brink.reset();
    else {
      const said = this.brink.step(dt, this.heat, this.now - this.lastKey);
      if (wears) this.brink.pose(p, c);
      if (said) this.brawl.onReport?.({ type: said });
    }
    if (this.id === "blown" && this.resting && this.rest.pose(p, c, this.resting))
      this.brawl.onReport?.({ type: "pop", boom: this.resting.boom });
    this.brawl.pose(p, c);
    c.hitNow = false;
    this.blend(p, dt);
    this.pose = p;
    this.swapStep(dt);
    if (this.ch.hat) {
      this.ch.hat.calm = this.calm;
      this.ch.hat.rattle = this.calm ? 0 : this.brink.level;
    }
    this.ch.apply(p, dt);
    this.place(p);
    this.kb.apply(p, dt);
    this.meetWall(dt);
    this.brawl.after(dt);
    this.touch(dt);
    this.rest.after(dt, this.ch, this.now, this.away || this.id !== "blown" ? null : this.resting, this.calm);
    // The plaster goes on as it gets up, or as it is left lying: it sticks at once, with a small bump and no sparkle.
    if (this.fresh && !this.resting && !this.brawl.hits.down && (this.id !== "getup" || c.t >= PLASTER_AT)) {
      this.fresh = null;
      this.marks.release();
      this.ch.kick("s", 2.5);
    }
    if (!this.resting) this.kb.group.visible = this.kb.loose.visible = !MOTIONS[this.id].bare;
    this.st.floor.visible = this.st.contact.visible = !MOTIONS[this.id].afloat;
    this.marks.after(this.ch, dt, !this.away && this.ch.root.visible, this.calm);
    this.pauseProps.after(this.away ? null : this.id, this.ch, c.t);
    if (this.resting && this.id === "blown") {
      this.mend(this.resting);
      if (this.rest.cured(this.resting)) this.cure();
    }
    this.airborne = this.fx.step(dt);
    if (this.ch.hat) this.clearHat(this.ch.hat);
    this.shadows(p);
    // A revival lifts it high: more room above.
    const flies = this.id === "blown" && !!this.resting && !this.resting.cure && ending(this.resting) === "balloon";
    let tall = this.resting?.revive ? 1.2 : flies ? 1 : (MOTIONS[this.id].tall ?? 0);
    // Where it goes high, a hat needs the room above it too.
    if (tall) tall += (this.ch.hat?.height ?? 0) * 0.2;
    this.tall += (tall - this.tall) * ease(dt, 7);
    const { sunk } = MOTIONS[this.id];
    // 1.54 is where the edge is when the character is all the way down (overlay.rs REACH).
    const ground = sunk !== undefined ? sunk + (this.walls.bottom ?? 1.54) - 1.54 : this.floored ? this.onFloor(p) : 0;
    this.sink += (ground - this.sink) * ease(dt, 7);
    // Coming down from a jump onto the edge of the screen, the jelly of it gives.
    const up = Math.min(p.fLy, p.fRy);
    if (this.floored && this.footUp > 0.12 && up <= 0.12) this.ch.kick("s", -2.5);
    this.footUp = up;
    this.quake *= Math.exp(-dt * 9);
    this.orbit += (this.orbitTo - this.orbit) * ease(dt, 9);
  }

  // Games with the wall: nothing of the character goes past the screen's edge at its side, and by `m.touch` (0 to 1)
  // the furthest of it is right on it, whatever its shape or hat.
  private meetWall(dt: number) {
    let nudge = this.nudge * Math.exp(-dt * 13); // eased away once the game is over
    const d = this.c.m.v ?? 1;
    const wall = d < 0 ? this.walls.left : this.walls.right;
    if (MOTIONS[this.id].solid && wall !== undefined) {
      const { cam } = this.st;
      const { width, box } = this.frame;
      const unit = box.width / 3.5;
      const at = box.x + box.width / 2 + d * wall * unit;
      let past = -Infinity; // in pixels
      this.ch.outline((q) => (past = Math.max(past, d * (((q.project(cam).x + 1) / 2) * width - at))));
      // Coming from the pose at the edge, which is a little past it, it is not thrown back at once.
      const keep = past > 0 ? smooth(0, 0.3, this.c.t) : (this.c.m.touch ?? 0);
      nudge = (-d * past * keep) / unit;
    }
    this.nudge = Math.abs(nudge) < 1e-3 ? 0 : nudge;
    this.ch.root.position.x += this.nudge;
    if (this.id === "wallHangType") this.kb.group.position.x += this.nudge;
  }

  // Takes the hat off while something else is where it sits, and rests it on the floor rather than in it. Looked at
  // where it would sit, so that taking it off does not change the answer.
  private clearHat(hat: Hat) {
    const { root } = this.ch;
    root.updateMatrix();
    HAT_M.multiplyMatrices(root.matrix, hat.seat);
    const { top = 9 } = this.walls;
    // The screen's top edge, from the height the camera looks at (see draw).
    const edge = 0.9 + this.sink + this.tall * 0.36 + top;
    const keys = this.kb.group.visible;
    if (keys) KB_M.copy(this.kb.group.matrix).invert();
    let low = 9;
    let blocked = this.rest.onHead || V.set(0, 1, 0).transformDirection(HAT_M).y < -0.15;
    for (const point of hat.points) {
      V.copy(point).applyMatrix4(HAT_M);
      low = Math.min(low, V.y);
      if (V.y > edge) blocked = true;
      if (!keys) continue;
      // Well before they meet, as taking it off takes a moment.
      V.applyMatrix4(KB_M);
      blocked ||=
        Math.abs(V.x) < KB.w / 2 + 0.12 && Math.abs(V.z) < KB.d / 2 + 0.12 && V.y > -0.3 && V.y < KB.top + 0.3;
    }
    const floor = this.st.floor.visible;
    hat.ground = floor ? Math.max(0, -0.02 - low) : 0;
    // Too far under to rest on it.
    if (hat.ground > 0.4) blocked = true;
    if (blocked) hat.block();
  }

  private get floored() {
    const { group, sunk } = MOTIONS[this.id];
    // What sits on the edge says itself how far down (`sunk`).
    return (this.walls.bottom ?? 9) < 1.7 && sunk === undefined && FLOORED.includes(group) && !this.resting;
  }

  // The `sink` that draws the ground (y = 0) under its feet, or the near edge of the keyboard, right on the bottom
  // edge of the screen: the camera of `draw`, solved for the height it looks at.
  private onFloor(p: Pose) {
    const keys = this.kb.group.visible && p.ky < 0.3;
    const z = keys ? p.kz + (KB.d * p.ks) / 2 : p.y < -0.15 ? SIT_Z : STAND_Z;
    const a = 0.13 + this.orbit;
    const q = (z - 0.3) * Math.cos(a) + p.x * Math.sin(a);
    const { height, box } = this.frame;
    // How far below the middle the edge is, at distance 1 from the camera.
    const k = (((this.walls.bottom! * box.height) / 3.5) * this.lens) / height;
    const C = Math.cos(ELEVATION);
    const S = Math.sin(ELEVATION);
    const v = (k * (this.distance - q * C) - q * S) / (C - k * S);
    return v - 0.9 - this.tall * 0.36;
  }

  // Canvas height in world units at distance 1.
  private get lens() {
    return 2 * Math.tan((this.st.cam.fov * Math.PI) / 360);
  }

  private get distance() {
    const { width, height, box } = this.frame;
    const tallest = ((3.0 + this.tall * 0.95) * height) / box.height;
    // The dashboard's stage is narrow: lying down, a tall hat reaches past its side. (With walls, it is the overlay.)
    const hat = this.walls.left === undefined ? this.tall * (this.ch.hat?.height ?? 0) * 0.4 : 0;
    const widest = ((3.5 + hat) * width) / box.width / this.st.cam.aspect;
    return (Math.max(tallest, widest) / this.lens + 1) / this.zoom;
  }

  // Moves the change of character or of face on.
  private swapStep(dt: number) {
    const { change } = this;
    const was = change.phase;
    this.hopCap += dt;
    const next = change.step(dt);
    if (next) {
      const at = this.cap.position;
      this.character(next);
      this.fx.dust(at.x, 0.1, at.z, 12, 1.2);
      this.fx.hit(at.x + 0.3, 0.8, at.z + 0.4, 4);
      this.land = Math.ceil((this.turn + 2.5) / TAU) * TAU;
      this.spin = this.turn;
      const quiet = this.now - this.lastKey;
      if (this.id === "idle" && quiet > 0.6) this.play("greet");
    }
    if (change.phase === "in") this.turn = this.spin + (this.land - this.spin) * (1 - (1 - change.u) ** 3);
    else if (change.phase !== "done") {
      if (was !== change.phase && change.phase === "cap") this.fx.dust(this.pose.x, 0.1, this.pose.z, 10, 1);
      if (was === "done" || was === "in") this.spin = 8;
      this.spin += (24 - this.spin) * ease(dt, 9);
      this.turn += this.spin * dt;
    } else this.turn = 0;

    const f = this.face;
    if (f && change.phase === "done") {
      f.t += dt / TWIRL;
      if (f.t >= 0.5 && !f.half) {
        f.half = true;
        f.swap?.();
        f.swap = null;
      }
      if (f.t >= 1) {
        // A face chosen after the half turn needs another turn.
        this.face = f.swap ? { swap: f.swap, t: 0, half: false } : null;
        this.ch.kick("s", -2);
      }
    }
  }

  // Shrinks and turns the finished character on the spot, and shows the keycap in its place.
  private place(p: Pose) {
    const { size, phase } = this.change;
    const root = this.ch.root;
    const u = this.face ? Math.min(this.face.t, 1) : 0;
    const a = this.turn + TAU * u * u * (3 - 2 * u);
    const flat = phase === "done" ? 1 - Math.sin(Math.PI * u) * 0.08 : phase === "in" ? 2 - size : 0.35 + 0.65 * size;
    const w = Math.max(size, 1e-3) * (phase === "out" ? 1 + (1 - size) * 0.35 : 1);
    const big = 1 + p.puff * 0.22;
    const g = big * p.size;
    root.scale.set(w * g, Math.max(size * flat * g, 1e-3), w * g);
    root.rotation.y = a;
    const C = Math.cos(a);
    const S = Math.sin(a);
    root.position.set(p.x - w * g * (C * p.x + S * p.z), (p.y + LEG) * (1 - p.size), p.z - w * g * (C * p.z - S * p.x));
    root.visible = phase !== "cap";
    // The word stays facing front: it is turned back about the body's own axis.
    const { legend } = this.ch;
    legend.rotation.y = -a;
    // Turned back, it no longer matches the head's surface exactly and would sink into it.
    legend.material.depthTest = phase === "done" && !this.face;
    legend.position.set(p.x - C * p.x + S * p.z, 0, p.z - C * p.z - S * p.x);
    // Once the keycap covers the head, the word is on the keycap instead: never two, never none.
    const covered = phase === "cap" || (phase !== "done" && size < 0.5);
    legend.visible = !covered && !this.ch.own;
    const { cap } = this;
    const k = phase === "cap" ? 1 : phase === "done" ? 0 : Math.min(1, Math.max(0, 1 - size) * 1.4);
    cap.visible = k > 0.01;
    const hop = Math.sin(Math.PI * Math.min(this.hopCap / 0.16, 1)) * 0.28;
    this.capWord.visible = false;
    if (!cap.visible) return;
    const { colors } = CHARS[this.chosen];
    cap.material.color.set(this.ownColor ?? colors.base);
    // Leans towards the viewer and wobbles like a spinning top, so that it reads as a keycap.
    cap.position.set(p.x, 0.3 * k + hop, p.z);
    cap.rotation.set(0.85 + Math.sin(a * 0.5) * 0.1, a, 0);
    cap.scale.set(3.5 * k, (4.2 + Math.sin(this.now * 26) * 0.4) * k, 3.5 * k);
    if (!covered || this.ownColor) return;
    const { map, color } = word(this.chosen);
    const m = this.capWord.material;
    if (!m.map) m.needsUpdate = true;
    m.map = m.alphaMap = map;
    // The cat's word is purple for the pale patch on its head; on the purple keycap it needs the patch's colour.
    m.color.set(this.chosen === "cat" ? colors.a : color);
    const tilt = cap.rotation.x;
    const top = 0.19 * cap.scale.y;
    this.capWord.visible = true;
    this.capWord.position.set(
      cap.position.x,
      cap.position.y + Math.cos(tilt) * top,
      cap.position.z + Math.sin(tilt) * top,
    );
    this.capWord.rotation.x = tilt - Math.PI / 2;
    this.capWord.scale.setScalar(k);
  }

  private shadows(p: Pose) {
    const { blobs, shape } = this.st;
    // On the visit the whole character is moved across the stage and made smaller.
    this.ch.root.updateMatrix();
    const moved = this.rest.visiting || p.size !== 1 || this.nudge ? this.ch.root.matrix : null;
    const body = this.ch.bodyPoint(0, 0.5, 0);
    if (moved) body.applyMatrix4(moved);
    const size = Math.max(this.change.size, 0.5) * p.size;
    blobs[0].set(body.x, body.z, Math.max(body.y - 0.72, 0) + 0.12, 1.05 * size);
    shape[0].set(1 + (Math.min(Math.abs(p.pitch), 1.4) / 1.4) * 0.2, 1, 0, 0);
    [this.ch.limbs.legL, this.ch.limbs.legR].forEach((l, i) => {
      const foot = new Vector3(l.t.x, l.t.y, l.t.z + 0.08).applyMatrix4(this.ch.bones[l.i + 1]);
      if (moved) foot.applyMatrix4(moved);
      blobs[i + 1].set(foot.x, foot.z, this.change.size < 0.9 ? 9 : foot.y, 0.36);
    });
    blobs[3].set(p.kx, p.kz, this.kb.group.visible ? Math.max(p.ky, 0) : 9, 1);
    shape[3].set(KB.w * 0.6 * p.ks, KB.d * 0.64 * p.ks, p.kw, 0);
  }

  /** False when it is that size already. */
  resize(frame: Frame, dpr: number) {
    // Setting a canvas's size, even to the one it has, makes a new one and throws the picture away.
    const size = JSON.stringify([frame, dpr]);
    if (size === this.sized) return false;
    this.sized = size;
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
    return true;
  }

  private shadowKey: number[] = [];
  private shadowNow: number[] = [];
  private shadowAt = -1;

  /** Whether anything that casts a shadow has moved, changed shape or appeared since the shadow map was drawn. */
  private shadowStale() {
    const now = this.shadowNow;
    now.length = 0;
    const { scene } = this.st;
    scene.updateMatrixWorld();
    scene.traverseVisible((o) => {
      // What the body shaders are fed (bones, swelling, dents): a character carries them in its root.
      const u = o.userData.u as Record<string, { value: number | { elements?: number[]; toArray(): number[] }[] }>;
      for (const { value } of Object.values(u ?? {}))
        for (const v of Array.isArray(value) ? value : [value])
          now.push(...(typeof v === "number" ? [v] : (v.elements ?? v.toArray())));
      if (!o.castShadow) return;
      now.push(o.id, ...o.matrixWorld.elements);
      const at = (o as Mesh).geometry?.attributes.position as BufferAttribute | undefined;
      if (at) now.push(at.version);
    });
    const was = this.shadowKey;
    const stale = was.length !== now.length || now.some((v, i) => Math.abs(v - was[i]) > SHADOW_EPS);
    // Waiting, its breathing and tail wag are slow and the shadow is soft: a few times a second is enough.
    if (!stale || (!this.lively && this.now - this.shadowAt < SHADOW_WAIT_S)) return false;
    this.shadowAt = this.now;
    [this.shadowKey, this.shadowNow] = [now, was];
    return true;
  }

  draw() {
    const cam = this.st.cam;
    const d = this.distance;
    const a = 0.13 + this.orbit;
    const e = ELEVATION;
    const y = 0.9 + this.sink + this.tall * 0.36 + Math.sin(this.now * 90) * this.quake;
    // Coming closer, a screen edge the character is at stays where it is, so that nothing of it goes past.
    const { left = 9, right = 9, top = 9, bottom = 9 } = this.walls;
    const k = 1 - 1 / this.zoom;
    const x = k * (left < 1.9 ? -left : right < 1.9 ? right : 0);
    // Standing on the bottom edge the ground is on it at any zoom already (onFloor).
    const v = y + (this.floored ? 0 : k * (bottom < 1.9 ? 0.9 - bottom - y : top < 1.9 ? 0.9 + top - y : 0));
    this.st.look(
      [x + Math.sin(a) * Math.cos(e) * d, v + Math.sin(e) * d, Math.cos(a) * Math.cos(e) * d + 0.3],
      [x + Math.cos(this.now * 70) * this.quake * 0.4, v, 0.3],
    );
    const { r, scene } = this.st;
    if (this.shadowStale()) r.shadowMap.needsUpdate = true;
    r.render(scene, cam);
    if (!this.pet.shown) return;
    // The hand once more, over everything: where the body curves back or bulges out, it would sink out of sight.
    const rest = scene.children.filter((o) => o.visible && o !== this.pet.root && !(o as Light).isLight);
    for (const o of rest) o.visible = false;
    r.autoClear = false;
    r.clearDepth();
    r.render(scene, cam);
    r.autoClear = true;
    for (const o of rest) o.visible = true;
  }
}
