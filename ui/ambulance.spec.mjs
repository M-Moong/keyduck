import { expect, test } from "@playwright/test";
import { open } from "./helpers.mjs";

const wear = async (page, n) => {
  await page.evaluate((n) => {
    const list = window.__spots.slice(0, n).map((spot) => ({ spot, kind: "plaster" }));
    localStorage.setItem(`wounds.${window.__stage.show.ch.id}`, JSON.stringify(list));
  }, n);
  await page.reload();
  await page.waitForFunction(() => window.__stage?.show?.marked.length);
};

test("the kit has the character look after itself, never the same way twice, and then all marks are off", async ({
  page,
}) => {
  await open(page);
  let last;
  for (let i = 0; i < 4; i++) {
    await wear(page, 5);
    // The one before is remembered while the window is open.
    if (last !== undefined) await page.evaluate((care) => (window.__stage.lastCare = care), last);
    await page.click("#kit");
    await expect(page.locator("#kit")).toBeHidden();
    const care = await page.evaluate(() => window.__stage.previewing.care);
    expect(care).not.toBe(last);
    expect(await page.evaluate(() => window.__stage.show.marked.length)).toBe(5); // not before it is done
    await page.evaluate(() => (window.__stage.previewing.until = performance.now() + 500));
    await page.waitForFunction(() => !window.__stage.show.marked.length && !window.__stage.show.blown);
    last = care;
  }
});

test("the icons sit in the middle of the button", async ({ page }) => {
  await open(page);
  for (const [n, icon] of [
    [5, ".aid"],
    [10, ".van"],
  ]) {
    await wear(page, n);
    await expect(page.locator("#kit")).toBeVisible();
    const off = await page.evaluate((icon) => {
      const kit = document.querySelector("#kit");
      kit.style.animation = "none";
      const svg = kit.querySelector(icon);
      const px = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
      // What is painted, strokes included; the siren's glow is not part of the picture.
      const boxes = [...svg.querySelectorAll("path, rect, circle, ellipse")]
        .filter((el) => !el.closest(".beams"))
        .map((el) => {
          const r = el.getBoundingClientRect();
          const s = el.getAttribute("stroke") ? (parseFloat(getComputedStyle(el).strokeWidth) * px) / 2 : 0;
          return [r.left - s, r.top - s, r.right + s, r.bottom + s];
        });
      const edge = (i, f) => f(...boxes.map((b) => b[i]));
      const b = kit.getBoundingClientRect();
      return [
        (edge(0, Math.min) + edge(2, Math.max) - b.left - b.right) / 2,
        (edge(1, Math.min) + edge(3, Math.max) - b.top - b.bottom) / 2,
      ];
    }, icon);
    expect(Math.max(...off.map(Math.abs)), `${icon} is off by ${off}`).toBeLessThanOrEqual(1);
  }
});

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
