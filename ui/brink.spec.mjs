// From 95% of the gauge: the skin boils and the ending that is coming shows, grows and then happens. Stopping the keys
// takes it all back with a sigh. Keys and the gauge come in as from the backend (dev-mock.ts).
import { expect, test } from "@playwright/test";
import { BRINK_LINES } from "../src/says.ts";
import { open } from "./helpers.mjs";

// [ending, boom, care, what of the pose shows it coming]
const FATES = [
  ["charred", true, 0, (s) => s.max.y > 0.3],
  ["balloon", true, 1, (s) => s.max.puff > 1],
  ["faceplant", false, 0, (s) => s.max.pitch > 0.3],
  ["puddle", false, 1, (s) => s.max.melt > 0.6],
  ["timber", false, 2, (s) => s.max.roll > 0.15 && s.min.roll < -0.15],
  ["soul", false, 3, (s) => s.ghosts > 0],
  ["crawl", false, 4, (s) => s.min.y < -0.25],
  ["beetle", false, 5, (s) => s.min.pitch < -0.3],
];

// Keeps the highest and lowest of each pose value drawn since the last call, and counts the souls.
const watch = (page) =>
  page.evaluate(() => {
    const { show } = window.__stage;
    const seen = () => (window.__seen = { max: {}, min: {}, ghosts: 0 });
    seen();
    const apply = show.ch.apply.bind(show.ch);
    show.ch.apply = (p, dt) => {
      for (const [k, v] of Object.entries(p)) {
        window.__seen.max[k] = Math.max(window.__seen.max[k] ?? v, v);
        window.__seen.min[k] = Math.min(window.__seen.min[k] ?? v, v);
      }
      apply(p, dt);
    };
    const ghost = show.fx.ghost.bind(show.fx);
    show.fx.ghost = (...a) => (window.__seen.ghosts++, ghost(...a));
    window.__take = () => {
      const s = window.__seen;
      seen();
      return s;
    };
  });
const take = (page) => page.evaluate(() => window.__take());

const rage = (page, heat, rest, next) =>
  page.evaluate(([h, r, n]) => window.__mock.rage(h, r, 10_000, n), [heat, rest, next]);
/** Keys through the counts, as in the app: `every` ms apart until `stop`. */
const type = (page, every = 200) =>
  page.evaluate((ms) => {
    window.__mock.type(1);
    window.__typing = setInterval(() => window.__mock.type(1), ms);
  }, every);
const stop = (page) => page.evaluate(() => clearInterval(window.__typing));
const now = (page) =>
  page.evaluate(() => {
    const { show } = window.__stage;
    const p = show.pose;
    return {
      level: show.brink.level,
      boil: p.boil,
      pitch: p.pitch,
      puff: p.puff,
      y: p.y,
      id: show.id,
      blown: show.blown,
    };
  });
const says = (page) =>
  page.evaluate(() => {
    window.__says = [];
    const el = document.querySelector("#say");
    new MutationObserver(() => window.__says.push(el.textContent)).observe(el, { childList: true, subtree: true });
  });
const said = async (page, kind) => {
  const all = await page.evaluate(() => window.__says);
  const mine = BRINK_LINES[kind].map(([ko]) => ko);
  return all.filter((text, i) => mine.includes(text) && all[i - 1] !== text).length;
};

