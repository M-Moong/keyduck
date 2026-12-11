import { describe, expect, it } from "vitest";
import { WEAPONS } from "../src/character/hit.ts";
import { areaOf, COMBO_STYLE, pickStyle, STYLES } from "../src/character/strikes.ts";
import { MOVES } from "../src/character/swing.ts";

// Clicks on the head, the body, either side, and a cheek-high one just off the middle.
const CLICKS = [
  [0, 0.8],
  [0, 0],
  [-0.8, 0],
  [0.8, 0],
  [-0.3, 0],
];
// Every way a click can come out, by going through the whole range of the draw.
const all = (w, x, y, combo, last) => [
  ...new Set(Array.from({ length: 60 }, (_, i) => pickStyle(w, x, y, combo, last, () => i / 60))),
];

describe("strike styles", () => {
  it("each weapon has 4 to 6, each with a path", () => {
    for (const w of WEAPONS) {
      expect(STYLES[w].length).toBeGreaterThanOrEqual(4);
      expect(STYLES[w].length).toBeLessThanOrEqual(6);
      for (const s of STYLES[w]) expect(MOVES[s.id], s.id).toBeTypeOf("function");
    }
  });

  it("follows where it was clicked and how quickly, never the same twice running", () => {
    for (const w of WEAPONS)
      for (const [x, y] of CLICKS)
        for (const combo of [1, COMBO_STYLE]) {
          for (const last of [undefined, ...STYLES[w].map((s) => s.id)]) {
            const got = all(w, x, y, combo, last);
            expect(got.length).toBeGreaterThan(0);
            for (const s of got) {
              expect(s.id).not.toBe(last);
              expect(s.at).toContain(areaOf(x, y));
              if (combo < COMBO_STYLE) expect(s.combo).toBeFalsy();
              if (s.side && Math.abs(x) >= 0.12) expect(s.side).toBe(Math.sign(x));
            }
          }
        }
  });

  it("every style can come up", () => {
    for (const w of WEAPONS) {
      const got = CLICKS.flatMap(([x, y]) => all(w, x, y, COMBO_STYLE));
      expect(new Set(got.map((s) => s.id)).size).toBe(STYLES[w].length);
    }
  });
});
