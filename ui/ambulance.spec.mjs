import { expect, test } from "@playwright/test";
import { open } from "./helpers.mjs";

test("from 10 marks the kit is an ambulance, and the doctor's visit takes everything off", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const spots = window.__spots.map((spot) => ({ spot, kind: "plaster" }));
    localStorage.setItem(`wounds.${window.__stage.show.ch.id}`, JSON.stringify(spots));
  });
  await page.reload();
  await expect(page.locator("#kit")).toHaveClass(/loud siren/);
  await page.click("#kit");
  await expect(page.locator("#kit")).toBeHidden();
  expect(await page.evaluate(() => window.__stage.show.marked.length)).toBe(12); // not before the visit is over
  // On to the treatment: the marks come off while the doctor is still there.
  await page.evaluate(() => (window.__stage.previewing.until = performance.now() + 3500));
  await page.waitForFunction(() => !window.__stage.show.marked.length);
  expect(await page.evaluate(() => window.__stage.show.blown)).toBe(true);
  await page.waitForFunction(() => !window.__stage.show.blown);
  expect(await page.evaluate(() => localStorage.getItem(`wounds.${window.__stage.show.ch.id}`))).toBe("[]");
});
