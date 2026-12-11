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
  expect(list).toEqual(["pet", "hand", "hammer", "cap", "fish", "plunger"]);
  // Someone who had the fist chosen gets the palm.
  await page.evaluate(() => localStorage.setItem("weapon", "fist"));
  await open(page);
  await expect(page.locator('#weapons [data-weapon="hand"]')).toHaveAttribute("aria-pressed", "true");
});
