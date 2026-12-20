// The settings panel on the right of the window: opens and closes, three tabs, and what is changed shows at once.
import { expect, test } from "@playwright/test";
import { open, rectOf, resize, settled } from "./helpers.mjs";

const sent = (page, cmd) => page.evaluate((c) => window.__mock.sent.filter(([x]) => x === c).map(([, a]) => a), cmd);
const html = (page) => page.locator("html");
const TABS = {
  look: ["[data-set-layout]", "#tiles", "#own-choose"],
  overlay: ["#overlay-on + span", "[data-set-size]", "#overlay-bubble + span"],
  general: ["[data-lang]", "#milestones + span", "#test-notif", "#clear-today", "#update"],
};

test("the gear opens the panel, the gear and the close button shut it, and the window is asked to follow", async ({
  page,
}) => {
  await open(page);
  const side = page.locator("#settings");
  await expect(side).toBeHidden();
  await page.click("#open-settings");
  await expect(side).toBeVisible();
  await expect(page.locator("#open-settings")).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#dashboard")).toBeVisible(); // the screen is not changed
  expect(await sent(page, "set_side_panel")).toEqual([{ open: true, width: 360 }]);
  await page.setViewportSize({ width: 880 + 360, height: 712 }); // the window grows, as the app's does
  await page.click("#open-settings");
  await expect(side).toBeHidden();
  await page.click("#open-settings");
  await expect(side).toBeVisible();
  await page.click("#close-settings");
  await expect(side).toBeHidden();
  expect((await sent(page, "set_side_panel")).map((c) => c.open)).toEqual([true, false, true, false]);
});

test("three tabs, one at a time, with their own settings", async ({ page }) => {
  await open(page);
  await page.click("#open-settings");
  const tabs = page.locator('[role="tab"][data-stab]');
  await expect(tabs).toHaveText(["꾸미기", "화면 위 캐릭터", "일반"]);
  await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "true");
  for (const [name, wanted] of Object.entries(TABS)) {
    await page.click(`#stab-${name}`);
    await expect(page.locator(`#spage-${name}`)).toBeVisible();
    await expect(page.locator(".side-page:visible")).toHaveCount(1);
    for (const sel of wanted) await expect(page.locator(`#spage-${name} ${sel}`).first()).toBeVisible();
    // Everything fits the panel without a sideways scroll.
    const body = await page.evaluate(() => {
      const b = document.querySelector(".side-body");
      return b.scrollWidth <= b.clientWidth;
    });
    expect(body).toBe(true);
  }
  // Arrow keys move between the tabs.
  await page.focus("#stab-general");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#stab-look")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#stab-look")).toBeFocused();
});

test("a layout or a character picked in the panel shows at once, behind it", async ({ page }) => {
  await open(page);
  await page.evaluate(() => document.querySelector("#devpanel")?.remove());
  await page.click("#open-settings");
  await page.click('[data-set-layout="hud"]');
  await expect(html(page)).toHaveAttribute("data-layout", "hud");
  await expect(page.locator("#settings")).toBeVisible();
  await expect(page.locator("#stage")).toHaveClass(/live/);
  await page.click('[data-set-layout="default"]');
  await expect(html(page)).toHaveAttribute("data-layout", "default");
  await page.click('.tile[data-char="cat"]');
  await expect(page.locator('.tile[data-char="cat"]')).toHaveAttribute("aria-checked", "true");
  await expect.poll(() => page.evaluate(() => window.__stage.show.ch.id)).toBe("cat");
});

test("the dashboard keeps its size next to the panel", async ({ page }) => {
  await resize(page, 880, 740);
  await open(page);
  const app = () => rectOf(page, ".app");
  const before = await app();
  await page.click("#open-settings");
  // The window is made wider (here: the page is, by hand).
  await page.setViewportSize({ width: 880 + 360, height: 712 });
  await settled(page);
  expect(await app()).toEqual(before);
  const side = await rectOf(page, "#settings");
  expect(side.l).toBe(before.r);
  expect(side.r).toBe(880 + 360);
  await page.click("#close-settings");
  await expect(page.locator("#settings")).toBeHidden();
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue("--base-w"))).toBe("");
});

