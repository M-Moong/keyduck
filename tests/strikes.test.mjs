import { describe, expect, it } from "vitest";
import { WEAPONS } from "../src/character/hit.ts";
import { areaOf, COMBO_STYLE, hitStop, pickStyle, STYLES, swingK } from "../src/character/strikes.ts";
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
  it("each weapon has 2 or 3, each with a path", () => {
    for (const w of WEAPONS) {
      expect(STYLES[w].length).toBeGreaterThanOrEqual(2);
      expect(STYLES[w].length).toBeLessThanOrEqual(3);
      for (const s of STYLES[w]) expect(MOVES[s.id], s.id).toBeTypeOf("function");
    }
  });

  it("follows where it was clicked and how quickly, never the same twice running while there is another", () => {
    for (const w of WEAPONS)
      for (const [x, y] of CLICKS)
        for (const combo of [1, COMBO_STYLE]) {
          for (const last of [undefined, ...STYLES[w].map((s) => s.id)]) {
            const got = all(w, x, y, combo, last);
            expect(got.length).toBeGreaterThan(0);
            for (const s of got) {
              if (all(w, x, y, combo).length > 1) expect(s.id).not.toBe(last);
              expect(s.at).toContain(areaOf(x, y));
              if (combo < COMBO_STYLE) expect(s.combo).toBeFalsy();
            }
          }
        }
  });

  it("stops the stage for a moment on a landing, longer for a critical and a KO", () => {
    const hit = hitStop("hit", false);
    expect(hit).toBeGreaterThanOrEqual(0.05);
    expect(hit).toBeLessThanOrEqual(0.08);
    expect(hitStop("crit", false)).toBeGreaterThan(hit);
    expect(hitStop("hit", true)).toBeGreaterThan(hitStop("crit", false));
    for (const o of ["miss", "block", "counter", "down"]) expect(hitStop(o, false)).toBe(0);
  });

  it("draws back, strikes at once and bounces off", () => {
    expect(swingK(-0.2, 0.2)).toBeCloseTo(0.25);
    expect(swingK(-0.07, 0.2)).toBeCloseTo(0);
    expect(swingK(0, 0.2)).toBeCloseTo(1);
    expect(swingK(0.07, 0.2)).toBeCloseTo(0.88);
    expect(swingK(0.3, 0.2)).toBeCloseTo(1);
  });

  it("every style can come up", () => {
    for (const w of WEAPONS) {
      const got = CLICKS.flatMap(([x, y]) => all(w, x, y, COMBO_STYLE));
      expect(new Set(got.map((s) => s.id)).size).toBe(STYLES[w].length);
    }
  });
});
