// The character in the menu bar panel: a soft keycap seen from above, with its word on top. Drawn from
// pre-rendered pictures on a 2D canvas, so the panel never starts a 3D scene.
import type { CharId } from "./chars";
import { cover, type Look } from "./look";
import { BOILING, HOT, Mood, WARM } from "./mood";
import cat from "../assets/top-cat.png";
import catKo from "../assets/top-cat-ko.png";
import catPlain from "../assets/top-cat-plain.png";
import catTired from "../assets/top-cat-tired.png";
import dog from "../assets/top-dog.png";
import dogKo from "../assets/top-dog-ko.png";
import dogPlain from "../assets/top-dog-plain.png";
import dogTired from "../assets/top-dog-tired.png";
import duck from "../assets/top-duck.png";
import duckKo from "../assets/top-duck-ko.png";
import duckPlain from "../assets/top-duck-plain.png";
import duckTired from "../assets/top-duck-tired.png";

type Face = "fresh" | "tired" | "ko";
const FACES: Face[] = ["fresh", "tired", "ko"];
const CAPS: Record<CharId, { word: string; ink: string; spark: string; plain: string } & Record<Face, string>> = {
  duck: { word: "꽥", ink: "#7a3d00", spark: "#ff9a1f", plain: duckPlain, fresh: duck, tired: duckTired, ko: duckKo },
  dog: { word: "멍", ink: "#7d3c10", spark: "#e08a4a", plain: dogPlain, fresh: dog, tired: dogTired, ko: dogKo },
  cat: { word: "냥", ink: "#3d3478", spark: "#9c8cf0", plain: catPlain, fresh: cat, tired: catTired, ko: catKo },
};

// The canvas fills the free space left of the numbers; all sizes are in points.
const W = 78;
const H = 94;
const SIZE = 72;
const TOP = 14;
// Heights in the picture, as shares of it: middle and front edge of the pale top, and the foot.
const WORD = 0.355;
const EDGE = 0.55;
const FOOT = 0.9;
// Corners of the face picture, logged by tools/render.ts; the top is the edge where it starts to show.
const FACE = { top: 0.561, bottom: 0.917, topLeft: 0.265, bottomLeft: 0.281 };
const FACE_ASPECT = 1.24 / 1.12;
const TRAVEL = 0.14 * SIZE;
const HOLD = 0.045; // how long a pressed key stays down
const KEY_SPAN = 0.1; // keys are reported this often; several in one report are spread over it
const FADE = 0.2;

interface Bit {
  kind: "spark" | "sweat" | "steam";
  x: number;
  y: number;
  vx: number;
  vy: number;
  t: number;
  life: number;
}

const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const between = (a: number, b: number) => a + Math.random() * (b - a);
const clock = () => performance.now() / 1000;

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

async function load(src: string) {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
}

export class Keycap {
  private el = canvas(W, H);
  private flat = canvas(W, H); // the squashed cap before it is tilted
  private scale = 0;
  private look: Look | null = null; // the last one asked for
  private painted: Look | null = null;
  private pictures: HTMLImageElement[] = [];
  private skins: HTMLCanvasElement[] = [];
  private hot: HTMLCanvasElement[] = []; // the same with a red face
  private old: HTMLCanvasElement | null = null;
  private fade = 1;

  private mood = new Mood();
  private face: Face = "fresh";
  private heat = 0; // percent of the rage gauge, from the backend
  private resting = false; // after a full one
  private now = clock();
  private due: number[] = [];
  private running = false;

  // Springs: press (1 is fully down, below 0 stretched) and lean; hop is the height above the ground.
  private x = 0;
  private vx = 0;
  private lean = 0;
  private vLean = 0;
  private hopY = 0;
  private vHop = 0;
  private side = 1;
  private force = 0;
  private upAt = 0;
  private puffAt = 0;
  private bits: Bit[] = [];

  constructor(host: HTMLElement) {
    this.el.setAttribute("aria-hidden", "true");
    host.prepend(this.el);
  }

  async set(look: Look) {
    const was = this.look;
    const [a, b] = [was?.face, look.face];
    if (
      was?.character === look.character &&
      a?.image === b?.image &&
      a?.zoom === b?.zoom &&
      a?.x === b?.x &&
      a?.y === b?.y
    )
      return;
    this.look = look;
    const c = CAPS[look.character];
    const pictures = await Promise.all((look.face ? [c.plain] : FACES.map((f) => c[f])).map(load));
    if (this.look !== look) return;
    this.advance(clock()); // or the time since the last frame would use up the fade
    this.old = this.skins.length ? this.skin() : null;
    this.fade = 0;
    this.painted = look;
    this.pictures = pictures;
    this.scale = 0;
    this.wake();
  }