for (const layout of ["default", "hud"]) {
  test(`a window resized with the settings open keeps the layout: ${layout}`, async ({ page }) => {
    await resize(page, 880, 740);
    await open(page, `&layout=${layout}`);
    await page.evaluate(() => document.querySelector("#devpanel")?.remove());
    await page.click("#open-settings");
    await resize(page, 1240, 740); // the window grows by the panel
    for (const [w, h] of [
      [1600, 1000],
      [1160, 700],
      [1240, 1100],
      [880, 740], // too narrow for both: the panel covers part of the smallest dashboard
      [1400, 800],
    ]) {
      await resize(page, w, h);
      // the page hears of the new size a frame later
      await expect.poll(async () => (await rectOf(page, ".app")).r).toBe(Math.max(800, w - 360));
      await settled(page);
      const side = await rectOf(page, "#settings");
      expect([side.l, side.r, side.t, side.b]).toEqual([w - 360, w, 0, h - 28]);
      // the HUD keeps its gear in the corner of the window, under the panel, which has its own close button
      if (layout === "default") expect((await rectOf(page, "#open-settings")).r).toBeLessThanOrEqual(side.l);
    }
    await page.click("#close-settings");
    await settled(page);
    expect((await rectOf(page, ".app")).r).toBe(1400);
  });
}

test("the game HUD uses the same panel", async ({ page }) => {
  await open(page, "&layout=hud");
  await page.evaluate(() => document.querySelector("#devpanel")?.remove());
  await page.click("#open-settings");
  await expect(page.locator("#settings")).toBeVisible();
  await expect(page.locator("#spage-look")).toBeVisible();
  await page.click('[data-set-layout="default"]');
  await expect(html(page)).toHaveAttribute("data-layout", "default");
});

test("'Open settings' on the character over the desktop opens the on-screen tab", async ({ page }) => {
  await open(page);
  await page.evaluate(() => window.__mock.emit("navigate", "overlay-settings"));
  await expect(page.locator("#settings")).toBeVisible();
  await expect(page.locator("#spage-overlay")).toBeVisible();
  await expect(page.locator("#stab-overlay")).toHaveAttribute("aria-selected", "true");
  // Asked again from the tray, it stays open where it was; the dashboard shuts it.
  await page.evaluate(() => window.__mock.emit("navigate", "settings"));
  await expect(page.locator("#spage-overlay")).toBeVisible();
  await page.evaluate(() => window.__mock.emit("navigate", "dashboard"));
  await expect(page.locator("#settings")).toBeHidden();
});

test("English texts for the tabs", async ({ page }) => {
  await page.goto("/?lang=en");
  await page.waitForFunction(() => !!window.__stage?.show?.ch);
  await page.click("#open-settings");
  await expect(page.locator('[role="tab"][data-stab]')).toHaveText(["Style", "On screen", "General"]);
});

// A window that starts to move and arrives only when the test says so (the page is resized by hand).
const holdWindow = (page) =>
  page.evaluate(() => {
    const invoke = window.__TAURI_INTERNALS__.invoke;
    window.__glides = [];
    window.__TAURI_INTERNALS__.invoke = (cmd, args) =>
      cmd === "set_side_panel" ? new Promise((arrive) => window.__glides.push({ ...args, arrive })) : invoke(cmd, args);
  });
// What drawer.rs says as it starts to move: the CSS pixels of the panel that will lie over the dashboard.
const startGlide = async (page, i, cover = 0) => {
  await page.evaluate(([i, cover]) => window.__glides[i].started.onmessage(cover), [i, cover]);
  await settled(page);
};
const arrive = (page, i) => page.evaluate((i) => window.__glides[i].arrive(), i);
const baseWidth = (page) => page.evaluate(() => document.documentElement.style.getPropertyValue("--base-w"));

