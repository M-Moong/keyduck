// A pre-rendered picture of the character. The panel and the toast use only this; the dashboard shows it
// until the 3D stage is ready and whenever WebGL is not available.
import { cover, type Look } from "./look";
import cat from "../assets/cat.png";
import catPlain from "../assets/cat-plain.png";
import dog from "../assets/dog.png";
import dogPlain from "../assets/dog-plain.png";
import duck from "../assets/duck.png";
import catHappy from "../assets/cat-happy.png";
import dogHappy from "../assets/dog-happy.png";
import duckHappy from "../assets/duck-happy.png";
import duckPlain from "../assets/duck-plain.png";

export const STILLS = { duck, dog, cat };
const HAPPY = { duck: duckHappy, dog: dogHappy, cat: catHappy };
const PLAIN = { duck: duckPlain, dog: dogPlain, cat: catPlain };
// Same shape as the 3D face picture (FACE in chars.ts).
const FACE_ASPECT = 1.24 / 1.12;

const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");

export class Still {
  readonly el = document.createElement("div");
  private shown: { src: string; image: HTMLCanvasElement | null; layer: HTMLElement } | null = null;

  constructor(host: HTMLElement) {
    this.el.className = "still";
    this.el.setAttribute("aria-hidden", "true");
    host.prepend(this.el);
  }

  // A picture of the user's own covers the face, so it has no smiling version.
  set({ character, face }: Look, happy = false) {
    const src = (face ? PLAIN : happy ? HAPPY : STILLS)[character];
    const image = face?.image ?? null;
    if (this.shown?.src !== src || this.shown.image !== image) this.replace(src, image);
    if (!face) return;
    const [w, h] = cover(face.image, face.zoom, FACE_ASPECT);
    Object.assign(face.image.style, {
      width: `${w * 100}%`,
      height: `${h * 100}%`,
      left: `${(0.5 + (face.x * w) / face.zoom - w / 2) * 100}%`,
      top: `${(0.5 - (face.y * h) / face.zoom - h / 2) * 100}%`,
    });
  }

  // The new picture fades in over the old one.
  private replace(src: string, image: HTMLCanvasElement | null) {
    const old = this.shown;
    const layer = document.createElement("div");
    const img = new Image();
    img.alt = "";
    img.draggable = false;
    img.src = src;
    layer.append(img);
    if (image) {
      if (old?.image === image) {
        // One canvas cannot be in both pictures: the old one keeps a copy.
        const copy = image.cloneNode() as HTMLCanvasElement;
        copy.getContext("2d")!.drawImage(image, 0, 0);
        image.replaceWith(copy);
      }
      const face = document.createElement("div");
      face.className = "still-face";
      face.append(image);
      layer.append(face);
    }
    this.el.append(layer);
    this.shown = { src, image, layer };
    if (!old) return;
    const gone = () => old.layer.remove();
    old.layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220 }).finished.then(gone, gone);
    layer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 });
  }

  /** A light squash for key presses; a new one replaces one still running. */
  squash(k = 1) {
    if (reduceMotion.matches) return;
    this.el.getAnimations().forEach((a) => a.cancel());
    this.el.animate(
      [
        { transform: "none" },
        { transform: `scale(${1 + 0.05 * k}, ${1 - 0.09 * k})`, offset: 0.3 },
        { transform: "none" },
      ],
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
