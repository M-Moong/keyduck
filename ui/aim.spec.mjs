// A blow lands where the character was clicked, with every way of striking and at every size.
import { expect, test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { open, shots } from "./helpers.mjs";
import { STYLES } from "../src/character/strikes.ts";

const SIZES = [105, 140, 190, 260, 350]; // overlay.rs
const emit = (page, event, payload) => page.evaluate(([e, p]) => window.__mock.emit(e, p), [event, payload]);
// Where on the character, from its middle, in box widths: head, body, a flank.
const SPOTS = { head: [0, -0.3], body: [0.02, 0.05], side: [0.3, 0.05] };

// Strike at the pixel and say how far the weapon's mark is from it, in box widths.
function landed([px, py, weapon, style, size]) {
  const { show } = window.__stage;
  const { brawl } = show;
  show.home();
  brawl.reset();
  const at = show.locate(px, py);
  const random = Math.random;
  Math.random = () => 0.5; // no critical, no dodge
  brawl.strike(weapon, at.x, at.y, px, py, style);
  Math.random = random;
  const v = brawl.swings.at(-1).at.clone().project(show.st.cam);
  const { width, height } = show.frame;
  const sx = ((v.x + 1) / 2) * width;
  const sy = ((1 - v.y) / 2) * height;
  return Math.hypot(sx - px, sy - py) / size;
}

test("every blow lands where it was clicked, at the five sizes", async ({ page }) => {
  const ways = Object.entries(STYLES).flatMap(([w, list]) => list.map((s) => [w, s.id]));
  for (const size of SIZES) {
    await page.setViewportSize({ width: size + 130, height: size + 180 });
    await open(page, "&window=overlay");
    await emit(page, "overlay-room", { size, left: 700, right: 700, top: 500, bottom: 500 });
    await emit(page, "holder", "overlay");
    await page.evaluate(() => window.__stage.sleep());
    const c = await page.evaluate(() => {
      const r = document.querySelector("#stage").getBoundingClientRect();
      return [r.left + r.width / 2, r.top + r.height / 2];
    });
    for (const [spot, [dx, dy]] of Object.entries(SPOTS))
      for (const [w, s] of ways) {
        const miss = await page.evaluate(landed, [c[0] + dx * size, c[1] + dy * size, w, s, size]);
        expect(miss, `${size} ${spot} ${w}/${s}`).toBeLessThan(0.02);
      }
  }
});

// The moment of landing, on a few places: a screenshot each.
test("shots of the landing on the head, the body and the side", async ({ page }) => {
  test.skip(!process.env.E2E_SHOT);
  mkdirSync(shots, { recursive: true });
  await page.setViewportSize({ width: 320, height: 370 });
  await open(page, "&window=overlay");
  await emit(page, "overlay-room", { size: 190, left: 700, right: 700, top: 500, bottom: 500 });
  await emit(page, "holder", "overlay");
  const c = [160, 185];
  for (const [spot, [dx, dy]] of Object.entries(SPOTS))
    for (const [w, s] of [
      ["hand", "cheek"],
      ["hammer", "bonk"],
      ["cap", "lob"],
      ["plunger", "jab"],
    ]) {
      await page.evaluate(() => window.__stage.sleep());
      await page.evaluate(landed, [c[0] + dx * 190, c[1] + dy * 190, w, s, 190]);
      // Step to just after the landing.
      await page.evaluate(() => {
        const { show } = window.__stage;
        for (let i = 0; i < 12; i++) show.step(1 / 60);
        show.draw();
      });
      await page.screenshot({ path: `${shots}/aim-${spot}-${w}-${s}.png` });
    }
});
