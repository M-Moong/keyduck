// The user's own keycap character, the 2D part: from an untrusted file to a small photo, from the photo to a
// sticker, and to and from the backend. Everything happens on this computer.
import { invoke } from "@tauri-apps/api/core";
import type { Key } from "./i18n";
import type { Settings } from "./shared";

export const MAX_FILE = 20 * 1024 * 1024;
const MAX_PIXELS = 60_000_000; // decoding more could exhaust the page's memory
const SIDE = 768; // longest side that is kept

/** An oval of a photo: centre and radii, as shares of its width and height. */
export type Region = [number, number, number, number];
export type Ears = "pointy" | "floppy" | "none";
export type Deco = "bow" | "sprout" | "";

/** How the sticker character is made of the saved photo, as the backend keeps it. */
export interface Picture {
  id: number;
  on: boolean;
  /** Null for a picture saved by 1.4 or older, which `zoom`, `x` and `y` placed on the face. */
  region: Region | null;
  color: string;
  ears: Ears | "";
  deco: Deco;
  zoom: number;
  x: number;
  y: number;
}

/** A refusal with the text to show. */
export class PictureError extends Error {
  constructor(readonly key: Key) {
    super(key);
  }
}

// Decided by the first bytes: the file name and type are only claims. SVG and everything else is refused.
export function sniff(b: Uint8Array): string | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (ascii(0, 8) === "\x89PNG\r\n\x1a\n") return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a") return "image/gif";
  // iPhone photos; macOS can decode them, Windows usually cannot and reports a broken file.
  if (ascii(4, 8) === "ftyp" && ["heic", "heix", "mif1"].includes(ascii(8, 12))) return "image/heic";
  return null;
}

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}
const context = (c: HTMLCanvasElement) => c.getContext("2d", { willReadFrequently: true })!;

// Decoding happens in the web view's own process, away from the part that counts. It turns the photo upright by
// its EXIF orientation.
async function decode(blob: Blob): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new PictureError("picBroken"));
      img.src = url;
    });
    const { naturalWidth: w, naturalHeight: h } = img;
    if (!w || !h) throw new PictureError("picBroken");
    if (w * h > MAX_PIXELS) throw new PictureError("picTooBig");
    const k = Math.min(1, SIDE / Math.max(w, h));
    const c = canvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
    const ctx = context(c);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Checks and shrinks a chosen file. Throws a PictureError for a file that cannot be used. */
export async function openPhoto(file: File): Promise<HTMLCanvasElement> {
  if (file.size > MAX_FILE) throw new PictureError("picTooBig");
  const type = sniff(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
  if (!type) throw new PictureError("picFormat");
  return decode(new Blob([file], { type }));
}

async function png(photo: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => photo.toBlob(resolve, "image/png"));
  if (!blob) throw new PictureError("picBroken");
  return new Uint8Array(await blob.arrayBuffer());
}

export async function savePicture(photo: HTMLCanvasElement): Promise<Settings> {
  return invoke<Settings>("set_picture", await png(photo));
}

/** The saved photo, or null when there is none or it cannot be read. */
export async function loadPicture(): Promise<HTMLCanvasElement | null> {
  try {
    return await decode(new Blob([await invoke<ArrayBuffer>("get_picture")], { type: "image/png" }));
  } catch {
    return null;
  }
}

/** The photo with its background taken off by the system, or null where that is not possible or nothing was found. */
export async function cutOut(photo: HTMLCanvasElement): Promise<HTMLCanvasElement | null> {
  try {
    const mask = new Uint8Array(await invoke<ArrayBuffer>("cut_picture", await png(photo)));
    if (mask.length !== photo.width * photo.height) return null;
    const out = canvas(photo.width, photo.height);
    const img = context(photo).getImageData(0, 0, photo.width, photo.height);
    for (let i = 0; i < mask.length; i++) img.data[i * 4 + 3] = mask[i];
    context(out).putImageData(img, 0, 0);
    return out;
  } catch {
    return null;
  }
}

/** Whether the photo has a background to take off: a PNG that is already see-through has not. */
export function opaque(photo: HTMLCanvasElement) {
  const d = context(photo).getImageData(0, 0, photo.width, photo.height).data;
  let clear = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 128) clear++;
  return clear < d.length / 4 / 200;
}

