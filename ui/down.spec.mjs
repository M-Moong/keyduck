// Going down and getting up: one fall leaves one wound, twelve keep it down, and the revive button brings it back.
import { expect, test } from "@playwright/test";
import { open } from "./helpers.mjs";

const state = (page) =>
  page.evaluate(() => {
    const { show } = window.__stage;
    return { kept: show.marked.length, hidden: show.fresh ? 1 : 0, id: show.id };
  });

async function wear(page, count) {
  await page.evaluate((n) => {
    const marks = window.__spots.slice(0, n).map((spot) => ({ spot, kind: "plaster" }));
    localStorage.setItem(`wounds.${window.__stage.show.ch.id}`, JSON.stringify(marks));
    window.__stage.show.reload();
  }, count);
}

// The dizziness is one blow short of a KO, and the dice never let it dodge.
const knockOut = (page) =>
  page.evaluate(() => {
    const { brawl } = window.__stage.show;
    brawl.hits.daze = brawl.hits.koAt - 1;
    const random = Math.random;
    Math.random = () => 0.999;
    brawl.strike("hand", 0, 0, 0, 0);
    Math.random = random;
  });

const poke = (page) => page.evaluate(() => window.__stage.show.brawl.strike("hand", 0, 0, 0, 0));
const hits = (page) => page.evaluate(async () => (await window.__TAURI_INTERNALS__.invoke("get_hits")).today);
const held = (page) =>
  page.evaluate(() => window.__mock.sent.filter(([cmd]) => cmd === "hold_rage").map(([, a]) => a.on));

test("the warning leaves no wound, a keyboard fall leaves one, shown as it gets up", async ({ page }) => {
  await open(page);
  await page.evaluate(() => window.__mock.rage(90));
  expect(await state(page)).toMatchObject({ kept: 0 });

  await page.evaluate(() => window.__mock.rage(100, { boom: false, care: 2 }));
  await page.waitForTimeout(3000);
  expect(await state(page)).toEqual({ kept: 1, hidden: 1, id: "blown" });
  await expect(page.locator("#kit")).toBeHidden();

  await page.evaluate(() => window.__mock.rage(0));
  await page.evaluate(() => window.__mock.type(5)); // typing does not cut the getting up short
  await page.waitForTimeout(200);
  expect(await state(page)).toEqual({ kept: 1, hidden: 1, id: "getup" });
  await expect.poll(() => state(page)).toMatchObject({ kept: 1, hidden: 0 });
  await page.waitForTimeout(2500);
  expect(await page.evaluate(() => window.__stage.treating)).toBe(false); // it does not look after itself
  expect((await state(page)).kept).toBe(1);
});

test("a knockout by the mouse leaves one wound, however often it is poked", async ({ page }) => {
  await open(page);
  await knockOut(page);
  await poke(page);
  await poke(page);
  expect(await state(page)).toEqual({ kept: 1, hidden: 1, id: "down" });
  await expect.poll(() => state(page), { timeout: 15_000 }).toMatchObject({ kept: 1, hidden: 0 });
});

test("petted up early, it still has its one wound", async ({ page }) => {
  await open(page);
  await knockOut(page);
  await expect.poll(() => state(page)).toMatchObject({ id: "down" }); // the blow has landed
  await page.evaluate(() => window.__stage.show.brawl.touching(true, { x: 0, y: 0.5 }, 1 / 60));
  await expect.poll(() => state(page)).toMatchObject({ kept: 1, hidden: 0 });
  expect((await state(page)).id).not.toBe("down");
});

for (const [count, name, label] of [
  [5, "kit", "치료하기"],
  [10, "ambulance", "병원가기"],
  [12, "revive", "부활시키기"],
])
  test(`${count} wounds bring the ${name} button`, async ({ page }) => {
    await open(page);
    await wear(page, count);
    await page.evaluate(() => window.__mock.type(1));
    await page.evaluate(() => window.__stage.onReport({ type: "stroked" }));
    const kit = page.locator("#kit");
    await expect(kit).toBeVisible();
    await expect(kit).toHaveAttribute("data-i18n-label", name);
    await expect(kit).toHaveAttribute("aria-label", label);
  });

test("the revive button is called Revive in English", async ({ page }) => {
  await open(page);
  await wear(page, 12);
  await page.goto("/?lang=en");
  await expect(page.locator("#kit")).toHaveAttribute("aria-label", "Revive");
});

for (const how of ["mouse", "keyboard"])
  test(`the twelfth wound by ${how} keeps it down until it is revived`, async ({ page }) => {
    await open(page);
    await wear(page, 11);
    if (how === "mouse") await knockOut(page);
    else {
      await page.evaluate(() => window.__mock.rage(100, { boom: true, care: 0 }));
      await page.waitForTimeout(500);
      await page.evaluate(() => window.__mock.rage(0));
    }
    await expect.poll(() => state(page), { timeout: 15_000 }).toEqual({ kept: 12, hidden: 0, id: "gone" });
    await expect(page.locator("#kit")).toHaveClass(/revive/);
    expect((await held(page)).at(-1)).toBe(true); // the gauge is told to wait

    await page.evaluate(() => window.__mock.type(20));
    await page.evaluate(() => window.__stage.show.brawl.touching(true, { x: 0, y: 0.5 }, 1 / 60));
    const before = (await hits(page)).hit ?? 0;
    await poke(page);
    await page.waitForTimeout(500);
    expect((await state(page)).id).toBe("gone");
    await expect.poll(async () => (await hits(page)).hit).toBe(before + 1); // counted all the same
  });

test("still down after a restart, each character for itself", async ({ page }) => {
  await open(page);
  await wear(page, 12);
  await open(page, "&char=dog");
  expect(await state(page)).toMatchObject({ kept: 0, id: "idle" });
  await expect(page.locator("#kit")).toBeHidden();
  await open(page);
  expect(await state(page)).toMatchObject({ kept: 12, id: "gone" });
  await expect(page.locator("#kit")).toHaveClass(/revive/);
});

test("reviving takes every wound off and is counted as a treatment", async ({ page }) => {
  await open(page);
  await wear(page, 12);
  await page.evaluate(() => window.__stage.onReport({ type: "stroked" }));
  await page.locator("#kit").dispatchEvent("click");
  await page.waitForTimeout(2000);
  expect((await state(page)).kept).toBe(12); // not before the light has done its work
  await expect.poll(() => state(page), { timeout: 15_000 }).toMatchObject({ kept: 0, id: "idle" });
  await expect.poll(async () => (await hits(page)).healed).toBe(1);
  await expect(page.locator("#kit")).toBeHidden();
  expect((await held(page)).at(-1)).toBe(false);
});

test("a revival cut off half way leaves every wound", async ({ page }) => {
  await open(page);
  await wear(page, 12);
  await page.evaluate(() => window.__stage.revive());
  await page.waitForTimeout(5000);
  await page.evaluate(() => window.__stage.show.rage(0, null));
  await expect.poll(() => state(page)).toMatchObject({ kept: 12, id: "gone" });
  expect(await page.evaluate(() => window.__stage.show.marks.items.size)).toBe(12);
});