test("while the window moves, the panel does not lie over the dashboard and the gear stays", async ({ page }) => {
  await open(page);
  await holdWindow(page);
  const side = page.locator("#settings");
  const gear = () => rectOf(page, "#open-settings");
  const at = await gear();
  await page.click("#open-settings");
  await expect(side).toBeHidden(); // not before the window starts to move
  await startGlide(page, 0);
  await expect(side).toBeVisible();
  expect((await rectOf(page, "#settings")).l).toBe(880); // the window has not grown: the panel is past its edge
  expect(await gear()).toEqual(at);
  await page.setViewportSize({ width: 1240, height: 712 });
  await arrive(page, 0);
  expect((await rectOf(page, "#settings")).l).toBe(880);

  await page.click("#close-settings");
  await startGlide(page, 1);
  await expect(side).toBeVisible(); // until the window's edge has passed over it
  expect((await rectOf(page, "#settings")).l).toBe(880);
  expect(await gear()).toEqual(at);
  await page.setViewportSize({ width: 880, height: 712 });
  await arrive(page, 1);
  await expect(side).toBeHidden();
  await expect.poll(() => baseWidth(page)).toBe("");
});

test("with no room, only the missing part slides over the dashboard, the gear left of it", async ({ page }) => {
  await open(page);
  await holdWindow(page);
  await page.click("#open-settings");
  await startGlide(page, 0, 260);
  expect((await rectOf(page, "#settings")).l).toBe(880 - 260);
  expect((await rectOf(page, "#open-settings")).r).toBe(880 - 260 - 24);
  await page.setViewportSize({ width: 980, height: 712 });
  await arrive(page, 0);
  expect((await rectOf(page, "#settings")).l).toBe(880 - 260);
  expect((await rectOf(page, "#open-settings")).r).toBe(880 - 260 - 24);
});

test("opened and shut in quick succession, only the last call counts", async ({ page }) => {
  await open(page);
  await holdWindow(page);
  const side = page.locator("#settings");
  await page.click("#open-settings");
  await page.click("#open-settings");
  await startGlide(page, 0); // too late: it was shut again
  await arrive(page, 0);
  await expect(side).toBeHidden();
  expect(await baseWidth(page)).toBe("880px"); // the window is still on its way back
  await page.click("#open-settings");
  await startGlide(page, 1);
  await arrive(page, 1);
  await expect(side).toBeHidden();
  await startGlide(page, 2);
  await arrive(page, 2);
  await expect(side).toBeVisible();
  await expect(page.locator("html")).not.toHaveAttribute("data-glide");
});

const tip = (page) =>
  page.evaluate(() => {
    const gear = document.querySelector("#open-settings");
    const s = getComputedStyle(gear, "::after");
    const r = gear.getBoundingClientRect();
    const w = parseFloat(s.width) + parseFloat(s.paddingLeft) + parseFloat(s.paddingRight);
    return { text: s.content, opacity: s.opacity, right: r.left + r.width / 2 + w / 2, window: innerWidth };
  });

for (const [lang, layout, name] of [
  ["ko", "default", "설정"],
  ["en", "default", "Settings"],
  ["ko", "hud", "설정"],
  ["en", "hud", "Settings"],
]) {
  test(`the gear names itself on hover and focus: ${lang} ${layout}`, async ({ page }) => {
    await page.goto(`/?lang=${lang}&layout=${layout}`);
    await page.waitForFunction(() => !!window.__stage?.show?.ch);
    expect((await tip(page)).opacity).toBe("0");
    await page.hover("#open-settings");
    await expect.poll(async () => (await tip(page)).opacity).toBe("1");
    const shown = await tip(page);
    expect(shown.text).toBe(`"${name}"`);
    expect(shown.right).toBeLessThanOrEqual(shown.window);
    await page.mouse.move(0, 0);
    await expect.poll(async () => (await tip(page)).opacity).toBe("0");
    // Focus with no click before it counts as the keyboard's (:focus-visible).
    await page.focus("#open-settings");
    await expect.poll(async () => (await tip(page)).opacity).toBe("1");
  });
}

test("the gear has the cards' pale green, a shade stronger under the mouse; the HUD's stays as it was", async ({
  page,
}) => {
  const bg = () => page.evaluate(() => getComputedStyle(document.querySelector("#open-settings")).backgroundColor);
  await open(page);
  expect(await bg()).toBe("rgb(243, 250, 246)"); // --card
  await page.hover("#open-settings");
  await expect.poll(bg).toBe("rgb(228, 239, 232)"); // --track
  await open(page, "&layout=hud");
  await page.hover("#open-settings");
  expect(await bg()).toBe("rgb(255, 255, 255)"); // --chip-bg
});
