// The maker of the own keycap character, in the settings panel: photo, cut-out, body colour, ears and extra, done.
// From the colour on, the character on the dashboard shows the draft.
import { invoke } from "@tauri-apps/api/core";
import { earsFor, type Own } from "./character/look";
import {
  cutOut,
  loadPicture,
  oldRegion,
  opaque,
  openPhoto,
  photoColor,
  PictureError,
  savePicture,
  startRegion,
  stickerArt,
  type Deco,
  type Ears,
  type Region,
} from "./picture";
import { $, setText, type Settings } from "./shared";
import type { Key } from "./i18n";

interface Page {
  t: (key: Key, vars?: Record<string, string>) => string;
  settings: () => Settings;
  /** Saves and shows the settings; rejects nothing, as the page reports a failure itself. */
  save: (next: Settings) => Promise<void>;
  /** Puts a draft on the dashboard's character; null brings the saved look back. */
  preview: (own: Own | null) => void;
}

interface Draft {
  /** The photo as chosen or saved, and the same without its background, where the system could take it off. */
  photo: HTMLCanvasElement;
  cut: HTMLCanvasElement | null;
  useCut: boolean;
  /** It is the saved photo, unchanged: nothing new has to be written. */
  saved: boolean;
  region: Region;
  art: HTMLCanvasElement | null;
  color: string;
  swatches: string[];
  ears: Ears;
  deco: Deco;
}

type Step = 2 | 3 | 4 | 5;
const TITLES: Record<Step, [Key, Key]> = {
  2: ["ownManual", "ownDrag"],
  3: ["ownColor", "ownColorHint"],
  4: ["ownParts", "ownPartsHint"],
  5: ["ownDone", "ownDoneHint"],
};
const NEXT: Record<Step, Key> = { 2: "ownOk", 3: "ownNext", 4: "ownPicked", 5: "ownUse" };

const mix = (hex: string, to: number, k: number) =>
  "#" +
  [1, 3, 5]
    .map((i) =>
      Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - k) + to * k)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");

const palette = (auto: string) => [auto, mix(auto, 255, 0.55), mix(auto, 0, 0.3), "#8f86c9", "#ffd21a", "#7cc6a4"];

export class Maker {
  private draft: Draft | null = null;
  private step: Step = 2;
  private busy: Key | null = null;
  private note: Key | null = null;
  private sure = false; // Delete was pressed once
  private run = 0; // a photo that takes long to open loses to anything done since
  private thumb = "";
  private swatches: string[] = []; // the colours offered for the saved photo
  private home: [HTMLElement, HTMLElement]; // where the colour and the ears and extra sit while it is made

  constructor(private page: Page) {
    const file = $("own-file") as HTMLInputElement;
    this.home = [$("own-swatches").parentElement!, $("own-parts").parentElement!];
    const choose = () => file.click();
    file.addEventListener("change", () => {
      const f = file.files?.[0];
      file.value = "";
      if (f) void this.open(f);
    });
    $("own-choose").addEventListener("click", choose);
    $("own-new").addEventListener("click", choose);
    $("own-edit").addEventListener("click", () => void this.edit());
    $("own-delete").addEventListener("click", () => void this.remove());
    $("own-use").addEventListener("click", () => {
      const s = this.page.settings();
      if (s.picture) void this.page.save({ ...s, picture: { ...s.picture, on: true } });
    });
    $("own-cancel").addEventListener("click", () => this.cancel());
    $("own-back").addEventListener("click", () => {
      if (this.step === 2) return choose();
      this.go((this.step - 1) as Step);
    });
    $("own-next").addEventListener("click", () => void this.next());
    for (const b of document.querySelectorAll<HTMLButtonElement>("[data-own-bg]"))
      b.addEventListener("click", () => {
        const d = this.draft;
        if (!d?.cut) return;
        d.useCut = b.dataset.ownBg === "off";
        d.region = startRegion(this.source(d));
        d.saved = false;
        this.note = null;
        this.render();
      });
    for (const b of document.querySelectorAll<HTMLButtonElement>("[data-own-ears]"))
      b.addEventListener("click", () => this.change({ ears: b.dataset.ownEars as Ears }));
    for (const b of document.querySelectorAll<HTMLButtonElement>("[data-own-deco]"))
      b.addEventListener("click", () => this.change({ deco: b.dataset.ownDeco as Deco }));
    this.bindOval();
    this.render();
  }

