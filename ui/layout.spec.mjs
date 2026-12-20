// Both dashboard layouts, checked by numbers: where the cards are, that nothing scrolls, and that the choice is kept.
import { expect, test } from "@playwright/test";
import { open, rectOf, resize, settled } from "./helpers.mjs";

const size = (page) =>
  page.evaluate(() => ({ w: innerWidth, h: innerHeight, layout: document.documentElement.dataset.layout }));
const scrolls = (page) =>
  page.evaluate(() => {
    const e = document.documentElement;
    const sheet = document.querySelector(".sheet");
    return (
      e.scrollHeight > innerHeight ||
      e.scrollWidth > innerWidth ||
      document.body.scrollHeight > innerHeight ||
      sheet.scrollHeight > sheet.clientHeight ||
      sheet.scrollWidth > sheet.clientWidth
    );
  });
const overlap = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
const inside = (a, p) => a.l >= -1 && a.t >= -1 && a.r <= p.w + 1 && a.b <= p.h + 1;
const visible = (page, sel) =>
  page.evaluate(
    (s) =>
      getComputedStyle(document.querySelector(s)).visibility === "visible" &&
      Number(getComputedStyle(document.querySelector(s)).opacity) > 0.9,
    sel,
  );
const pick = async (page, layout) => {
  await page.evaluate(() => document.querySelector("#devpanel")?.remove()); // measure the app as it ships
  await page.click("#open-settings");
  await page.click(`[data-set-layout="${layout}"]`);
  await expect(page.locator(`[data-set-layout="${layout}"]`)).toHaveAttribute("aria-pressed", "true");
  await page.click("#close-settings");
  await settled(page); // the cards slide in
};
const CARDS = [
  "#page-typing > .hero",
  ".top",
  ".stats .stat:nth-child(1)",
  ".stats .stat:nth-child(2)",
  ".stats .stat:nth-child(3)",
];

for (const [w, h] of [
  [880, 740],
  [800, 700],
]) {
  test(`default layout at ${w}x${h}: stage left, sheet right, no scroll`, async ({ page }) => {
    await resize(page, w, h);
    await open(page);
    await pick(page, "default");
    const p = await size(page);
    expect(p.layout).toBe("default");
    expect(p.w).toBeGreaterThanOrEqual(w - 20);
    const stage = await rectOf(page, "#stage");
    const sheet = await rectOf(page, ".sheet");
    expect(stage.r).toBeLessThanOrEqual(sheet.l + 1);
    expect(stage.w).toBeLessThan(p.w * 0.45);
    expect(sheet.w).toBeGreaterThan(p.w * 0.55);
    for (const s of CARDS) expect(inside(await rectOf(page, s), p)).toBe(true);
    expect(await scrolls(page)).toBe(false);
  });

  test(`hud layout at ${w}x${h}: cards in the corners, stage fills the window, no scroll`, async ({ page }) => {
    await resize(page, w, h);
    await open(page);
    await pick(page, "hud");
    const p = await size(page);
    expect(p.layout).toBe("hud");
    const canvas = await rectOf(page, "#stage canvas");
    expect(canvas.w).toBeGreaterThanOrEqual(p.w - 1);
    expect(canvas.h).toBeGreaterThanOrEqual(p.h - 1);
    const [hero, top, clicks, wheel, dist] = await Promise.all(CARDS.map((s) => rectOf(page, s)));
    for (const c of [hero, top, clicks, wheel, dist]) expect(inside(c, p)).toBe(true);
    expect(hero.l).toBeLessThan(40); // top left
    expect(hero.t).toBeLessThan(100);
    expect(top.r).toBeGreaterThan(p.w - 40); // top right
    expect(top.t).toBeLessThan(100);
    for (const c of [clicks, wheel, dist]) expect(c.b).toBeGreaterThan(p.h - 30); // bottom row
    expect(clicks.r).toBeLessThanOrEqual(wheel.l + 1);
    expect(wheel.r).toBeLessThanOrEqual(dist.l + 1);
    const stage = await rectOf(page, "#stage");
    expect(hero.r).toBeLessThan(p.w * 0.36); // the middle stays free for the character
    expect(top.l).toBeGreaterThan(p.w * 0.64);
    for (const c of [clicks, wheel, dist]) expect(c.t).toBeGreaterThanOrEqual(stage.b - 1);
    expect(hero.b).toBeLessThan(clicks.t);
    expect(top.b).toBeLessThan(clicks.t);
    expect(await scrolls(page)).toBe(false);
    // The weapons and the first-aid kit still sit in the lower corners.
    const weapons = await rectOf(page, "#weapons");
    expect(weapons.l).toBeLessThan(40);
    expect(overlap(weapons, hero)).toBe(false);
    expect(overlap(weapons, clicks)).toBe(false);
    // A pointer reaches the three tabs and the settings button under the full-width top bar.
    const hits = await page.$$eval(".tabs button", (all) =>
      all.map((b) => {
        const r = b.getBoundingClientRect();
        return b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) && b.id;
      }),
    );
    expect(hits).toEqual(["tab-typing", "tab-hits", "tab-hours"]);
    await page.click("#open-settings");
    await expect(page.locator("html")).toHaveAttribute("data-side", "");
  });
}

