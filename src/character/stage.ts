// The dashboard's character: shows the still picture at once, then the 3D stage when its meshes are ready.
// Draws only while the window can be seen. Without WebGL, or after losing it, the still picture stays.
import type { Report } from "./brawl";
import { FACE, type BodyId, type CharId } from "./chars";
import type { Weapon } from "./hit";
import { cover, type Look } from "./look";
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
const PET_MS = 450; // held this long without moving, a press is petting
const PURR_MS = 400; // and goes on this often

type Shapes = Record<string, Shape>;
const calm = matchMedia("(prefers-reduced-motion: reduce)");

export class Stage {
  private still: Still;
  private look: Look = { character: "duck", face: null };
  private running = true;
  private heat = 0;
  private blown: Blown | null = null;
  private doctor: Character | null = null;
  private worker: Worker | null = null;
  private shapes = new Map<string, Promise<Shapes>>();
  private show: Show | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private chars = new Map<CharId, Character>();
  private on: CharId | null = null; // who is on the stage or on the way there
  private losses = 0;
  private raf = 0;
  private timer = 0;
  private last = 0;
  private recent: [number, number][] = []; // [time, keys] of the last second
  private shake = [0, 0, 0]; // px, px, degrees of the stage: kicked by each key report, decays in tick

  constructor(private host: HTMLElement) {
    this.still = new Still(host);
    this.still.set(this.look);
    calm.addEventListener("change", () => {
      this.show?.setCalm(calm.matches);
      this.wake();
    });
    // Also fires when the window is covered completely (macOS) or minimised.
    document.addEventListener("visibilitychange", () => (document.hidden ? this.sleep() : this.wake()));
    new ResizeObserver(() => this.resize()).observe(host);
    host.addEventListener("click", () => {
      if (this.show) return;
      this.still.squash();
      this.onPoke?.();
    });
  }

  /** The first call also starts loading the 3D stage, so only the character that is needed is built. */
  setLook(look: Look) {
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

  /** From the backend: percent of the gauge, and the rest after a full one. */
  rage(heat: number, blown: Blown | null) {
    this.heat = heat;
    this.blown = blown;
    this.show?.rage(heat, blown);
    this.host.dataset.heat = String(heat);
    if (blown?.hospital) void this.callDoctor();
    this.wake();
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
      if (!calm.matches && !this.blown) {
        // Shake only from about 5 keys/s, up to full at 14, by the keys of the last second.
        const now = performance.now();
        this.recent = this.recent.filter(([t]) => now - t < 1000);
        this.recent.push([now, n]);
        const w = Math.min(1, Math.max(0, (this.recent.reduce((sum, [, k]) => sum + k, 0) - 5) / 9));
        const a = Math.random() * 6.283;
        const kick = [Math.cos(a) * 12, Math.sin(a) * 12, (Math.random() - 0.5) * 6];
        this.shake = this.shake.map((v, i) => Math.max(-SHAKE[i] * w, Math.min(SHAKE[i] * w, v + kick[i] * w)));
      }
    }
    else this.still.squash();
    this.wake();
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
  private meshes(id: BodyId | "props"): Promise<Shapes> {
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
      const body = this.meshes(this.look.character);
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
      await this.dress(show);
    } catch (e) {
      console.warn("3D stage unavailable, showing the still picture", e);
      this.drop();
    }
  }

  private async built(show: Show, id: CharId) {
    let ch = this.chars.get(id);
    if (!ch) {
      const shapes = await this.meshes(id);
      const { Character } = await import("./rig");
      ch = this.chars.get(id) ?? new Character(id, shapes);
      this.chars.set(id, ch);
      await show.st.r.compileAsync(ch.root, show.st.cam, show.st.scene);
    }
    return ch;
  }

  private wearFace(ch: Character) {
    const { face } = this.look;
    ch.setPicture(face?.image ?? null);
    if (face) ch.setFit(...cover(face.image, face.zoom, FACE.w / FACE.h), face.zoom, face.x, face.y);
  }

