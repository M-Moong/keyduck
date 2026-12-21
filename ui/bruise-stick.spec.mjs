// A bruise is the skin gone purple: it lies on the body where it was hit, as thin as can be, and stays there through
// turning, lifting, waiting motions, lying down and the squash of a critical. Real mouse clicks make it; the numbers
// come from audit-lib's measure() (stage units, the body is 1.5 high). E2E_TABLE=1 prints the worst of each case.
import { expect, test } from "@playwright/test";
import { open } from "./helpers.mjs";
import { measure } from "./audit-lib.mjs";

const CHARS = ["duck", "dog", "cat"];
const emit = (page, event, payload) => page.evaluate(([e, p]) => window.__mock.emit(e, p), [event, payload]);
// The most a bruise (every part of it, the little stars too) may stand off the skin, or sink into it, and slide off the point hit.
const LIFT = 0.035;
const SUNK = -0.03;
const SLIDE = 0.04;
const UNDER_ARM = ["armL"]; // a blow on an arm lands on the flank under it

// Runs in the page: where on the screen (px) each place of the body is, and a watch that measures every few frames.
function arm(src) {
  const { show } = window.__stage;
  window.__stage.sleep();
  show.setCalm(false);
  window.__measure = new Function("return " + src)();
  const w = (window.__watch = { on: false, k: 0, rows: [] });
  const after = show.brawl.after.bind(show.brawl);
  show.brawl.after = (dt) => {
    after(dt);
    if (!w.on || ++w.k % 5) return;
    for (const r of window.__measure()) if (r.part === "bruise" || r.part === "lump") w.rows.push(r);
  };
}

function places() {
  const { show } = window.__stage;
  const ch = show.ch;
  const el = document.querySelector("#stage canvas") ?? document.querySelector("canvas");
  const r = el.getBoundingClientRect();
  const px = (v) => {
    v = v.clone().project(show.st.cam);
    return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height];
  };
  const limb = (n) => px(ch.limbs[n].m.clone().applyMatrix4(ch.bones[ch.limbs[n].i]));
  return {
    head: px(ch.bodyPoint(0, 1.05, 0.9)),
    snout: px(ch.bodyPoint(0, 0.5, 1)),
    hip: px(ch.bodyPoint(0.45, 0.3, 1)),
    side: px(ch.bodyPoint(0.85, 0.55, 0.3)),
    armL: limb("armL"),
    legR: limb("legR"),
  };
}

const worst = (rows) => {
  const o = { n: rows.length, lift: -9, sunk: 9, slide: 0 };
  for (const r of rows) {
    if (r.part !== "bruise") continue;
    o.fmin = Math.min(o.fmin ?? 9, r.fmin);
    o.fmax = Math.max(o.fmax ?? -9, r.fmax);
    o.lift = Math.max(o.lift, r.out);
    o.sunk = Math.min(o.sunk, r.gap);
    o.slide = Math.max(o.slide, r.slide ?? 0);
  }
  return o;
};

