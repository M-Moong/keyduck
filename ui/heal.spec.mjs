import { expect, test } from "@playwright/test";
import { open } from "./helpers.mjs";

const SPOTS = ["head", "forehead", "temple", "sideL", "sideR", "cheekL"];

const shown = (page) =>
  page.evaluate(() => ({
    drawn: window.__stage.show.marks.items.size,
    kept: window.__stage.show.marked.length,
  }));

test.beforeEach(async ({ page }) => {
  await open(page, "");
  await page.evaluate((spots) => {
    const marks = spots.map((spot) => ({ spot, kind: "plaster" }));
    localStorage.setItem(`wounds.${window.__stage.show.ch.id}`, JSON.stringify(marks));
    window.__stage.show.reload();
  }, SPOTS);
});

test("marks come off one by one, not all at the end", async ({ page }) => {
  await page.evaluate(() => window.__stage.treat(1, false, 5.2));
  await page.waitForTimeout(8000);
  const half = await shown(page);
  expect(half.kept).toBe(6);
  expect(half.drawn).toBeGreaterThan(0);
  expect(half.drawn).toBeLessThan(6);
  await expect.poll(() => shown(page), { timeout: 12000 }).toEqual({ drawn: 0, kept: 0 });
});

test("a treatment given up half way puts the marks back", async ({ page }) => {
  await page.evaluate(() => window.__stage.treat(1, false, 5.2));
  await page.waitForTimeout(8000);
  await page.evaluate(() => window.__stage.show.rage(0, null));
  await expect.poll(() => shown(page)).toEqual({ drawn: 6, kept: 6 });
});
