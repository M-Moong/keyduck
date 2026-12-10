// Both dashboard layouts, checked by numbers: where the cards are, that nothing scrolls, and that the choice is kept.
const rectOf = (sel) =>
  browser.execute((s) => {
    const r = document.querySelector(s).getBoundingClientRect();
    return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height };
  }, sel);
const page = () =>
  browser.execute(() => ({ w: innerWidth, h: innerHeight, layout: document.documentElement.dataset.layout }));
const scrolls = () =>
  browser.execute(() => {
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
const visible = (sel) =>
  browser.execute(
    (s) =>
      getComputedStyle(document.querySelector(s)).visibility === "visible" &&
      Number(getComputedStyle(document.querySelector(s)).opacity) > 0.9,
    sel,
  );
const pick = async (layout) => {
  await browser.execute(() => document.querySelector("#devpanel")?.remove()); // measure the app as it ships
  await $("#open-settings").click();
  await $(`[data-set-layout="${layout}"]`).click();
  await expect($(`[data-set-layout="${layout}"]`)).toHaveAttribute("aria-pressed", "true");
  await $("#back").click();
  await browser.pause(900); // the cards slide in
};
const CARDS = [
  "#page-typing > .hero",
  ".top",
  ".stats .stat:nth-child(1)",
  ".stats .stat:nth-child(2)",
  ".stats .stat:nth-child(3)",
];

describe("Layouts", () => {
  before(async () => {
    await browser.switchToWindow("main");
    await browser.waitUntil(() => browser.execute(() => document.visibilityState === "visible"));
  });

  for (const [w, h] of [
    [880, 740],
    [800, 700],
  ]) {
    it(`default layout at ${w}x${h}: stage left, sheet right, no scroll`, async () => {
      await browser.setWindowSize(w, h);
      await pick("default");
      const p = await page();
      expect(p.layout).toBe("default");
      expect(p.w).toBeGreaterThanOrEqual(w - 20);
      const stage = await rectOf("#stage");
      const sheet = await rectOf(".sheet");
      expect(stage.r).toBeLessThanOrEqual(sheet.l + 1);
      expect(stage.w).toBeLessThan(p.w * 0.45);
      expect(sheet.w).toBeGreaterThan(p.w * 0.55);
      for (const s of CARDS) expect(inside(await rectOf(s), p)).toBe(true);
      await expect(await scrolls()).toBe(false);
    });

    it(`hud layout at ${w}x${h}: cards in the corners, stage fills the window, no scroll`, async () => {
      await browser.setWindowSize(w, h);
      await pick("hud");
      const p = await page();
      expect(p.layout).toBe("hud");
      const canvas = await rectOf("#stage canvas");
      expect(canvas.w).toBeGreaterThanOrEqual(p.w - 1);
      expect(canvas.h).toBeGreaterThanOrEqual(p.h - 1);
      const [hero, top, clicks, wheel, dist] = await Promise.all(CARDS.map(rectOf));
      for (const c of [hero, top, clicks, wheel, dist]) expect(inside(c, p)).toBe(true);
      expect(hero.l).toBeLessThan(40); // top left
      expect(hero.t).toBeLessThan(100);
      expect(top.r).toBeGreaterThan(p.w - 40); // top right
      expect(top.t).toBeLessThan(100);
      for (const c of [clicks, wheel, dist]) expect(c.b).toBeGreaterThan(p.h - 30); // bottom row
      expect(clicks.r).toBeLessThanOrEqual(wheel.l + 1);
      expect(wheel.r).toBeLessThanOrEqual(dist.l + 1);
      const stage = await rectOf("#stage");
      expect(hero.r).toBeLessThan(p.w * 0.36); // the middle stays free for the character
      expect(top.l).toBeGreaterThan(p.w * 0.64);
      for (const c of [clicks, wheel, dist]) expect(c.t).toBeGreaterThanOrEqual(stage.b - 1);
      expect(hero.b).toBeLessThan(clicks.t);
      expect(top.b).toBeLessThan(clicks.t);
      await expect(await scrolls()).toBe(false);
      // The weapons and the first-aid kit still sit in the lower corners.
      const weapons = await rectOf("#weapons");
      expect(weapons.l).toBeLessThan(40);
      expect(overlap(weapons, hero)).toBe(false);
      expect(overlap(weapons, clicks)).toBe(false);
    });
  }

  it("hud: hours chart is hidden, opens from its button, closes again", async () => {
    await expect(await visible("#hourly")).toBe(false);
    await $("#tab-hours").click();
    await $("#tab-hours")
      .moveTo({ xOffset: 0, yOffset: 0 })
      .catch(() => {});
    await browser.pause(500);
    await expect(await visible("#hourly")).toBe(true);
    const p = await page();
    const r = await rectOf("#hourly");
    expect(inside(r, p)).toBe(true);
    expect(r.h).toBeGreaterThan(100);
    await $("#tab-hours").click();
    await $("#tab-hours")
      .moveTo({ xOffset: 0, yOffset: 300 })
      .catch(() => {});
    await browser.pause(700);
    await expect(await visible("#hourly")).toBe(false);
  });

  it("hud: the hits tab shows its records inside the window", async () => {
    await $("#tab-hits").click();
    await browser.pause(700);
    const p = await page();
    const r = await rectOf("#page-hits");
    expect(inside(r, p)).toBe(true);
    expect(r.l).toBeGreaterThan(p.w / 2);
    for (const s of [
      '[data-today="hit"]',
      '[data-today="crit"]',
      '[data-today="ko"]',
      '[data-today="pet"]',
      "#weapon-rank li:last-child",
    ])
      expect(inside(await rectOf(s), p)).toBe(true);
    const inPanel = await browser.execute(() => {
      const panel = document.querySelector("#page-hits").getBoundingClientRect();
      return [...document.querySelectorAll("#page-hits .tally, #page-hits .blows > div, #weapon-rank li")].every(
        (e) => e.getBoundingClientRect().bottom <= panel.bottom + 1,
      );
    });
    expect(inPanel).toBe(true);
    await expect(await scrolls()).toBe(false);
    await $("#tab-typing").click();
  });

  it("the chosen layout is kept after the app is started again", async () => {
    await browser.reloadSession();
    await browser.switchToWindow("main");
    await browser.waitUntil(() => browser.execute(() => document.documentElement.dataset.layout === "hud"), {
      timeout: 15000,
      timeoutMsg: "layout was not kept",
    });
    await pick("default");
    await browser.reloadSession();
    await browser.switchToWindow("main");
    await browser.waitUntil(() => browser.execute(() => document.documentElement.dataset.layout === "default"), {
      timeout: 15000,
      timeoutMsg: "layout was not kept",
    });
  });
});