test("hud: hours chart is hidden, opens from its button, closes again", async ({ page }) => {
  await open(page);
  await pick(page, "hud");
  expect(await visible(page, "#hourly")).toBe(false);
  await page.click("#tab-hours");
  await expect.poll(() => visible(page, "#hourly")).toBe(true);
  await settled(page);
  const p = await size(page);
  const r = await rectOf(page, "#hourly");
  expect(inside(r, p)).toBe(true);
  expect(r.h).toBeGreaterThan(100);
  await page.click("#tab-hours");
  await page.mouse.move(0, p.h / 2); // hovering the button shows the chart too
  await expect.poll(() => visible(page, "#hourly")).toBe(false);
});

test("hud: the hits tab shows its records inside the window", async ({ page }) => {
  await open(page);
  await pick(page, "hud");
  await page.click("#tab-hits");
  await settled(page);
  const p = await size(page);
  const r = await rectOf(page, "#page-hits");
  expect(inside(r, p)).toBe(true);
  expect(r.l).toBeGreaterThan(p.w / 2);
  for (const s of [
    '[data-today="hit"]',
    '[data-today="crit"]',
    '[data-today="ko"]',
    '[data-today="pet"]',
    "#weapon-rank li:last-child",
  ])
    expect(inside(await rectOf(page, s), p)).toBe(true);
  const inPanel = await page.evaluate(() => {
    const panel = document.querySelector("#page-hits").getBoundingClientRect();
    return [...document.querySelectorAll("#page-hits .tally, #page-hits .blows > div, #weapon-rank li")].every(
      (e) => e.getBoundingClientRect().bottom <= panel.bottom + 1,
    );
  });
  expect(inPanel).toBe(true);
  expect(await scrolls(page)).toBe(false);
  await page.click("#tab-typing");
  await expect(page.locator("#page-typing > .hero")).toBeVisible();
});

test("the gear is at the top right of the sheet, and stays reachable when the panel covers the dashboard", async ({
  page,
}) => {
  await open(page);
  await pick(page, "default");
  const [gear, sheet] = [await rectOf(page, "#open-settings"), await rectOf(page, ".sheet")];
  expect(gear.l).toBeGreaterThan(sheet.r - 80);
  expect(gear.r).toBeLessThan(sheet.r);
  expect(gear.t).toBeLessThan(40);
  await page.click("#open-settings");
  await settled(page);
  expect((await rectOf(page, "#open-settings")).r).toBeLessThan((await rectOf(page, "#settings")).l);
  await page.click("#close-settings"); // this narrow, the gear is put away
  await expect(page.locator("#settings")).toBeHidden();
});

// The settings panel over a window that could not grow (a maximized one), and next to one that did.
for (const lang of ["ko", "en"]) {
  test(`the gear keeps clear of the tabs with the settings open: ${lang}`, async ({ page }) => {
    await resize(page, 800, 700);
    await page.goto(`/?lang=${lang}`);
    await page.waitForFunction(() => !!window.__stage?.show?.ch);
    await page.evaluate(() => document.querySelector("#devpanel")?.remove());
    await page.click("#open-settings");
    const gear = page.locator("#open-settings");
    for (const [w, h, shown] of [
      [800, 700, false], // the smallest window: no room, the panel has its own close button
      [880, 740, false],
      [1101, 800, true], // the narrowest covered window that keeps the gear
      [1440, 900, true],
      [1160, 700, true], // grown by the panel from the smallest window
    ]) {
      await resize(page, w, h);
      await settled(page);
      await expect(gear).toBeVisible({ visible: shown });
      if (!shown) continue;
      const at = await rectOf(page, "#open-settings");
      for (const tab of ["#tab-typing", "#tab-hits"])
        expect(at.l - (await rectOf(page, tab)).r, `${tab} at ${w}`).toBeGreaterThanOrEqual(8);
      expect((await rectOf(page, "#settings")).l - at.r).toBeGreaterThanOrEqual(8);
    }
  });

  test(`hud: nothing in the click card lies on anything else: ${lang}`, async ({ page }) => {
    await page.goto(`/?lang=${lang}&layout=hud`);
    await page.waitForFunction(() => !!window.__stage?.show?.ch);
    await page.evaluate(() => document.querySelector("#devpanel")?.remove());
    await page.evaluate(() => {
      for (const id of ["clk-l", "clk-r", "clk-m"]) document.getElementById(id).textContent = "1,234,567";
    });
    for (const [w, h] of [
      [800, 700],
      [880, 740],
    ]) {
      await resize(page, w, h);
      await settled(page);
      const bad = await page.evaluate(() => {
        const card = document.querySelector(".stats .stat").getBoundingClientRect();
        const parts = [...document.querySelectorAll(".split li > *")];
        const rects = parts.map((e) => e.getBoundingClientRect());
        return parts.flatMap((e, i) => {
          const a = rects[i];
          const out = a.left < card.left || a.right > card.right || a.bottom > card.bottom;
          const tall = a.height > 24; // a label broken into two lines
          const hit = rects.some(
            (b, j) => j > i && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom,
          );
          return out || tall || hit || e.scrollWidth > e.clientWidth + 1 ? [e.textContent || e.className] : [];
        });
      });
      expect(bad, `at ${w}x${h}`).toEqual([]);
    }
  });
}