  private source(d: Draft) {
    return d.useCut && d.cut ? d.cut : d.photo;
  }

  private async open(file: File) {
    const run = ++this.run;
    this.note = null;
    this.busy = "ownCutting";
    this.render();
    try {
      const photo = await openPhoto(file);
      const cut = opaque(photo) ? await cutOut(photo) : null;
      if (run !== this.run) return;
      this.start(photo, cut, !!cut, false);
      if (opaque(photo) && !cut) this.note = "ownNotFound";
    } catch (e) {
      if (run !== this.run) return;
      this.note = e instanceof PictureError ? e.key : "picFailed";
    }
    this.busy = null;
    this.render();
    this.reveal();
  }

  private async edit() {
    const run = ++this.run;
    this.note = null;
    this.busy = "ownOpening";
    this.render();
    const photo = await loadPicture();
    const cut = photo && opaque(photo) ? await cutOut(photo) : null;
    if (run !== this.run) return;
    this.busy = null;
    const p = this.page.settings().picture;
    if (photo && p) {
      this.start(photo, cut, false, true);
      this.draft!.region = p.region ?? oldRegion(photo, p);
    } else this.note = "picBroken";
    this.render();
    this.reveal();
  }

  private start(photo: HTMLCanvasElement, cut: HTMLCanvasElement | null, useCut: boolean, saved: boolean) {
    const s = this.page.settings();
    const p = s.picture;
    this.page.preview(null);
    this.step = 2;
    this.draft = {
      photo,
      cut,
      useCut,
      saved,
      region: startRegion(useCut && cut ? cut : photo),
      art: null,
      color: "",
      swatches: [],
      ears: p?.ears || earsFor(s.character),
      deco: p?.deco ?? "",
    };
  }

  /** Leaves the maker without saving anything. */
  cancel() {
    this.run++;
    if (!this.draft && !this.busy && !this.note) return;
    this.draft = null;
    this.busy = this.note = null;
    this.page.preview(null);
    this.render();
  }

  private show() {
    const d = this.draft!;
    this.page.preview(this.step > 2 && d.art ? { image: d.art, color: d.color, ears: d.ears, deco: d.deco } : null);
    this.render();
  }

  /** A choice of colour, ears or extra: on the draft while one is made, else on the saved character at once. */
  private change(part: Partial<Pick<Draft, "color" | "ears" | "deco">>) {
    const d = this.draft;
    if (d) {
      Object.assign(d, part);
      return this.show();
    }
    const s = this.page.settings();
    if (!s.picture) return;
    // The animal follows the ears, as when it is made.
    const ears = part.ears;
    const character = ears === "floppy" ? "dog" : ears === "pointy" ? "cat" : s.character;
    void this.page.save({ ...s, character, picture: { ...s.picture, ...part } });
  }

  private go(step: Step) {
    this.step = step;
    this.show();
    this.reveal();
  }

  // The maker is at the bottom of the panel: each step comes into view by itself.
  private reveal() {
    $("own").scrollIntoView({ block: "nearest" });
  }

  private async next() {
    const d = this.draft;
    if (!d || this.busy) return;
    if (this.step === 2) {
      d.art = stickerArt(this.source(d), d.region);
      if (!d.art) {
        this.note = "ownEmpty";
        return this.render();
      }
      this.note = null;
      const auto = photoColor(this.source(d), d.region);
      d.swatches = palette(auto);
      const kept = d.saved ? this.page.settings().picture?.color : "";
      if (kept && !d.swatches.includes(kept)) d.swatches[5] = kept;
      d.color ||= kept || auto;
      if (!d.swatches.includes(d.color)) d.color = auto;
      return this.go(3);
    }
    if (this.step < 5) return this.go((this.step + 1) as Step);

    this.busy = "ownSaving";
    this.render();
    try {
      let id = d.saved ? this.page.settings().picture?.id : undefined;
      if (id === undefined) id = (await savePicture(this.source(d))).picture!.id;
      const s = this.page.settings();
      // The animal follows the ears, for its word and for what it says.
      const character = d.ears === "floppy" ? "dog" : d.ears === "pointy" ? "cat" : s.character;
      await this.page.save({
        ...s,
        character,
        picture: { id, on: true, region: d.region, color: d.color, ears: d.ears, deco: d.deco, zoom: 1, x: 0, y: 0 },
      });
      this.draft = null;
      this.note = null;
      this.page.preview(null);
    } catch (e) {
      this.note = e instanceof PictureError ? e.key : "picFailed";
    }
    this.busy = null;
    this.render();
  }

