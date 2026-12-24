// The dashboard's character: shows the still picture at once, then the 3D stage when its meshes are ready.
// Draws only while the window can be seen. Without WebGL, or after losing it, the still picture stays.
import type { Walls } from "./motions";
import type { Report } from "./brawl";
import type { Fate } from "./brink";
import { CARE_FROM, DOWN_S, HAND_CARE, HAND_S, REVIVE_S, VISIT_FROM } from "./wounds";

const CARES = 10; // ways of looking after itself, as in rest.ts
import type { CharId, MeshId } from "./chars";
import type { Weapon } from "./hit";
import { meshOf, type Look } from "./look";
import type { Character } from "./rig";
import type { Blown } from "./rest";
import type { Shape } from "./sdf";
import type { Show } from "./show";
import { Still } from "./still";

const KEY_SPAN = 0.1; // the backend reports keys every 100 ms
const FADE_MS = 250; // matches .stage in styles.css
const MAX_KEYS = 8; // per report; more only happens after a stall
const SHAKE = [10, 10, 3]; // limits of the key shake: px, px, degrees
const RETRY_MS = [500, 5_000, 60_000]; // after a lost WebGL context
const FAST_MS = 500; // drawn at the screen's rate this long after an input or the last visible movement
// While waiting, a refresh this soon after the last frame is left out: at most 60 frames a second on 60 and 120 Hz
// screens. shortcut: 48 on 144 Hz; keep a frame deadline if such screens matter.
const QUIET_GAP_MS = 15;

// Over the desktop it is always there, so while it only waits it draws less: 30 frames a second. Anything that moves
// (typing, a walk, a blow, a thrown thing) at 30 goes in steps: then it draws as often as the dashboard waits.
const OVERLAY_GAP_MS = 30;

type Shapes = Record<string, Shape>;
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const DOZE_MS = 200; // between frames while it dozes
const DRAG_PX = 5;

export class Stage {
  private still: Still;
  private look: Look = { character: "duck", own: null, hat: "" };
  private running = true;
  private heat = 0;
  private blown: Blown | null = null;
  private fate: Fate | null = null;
  private doctor: Character | null = null;
  private worker: Worker | null = null;
  private shapes = new Map<string, Promise<Shapes>>();
  private show: Show | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private chars = new Map<MeshId, Character>();
  private on: MeshId | null = null; // who is on the stage or on the way there
  private losses = 0;
  private raf = 0;
  private last = 0;
  private fastUntil = 0;
  private recent: [number, number][] = []; // [time, keys] of the last second
  private shake = [0, 0, 0]; // px, px, degrees of the stage: kicked by each key report, decays in tick
  private chosen: Weapon | "pet" = "hand";
  private previewing: Blown | null = null;
  private lastCare = Math.floor(Math.random() * CARES);
  private swelled = -1;
  private marked = -1; // how many marks the character on the stage has, as last told
  /** Another window keeps the record (marks, treatment); this one only shows it. */
  private mirror = false;
  private hitSeq = 0;
  private dozing = 0; // the timer to the next frame of a doze
  /** The pointer is down on the character. */
  pressed = false;
  /** Seconds without input before it sleeps over the desktop (22 on the dashboard); it dozes from then on. */
  dozeAfter = 0;
  private frameHooks: (() => void)[] = [];
  /** A drag picks the character up instead of turning the stage. */
  onDrag?: (on: boolean) => void;

  constructor(private host: HTMLElement) {
    this.still = new Still(host);
    this.still.set(this.look);
    // Behind the character: the dimmed surroundings and focus lines of a critical (styles.css).
    host.prepend(Object.assign(document.createElement("div"), { className: "focus" }));
    calm.addEventListener("change", () => {
      this.show?.setCalm(calm.matches);
      this.wake();
    });
    // Also fires when the window is covered completely (macOS) or minimised.
    document.addEventListener("visibilitychange", () => (document.hidden ? this.sleep() : this.wake()));
    new ResizeObserver(() => this.resize()).observe(host);
    // Moved to a screen of another density: the size stays, so the observer says nothing.
    const density = () =>
      matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener(
        "change",
        () => {
          this.resize();
          density();
        },
        { once: true },
      );
    density();
    host.addEventListener("click", () => {
      if (this.show) return;
      this.still.squash();
      this.onPoke?.();
    });
  }