for (const [name, boom, care, shows] of FATES)
  test(`${name}: what is shown coming is what comes`, async ({ page }) => {
    await open(page);
    await watch(page);
    const fate = { boom, care };
    await rage(page, 96, null, fate);
    await type(page);
    await page.waitForTimeout(600);
    const early = await take(page);
    await rage(page, 99, null, fate);
    await page.waitForTimeout(2000);
    const late = await take(page);
    expect(await page.evaluate(() => window.__stage.show.brink.how)).toBe(name);
    expect(shows(late), JSON.stringify(late)).toBe(true);
    // It grows: the bumps are bigger at 99 than at 96.
    expect(early.max.boil).toBeGreaterThan(0.2);
    expect(late.max.boil).toBeGreaterThan(early.max.boil + 0.2);
    await stop(page);
    await rage(page, 0, fate, null);
    await page.waitForTimeout(300);
    expect((await now(page)).level).toBe(0);
    await page.waitForFunction(() => window.__stage.show.rest.elapsed(window.__stage.show.resting) > 2.4);
    expect(await page.evaluate(() => window.__stage.show.rest.how)).toBe(name);
    expect((await now(page)).id).toBe("blown");
    const after = await take(page);
    if (name === "balloon") {
      expect(after.max.y).toBeGreaterThan(0.5);
      expect(after.max.soot).toBe(0);
    }
    expect(after.max.soot > 0.5).toBe(name === "charred");
    expect((await now(page)).boil).toBeLessThan(0.02);
    // At the end of the rest it lies there and gets up like after any other.
    if (name === "balloon") {
      await page.waitForFunction(() => window.__stage.show.rest.elapsed(window.__stage.show.resting) > 9.5);
      expect(await page.evaluate(() => Math.abs(window.__stage.show.pose.roll))).toBeGreaterThan(1);
      await rage(page, 0, null, null);
      await page.waitForFunction(() => window.__stage.show.id === "getup");
    }
  });

test("stopping takes it back within a second with a sigh, and nothing bursts; typing brings it back", async ({
  page,
}) => {
  await open(page);
  await says(page);
  const fate = { boom: false, care: 0 };
  await rage(page, 98, null, fate);
  await type(page);
  await page.waitForTimeout(1500);
  expect((await now(page)).level).toBeGreaterThan(0.7);
  expect(await said(page, "brink")).toBe(1);
  await stop(page);
  await page.waitForTimeout(1100);
  const calm = await now(page);
  expect(calm.level).toBeLessThan(0.05);
  expect(calm.boil).toBeLessThan(0.05);
  expect(calm.blown).toBe(false);
  expect(await said(page, "phew")).toBe(1);
  await page.waitForTimeout(2000);
  expect(await now(page)).toMatchObject({ level: 0, blown: false });
  await type(page);
  await page.waitForTimeout(500);
  expect((await now(page)).level).toBeGreaterThan(0.7);
  await stop(page);
  await page.waitForTimeout(1200);
  // Again and again: each is said once, not every time.
  expect(await said(page, "brink")).toBe(1);
  expect(await said(page, "phew")).toBe(1);
  // Cooled below 95% the ending is gone.
  await rage(page, 94, null, null);
  await type(page);
  await page.waitForTimeout(600);
  expect((await now(page)).level).toBe(0);
});

test("keys half a second apart do not make it flicker", async ({ page }) => {
  await open(page);
  await rage(page, 98, null, { boom: true, care: 0 });
  await type(page, 500);
  await page.waitForTimeout(800);
  const low = await page.evaluate(
    () =>
      new Promise((done) => {
        let least = 1;
        const id = setInterval(() => (least = Math.min(least, window.__stage.show.brink.level)), 30);
        setTimeout(() => (clearInterval(id), done(least)), 3000);
      }),
  );
  expect(low).toBeGreaterThan(0.7);
});

test("the marks stay on the body while it boils", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    localStorage.setItem(
      "wounds.duck",
      JSON.stringify([
        { spot: "head", kind: "plaster" },
        { spot: "belly", kind: "bandage" },
        { spot: "cheekL", kind: "plaster" },
      ]),
    );
    window.__stage.show.reload();
    window.__groups = [...window.__stage.show.marks.items.values()].map((i) => i.g);
  });
  const marks = () =>
    page.evaluate(() => {
      const items = [...window.__stage.show.marks.items.values()];
      return {
        same: items.every((i, n) => i.g === window.__groups[n] && i.g.visible),
        count: items.length,
        saved: JSON.parse(localStorage.getItem("wounds.duck")).length,
        at: items[0].g.matrix.elements.slice(12, 15),
      };
    });
  const still = await marks();
  await rage(page, 99, null, { boom: false, care: 1 });
  await type(page);
  const places = [];
  for (let i = 0; i < 8; i++) {
    await page.waitForTimeout(250);
    const m = await marks();
    expect([m.same, m.count, m.saved]).toEqual([true, 3, 3]);
    places.push(m.at);
  }
  // Carried about by the skin, not left where they were.
  expect(Math.max(...places.map((p) => Math.hypot(...p.map((v, i) => v - still.at[i]))))).toBeGreaterThan(0.05);
});

