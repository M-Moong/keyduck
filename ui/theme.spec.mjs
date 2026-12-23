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

for (const lang of ["ko", "en"]) {
  test(`the screen mode sits on one line, name left and choices right (${lang})`, async ({ page }) => {
    await page.goto(`/?lang=${lang}&page=settings`);
    await expect(page.locator('[data-set-theme="system"]')).toBeVisible();
    const row = await page.locator(".row-set:has([data-set-theme])").evaluate((row) => {
      const [r, name, seg] = [row, ...row.children].map((el) => el.getBoundingClientRect());
      const lines = [...row.querySelectorAll("span, button")].map((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return new Set([...range.getClientRects()].map((b) => Math.round(b.top))).size;
      });
      return { left: name.left - r.left, right: r.right - seg.right, lines: Math.max(...lines) };
    });
    expect(row.lines).toBe(1);
    expect(Math.abs(row.left - row.right)).toBeLessThan(1);
  });
}

for (const lang of ["ko", "en"])
  test(`the warning about cleared records is one line (${lang})`, async ({ page }) => {
    await page.goto(`/?lang=${lang}&page=settings`);
    await page.click("#stab-general");
    const hint = page.locator("#clear-hint");
    await expect(hint).toBeVisible();
    const lines = await hint.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return new Set([...range.getClientRects()].map((b) => Math.round(b.top))).size;
    });
    expect(lines).toBe(1);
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