  /** The first call also starts loading the 3D stage, so only the character that is needed is built. */
  setLook(look: Look) {
    // A treatment is for the one it was called for: another character calls it off.
    if (this.previewing?.cure && look.character !== this.look.character) {
      this.previewing.until = 0;
      this.rage(this.heat, null);
    }
    const first = !this.worker;
    this.look = look;
    this.still.set(look);
    if (first) void this.load();
    else void this.dress();
  }

  setRunning(on: boolean) {
    this.running = on;
    this.host.classList.toggle("paused", !on);
    this.show?.setRunning(on);
    this.wake();
  }

  /** From the backend: the ending it has settled on near a full gauge, or none. */
  brink(next: Fate | null) {
    this.fate = next;
    if (this.show) this.show.brink.next = next;
    this.wake();
  }

  /** From the backend: percent of the gauge, and the rest after a full one. */
  rage(heat: number, blown: Blown | null) {
    // A treatment is over. A real blow-up first calls it off.
    const cure = this.previewing?.cure ? this.previewing : null;
    const treated = !!cure?.until && !blown && cure.until <= performance.now(); // 0: called off
    // A preview goes on to its end, unless a real blow-up comes first.
    if (this.previewing && !blown && this.previewing.until > performance.now()) blown = this.previewing;
    else if (blown !== this.previewing) this.previewing = null;
    if (blown?.cure && !blown.hospital && !blown.revive) this.lastCare = blown.care;
    // Over without its treatment having been drawn, as with a hidden window.
    if (treated) this.show?.cure();
    this.heat = heat;
    this.blown = blown;
    this.show?.rage(heat, blown);
    this.host.dataset.heat = String(heat);
    if (blown?.hospital) void this.callDoctor();
    if (cure && !this.previewing) this.onTreatEnd?.();
    this.start();
  }

  /** Plays a rest on the stage without the backend: not counted, no mark left. False when it is no time for it. */
  preview(rest: Omit<Blown, "until">, until = performance.now() + DOWN_S * 1000) {
    if (!this.show || this.blown || this.show.away || this.show.brawl.hits.down) return false;
    this.previewing = { ...rest, until };
    this.rage(this.heat, this.previewing);
    return true;
  }

  /** The ambulance: the doctor's visit, in which all marks come off. False when it is no time for it. */
  ambulance() {
    return this.treat(0, true, VISIT_FROM);
  }

  /** The first-aid kit: one of the ways of looking after itself, not the last one again, and all marks come off. */
  selfCare(care = (this.lastCare + 1 + Math.floor(Math.random() * (CARES - 1))) % CARES) {
    return this.treat(care, false, CARE_FROM);
  }

  /** Called now and then: slight swelling goes down after a long rest from typing. */
  settleSwell() {
    this.show?.settleSwell();
  }

  /** Swollen hands in iced water: the swelling goes, the marks stay. False when there is none or it is no time for it. */
  iceHands() {
    if (!this.show?.swell.level) return false;
    return this.treat(HAND_CARE, false, CARE_FROM, false, true);
  }

  /** The only cure with every spot taken: lifted up in a light, and all marks go. */
  revive() {
    return this.treat(0, false, 0, true);
  }

  private treat(care: number, hospital: boolean, from: number, revive = false, hand = false) {
    if (!this.show || (!hand && !this.show.marked.length)) return false;
    const rest = { boom: false, care, hospital, preview: true, cure: true, revive, hand };
    if (!this.preview(rest, performance.now() + (revive ? REVIVE_S : hand ? HAND_S : 20 - from) * 1000)) return false;
    this.show.patient = this.show.ch.id;
    return true;
  }

