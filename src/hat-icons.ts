// Each hat alone, as tools/render.ts drew it.
import type { HatId } from "./character/look";

const ICONS = import.meta.glob<string>("./assets/hat-*.png", { eager: true, query: "?url", import: "default" });
export const hatIcon = (hat: HatId) => ICONS[`./assets/hat-${hat}.png`];
