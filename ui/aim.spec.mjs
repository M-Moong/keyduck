// A blow lands where the character was clicked, with every way of striking and at every size.
import { expect, test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { open, shots } from "./helpers.mjs";
import { STYLES } from "../src/character/strikes.ts";

const SIZES = [35, 105, 140, 190, 260, 350]; // overlay.rs
const emit = (page, event, payload) => page.evaluate(([e, p]) => window.__mock.emit(e, p), [event, payload]);
// Where on the character, from its middle, in box widths: head, body, a flank.
const SPOTS = { head: [0, -0.3], body: [0.02, 0.05], side: [0.3, 0.05] };

// Strike at the pixel and say how far the weapon's mark is from it, in box widths.
function landed([px, py, weapon, style, size]) {
  const { show } = window.__stage;
  const { brawl } = show;
  show.home();
  brawl.reset();
  show.bruised = [];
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

// A critical at the pixel, run to its end, then the bruise it left: where it is on screen, in box widths from the click.
function bruised([px, py, size]) {
  const { show } = window.__stage;
  const { brawl } = show;
  show.home();
  brawl.reset();
  show.bruised = [];
  const at = show.locate(px, py);
  const random = Math.random;
  Math.random = () => 0; // the critical
  brawl.strike("hand", at.x, at.y, px, py, "cheek");
  Math.random = () => 0.999;
  let press = null;
  for (let i = 0; i < 1200 && brawl.locked; i++) {
    show.step(1 / 120);
    if (brawl.crit?.phase === "press") press ??= brawl.crit.spot.p.toArray();
  }
  for (let i = 0; i < 120; i++) show.step(1 / 60);
  Math.random = random;
  show.draw();
  // The middle of the bruise: its first vertex, where the skin has it now.
  const { ch } = show;
  const m = ch.bruises[0].geometry.attributes.position;
  const v = ch.dent(ch.skin(m.getX(0), m.getY(0), m.getZ(0), ch.bodyPoint(0, 0, 0))).project(show.st.cam);
  const { width, height } = show.frame;
  const sx = ((v.x + 1) / 2) * width;
  const sy = ((1 - v.y) / 2) * height;
  return { press, shown: !!ch.bruises[0]?.visible, off: Math.hypot(sx - px, sy - py) / size, p: show.bruised[0].p };
}

test("a critical leaves its bruise where it landed, at the five sizes", async ({ page }) => {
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
    for (const [spot, [dx, dy]] of Object.entries(SPOTS)) {
      const r = await page.evaluate(bruised, [c[0] + dx * size, c[1] + dy * size, size]);
      expect([size, spot, r.shown]).toEqual([size, spot, true]);
      expect(r.off, `${size} ${spot}`).toBeLessThan(0.25);
      expect(r.p, `${size} ${spot} bruise on the press`).toEqual(r.press); // the same point as the press, and the blow
    }
  }
});

test("shots of the bruise on the head, the body and the side", async ({ page }) => {
  test.skip(!process.env.E2E_SHOT);
  mkdirSync(shots, { recursive: true });
  await page.setViewportSize({ width: 320, height: 370 });
  await open(page, "&window=overlay");
  await emit(page, "overlay-room", { size: 190, left: 700, right: 700, top: 500, bottom: 500 });
  await emit(page, "holder", "overlay");
  for (const [spot, [dx, dy]] of Object.entries(SPOTS)) {
    await page.evaluate(() => window.__stage.sleep());
    await page.evaluate(bruised, [160 + dx * 190, 185 + dy * 190, 190]);
    await page.waitForTimeout(2500); // the CRITICAL! words fade
    await page.screenshot({ path: `${shots}/bruise-${spot}.png` });
  }
});

// A critical at the pixel, stopped at the deepest point of the press.
function deepest([px, py]) {
  const { show } = window.__stage;
  const { brawl } = show;
  show.home();
  brawl.reset();
  show.bruised = [];
  const at = show.locate(px, py);
  const random = Math.random;
  Math.random = () => 0;
  brawl.strike("hand", at.x, at.y, px, py, "cheek");
  Math.random = () => 0.999;
  let flat = 1;
  const where = () => {
    const { p } = brawl.crit.spot;
    const v = show.ch.bodyPoint(p.x, p.y, p.z).project(show.st.cam);
    const { width, height } = show.frame;
    return [((v.x + 1) / 2) * width - px, ((1 - v.y) / 2) * height - py];
  };
  const first = where(); // as it is aimed: the body sinks and sways from there
  for (let i = 0; i < 1200 && brawl.locked; i++) {
    show.step(1 / 120);
    if (brawl.crit?.phase === "press" && show.ch.squash.x < flat) flat = show.ch.squash.x;
    if (brawl.crit?.phase === "press" && show.ch.squash.x <= 0.5) break;
  }
  Math.random = random;
  show.draw();
  return { flat, sx: first[0], sy: first[1] };
}

test("the press of a critical is deepest where it was clicked, in shots of head, body and side", async ({ page }) => {
  mkdirSync(shots, { recursive: true });
  await page.setViewportSize({ width: 320, height: 370 });
  await open(page, "&window=overlay");
  await emit(page, "overlay-room", { size: 190, left: 700, right: 700, top: 500, bottom: 500 });
  await emit(page, "holder", "overlay");
  for (const [spot, [dx, dy]] of Object.entries(SPOTS)) {
    await page.evaluate(() => window.__stage.sleep());
    const r = await page.evaluate(deepest, [160 + dx * 190, 185 + dy * 190]);
    expect(r.flat, spot).toBeLessThan(0.6);
    expect(Math.hypot(r.sx, r.sy) / 190, spot).toBeLessThan(0.15);
    if (process.env.E2E_SHOT) await page.screenshot({ path: `${shots}/press-${spot}.png` });
  }
});