  /** Down with a full gauge, or being treated. */
  get resting() {
    return !!this.show?.blown;
  }

  get treating() {
    return !!this.previewing?.cure;
  }

  /** Knocked out and not up yet. */
  get down() {
    return !!this.show?.brawl.hits.down;
  }

  // Built the first time it is needed; the rest is long enough for that.
  private async callDoctor() {
    const show = this.show;
    if (!show || this.doctor) return;
    try {
      const shapes = await this.meshes("goat");
      const { Character } = await import("./rig");
      if (this.show !== show || this.doctor) return;
      this.doctor = new Character("goat", shapes);
      await show.st.r.compileAsync(this.doctor.root, show.st.cam, show.st.scene);
      if (this.show === show) show.rest.doctor(this.doctor);
    } catch (e) {
      console.warn("the doctor cannot come", e);
    }
  }

  keys(n: number) {
    if (document.hidden) return;
    if (this.show) {
      this.show.keys(Math.min(n, MAX_KEYS), KEY_SPAN);
      if (!calm.matches && !this.blown && !this.down && this.show.id !== "gone") {
        // Shake only from about 5 keys/s, up to full at 14, by the keys of the last second.
        const now = performance.now();
        this.recent = this.recent.filter(([t]) => now - t < 1000);
        this.recent.push([now, n]);
        const w = Math.min(1, Math.max(0, (this.recent.reduce((sum, [, k]) => sum + k, 0) - 5) / 9));
        const a = Math.random() * 6.283;
        const kick = [Math.cos(a) * 12, Math.sin(a) * 12, (Math.random() - 0.5) * 6];
        this.shake = this.shake.map((v, i) => Math.max(-SHAKE[i] * w, Math.min(SHAKE[i] * w, v + kick[i] * w)));
      }
    } else this.still.squash();
    this.wake();
  }

  /** This window keeps the record, or the other one does. */
  setMirror(mirror: boolean) {
    this.mirror = mirror;
    if (this.show) this.show.elsewhere = mirror;
    if (!mirror) this.show?.reload();
    this.marked = this.swelled = -1; // told anew
    this.wake();
  }

  /** What the other window has to be told about: it changes when something was recorded, hit or treated here. */
  get syncKey() {
    const show = this.show;
    if (!show) return "";
    return JSON.stringify([
      show.marked,
      show.swell,
      show.patient,
      this.previewing?.cure ? this.previewing.care : -1,
      show.brawl.hits.down,
      this.hitSeq,
    ]);
  }

  /** What the other window needs to carry on; null before the character is there. */
  snapshot() {
    const cure = this.previewing?.cure ? this.previewing : null;
    return {
      lastCare: this.lastCare,
      show: this.show?.snapshot() ?? null,
      cure: cure && {
        care: cure.care,
        hospital: cure.hospital,
        revive: cure.revive,
        left: cure.until - performance.now(),
      },
    };
  }

  restore({ lastCare, show, cure }: ReturnType<Stage["snapshot"]>) {
    this.lastCare = lastCare;
    if (!this.show || !show) return;
    this.show.restore(show);
    if (cure && cure.left > 0 && !this.blown) {
      const { left, ...rest } = cure;
      this.previewing = { boom: false, ...rest, preview: true, cure: true, until: performance.now() + left };
      this.rage(this.heat, this.previewing);
      this.show.patient = show.patient;
    }
    this.wake();
  }

  /** Seconds into the rest a doctor's treatment is, or null when there is none. */
  get visiting() {
    const cure = this.previewing;
    return cure?.cure && cure.hospital ? 20 - (cure.until - performance.now()) / 1000 : null;
  }

  /** `fn` runs after each frame that is drawn, so that nothing polls while nothing is drawn. */
  onFrame(fn: () => void) {
    this.frameHooks.push(fn);
  }

  /** Something moved a moment ago, or does now: what the hit test under a still pointer must follow. */
  get moving() {
    return performance.now() <= this.fastUntil;
  }