  rage(heat: number, resting: boolean) {
    this.advance(clock());
    if (resting && !this.resting) {
      this.due = [];
      this.vHop = 165;
      for (let i = 0; i < 10; i++) this.throw(i % 2 ? "steam" : "spark", i % 4 < 2 ? 1 : -1);
    }
    this.heat = heat;
    this.resting = resting;
    this.face = this.faceNow();
    this.wake();
  }

  private faceNow(): Face {
    return this.resting ? "ko" : this.heat >= HOT ? "tired" : "fresh";
  }

  /** `n` key presses since the last report. They count while the panel is covered, too. */
  keys(n: number, visible: boolean) {
    this.advance(clock());
    if (!visible) {
      for (let i = 1; i <= Math.min(n, 4); i++) this.mood.press(this.now - KEY_SPAN + (i * KEY_SPAN) / Math.min(n, 4));
      return;
    }
    // Keys still waiting from the last report are late; show them now.
    for (const _ of this.due.splice(0)) this.press();
    this.press();
    for (let i = 1; i < Math.min(n, 4); i++) this.due.push(this.now + (i * KEY_SPAN) / Math.min(n, 4));
    this.wake();
  }

  click() {
    this.advance(clock());
    this.push(0.5);
    this.wake();
  }

  hop() {
    this.advance(clock());
    this.vHop = 165;
    this.vx -= 14;
    this.wake();
  }

  /** Counting stopped. */
  rest() {
    this.mood.reset();
    this.due = [];
    this.wake();
  }

  wake() {
    if (this.running || document.hidden) return;
    this.running = true;
    this.advance(clock());
    requestAnimationFrame(this.frame);
  }

  private press() {
    if (this.resting) return;
    const tier = this.mood.press(this.now);
    this.push(tier === "fast" ? 1.2 : tier === "normal" ? 1.05 : 0.95);
    if (tier === "fast") for (let i = 0; i < 2; i++) this.throw("spark", i ? 1 : -1);
    if (this.heat >= WARM && Math.random() < this.heat / 100) this.throw("sweat", this.side);
  }

  private push(force: number) {
    this.force = force;
    this.upAt = this.now + HOLD;
    this.vx += 26 * force;
    this.side = -this.side;
    this.vLean += this.side * force * between(0.7, 2.6);
  }

  private throw(kind: Bit["kind"], side: number) {
    if (reduceMotion.matches) return;
    const x = W / 2 + side * (kind === "steam" ? between(4, 14) : between(19, 23));
    const y = TOP + (kind === "steam" ? 6 : between(8, 16)) + Math.max(0, this.x) * TRAVEL;
    const [vx, vy, life] = {
      spark: [between(35, 60), between(-60, -25), 0.22],
      sweat: [between(18, 34), between(-75, -45), 0.55],
      steam: [between(-4, 8), -17, 0.9],
    }[kind];
    this.bits.push({ kind, x, y, vx: side * vx, vy, t: 0, life });
  }

  // Catches up after a time without frames; a minute is enough to recover from anything.
  private advance(to: number) {
    this.now = Math.max(this.now, to - 60);
    while (this.now < to) {
      const dt = Math.min(to - this.now, 0.05);
      this.now += dt;
      while (this.due.length && this.due[0] <= this.now) {
        this.due.shift();
        this.press();
      }
      this.move(dt, this.mood.step(this.now, this.heat) !== null);
    }
  }

