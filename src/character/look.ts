// What the character looks like: one of the animals, or the user's own sticker character.
import type { CharId, MeshId } from "./chars";
import type { Settings } from "../shared";
import { loadPicture, oldRegion, photoColor, stickerArt, type Ears, type Picture } from "../picture";

/** The user's own character: the sticker on its front, and the body around it. */
export interface Own {
  image: HTMLCanvasElement;
  color: string;
  ears: Ears;
}

/** The hats, in the order they are listed. */
export const HATS = ["sprout", "egg", "tangerine", "beanie", "hardhat", "straw", "rubberduck", "crown", "bow"] as const;
export type HatId = (typeof HATS)[number];

/** Keys ever typed at which a hat and its title open (stats.rs UNLOCKS). The bow is open from the start. */
export const NEEDS = {
  sprout: 10_000,
  egg: 50_000,
  tangerine: 100_000,
  beanie: 200_000,
  hardhat: 300_000,
  straw: 500_000,
  rubberduck: 700_000,
  crown: 1_000_000,
} satisfies Partial<Record<HatId, number>>;
export type TitleId = keyof typeof NEEDS;
export const TITLES = Object.keys(NEEDS) as TitleId[];
export const needOf = (hat: HatId | ""): number => NEEDS[hat as TitleId] ?? 0;

export interface Look {
  character: CharId;
  own: Own | null;
  /** The one hat every character wears, or "" for none. */
  hat: HatId | "";
}

export const earsFor = (character: CharId): Ears =>
  character === "cat" ? "pointy" : character === "dog" ? "floppy" : "none";

/** Which meshes a look is drawn with. */
export const meshOf = (look: Look): MeshId => (look.own ? `own-${look.own.ears}` : look.character);

let photo: { id: number; image: HTMLCanvasElement | null } = { id: 0, image: null };
let art: { key: string; image: HTMLCanvasElement | null; color: string } = { key: "", image: null, color: "" };

async function ownOf(p: Picture, character: CharId): Promise<Own | null> {
  if (photo.id !== p.id || !photo.image) photo = { id: p.id, image: await loadPicture() };
  const image = photo.image;
  if (!image) return null;
  const region = p.region ?? oldRegion(image, p);
  const key = `${p.id} ${region.join()}`;
  // The same canvas for the same sticker: the stage turns the character round only for another one.
  if (art.key !== key) art = { key, image: stickerArt(image, region), color: photoColor(image, region) };
  return art.image && { image: art.image, color: p.color || art.color, ears: p.ears || earsFor(character) };
}

export async function lookOf(s: Settings): Promise<Look> {
  return { character: s.character, own: s.picture?.on ? await ownOf(s.picture, s.character) : null, hat: s.hat };
}
