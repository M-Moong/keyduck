// The critical's close-up: decided as the blow starts, slow motion around the landing, two ways to end.
import { expect, test } from "@playwright/test";
import { open } from "./helpers.mjs";

const WEAPONS = ["hand", "hammer", "cap", "rubber", "plunger"];

// A critical with `weapon`, stepped by hand at 120 steps a second until it is over. Runs in the page.
function crit([weapon, ending]) {
  const stage = window.__stage;
  const { show } = stage;
  const { brawl } = show;
  stage.sleep();
  brawl.reset();
  show.home();
  brawl.ending = ending;
  const random = Math.random;
  Math.random = () => 0; // the critical, and what would otherwise be a miss
  brawl.strike(weapon, 0.2, 0, 0, 0);
  Math.random = () => 0.999;
  const out = { atStart: brawl.hits.combo, lead: 0, freeze: 0, press: 0, flat: 1, scales: new Set(), z: 0, y: 0 };
  for (let i = 0; i < 600 && brawl.locked; i++) {
    const frozen = brawl.freeze > 0;
    const landed = !!brawl.react;
    show.step(1 / 120);
    if (frozen) out.freeze += 1 / 120;
    else if (show.timeScale < 0.999) {
      out[landed ? "press" : "lead"] += 1 / 120;
      if (show.timeScale < 0.26) out.scales.add(Math.round(show.timeScale * 100) / 100);
    }
    if (brawl.react?.end === "press") out.flat = Math.min(out.flat, show.ch.sp.s.x);
    else if (brawl.react?.end) {
      out.z = Math.min(out.z, show.pose.z);
      out.y = Math.max(out.y, show.pose.y);
    }
  }
  Math.random = random;
  return { ...out, scales: [...out.scales], end: brawl.react?.end, outcome: brawl.react?.outcome };
}

test("decided as it starts, it lands without a dodge, slow around the landing, with every weapon", async ({ page }) => {
  await open(page);
  for (const w of WEAPONS) {
    const r = await page.evaluate(crit, [w, "fly"]);
    expect([w, r.atStart, r.outcome, r.scales]).toEqual([w, 1, "crit", [0.25]]);
    expect(r.lead, w).toBeCloseTo(0.2, 1);
    expect(r.freeze, w).toBeCloseTo(0.08, 1);
    expect(r.press, w).toBeCloseTo(0.6, 1);
    expect(r.lead + r.freeze + r.press, w).toBeLessThan(0.95);
    expect(r.flat, w).toBeLessThan(0.55); // squashed flat
    expect([r.end, r.z < -2], w).toEqual(["fly", true]);
  }
});

test("the other end springs up where it stands", async ({ page }) => {
  await open(page);
  const r = await page.evaluate(crit, ["hammer", "boing"]);
  expect(r.end).toBe("boing");
  expect(r.y).toBeGreaterThan(0.6);
  expect(r.z).toBeGreaterThan(-0.3);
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
  const r = await page.evaluate(crit, ["hand", "fly"]);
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

test("each end button of the dev panel brings on a critical with that end, and so does the one after it", async ({
  page,
}) => {
  await open(page);
  const click = (act) => page.evaluate((a) => document.querySelector(`#devpanel [data-act="${a}"]`).click(), act);
  // How far it goes back and up through the end, from the press on.
  const seen = () =>
    page.evaluate(async () => {
      const { show } = window.__stage;
      const out = { z: 0, y: 0 };
      while (show.brawl.locked) {
        const end = show.brawl.react?.end;
        if (end && end !== "press") {
          out.end = end;
          out.z = Math.min(out.z, show.pose.z);
          out.y = Math.max(out.y, show.pose.y);
        }
        await new Promise(requestAnimationFrame);
      }
      return out;
    });
  await expect(page.locator('#devpanel [data-act="end:fly"]')).toHaveAttribute("aria-pressed", "true");
  for (const end of ["boing", "fly"]) {
    for (const act of [`end:${end}`, "critnow"]) {
      await click(act);
      const r = await seen();
      expect([act, r.end, r.z < -2], act).toEqual([act, end, end === "fly"]);
      if (end === "boing") expect(r.y, act).toBeGreaterThan(0.6);
      await expect(page.locator(`#devpanel [data-act="end:${end}"]`)).toHaveAttribute("aria-pressed", "true");
    }
  }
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