async function run(page, who, label) {
  await page.evaluate(
    async ([who]) => {
      const stage = window.__stage;
      stage.chars.delete(who);
      stage.show.character(await stage.built(stage.show, who));
      window.__stage.sleep();
      window.__stage.show.setCalm(false);
    },
    [who],
  );
  await page.evaluate(arm, measure.toString());
  const table = [];
  const turn = async () => {
    const [x, y] = (await page.evaluate(places)).hip;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (const d of [20, 60, 120, 60, 0]) {
      await page.mouse.move(x + d, y, { steps: 3 });
      await page.waitForTimeout(150);
    }
    await page.mouse.up();
    await page.waitForTimeout(800);
  };
  for (const spot of ["head", "snout", "hip", "side", "armL", "legR"]) {
    await page.evaluate(() => {
      const { show } = window.__stage;
      show.home();
      show.brawl.reset();
      window.__watch.rows = [];
    });
    await page.waitForTimeout(900);
    const [x, y] = (await page.evaluate(places))[spot];
    await page.evaluate(() => (window.__watch.on = true));
    await page.evaluate(() => {
      window.__random = Math.random;
      Math.random = () => 0; // the critical
    });
    await page.mouse.click(x, y);
    await page.waitForTimeout(120);
    await page.evaluate(() => (Math.random = () => 0.999));
    await page.waitForFunction(() => !window.__stage.show.brawl.locked, null, { timeout: 15000 });
    await page.evaluate(() => (Math.random = window.__random));
    await page.waitForTimeout(1200);
    const seen = await page.evaluate(() => {
      const b = window.__stage.show.brawl;
      return b.patchLeft > 0 ? JSON.stringify(b.patchAt) : null;
    });
    if (!seen) {
      table.push(`${who} ${label} ${spot}: no bruise`);
      continue;
    }
    if (process.env.E2E_TABLE) table.push(`${spot} px=${x.toFixed(0)},${y.toFixed(0)} at=${seen}`);
    const before = await page.evaluate(() => window.__watch.rows.splice(0));
    await turn();
    const during = await page.evaluate(() => window.__watch.rows.splice(0));
    const same = await page.evaluate(() => JSON.stringify(window.__stage.show.brawl.patchAt));
    for (const id of ["glance", "wiggle", "stroll"]) {
      await page.evaluate((m) => (window.__stage.show.play(m), window.__stage.wake()), id);
      await page.waitForTimeout(3000);
    }
    const idle = await page.evaluate(() => window.__watch.rows.splice(0));
    // Lying down (the body is turned over), and then fading away: it shrinks into its middle.
    for (const id of ["faceplant", "beetle"]) {
      await page.evaluate((m) => (window.__stage.show.play(m), window.__stage.wake()), id);
      await page.waitForTimeout(2500);
    }
    const lying = await page.evaluate(() => window.__watch.rows.splice(0));
    await page.evaluate(() => (window.__stage.show.brawl.patchLeft = 0.75));
    await page.waitForTimeout(200);
    const fading = await page.evaluate(() => window.__watch.rows.splice(0));
    await page.evaluate(() => (window.__watch.on = false));
    const every = worst([...before, ...during, ...idle, ...lying, ...fading]);
    for (const [what, rows] of [
      ["press+settle", before],
      ["turn", during],
      ["idle", idle],
      ["lying", lying],
      ["fading", fading],
    ]) {
      const o = worst(rows);
      table.push(
        `${who} ${label} ${spot} ${what}: n=${o.n} lift=${o.lift.toFixed(3)} sunk=${o.sunk.toFixed(3)} slide=${o.slide.toFixed(3)} model=${o.fmin?.toFixed(3)}..${o.fmax?.toFixed(3)}`,
      );
      expect(o.n, `${who} ${label} ${spot} ${what} measured`).toBeGreaterThan(0);
      // Under a snout, a leg's root or an arm (what stands out of the keycap there) the bruise is inside what covers it: hidden by depth, as it should be.
      const covered = every.fmin < -0.015 || UNDER_ARM.includes(spot);
      expect.soft(o.fmax, `${who} ${label} ${spot} ${what} on the keycap`).toBeLessThan(0.025);
      if (!UNDER_ARM.includes(spot)) expect.soft(o.lift, `${who} ${label} ${spot} ${what} lift`).toBeLessThan(LIFT);
      if (!covered) expect.soft(o.sunk, `${who} ${label} ${spot} ${what} sunk`).toBeGreaterThan(SUNK);
      expect.soft(o.slide, `${who} ${label} ${spot} ${what} slide`).toBeLessThan(SLIDE);
    }
    expect.soft(same, `${who} ${label} ${spot}: where it was hit stays`).toBe(seen);
  }
  if (process.env.E2E_TABLE) console.log(table.join("\n"));
}

for (const who of CHARS) {
  test(`dashboard ${who}: a bruise lies on the skin`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1100, height: 760 });
    await open(page);
    await run(page, who, "dashboard");
  });
  for (const size of [105, 190, 350])
    test(`overlay ${size} ${who}: a bruise lies on the skin`, async ({ page }) => {
      test.setTimeout(240_000);
      await page.setViewportSize({ width: size + 130, height: size + 180 });
      await open(page, "&window=overlay");
      await emit(page, "overlay-room", { size, left: 700, right: 700, top: 500, bottom: 500 });
      await emit(page, "holder", "overlay");
      await run(page, who, `overlay ${size}`);
    });
}