  // Puts the wanted look on the stage. Of several choices in a row only the last one gets there.
  private async dress(show = this.show) {
    if (!show) return;
    const { look } = this;
    const id = look.character;
    const gone = () => this.look !== look || show.st.r.domElement !== this.canvas;
    const soft = !calm.matches;
    if (this.show === show && this.on !== id) {
      this.on = id;
      if (soft) show.leave(id);
      this.wake();
    }
    let ch: Character;
    try {
      ch = await this.built(show, id);
    } catch (e) {
      if (gone() || this.show !== show) throw e;
      console.warn("character unavailable", e);
      this.on = show.ch.id as CharId;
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
      this.rage(this.heat, this.blown); // may have changed while loading
      this.resize();
      show.step(1 / 60);
      show.draw();
      this.host.classList.add("live");
      if (this.look !== look) void this.dress(); // so may the choice
    } else if (show.ch !== ch || show.away) {
      if (soft) {
        this.wearFace(ch);
        show.arrive(ch);
      } else await this.fade(gone, () => show.character(ch));
    } else if (ch.picture === (look.face?.image ?? null)) {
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
    this.show?.st.r.dispose();
    this.canvas?.remove();
    this.show = this.canvas = null;
    this.chars.clear();
    this.doctor = null;
    this.on = null;
  }

  /** What the character is hit with. */
  weapon: Weapon = "hand";
  /** Something happened between the user and the character. */
  onReport?: (r: Report) => void;
  /** The big word when the gauge fills. */
  popWord: (boom: boolean) => string = () => "";
  /** The stage could not be hit: only the still picture is there. */
  onPoke?: () => void;

  // A tap hits the character, holding still pets it, a drag turns the stage for as long as it is held.
  private bindPointer(canvas: HTMLCanvasElement) {
    let from: number | null = null;
    let moved = false;
    let hold = 0;
    let petted = false;
    const where = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return { px: e.clientX - r.x, py: e.clientY - r.y };
    };
    canvas.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      from = e.clientX;
      moved = petted = false;
      canvas.setPointerCapture(e.pointerId);
      const { px, py } = where(e);
      const purr = (first: boolean) => {
        if (!this.show?.locate(px, py)) return;
        petted = true;
        this.show.brawl.pet(first);
        this.wake();
        hold = window.setTimeout(() => purr(false), PURR_MS);
      };
      hold = window.setTimeout(() => purr(true), PET_MS);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (from === null || !this.show) return;
      moved ||= Math.abs(e.clientX - from) > 5;
      if (moved) {
        clearTimeout(hold);
        this.show.orbitTo = (from - e.clientX) * 0.008;
      }
      this.wake();
    });
    const end = (e: PointerEvent) => {
      clearTimeout(hold);
      if (from !== null && !moved && !petted && e.type === "pointerup") {
        const { px, py } = where(e);
        const at = this.show?.locate(px, py);
        if (at) this.show!.brawl.strike(this.weapon, at.x, at.y, px, py);
        else this.stir(2.4);
      }
      from = null;
      if (this.show) this.show.orbitTo = 0;
      this.wake();
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
  }

  // The words over the stage and the shake of a critical; the rest is up to the page.
  private report(r: Report) {
    if (r.type === "pop") {
      const h = this.host.getBoundingClientRect();
      this.pop(this.popWord(r.boom), r.boom ? "boom" : "spent", h.width / 2, h.height * 0.14);
      if (!calm.matches) this.shake = r.boom ? [22, -18, 7] : [9, 12, -3];
    }
    if (r.type === "hit") {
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
      if (r.combo >= 2 && (r.outcome === "hit" || r.outcome === "crit")) this.pop(`x${r.combo}`, "combo", h.width - 36, h.height * 0.3);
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

  private resize() {
    if (!this.show || !this.canvas) return;
    const c = this.canvas.getBoundingClientRect();
    const h = this.host.getBoundingClientRect();
    if (!c.width || !h.height) return;
    const box = { x: h.x - c.x, y: h.y - c.y, width: h.width, height: h.height };
    this.show.resize({ width: c.width, height: c.height, box }, Math.min(devicePixelRatio, 2));
    this.show.draw(); // a resized canvas is blank until it is drawn
    this.wake();
  }

  private tick = (now: number) => {
    this.raf = 0;
    const show = this.show;
    if (!show) return;
    const dt = Math.min((now - this.last) / 1000, 0.1);
    this.last = now;
    for (let left = dt; left > 1e-5; left -= 1 / 30) show.step(Math.min(left, 1 / 30));
    show.draw();
    if (this.shake.some(Boolean)) {
      const k = Math.exp(-dt * 11);
      this.shake = this.shake.map((v) => (Math.abs(v * k) < 0.05 ? 0 : v * k));
      const [x, y, r] = this.shake;
      this.host.style.transform = this.shake.some(Boolean) ? `translate3d(${x}px,${y}px,0) rotate(${r}deg)` : "";
    }
    this.next(show.want());
  };

  private next(fps: number) {
    if (document.hidden || this.raf || this.timer) return;
    if (fps >= 60) this.raf = requestAnimationFrame(this.tick);
    else
      this.timer = window.setTimeout(() => {
        this.timer = 0;
        this.raf = requestAnimationFrame(this.tick);
      }, 1000 / fps - 4);
  }

  private sleep() {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.timer);
    this.raf = this.timer = 0;
  }

  private wake() {
    if (!this.show || document.hidden) return;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = 0;
    }
    // After a pause the clock starts anew instead of jumping.
    if (!this.raf) this.last = Math.max(this.last, performance.now() - 50);
    this.next(60);
  }
}