  /** Whether the point of the window is on the character. */
  solid(x: number, y: number) {
    if (this.show && this.canvas) {
      const c = this.canvas.getBoundingClientRect();
      return this.show.solid(x - c.x, y - c.y);
    }
    const h = this.still.el.getBoundingClientRect();
    return x >= h.left && x < h.right && y >= h.top && y < h.bottom;
  }

  /** Where the pointer is, for the petting hand: a window that is never focused does not hear it move. */
  point(x: number, y: number, on: boolean) {
    if (!this.show || !this.canvas || this.chosen !== "pet") return;
    const c = this.canvas.getBoundingClientRect();
    this.show.pet.point(x - c.x, y - c.y, on);
    this.wake();
  }

  /** Where the window in front is, from the character's middle in points; null for none. */
  lookToward(to: [number, number] | null) {
    if (this.show?.lookToward(to)) this.wake();
  }

  stir(k: number) {
    this.show?.stir(k);
    if (k) this.wake();
  }

  celebrate() {
    if (this.show) this.show.celebrate();
    else this.still.hop();
    this.wake();
  }

  // Meshes are built once per character, in the worker.
  private meshes(id: MeshId | "props"): Promise<Shapes> {
    let p = this.shapes.get(id);
    if (!p) {
      const w = (this.worker ??= new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }));
      p = new Promise((resolve, reject) => {
        w.addEventListener("message", function done(e: MessageEvent<{ id: string; shapes: Shapes }>) {
          if (e.data.id !== id) return;
          w.removeEventListener("message", done);
          resolve(e.data.shapes);
        });
        w.addEventListener("error", reject, { once: true });
        w.postMessage(id);
      });
      this.shapes.set(id, p);
    }
    return p;
  }

  private async load() {
    try {
      const props = this.meshes("props");
      const body = this.meshes(meshOf(this.look));
      const { Show } = await import("./show");
      await Promise.all([props, body]);
      const canvas = document.createElement("canvas");
      canvas.setAttribute("aria-hidden", "true");
      this.host.append(canvas);
      this.canvas = canvas;
      const show = new Show(canvas, await props, calm.matches);
      canvas.addEventListener("webglcontextlost", () => this.lost(show), { once: true });
      this.bindPointer(canvas);
      show.brawl.onReport = (r) => this.report(r);
      show.setRunning(this.running);
      show.elsewhere = this.mirror;
      show.brink.next = this.fate;
      if (this.dozeAfter) show.sleepAfter = this.dozeAfter;
      if (this.dozeAfter) show.closeUp = 1.1;
      await this.dress(show);
    } catch (e) {
      console.warn("3D stage unavailable, showing the still picture", e);
      this.drop();
    }
  }

  private async built(show: Show, id: MeshId) {
    show.setWalls(this.walls);
    let ch = this.chars.get(id);
    if (!ch) {
      const shapes = await this.meshes(id);
      const { Character } = await import("./rig");
      // An own character moves as the animal whose ears it has.
      const body = id === "own-floppy" ? "dog" : id.startsWith("own-") ? "cat" : (id as CharId);
      ch = this.chars.get(id) ?? new Character(body, shapes, id === "own-none");
      this.chars.set(id, ch);
      await show.st.r.compileAsync(ch.root, show.st.cam, show.st.scene);
    }
    return ch;
  }

  private wearFace(ch: Character) {
    ch.wear(this.look.own);
    ch.setHat(this.look.hat);
  }

  // Puts the wanted look on the stage. Of several choices in a row only the last one gets there.
  private async dress(show = this.show) {
    if (!show) return;
    const { look } = this;
    const id = meshOf(look);
    const gone = () => this.look !== look || show.st.r.domElement !== this.canvas;
    const soft = !calm.matches;
    // Other ears on the same own character change only its body, without the keycap turning.
    const ears = this.on?.startsWith("own-") && id.startsWith("own-") && this.on !== id;
    if (this.show === show && this.on !== id) {
      this.on = id;
      if (soft && !ears) show.leave(look.character, look.own?.color);
      this.wake();
    }
    let ch: Character;
    try {
      ch = await this.built(show, id);
    } catch (e) {
      if (gone() || this.show !== show) throw e;
      console.warn("character unavailable", e);
      this.on = null;
      show.arrive(show.ch);
      return;
    }
    if (gone()) {
      // Chosen anew before the stage was ever shown: start over with that one.
      if (this.show !== show && show.st.r.domElement === this.canvas) await this.dress(show);
      return;
    }
    if (this.show !== show) {
      this.wearFace(ch);
      show.character(ch);
      this.on = id;
      await show.st.r.compileAsync(show.st.scene, show.st.cam);
      if (show.st.r.domElement !== this.canvas) return;
      show.setRunning(this.running); // may have changed while loading
      this.show = show;
      show.petTool = this.chosen === "pet";
      this.rage(this.heat, this.blown); // may have changed while loading
      this.resize();
      show.step(1 / 60);
      show.draw();
      this.host.classList.add("live");
      if (this.look !== look) void this.dress(); // so may the choice
    } else if (show.ch !== ch && show.ch.own && look.own && !show.away) {
      this.wearFace(ch);
      show.character(ch);
    } else if (show.ch !== ch || show.away) {
      if (soft) {
        this.wearFace(ch);
        show.arrive(ch);
      } else await this.fade(gone, () => show.character(ch));
    } else if (ch.own?.image === look.own?.image) {
      this.wearFace(ch);
      this.host.classList.add("live");
    } else if (soft) show.twirl(() => this.wearFace(ch));
    else await this.fade(gone, () => {});
    this.wake();
  }

  // Reduced motion: fades to the still picture, which already shows the new look, and back to the stage.
  private async fade(gone: () => boolean, swap: () => void) {
    this.host.classList.remove("live");
    await new Promise((done) => setTimeout(done, FADE_MS));
    if (gone() || !this.show) return;
    swap();
    this.wearFace(this.show.ch);
    this.show.step(1 / 60);
    this.show.draw();
    this.host.classList.add("live");
  }

  private lost(show: Show) {
    if (show.st.r.domElement !== this.canvas) return;
    this.drop();
    const wait = RETRY_MS[Math.min(this.losses++, RETRY_MS.length - 1)];
    window.setTimeout(() => void this.load(), wait);
  }

  private drop() {
    this.sleep();
    this.host.classList.remove("live");
    this.marked = this.swelled = -1;
    this.show?.st.r.dispose();
    this.canvas?.remove();
    this.show = this.canvas = null;
    this.chars.clear();
    this.doctor = null;
    this.on = null;
  }

  /** What the character is hit with, or "pet": the petting hand, which never hits and never turns the stage. */
  get tool() {
    return this.chosen;
  }
  set tool(t: Weapon | "pet") {
    this.chosen = t;
    if (this.show) this.show.petTool = t === "pet";
    if (t !== "pet") this.host.closest<HTMLElement>(".scene")!.style.cursor = "";
  }
  /** Something happened between the user and the character. */
  onReport?: (r: Report) => void;
  /** The big word when the gauge fills. */
  popWord: (boom: boolean) => string = () => "";
  /** The word over the stage when a treatment is done. */
  /** A treatment is over or was called off. */
  onTreatEnd?: () => void;
  /** The number of marks on the character on the stage, when it changes. */
  onMarks?: (n: number) => void;
  /** How swollen the hands are, 0 to 4, whenever it changes. */
  onSwell?: (n: number) => void;
  /** The stage could not be hit: only the still picture is there. */
  onPoke?: () => void;

  // A tap hits the character and a drag turns the stage for as long as it is held. With the petting hand, a click
  // or rubbing over the character pats its head, and the stage stays put.
  private bindPointer(canvas: HTMLCanvasElement) {
    let from: number | null = null;
    let moved = false;
    let start = [0, 0]; // on the screen: the window itself moves under the pointer
    let held = false;
    const where = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return { px: e.clientX - r.x, py: e.clientY - r.y };
    };
    // The petting hand is in the scene and follows the pointer anywhere over the whole panel, not only the canvas.
    const panel = this.host.closest<HTMLElement>(".scene") ?? this.host;
    const track = (e: PointerEvent) => {
      if (!this.show || this.chosen !== "pet") return;
      const { px, py } = where(e);
      const over = e.target instanceof Element && !!e.target.closest("button, a, input");
      this.show.pet.point(px, py, !over);
      panel.style.cursor = over ? "" : "none";
      this.wake();
    };
    panel.addEventListener("pointermove", track);
    panel.addEventListener("pointerdown", track);
    panel.addEventListener("pointerleave", () => {
      this.show?.pet.point(this.show.pet.px, this.show.pet.py, false);
      panel.style.cursor = "";
    });
    canvas.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      from = e.clientX;
      moved = false;
      start = [e.screenX, e.screenY];
      this.pressed = true;
      canvas.setPointerCapture(e.pointerId);
      if (this.chosen === "pet") {
        track(e);
        if (this.show) this.show.pet.down = true;
      }
    });
    canvas.addEventListener("pointermove", (e) => {
      if (this.onDrag) {
        if (held || from === null || Math.hypot(e.screenX - start[0], e.screenY - start[1]) <= DRAG_PX) return;
        held = moved = true;
        if (this.show) this.show.pet.down = false;
        this.show?.lift(true);
        this.onDrag(true);
        return this.wake();
      }
      if (this.chosen === "pet") return;
      if (from === null || !this.show) return;
      moved ||= Math.abs(e.clientX - from) > 5;
      if (moved) this.show.orbitTo = (from - e.clientX) * 0.008;
      this.wake();
    });
    const end = (e: PointerEvent) => {
      if (this.show) this.show.pet.down = false;
      // A critical has the scene: the click is dropped.
      const locked = this.show?.brawl.locked;
      if (from !== null && !moved && this.chosen !== "pet" && e.type === "pointerup" && !locked) {
        const { px, py } = where(e);
        const at = this.show?.locate(px, py);
        if (at) {
          this.show!.brawl.strike(this.chosen, at.x, at.y, px, py);
          this.show!.knockOff();
        } else this.stir(2.4);
      }
      from = null;
      this.pressed = false;
      if (held) {
        held = false;
        this.show?.lift(false);
        this.onDrag?.(false);
      }
      if (this.show) this.show.orbitTo = 0;
      this.wake();
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
    canvas.addEventListener("lostpointercapture", end);
  }

  // The words over the stage and the shake of a critical; the rest is up to the page.
  private report(r: Report) {
    if (r.type === "pop") {
      const h = this.host.getBoundingClientRect();
      this.pop(this.popWord(r.boom), r.boom ? "boom" : "spent", h.width / 2, h.height * 0.14);
      if (!calm.matches) this.shake = r.boom ? [22, -18, 7] : [9, 12, -3];
    }
    if (r.type === "hit") {
      this.hitSeq++;
      const c = this.canvas!.getBoundingClientRect();
      const h = this.host.getBoundingClientRect();
      // Kept off the edges, so the word is not cut off.
      const x = Math.max(48, Math.min(r.x + c.x - h.x, h.width - 48));
      const y = Math.max(24, Math.min(r.y + c.y - h.y - 24, h.height - 24));
      if (r.outcome === "miss") this.pop("MISS", "miss", x, y);
      else if (r.outcome === "block") this.pop("BLOCK", "block", x, y);
      else if (r.outcome === "counter") {
        this.pop("", "claws", h.width / 2, h.height / 2);
        if (!calm.matches) this.shake = [-9, 7, -2.5];
      } else if (r.outcome === "crit") {
        this.pop("CRITICAL!", "crit", h.width / 2, h.height * 0.08);
        if (!calm.matches) this.shake = [16, -12, 4];
      }
      if (r.ko) this.pop("K.O.", "ko", h.width / 2, h.height * 0.42);
      if (r.combo >= 2 && (r.outcome === "hit" || r.outcome === "crit"))
        this.pop(`x${r.combo}`, "combo", h.width - 36, h.height * 0.3);
    }
    this.onReport?.(r);
  }

  // One word of each kind at a time; it removes itself when its CSS animation is over.
  private pop(text: string, kind: string, x: number, y: number) {
    this.host.querySelector(`.pop.${kind}`)?.remove();
    const el = Object.assign(document.createElement("div"), { className: `pop ${kind}`, textContent: text });
    el.setAttribute("aria-hidden", "true");
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    this.host.append(el);
    window.setTimeout(() => el.remove(), 1100);
  }

  private walls: Walls = {};

  /** The screen edges the character can feel, from the middle of its box. */
  setWalls(walls: Walls) {
    this.walls = walls;
    this.show?.setWalls(walls);
    this.wake();
  }

  resize() {
    if (!this.show || !this.canvas) return;
    const c = this.canvas.getBoundingClientRect();
    const h = this.host.getBoundingClientRect();
    if (!c.width || !h.height) return;
    const box = { x: h.x - c.x, y: h.y - c.y, width: h.width, height: h.height };
    // Over the desktop this is asked at every step of a drag, mostly for the size it has.
    if (!this.show.resize({ width: c.width, height: c.height, box }, Math.min(devicePixelRatio, 2))) return;
    this.show.draw(); // a resized canvas is blank until it is drawn
    this.wake();
  }

  private tick = (now: number) => {
    this.raf = 0;
    const show = this.show;
    if (!show) return;
    if (show.lively || (this.dozeAfter && show.acting)) this.fastUntil = now + FAST_MS;
    const waiting = now > this.fastUntil;
    const gap = this.dozeAfter ? (waiting ? OVERLAY_GAP_MS : QUIET_GAP_MS) : waiting ? QUIET_GAP_MS : 0;
    if (now - this.last < gap) return this.next();
    const dt = Math.min((now - this.last) / 1000, 0.1);
    this.last = now;
    for (let left = dt; left > 1e-5; left -= 1 / 30) show.step(Math.min(left, 1 / 30));
    show.draw();
    this.host.classList.toggle("slow", show.brawl.slow);
    if (this.previewing && this.previewing.until <= performance.now()) this.rage(this.heat, null);
    if (show.marked.length !== this.marked) this.onMarks?.((this.marked = show.marked.length));
    if (show.swell.level !== this.swelled) this.onSwell?.((this.swelled = show.swell.level));
    if (this.shake.some(Boolean)) {
      const k = Math.exp(-dt * show.timeScale * 11);
      this.shake = this.shake.map((v) => (Math.abs(v * k) < 0.05 ? 0 : v * k));
      const [x, y, r] = this.shake;
      this.host.style.transform = this.shake.some(Boolean) ? `translate3d(${x}px,${y}px,0) rotate(${r}deg)` : "";
    }
    for (const fn of this.frameHooks) fn();
    this.next();
  };

  // One frame for each refresh of the screen, at most 60 a second while only waiting (30 over the desktop, where
  // anything that moves gets 60), and 5 once it dozes. The motions go by the time that passed, whatever the rate.
  private next() {
    if (document.hidden || this.raf || this.dozing) return;
    if (this.show?.dozing && performance.now() > this.fastUntil)
      this.dozing = window.setTimeout(() => {
        this.dozing = 0;
        this.raf = requestAnimationFrame(this.tick);
      }, DOZE_MS);
    else this.raf = requestAnimationFrame(this.tick);
  }

  private sleep() {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.dozing);
    this.raf = this.dozing = 0;
  }

  // Something the user can see happens: from the next refresh on, one frame for each.
  wake() {
    this.fastUntil = performance.now() + FAST_MS;
    clearTimeout(this.dozing);
    this.dozing = 0;
    this.start();
  }

  private start() {
    if (!this.show || this.raf || this.dozing || document.hidden) return;
    // After a pause the clock starts anew instead of jumping.
    this.last = Math.max(this.last, performance.now() - 50);
    this.next();
  }
}
