// The user's own face picture: from an untrusted file to a small PNG, and back from the backend.
import { invoke } from "@tauri-apps/api/core";
import type { Key } from "./i18n";
import type { Settings } from "./shared";

export const MAX_FILE = 20 * 1024 * 1024;
const MAX_PIXELS = 60_000_000; // decoding more could exhaust the page's memory
const SIDE = 768; // longest side that is kept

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

// Decoding happens in the web view's own process, away from the part that counts.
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
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * k));
    canvas.height = Math.max(1, Math.round(h * k));
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Checks, shrinks and saves a chosen file. Throws a PictureError for a file that cannot be used. */
export async function savePicture(file: File): Promise<Settings> {
  if (file.size > MAX_FILE) throw new PictureError("picTooBig");
  const type = sniff(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
  if (!type) throw new PictureError("picFormat");
  const canvas = await decode(new Blob([file], { type }));
  const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!png) throw new PictureError("picBroken");
  return invoke<Settings>("set_picture", new Uint8Array(await png.arrayBuffer()));
}

/** The saved picture, or null when there is none or it cannot be read. */
export async function loadPicture(): Promise<HTMLCanvasElement | null> {
  try {
    return await decode(new Blob([await invoke<ArrayBuffer>("get_picture")], { type: "image/png" }));
  } catch {
    return null;
  }
}
