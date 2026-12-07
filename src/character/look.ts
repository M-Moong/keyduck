// What the character looks like: the animal, and the user's picture as its face.
import type { CharId } from "./chars";
import type { Settings } from "../shared";
import { loadPicture } from "../picture";

export interface Look {
  character: CharId;
  face: { image: HTMLCanvasElement; zoom: number; x: number; y: number } | null;
}

let cached: { id: number; image: HTMLCanvasElement | null } = { id: 0, image: null };

/** Reads the picture from the backend only when it is another one than last time. */
export async function lookOf(s: Settings): Promise<Look> {
  const p = s.picture;
  if (!p) return { character: s.character, face: null };
  if (cached.id !== p.id || !cached.image) cached = { id: p.id, image: await loadPicture() };
  return { character: s.character, face: cached.image && { image: cached.image, zoom: p.zoom, x: p.x, y: p.y } };
}

/** Width and height of the picture in face sizes: it fills the face and keeps its proportions. */
export function cover(image: HTMLCanvasElement, zoom: number, faceAspect: number): [number, number] {
  const a = image.width / image.height / faceAspect;
  return [zoom * Math.max(1, a), zoom * Math.max(1, 1 / a)];
}
