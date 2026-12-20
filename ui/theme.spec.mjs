// Screen mode. The app itself sets the windows' theme (e2e/specs/theme.e2e.mjs); here: the choice and the colors.
import { expect, test } from "@playwright/test";
import { open } from "./helpers.mjs";

const pressed = (page) => page.locator('[data-set-theme][aria-pressed="true"]');
const sheet = (page) =>
  page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--sheet").trim());

test("the screen mode follows the system until one is chosen, and every choice is saved", async ({ page }) => {
  await open(page, "&page=settings");
  await expect(pressed(page)).toHaveText("시스템 설정");
  for (const [theme, name] of [
    ["dark", "어둡게"],
    ["light", "밝게"],
    ["system", "시스템 설정"],
  ]) {
    await page.click(`[data-set-theme="${theme}"]`);
    await expect(pressed(page)).toHaveText(name);
    expect(await page.evaluate(() => window.__TAURI_INTERNALS__.invoke("get_settings").then((s) => s.theme))).toBe(
      theme,
    );
  }
});

test("the colors follow the window's theme as it changes", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await open(page);
  expect(await sheet(page)).toBe("#ffffff");
  await page.emulateMedia({ colorScheme: "dark" });
  expect(await sheet(page)).toBe("#15172a");
  await page.emulateMedia({ colorScheme: "light" });
  expect(await sheet(page)).toBe("#ffffff");
});
