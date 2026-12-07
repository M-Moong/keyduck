// A pre-rendered picture of the character. The panel and the toast use only this; the dashboard shows it
// until the 3D stage is ready and whenever WebGL is not available.
import { cover, type Look } from "./look";
import cat from "../assets/cat.png";
import catPlain from "../assets/cat-plain.png";
import dog from "../assets/dog.png";
import dogPlain from "../assets/dog-plain.png";
import duck from "../assets/duck.png";
import duckPlain from "../assets/duck-plain.png";

export const STILLS = { duck, dog, cat };
const PLAIN = { duck: duckPlain, dog: dogPlain, cat: catPlain };
// Same shape as the 3D face picture (FACE in chars.ts).
const FACE_ASPECT = 1.24 / 1.12;

const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");

export class Still {
  readonly el = document.createElement("div");
  private img = new Image();
  private face = document.createElement("div");

  constructor(host: HTMLElement) {
    this.el.className = "still";
    this.el.setAttribute("aria-hidden", "true");
    this.img.alt = "";
    this.img.draggable = false;
    this.face.className = "still-face";
    this.el.append(this.img, this.face);
    host.prepend(this.el);
  }

  set({ character, face }: Look) {
    const src = (face ? PLAIN : STILLS)[character];
    if (this.img.getAttribute("src") !== src) this.img.src = src;
    this.face.hidden = !face;
    if (!face) return;
    if (this.face.firstChild !== face.image) this.face.replaceChildren(face.image);
    const [w, h] = cover(face.image, face.zoom, FACE_ASPECT);
    Object.assign(face.image.style, {
      width: `${w * 100}%`,
      height: `${h * 100}%`,
      left: `${(0.5 + (face.x * w) / face.zoom - w / 2) * 100}%`,
      top: `${(0.5 - (face.y * h) / face.zoom - h / 2) * 100}%`,
    });
  }

  /** A light squash for key presses; a new one replaces one still running. */
  squash(k = 1) {
    if (reduceMotion.matches) return;
    this.el.getAnimations().forEach((a) => a.cancel());
    this.el.animate(
      [{ transform: "none" }, { transform: `scale(${1 + 0.05 * k}, ${1 - 0.09 * k})`, offset: 0.3 }, { transform: "none" }],
      { duration: 160, easing: "ease-out" },
    );
  }

  hop() {
    if (reduceMotion.matches) return;
    this.el.animate(
      [
        { transform: "scale(1.06, 0.9)" },
        { transform: "translateY(-14%) scale(0.97, 1.05)" },
        { transform: "scale(1.06, 0.92)" },
        { transform: "translateY(-7%)" },
        { transform: "none" },
      ],
      { duration: 620, easing: "ease-out" },
    );
  }
}