/** Left, top, right and bottom of what is not see-through, or null when nothing is. */
function bounds(c: HTMLCanvasElement) {
  const d = context(c).getImageData(0, 0, c.width, c.height).data;
  let [l, t, r, b] = [c.width, c.height, 0, 0];
  for (let y = 0; y < c.height; y++)
    for (let x = 0; x < c.width; x++)
      if (d[(y * c.width + x) * 4 + 3] > 40)
        [l, t, r, b] = [Math.min(l, x), Math.min(t, y), Math.max(r, x + 1), Math.max(b, y + 1)];
  return r > l && b > t ? { l, t, r, b } : null;
}

/** The oval to start from: round all of a cut-out, or the middle of a photo with its background. */
export function startRegion(photo: HTMLCanvasElement): Region {
  const box = opaque(photo) ? null : bounds(photo);
  if (!box) return [0.5, 0.5, 0.42, 0.42];
  const { width: w, height: h } = photo;
  // An oval through the corners of the box keeps all of it.
  return [
    (box.l + box.r) / 2 / w,
    (box.t + box.b) / 2 / h,
    (box.r - box.l) / Math.SQRT2 / w,
    (box.b - box.t) / Math.SQRT2 / h,
  ];
}

/** Where on a picture of 1.4 or older its owner had put the face, as an oval. */
export function oldRegion(photo: HTMLCanvasElement, { zoom, x, y }: Picture): Region {
  const a = photo.width / photo.height / (1.24 / 1.12); // the shape of the old face frame
  const [w, h] = [zoom * Math.max(1, a), zoom * Math.max(1, 1 / a)];
  return [0.5 - x / zoom, 0.5 + y / zoom, Math.min(0.6 / w, 0.75), Math.min(0.6 / h, 0.75)];
}

function oval(g: CanvasRenderingContext2D, [cx, cy, rx, ry]: Region, w: number, h: number) {
  g.beginPath();
  g.ellipse(cx * w, cy * h, rx * w, ry * h, 0, 0, Math.PI * 2);
}

export const ART = 512; // side of a sticker's picture
const RIM = 15; // its white edge

/** The sticker: what the oval keeps of the photo, as large as fits, with a white edge. Null when that is nothing. */
export function stickerArt(photo: HTMLCanvasElement, region: Region): HTMLCanvasElement | null {
  const kept = canvas(photo.width, photo.height);
  const k = context(kept);
  oval(k, region, kept.width, kept.height);
  k.clip();
  k.drawImage(photo, 0, 0);
  const box = bounds(kept);
  if (!box) return null;
  const [bw, bh] = [box.r - box.l, box.b - box.t];
  const s = (ART - RIM * 2 - 6) / Math.max(bw, bh);
  const [w, h] = [bw * s, bh * s];
  const art = canvas(ART, ART);
  const g = context(art);
  g.imageSmoothingQuality = "high";
  const put = (dx: number, dy: number) =>
    g.drawImage(kept, box.l, box.t, bw, bh, (ART - w) / 2 + dx, (ART - h) / 2 + dy, w, h);
  for (let i = 0; i < 32; i++) put(Math.cos((i / 32) * 2 * Math.PI) * RIM, Math.sin((i / 32) * 2 * Math.PI) * RIM);
  g.globalCompositeOperation = "source-in";
  g.fillStyle = "#fffdf8";
  g.fillRect(0, 0, ART, ART);
  g.globalCompositeOperation = "source-over";
  put(0, 0);
  return art;
}

/** A body colour out of the photo: the middle shades of what the oval keeps, a little more saturated. */
export function photoColor(photo: HTMLCanvasElement, region: Region): string {
  const c = canvas(96, 96);
  const g = context(c);
  oval(g, region, 96, 96);
  g.clip();
  g.drawImage(photo, 0, 0, 96, 96);
  const d = g.getImageData(0, 0, 96, 96).data;
  const px: number[][] = [];
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) px.push([d[i], d[i + 1], d[i + 2]]);
  if (!px.length) return "#c9a27e";
  const lum = (p: number[]) => p[0] * 0.3 + p[1] * 0.6 + p[2] * 0.1;
  px.sort((a, b) => lum(a) - lum(b));
  const mid = px.slice(Math.floor(px.length * 0.4), Math.ceil(px.length * 0.75));
  const m = [0, 1, 2].map((i) => mid.reduce((t, p) => t + p[i], 0) / mid.length);
  const grey = lum(m);
  const hex = (v: number) =>
    Math.round(Math.max(0, Math.min(255, grey + (v - grey) * 1.2)))
      .toString(16)
      .padStart(2, "0");
  return "#" + m.map(hex).join("");
}
