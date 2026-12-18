// The critical's close-up: decided as the blow starts, slow motion around the landing, pressed in where it was hit.
import { expect, test } from "@playwright/test";
import { open } from "./helpers.mjs";

const WEAPONS = ["hand", "hammer", "cap", "rubber", "plunger"];

// A critical with `weapon`, stepped by hand at 120 steps a second until it is over. Runs in the page.
function crit(weapon) {
  const stage = window.__stage;
  const { show } = stage;
  const { brawl } = show;
  stage.sleep();
  brawl.reset();
  show.home();
  const random = Math.random;
  Math.random = () => 0; // the critical, and what would otherwise be a miss
  brawl.strike(weapon, 0.2, 0, 0, 0);
  Math.random = () => 0.999;
  const out = { atStart: brawl.hits.combo, lead: 0, freeze: 0, press: 0, flat: 1, scales: new Set(), z: 0 };
  for (let i = 0; i < 600 && brawl.locked; i++) {
    const frozen = brawl.freeze > 0;
    const landed = !!brawl.react;
    show.step(1 / 120);
    if (frozen) out.freeze += 1 / 120;
    else if (show.timeScale < 0.999) {
      out[landed ? "press" : "lead"] += 1 / 120;
      if (show.timeScale < 0.26) out.scales.add(Math.round(show.timeScale * 100) / 100);
    }
    if (brawl.react?.end === "press") out.flat = Math.min(out.flat, show.ch.squash.x);
    else if (brawl.react?.end) out.z = Math.min(out.z, show.pose.z);
  }
  Math.random = random;
  return { ...out, scales: [...out.scales], end: brawl.react?.end, outcome: brawl.react?.outcome };
}

test("decided as it starts, it lands without a dodge, slow around the landing, with every weapon", async ({ page }) => {
  await open(page);
  for (const w of WEAPONS) {
    const r = await page.evaluate(crit, w);
    expect([w, r.atStart, r.outcome, r.scales]).toEqual([w, 1, "crit", [0.25]]);
    expect(r.lead, w).toBeCloseTo(0.2, 1);
    expect(r.freeze, w).toBeCloseTo(0.08, 1);
    expect(r.press, w).toBeCloseTo(0.6, 1);
    expect(r.lead + r.freeze + r.press, w).toBeLessThan(0.95);
    expect(r.flat, w).toBeLessThan(0.55); // squashed flat
    expect([r.end, r.z < -2], w).toEqual(["fly", true]);
  }
});

// The press at its deepest, after a critical at x, y: how far the contact has been carried, on the stage.
function pressed([weapon, style, x, y]) {
  const stage = window.__stage;
  const { show } = stage;
  const { brawl } = show;
  stage.sleep();
  brawl.reset();
  show.home();
  for (let i = 0; i < 60; i++) show.step(1 / 60);
  const random = Math.random;
  Math.random = () => 0;
  brawl.strike(weapon, x, y, 0, 0, style);
  Math.random = () => 0.999;
  let sink = [0, 0, 0];
  for (let i = 0; i < 600 && brawl.locked; i++) {
    show.step(1 / 120);
    const now = show.ch.sink.toArray();
    if (brawl.react?.end === "press" && Math.hypot(...now) > Math.hypot(...sink)) sink = now;
  }
  for (let i = 0; i < 200; i++) show.step(1 / 60);
  Math.random = random;
  return { sink, after: show.ch.sink.length(), squash: show.ch.squash.x };
}

test("it presses in where it was hit: the head downwards, a flank inwards, the belly back", async ({ page }) => {
  await open(page);
  // The ways that really strike there; some go for one place wherever the click was (a flick, the forehead).
  const ways = {
    hand: ["flick", "cheek", "flurry"],
    hammer: ["bonk", "sweep", "bonk"],
    cap: ["lob", "lob", "lob"],
    rubber: ["toss", "toss", "toss"],
    plunger: ["jab", "jab", "jab"],
  };
  for (const w of WEAPONS) {
    for (const [where, part, x, y, axis, way] of [
      ["head", 0, 0.1, 0.8, 1, -1],
      ["right flank", 1, 0.9, 0, 0, -1],
      ["left flank", 1, -0.9, 0, 0, 1],
      ["belly", 2, 0.1, -0.3, 2, -1],
    ]) {
      const r = await page.evaluate(pressed, [w, ways[w][part], x, y]);
      const main = r.sink[axis] * way;
      expect(main, `${w} ${where} ${r.sink}`).toBeGreaterThan(0.3);
      // More that way than any other.
      for (const other of [0, 1, 2].filter((i) => i !== axis))
        expect(Math.abs(r.sink[other]), `${w} ${where} ${r.sink}`).toBeLessThan(main);
      expect([r.after, r.squash], `${w} ${where}`).toEqual([0, 1]); // sprung back
    }
  }
});