  private move(dt: number, stopped: boolean) {
    const { now, face, heat } = this;
    const down = now < this.upAt;
    let goal = 0;
    let leanGoal = 0;
    if (face === "ko") {
      goal = 0.58 + 0.2 * Math.sin(now * 3.4);
      leanGoal = 0.11 + 0.015 * Math.sin(now * 1.7);
    } else if (face === "tired") {
      goal = stopped ? 0.32 + 0.28 * Math.sin(now * 14) : 0.1;
      if (!stopped) leanGoal = heat >= BOILING ? 0.07 * Math.sin(now * 40) : 0.03 * Math.sin(now * 9);
    }
    const w = down ? 90 : 42;
    const z = down ? 0.9 : face === "ko" ? 0.35 : 0.2;
    for (let left = dt; left > 1e-6; left -= 1 / 240) {
      const d = Math.min(left, 1 / 240);
      this.vx += (w * w * ((down ? this.force : goal) - this.x) - 2 * z * w * this.vx) * d;
      this.x = clamp(this.x + this.vx * d, -0.55, 1.35);
      this.vLean += (900 * (leanGoal - this.lean) - 12 * this.vLean) * d;
      this.lean = clamp(this.lean + this.vLean * d, -0.16, 0.16);
      if (this.hopY > 0 || this.vHop > 0) {
        this.vHop -= 1300 * d;
        this.hopY += this.vHop * d;
        if (this.hopY <= 0) {
          this.hopY = this.vHop = 0;
          this.vx += 34;
        }
      }
    }
    if (now > this.puffAt && (face === "ko" || heat >= BOILING)) {
      this.puffAt = now + between(0.16, 0.3);
      this.throw("steam", Math.random() < 0.5 ? -1 : 1);
    }
    for (const b of this.bits) {
      b.t += dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.kind === "sweat") b.vy += 320 * dt;
    }
    this.bits = this.bits.filter((b) => b.t < b.life);
    this.fade = Math.min(1, this.fade + dt / FADE);
  }

  private frame = () => {
    this.advance(clock());
    if (reduceMotion.matches) {
      this.x = this.vx = this.lean = this.vLean = this.hopY = this.vHop = 0;
      this.bits = [];
    }
    const still = Math.abs(this.x) + Math.abs(this.lean) < 0.004 && Math.abs(this.vx) + Math.abs(this.vLean) < 0.05;
    const busy =
      !still ||
      this.resting ||
      this.heat >= HOT ||
      this.hopY > 0 ||
      this.bits.length ||
      this.due.length ||
      this.fade < 1;
    if (!busy) this.x = this.vx = this.lean = this.vLean = 0; // the last picture is the sharp, untouched one
    this.draw();
    this.running = !!busy && !document.hidden;
    if (this.running) requestAnimationFrame(this.frame);
  };

  private skin(of = this.skins) {
    return of[of.length > 1 ? FACES.indexOf(this.face) : 0];
  }

  // The character at the size of the screen, with the user's picture and the word on it.
  private paint(picture: HTMLImageElement, { character, face }: Look, hot: boolean) {
    const s = SIZE * this.scale;
    const c = canvas(Math.round(s), Math.round(s));
    const g = c.getContext("2d")!;
    g.imageSmoothingQuality = "high";
    g.drawImage(picture, 0, 0, c.width, c.height);
    if (hot) {
      const red = g.createLinearGradient(0, (EDGE - 0.04) * s, 0, (EDGE + 0.1) * s);
      red.addColorStop(0, "#fff");
      red.addColorStop(1, face ? "#ffb5a6" : "#ff8a74"); // the own picture stays recognisable
      g.globalCompositeOperation = "multiply"; // eyes and mouth stay dark
      g.fillStyle = red;
      g.fillRect(0, 0, s, s);
      g.globalCompositeOperation = "destination-in";
      g.drawImage(picture, 0, 0, c.width, c.height);
      g.globalCompositeOperation = "source-over";
    }
    if (face) {
      const { top, bottom, topLeft, bottomLeft } = FACE;
      const [w, h] = cover(face.image, face.zoom, FACE_ASPECT);
      const flat = canvas(Math.round((1 - 2 * topLeft) * s), Math.round((bottom - top) * s));
      const f = flat.getContext("2d")!;
      f.imageSmoothingQuality = "high";
      f.beginPath();
      f.roundRect(0, 0, flat.width, flat.height, 0.055 * s);
      f.clip();
      f.drawImage(
        face.image,
        (0.5 + (face.x * w) / face.zoom - w / 2) * flat.width,
        (0.5 - (face.y * h) / face.zoom - h / 2) * flat.height,
        w * flat.width,
        h * flat.height,
      );
      g.globalCompositeOperation = "multiply"; // keeps the light and shade of the cap
      for (let y = 0; y < flat.height; y++) {
        const left = (topLeft + ((bottomLeft - topLeft) * y) / flat.height) * s;
        g.drawImage(flat, 0, y, flat.width, 1, left, Math.round(top * s) + y, s - 2 * left, 1);
      }
      g.globalCompositeOperation = "source-over";
    }
    g.fillStyle = CAPS[character].ink;
    g.font = `900 ${0.375 * s}px system-ui, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`;
    g.textAlign = "center";
    const m = g.measureText(CAPS[character].word);
    g.fillText(CAPS[character].word, s / 2, WORD * s + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
    return c;
  }

  private draw() {
    if (!this.painted) return;
    const k = devicePixelRatio;
    if (this.scale !== k) {
      this.scale = k;
      for (const c of [this.el, this.flat]) [c.width, c.height] = [Math.round(W * k), Math.round(H * k)];
      [this.skins, this.hot] = [false, true].map((hot) => this.pictures.map((p) => this.paint(p, this.painted!, hot)));
    }
    const g = this.el.getContext("2d")!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.el.width, this.el.height);
    const foot = TOP + FOOT * SIZE;
    const spread = 1 + 0.07 * this.x - this.hopY * 0.02;
    g.setTransform(k, 0, 0, k, 0, 0);
    g.fillStyle = "rgb(60 35 10 / 0.16)";
    g.beginPath();
    g.ellipse(W / 2, foot - 1, 29 * spread, 4.5 * spread, 0, 0, 7);
    g.fill();

    // Steam rises behind the cap, so it never covers the word.
    for (const b of this.bits) if (b.kind === "steam") this.drawBit(g, b);
    this.squash();
    // Tilt around the foot, the top a little more than the foot.
    g.translate(W / 2, foot - this.hopY);
    g.transform(1, 0, -this.lean * 0.5, 1, 0, 0);
    g.rotate(this.lean * 0.6);
    g.translate(-W / 2, -foot);
    g.drawImage(this.flat, 0, 0, W, H);
    g.setTransform(k, 0, 0, k, 0, 0);
    for (const b of this.bits) if (b.kind !== "steam") this.drawBit(g, b);
  }

  // Row by row: the top sinks as one piece, so the word stays sharp, and the side below it is squeezed and bulges.
  private squash() {
    const g = this.flat.getContext("2d")!;
    const k = this.scale;
    const s = SIZE * k;
    g.globalCompositeOperation = "source-over";
    g.globalAlpha = 1;
    g.clearRect(0, 0, this.flat.width, this.flat.height);
    const sink = Math.round(this.x * TRAVEL * k); // whole pixels: no seam below the top, and a sharp word
    const edge = Math.round(EDGE * s);
    const side = FOOT * s - edge;
    const rows = (skin: HTMLCanvasElement) => {
      const w = skin.width;
      const row = (from: number, high: number, to: number, wide: number) =>
        g.drawImage(skin, 0, from, w, high, (W * k - w * wide) / 2, to, w * wide, 1);
      const lid = 1 + 0.025 * this.x;
      g.drawImage(skin, 0, 0, w, edge, (W * k - w * lid) / 2, TOP * k + sink, w * lid, edge);
      const high = side / (side - sink);
      for (let y = edge + sink; y < edge + side; y++) {
        const u = (y - edge - sink) / (side - sink);
        row(
          edge + u * side,
          Math.min(high, skin.height - edge - u * side),
          TOP * k + y,
          lid + 0.05 * this.x * Math.sin(u * 2.6),
        );
      }
      for (let y = Math.ceil(FOOT * s); y < skin.height; y++) row(y, 1, TOP * k + y, lid + 0.026 * this.x);
    };
    if (this.old && this.fade < 1) {
      g.globalAlpha = 1 - this.fade;
      rows(this.old);
      g.globalAlpha = this.fade;
      g.globalCompositeOperation = "lighter";
    } else this.old = null;
    rows(this.skin());
    g.globalCompositeOperation = "source-over";
    g.globalAlpha = this.resting ? 0 : clamp((this.heat - 20) / (BOILING - 20), 0, 1);
    if (g.globalAlpha) rows(this.skin(this.hot));
  }

  private drawBit(g: CanvasRenderingContext2D, b: Bit) {
    const u = b.t / b.life;
    // Gone before it reaches an edge.
    g.globalAlpha = clamp((Math.min(b.x, W - b.x, b.y, H - b.y) - 3) / 5, 0, 1) * (1 - u * u);
    g.beginPath();
    if (b.kind === "spark") {
      const n = Math.hypot(b.vx, b.vy);
      g.strokeStyle = CAPS[this.painted!.character].spark;
      g.lineWidth = 2.2 * (1 - u * 0.6);
      g.lineCap = "round";
      g.moveTo(b.x, b.y);
      g.lineTo(b.x + (b.vx / n) * 4, b.y + (b.vy / n) * 4);
      g.stroke();
    } else if (b.kind === "sweat") {
      g.fillStyle = "#4db8ff";
      g.ellipse(b.x, b.y, 1.9, 2.7, Math.atan2(-b.vx, b.vy), 0, 7);
      g.fill();
    } else {
      const r = 4 + u * 5;
      const puff = g.createRadialGradient(b.x, b.y, 0, b.x, b.y, r);
      puff.addColorStop(0.3, "rgb(176 170 170 / 0.75)");
      puff.addColorStop(1, "rgb(176 170 170 / 0)");
      g.fillStyle = puff;
      g.arc(b.x, b.y, r, 0, 7);
      g.fill();
    }
    g.globalAlpha = 1;
  }
}
