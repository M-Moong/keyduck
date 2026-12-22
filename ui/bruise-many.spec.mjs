// Beating it again and again: every bruise stays where it landed until a treatment takes it off. None is pushed out by a
// newer one, none goes with time, a turn, a rest or a reload; past the room there is, the nearest one goes deeper.
import { expect, test } from "@playwright/test";
import { open } from "./helpers.mjs";

const emit = (page, event, payload) => page.evaluate(([e, p]) => window.__mock.emit(e, p), [event, payload]);
// Places on the body as modelled (x, y, z), more of them than a character has room for.
const SPOTS = [
  [0, 1.05, 0.9],
  [0, 0.5, 1],
  [0.45, 0.3, 1],
  [-0.45, 0.3, 1],
  [0.85, 0.55, 0.3],
  [-0.85, 0.55, 0.3],
  [0.5, 0.95, 0.9],
  [-0.5, 0.95, 0.9],
  [0.6, -0.1, 1],
  [-0.6, -0.1, 1],
  [0, -0.2, 1],
];
// Where one is on the screen (px).
const px = (page, v) =>
  page.evaluate((v) => {
    const { show } = window.__stage;
    const r = document.querySelector("#stage canvas").getBoundingClientRect();
    const q = show.ch.bodyPoint(...v).project(show.st.cam);
    return [r.left + ((q.x + 1) / 2) * r.width, r.top + ((1 - q.y) / 2) * r.height];
  }, v);
const MAX = 8;

const list = (page) => page.evaluate(() => window.__stage.show.bruised ?? []);
const shown = (page) =>
  page.evaluate(() => {
    const { show } = window.__stage;
    show.draw();
    return (show.ch.bruises ?? []).filter((b) => b.visible).length;
  });
// Every earlier bruise is still there at its place, and no shallower.
const kept = (before, now) =>
  before.every((b) => now.some((c) => c.p.every((a, i) => a === b.p[i]) && c.level >= b.level));

test("blows one after the other: bruises stay, deepen when there is no room, and survive time and a reload", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 320, height: 370 });
  await open(page, "&window=overlay");
  await emit(page, "overlay-room", { size: 190, left: 700, right: 700, top: 500, bottom: 500 });
  await emit(page, "holder", "overlay");
  await page.evaluate(() => {
    window.__stage.sleep();
    window.__stage.show.setCalm(false);
  });
  await page.evaluate(() => (window.__random = Math.random));
  let before = [];
  for (const [i, spot] of SPOTS.entries()) {
    await page.evaluate(() => window.__stage.show.home());
    await page.waitForTimeout(500);
    const [x, y] = await px(page, spot);
    await page.evaluate(() => (Math.random = () => 0)); // the critical
    await page.mouse.click(x, y);
    await page.waitForTimeout(150);
    await page.evaluate(() => (Math.random = () => 0.999));
    await page.waitForFunction(() => !window.__stage.show.brawl.locked, null, { timeout: 15000 });
    await page.evaluate(() => (Math.random = window.__random));
    const now = await list(page);
    expect(kept(before, now), `blow ${i + 1}: the earlier bruises stay`).toBe(true);
    const deep = (l) => l.reduce((n, b) => n + b.level, 0);
    expect(deep(now), `blow ${i + 1}: one more, or deeper`).toBeGreaterThan(deep(before));
    expect(now.length).toBeLessThanOrEqual(MAX);
    before = now;
  }
  expect(before.length).toBeGreaterThanOrEqual(5);
  expect(await shown(page)).toBe(before.length);

  // A long time, a rest and another turn of the body: nothing is gone.
  await page.evaluate(() => {
    const { show } = window.__stage;
    for (let i = 0; i < 60 * 40; i++) show.step(1 / 60);
    show.brawl.reset();
    show.home();
  });
  expect(kept(before, await list(page)), "after 40 s").toBe(true);
  expect(await shown(page)).toBe(before.length);

  // Another window (or the next start) reads them from where they were kept.
  await page.reload();
  await page.waitForFunction(
    () => !!window.__stage?.show?.ch && document.querySelector("#stage").classList.contains("live"),
  );
  expect(kept(before, await list(page)), "after a reload").toBe(true);
});
