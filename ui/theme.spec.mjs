// Screen mode. The app itself sets the windows' theme (e2e/specs/theme.e2e.mjs); here: the choice and the colors.
import { expect, test } from "@playwright/test";
import { open } from "./helpers.mjs";

const pressed = (page) => page.locator('[data-set-theme][aria-pressed="true"]');
const token = (page, sel, name = "--sheet") =>
  page.evaluate(([s, n]) => getComputedStyle(document.querySelector(s)).getPropertyValue(n).trim(), [sel, name]);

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

const TEXT_SIDE = [".sheet", "#settings", "#open-settings"];

test("the colors follow the window's theme as it changes", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await open(page);
  expect(await token(page, ".sheet")).toBe("#ffffff");
  await page.emulateMedia({ colorScheme: "dark" });
  for (const sel of TEXT_SIDE) expect(await token(page, sel)).toBe("#32303f");
  expect(await token(page, ".scene", "--mint")).toBe("#35286b"); // the stage keeps its violet
  await page.emulateMedia({ colorScheme: "light" });
  expect(await token(page, ".sheet")).toBe("#ffffff");
});

test("a dark sheet picked in the dev panel turns the screen dark and colors the text side only", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await open(page);
  for (const [key, color] of [
    ["b1", "#47264a"],
    ["b2", "#efe8fb"],
    ["b3", "#58459f"],
    ["b4", "#32303f"],
  ]) {
    await page.click(`#devpanel [data-pick="${key}"]`);
    for (const sel of TEXT_SIDE) expect(await token(page, sel), `${key} ${sel}`).toBe(color);
    expect(await token(page, ".scene", "--mint")).toBe("#35286b");
    await expect(page.locator("#devpanel [data-pick][aria-pressed='true']")).toHaveText(key.toUpperCase());
  }
  // The mock cannot turn the window dark as the app does; what the app is asked for is the setting.
  await expect(pressed(page)).toHaveText("어둡게");
  expect(await page.evaluate(() => window.__TAURI_INTERNALS__.invoke("get_settings").then((s) => s.theme))).toBe(
    "dark",
  );
});
