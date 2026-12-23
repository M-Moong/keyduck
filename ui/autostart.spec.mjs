import { expect, test } from "@playwright/test";
import { open } from "./helpers.mjs";

async function general(page, query = "") {
  await open(page, query);
  await page.click("#open-settings");
  await page.click("#stab-general");
}
const box = (page) => page.locator("#autostart");
const flip = (page) => page.locator("#autostart-row .switch").click();

test("open at login is off at first and follows the switch", async ({ page }) => {
  await general(page);
  await expect(box(page)).not.toBeChecked();
  expect(await page.evaluate(() => window.__mock.sent.filter(([c]) => c === "set_autostart"))).toEqual([]);
  await flip(page);
  await expect(box(page)).toBeChecked();
  await flip(page);
  await expect(box(page)).not.toBeChecked();
});

test("a change made in the system shows when the window gets focus again", async ({ page }) => {
  await general(page);
  await page.evaluate(() => {
    window.__mock.autostart.os = "on";
    window.dispatchEvent(new Event("focus"));
  });
  await expect(box(page)).toBeChecked();
  await page.evaluate(() => {
    window.__mock.autostart.os = "approval";
    window.dispatchEvent(new Event("focus"));
  });
  await expect(box(page)).not.toBeChecked();
  await page.click("#autostart-open");
  expect(await page.evaluate(() => window.__mock.sent.some(([c]) => c === "open_login_items"))).toBe(true);
});

test("a refused change puts the switch back and says so", async ({ page }) => {
  await general(page, "&autostartfail");
  await flip(page);
  await expect(page.locator("#autostart-note")).toHaveText("바꾸지 못했어요.");
  await expect(box(page)).not.toBeChecked();
});

test("the row is not shown where the system cannot do it", async ({ page }) => {
  await general(page, "&autostart=unsupported");
  await expect(page.locator("#autostart-row")).toBeHidden();
});