test("with reduced motion it only swells a little and says so", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await watch(page);
  await says(page);
  await rage(page, 99, null, { boom: true, care: 0 });
  await type(page);
  await page.waitForTimeout(1500);
  const s = await take(page);
  expect(s.max.boil).toBe(0);
  expect(s.max.puff).toBeGreaterThan(0.2);
  expect(s.max.puff).toBeLessThan(0.4);
  expect(await said(page, "brink")).toBe(1);
});

// Over the desktop: 10%, 50% and 100% of the largest box, the window the backend gives each (overlay.rs window_pt).
for (const [percent, box] of [
  [10, 35],
  [50, 175],
  [100, 350],
])
  test(`nothing of the body leaves the window at ${percent}%`, async ({ page }) => {
    await page.setViewportSize({ width: Math.max(box + 120, 440), height: Math.max(box + 180, 600) });
    await open(page, "&window=overlay");
    await page.evaluate((size) => {
      window.__mock.emit("overlay-room", { size, left: 700, right: 700, top: 500, bottom: 500 });
      window.__mock.emit("holder", "overlay");
    }, box);
    await page.waitForTimeout(800);
    const found = await page.evaluate(
      (fates) => {
        const { show } = window.__stage;
        const { r, cam } = show.st;
        const gl = r.getContext();
        const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
        const px = new Uint8Array(w * h * 4);
        const least = [];
        // How near the body alone comes to the window's edge, in device pixels.
        const room = () => {
          r.clear();
          r.autoClear = false;
          r.render(show.ch.root, cam);
          r.autoClear = true;
          gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
          let [x0, y0, x1, y1] = [w, h, 0, 0];
          for (let y = 0; y < h; y++)
            for (let x = 0; x < w; x++)
              if (px[(y * w + x) * 4 + 3] > 127)
                [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
          return Math.min(x0, y0, w - 1 - x1, h - 1 - y1);
        };
        for (const [name, boom, care] of fates) {
          let near = Infinity;
          const rest = { boom, care, hospital: false, preview: true, until: 0 };
          show.rage(0, null);
          show.brink.next = { boom, care };
          show.rage(99, null);
          for (let i = 0; i < 100; i++) {
            if (i % 12 === 0) show.keys(1, 0.1);
            show.step(1 / 60);
            if (i % 5 === 0) near = Math.min(near, room());
          }
          show.brink.next = null;
          for (let i = 0; i < 270; i++) {
            rest.until = performance.now() + (10 - i / 60) * 1000;
            if (!i) show.rage(0, rest);
            show.step(1 / 60);
            if (i % 5 === 0) near = Math.min(near, room());
          }
          least.push([name, near]);
        }
        return least;
      },
      FATES.map(([name, boom, care]) => [name, boom, care]),
    );
    for (const [name, near] of found) expect(near, `${name}: ${JSON.stringify(found)}`).toBeGreaterThan(0);
  });

test("the cat grows no spikes, however hot it gets or when it bursts", async ({ page }) => {
  await open(page, "&char=cat");
  // The spikes were the only cones on the stage.
  const cones = () =>
    page.evaluate(() => {
      let n = 0;
      window.__stage.show.st.scene.traverseVisible((o) => (n += o.geometry?.type === "ConeGeometry"));
      return n;
    });
  const fate = { boom: true, care: 0 };
  for (const heat of [70, 90]) {
    await rage(page, heat, null, fate);
    await type(page);
    await page.waitForTimeout(500);
    expect(await cones()).toBe(0);
    await stop(page);
  }
  await rage(page, 0, fate, null);
  await page.waitForFunction(() => window.__stage.show.id === "blown");
  await page.waitForTimeout(300);
  expect(await cones()).toBe(0);
});