  private async remove() {
    if (!this.sure) {
      this.sure = true;
      return this.render();
    }
    this.sure = false;
    try {
      const s = await invoke<Settings>("remove_picture");
      await this.page.save({ ...s, picture: null });
      this.note = null;
    } catch {
      this.note = "picFailed";
    }
    this.render();
  }

  // The oval over the photo: dragged to move, its dot dragged to resize. Arrow keys do the same, with Shift to resize.
  private bindOval() {
    const c = $("own-crop") as HTMLCanvasElement;
    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
    const set = ([cx, cy, rx, ry]: Region) => {
      this.draft!.region = [clamp(cx, 0, 1), clamp(cy, 0, 1), clamp(rx, 0.06, 0.75), clamp(ry, 0.06, 0.75)];
      this.note = null;
      this.render();
    };
    let drag: { id: number; size: boolean; dx: number; dy: number } | null = null;
    const at = (e: PointerEvent) => {
      const b = c.getBoundingClientRect();
      return { x: (e.clientX - b.x) / b.width, y: (e.clientY - b.y) / b.height, b };
    };
    c.addEventListener("pointerdown", (e) => {
      const d = this.draft;
      if (!d || drag) return;
      const { x, y, b } = at(e);
      const [hx, hy] = handle(d.region);
      const size = Math.hypot((x - hx) * b.width, (y - hy) * b.height) < 26;
      // The grip is kept where it was taken hold of, so nothing jumps.
      drag = size
        ? {
            id: e.pointerId,
            size,
            dx: d.region[0] + d.region[2] / Math.SQRT2 - x,
            dy: d.region[1] + d.region[3] / Math.SQRT2 - y,
          }
        : { id: e.pointerId, size, dx: d.region[0] - x, dy: d.region[1] - y };
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener("pointermove", (e) => {
      const d = this.draft;
      if (!d || drag?.id !== e.pointerId) return;
      const { x, y } = at(e);
      const [cx, cy, rx, ry] = d.region;
      set(
        drag.size
          ? [cx, cy, (x + drag.dx - cx) * Math.SQRT2, (y + drag.dy - cy) * Math.SQRT2]
          : [x + drag.dx, y + drag.dy, rx, ry],
      );
    });
    const up = () => (drag = null);
    c.addEventListener("pointerup", up);
    c.addEventListener("pointercancel", up);
    c.addEventListener("keydown", (e) => {
      const d = this.draft;
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!d || !step) return;
      e.preventDefault();
      const [cx, cy, rx, ry] = d.region;
      const [x, y] = step.map((v) => v * 0.02);
      set(e.shiftKey ? [cx, cy, rx + x, ry - y] : [cx + x, cy + y, rx, ry]);
    });
  }

  private drawOval(d: Draft) {
    const c = $("own-crop") as HTMLCanvasElement;
    const src = this.source(d);
    if (c.width !== src.width || c.height !== src.height) [c.width, c.height] = [src.width, src.height];
    const g = c.getContext("2d")!;
    const { width: w, height: h } = c;
    const [cx, cy, rx, ry] = d.region;
    g.clearRect(0, 0, w, h);
    g.drawImage(src, 0, 0);
    g.beginPath();
    g.rect(0, 0, w, h);
    g.ellipse(cx * w, cy * h, rx * w, ry * h, 0, 0, Math.PI * 2);
    g.fillStyle = "rgba(20, 45, 34, 0.55)";
    g.fill("evenodd");
    // Lines and the dot keep their size on the screen, however large the photo is.
    const px = w / (c.clientWidth || w);
    g.beginPath();
    g.ellipse(cx * w, cy * h, rx * w, ry * h, 0, 0, Math.PI * 2);
    g.strokeStyle = "#fff";
    g.lineWidth = 2 * px;
    g.stroke();
    const [hx, hy] = handle(d.region);
    const r = 11 * px;
    g.beginPath();
    g.arc(Math.min(w - r, Math.max(r, hx * w)), Math.min(h - r, Math.max(r, hy * h)), r - px, 0, Math.PI * 2);
    g.fillStyle = "#f0622f";
    g.fill();
    g.stroke();
  }

  render() {
    const { t } = this.page;
    const d = this.draft;
    const p = this.page.settings().picture;
    if (!p || d) this.sure = false;
    const step = this.step;
    $("own-start").hidden = !!d || !!p || !!this.busy;
    $("own-saved").hidden = !!d || !p || !!this.busy;
    $("own-steps").hidden = !d && !this.busy;
    for (const el of document.querySelectorAll<HTMLElement>("[data-own-step]"))
      el.hidden = !d || !!this.busy || el.dataset.ownStep !== String(step);
    $("own-buttons").hidden = !d || !!this.busy;
    const [title, hint] = this.busy ? [this.busy, "ownLocal" as Key] : TITLES[step];
    setText("own-title", t(d && step === 2 && d.useCut && !this.busy ? "ownFound" : title));
    setText("own-hint", t(hint));
    setText("own-count", d && !this.busy ? `${step}/5` : "");
    setText("own-note", this.note ? t(this.note) : "");
    $("own-note").hidden = !this.note;
    if (p) {
      setText("own-state", t(p.on ? "ownInUse" : "ownKept"));
      $("own-use").hidden = p.on;
      setText("own-delete", t(this.sure ? "ownDeleteSure" : "ownDelete"));
      $("own-delete").classList.toggle("danger", this.sure);
      void this.drawThumb();
    } else this.thumb = "";
    if (!p) this.swatches = [];
    // The colour, ears and extra are one set of buttons: under the saved character, or in the steps while one is made.
    const [sw, parts] = [$("own-swatches"), $("own-parts")];
    const spot = d ? this.home : [$("own-look"), $("own-look")];
    if (sw.parentElement !== spot[0]) spot[0].append(sw);
    if (parts.parentElement !== spot[1]) spot[1].append(parts);
    sw.hidden = !d && !this.swatches.length;
    const now = d ?? (p && { ...p, ears: p.ears || earsFor(this.page.settings().character), swatches: this.swatches });
    if (!now) return;
    const color = d ? d.color : p!.color || this.swatches[0];
    for (const b of document.querySelectorAll<HTMLButtonElement>("[data-own-ears]"))
      b.setAttribute("aria-pressed", String(b.dataset.ownEars === now.ears));
    for (const b of document.querySelectorAll<HTMLButtonElement>("[data-own-deco]"))
      b.setAttribute("aria-pressed", String(b.dataset.ownDeco === now.deco));
    $("own-swatches").replaceChildren(
      ...now.swatches.map((c, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "own-swatch";
        b.style.background = c;
        b.setAttribute("aria-label", t("ownSwatch", { n: String(i + 1) }));
        b.setAttribute("aria-pressed", String(c === color));
        b.addEventListener("click", () => this.change({ color: c }));
        return b;
      }),
    );
    if (!d) return;
    setText("own-back", t(step === 2 ? "ownOther" : "ownBack"));
    setText("own-next", t(NEXT[step]));
    $("own-bg").hidden = !d.cut;
    for (const b of document.querySelectorAll<HTMLButtonElement>("[data-own-bg]"))
      b.setAttribute("aria-pressed", String((b.dataset.ownBg === "off") === d.useCut));
    $("own-crop").setAttribute("aria-label", t("ownDrag"));
    if (step === 2 && !this.busy) this.drawOval(d);
    if (step === 5 && d.art) ($("own-art") as HTMLImageElement).src = d.art.toDataURL();
  }

  private async drawThumb() {
    const p = this.page.settings().picture!;
    const key = `${p.id} ${p.region}`;
    if (this.thumb === key) return;
    this.thumb = key;
    const photo = await loadPicture();
    if (this.thumb !== key || !photo) return;
    const art = stickerArt(photo, p.region ?? oldRegion(photo, p));
    if (art) ($("own-thumb") as HTMLImageElement).src = art.toDataURL();
    const auto = photoColor(photo, p.region ?? oldRegion(photo, p));
    this.swatches = palette(auto);
    if (p.color && !this.swatches.includes(p.color)) this.swatches[5] = p.color;
    this.render();
  }
}

/** Where the oval's resize dot is: on its edge, down and to the right. */
function handle([cx, cy, rx, ry]: Region): [number, number] {
  return [cx + rx / Math.SQRT2, cy + ry / Math.SQRT2];
}