test("no click, throw or petting is taken while it plays", async ({ page }) => {
  await open(page);
  const click = () => page.locator("#stage canvas").click();
  const combo = () => page.evaluate(() => window.__stage.show.brawl.hits.combo);
  await page.evaluate(() => ((window.__random = Math.random), (Math.random = () => 0)));
  await click();
  await page.evaluate(() => (Math.random = window.__random));
  await click();
  await page.evaluate(() => window.__stage.show.brawl.strike("cap", 0, 0, 0, 0));
  expect(await combo()).toBe(1);
  // The close-up is on: focus lines, and nearer to it.
  await expect(page.locator("#stage")).toHaveClass(/slow/);
  await expect.poll(() => page.evaluate(() => window.__stage.show.zoom)).toBeGreaterThan(1.1);
  await page.evaluate(() => window.__stage.show.brawl.touching(true, { x: 0, y: 0 }, 0.02));
  expect(await page.evaluate(() => window.__stage.show.brawl.rub.on)).toBe(false);
  await page.waitForFunction(() => !window.__stage.show.brawl.locked);
  await expect(page.locator("#stage")).not.toHaveClass(/slow/);
  await expect.poll(() => page.evaluate(() => window.__stage.show.zoom)).toBeLessThan(1.01);
  await click();
  expect(await page.evaluate(() => window.__stage.show.brawl.swings.length)).toBe(1); // taken again
});

test("with reduced motion there is no slow motion, zoom or lines", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  const r = await page.evaluate(crit, "hand");
  expect(r).toMatchObject({ lead: 0, freeze: 0, press: 0 });
  const after = await page.evaluate(() => {
    const { show } = window.__stage;
    show.brawl.reset();
    Math.random = () => 0;
    show.brawl.strike("hand", 0, 0, 0, 0);
    for (let i = 0; i < 40; i++) show.step(1 / 60);
    return [show.brawl.locked, show.brawl.react.outcome, show.zoom];
  });
  expect(after).toEqual([false, "crit", 1]);
  await expect(page.locator("#stage")).not.toHaveClass(/slow/);
});

test("over the desktop it comes a little less close", async ({ page }) => {
  await open(page, "&window=overlay");
  expect(await page.evaluate(() => window.__stage.show.closeUp)).toBe(1.1);
});

test("the dev panel's button brings on a critical at once", async ({ page }) => {
  await open(page);
  await page.evaluate(() => document.querySelector('#devpanel [data-act="critnow"]').click());
  expect(await page.evaluate(() => window.__stage.show.brawl.locked)).toBe(true);
  await expect(page.locator('#devpanel [data-act^="end:"]')).toHaveCount(0);
});

test("a critical that knocks out lets the press be seen before the fall", async ({ page }) => {
  await open(page);
  const seen = await page.evaluate(() => {
    const stage = window.__stage;
    const { show } = stage;
    stage.sleep();
    show.brawl.hits.daze = show.brawl.hits.koAt - 1;
    Math.random = () => 0;
    show.brawl.strike("hand", 0, 0, 0, 0);
    const out = new Set();
    for (let i = 0; i < 600 && show.brawl.locked; i++) {
      show.step(1 / 120);
      out.add(`${show.brawl.react?.end ?? "coming"}:${show.id === "down"}`);
    }
    return [...out];
  });
  expect(seen).toEqual(["coming:false", "press:false", "fly:true"]);
});

test("so do the dog, the cat and a keycap of one's own, on both windows", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  for (const query of ["&char=dog", "&char=cat", "&pic&char=cat", "&pic&char=cat&window=overlay"]) {
    await open(page, query);
    if (query.includes("pic")) await page.waitForFunction(() => !!window.__stage.show.ch.own);
    for (const [x, y, axis] of [
      [0.1, 0.8, 1],
      [0.9, 0, 0],
      [0.1, -0.3, 2],
    ]) {
      const { sink } = await page.evaluate(pressed, ["cap", "lob", x, y]);
      expect(sink[axis], `${query} ${x},${y} ${sink}`).toBeLessThan(-0.3);
    }
  }
  expect(errors).toEqual([]);
});
