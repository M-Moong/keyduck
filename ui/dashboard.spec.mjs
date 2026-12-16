import { expect, test } from "@playwright/test";
import { open } from "./helpers.mjs";

test.beforeEach(({ page }) => open(page));

test("switches to the second tab", async ({ page }) => {
  await page.click("#tab-hits");
  await expect(page.locator("#page-hits")).toBeVisible();
  await expect(page.locator("#page-typing")).toBeHidden();
  await page.click("#tab-typing");
  await expect(page.locator("#page-typing")).toBeVisible();
});

test("selects a weapon", async ({ page }) => {
  await page.click('#weapons [data-weapon="hammer"]');
  await expect(page.locator('#weapons [data-weapon="hammer"]')).toHaveAttribute("aria-pressed", "true");
});

test("the palm is the first weapon, and there is no fist", async ({ page }) => {
  const list = await page.$$eval("#weapons button", (all) => all.map((b) => b.dataset.weapon));
  expect(list).toEqual(["pet", "hand", "hammer", "cap", "rubber", "plunger"]);
  // Someone who had the fist chosen gets the palm.
  await page.evaluate(() => localStorage.setItem("weapon", "fist"));
  await open(page);
  await expect(page.locator('#weapons [data-weapon="hand"]')).toHaveAttribute("aria-pressed", "true");
});

// How many weapons of the chosen kind are in the air after `clicks` quick clicks.
const inTheAir = (page, weapon, clicks) =>
  page.evaluate(
    ([w, n]) => {
      const { brawl } = window.__stage.show;
      window.__stage.sleep();
      for (let i = 0; i < n; i++) {
        brawl.strike(w, 0.2, 0, 0, 0);
        brawl.after(0.04);
      }
      return brawl.swings.filter((s) => s.id === w && s.g.visible).length;
    },
    [weapon, clicks],
  );

test("keycaps keep flying while more are thrown", async ({ page }) => {
  expect(await inTheAir(page, "cap", 5)).toBeGreaterThanOrEqual(5);
  // A swung weapon takes them all down and is alone.
  expect(await inTheAir(page, "hammer", 3)).toBe(1);
  expect(await page.evaluate(() => window.__stage.show.brawl.swings.length)).toBe(1);
});

test("the rubber duck is on the bar and is thrown", async ({ page }) => {
  await page.click('#weapons [data-weapon="rubber"]');
  expect(await page.evaluate(() => window.__stage.tool)).toBe("rubber");
  expect(await inTheAir(page, "rubber", 4)).toBeGreaterThanOrEqual(4);
});

test("there is no fish, and a saved one becomes the palm", async ({ page }) => {
  await expect(page.locator('[data-weapon="fish"], #w-fish')).toHaveCount(0);
  await page.evaluate(() => localStorage.setItem("weapon", "fish"));
  await open(page);
  await expect(page.locator('#weapons [data-weapon="hand"]')).toHaveAttribute("aria-pressed", "true");
});

for (const [lang, name] of [
  ["ko", "손맛 기록"],
  ["en", "Smack log"],
])
  test(`the second tab is called ${name}`, async ({ page }) => {
    await page.goto(`/?lang=${lang}`);
    await expect(page.locator("#tab-hits")).toHaveText(name);
  });
