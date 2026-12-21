// A keyboard down leaves no mark but swells the hands, five steps; a mouse down still marks. Slight swelling goes down
// with rest, steps 4 and 5 only with the ice treatment, and the settings can hide the treatment buttons.
import { expect, test } from "@playwright/test";
import { open, shots } from "./helpers.mjs";

const state = (page) =>
  page.evaluate(() => ({ marks: window.__stage.show.marked.length, swell: window.__stage.show.swell.level }));

const seed = (page, level, minutesAgo = 0) =>
  page.evaluate(
    ([level, ago]) => {
      const { show } = window.__stage;
      localStorage.setItem(
        `swell.${show.ch.id}`,
        JSON.stringify({ level, at: Date.now() - ago * 60_000, dropped: false }),
      );
      show.reload();
    },
    [level, minutesAgo],
  );

const keyboardDown = async (page) => {
  await page.evaluate(() => window.__mock.rage(100, { boom: false, care: 2 }));
  await page.waitForTimeout(2500);
  await page.evaluate(() => window.__mock.rage(0));
  await page.waitForTimeout(2500);
};

test("a keyboard down swells the hands one step and leaves no mark; the steps stay after a restart", async ({
  page,
}) => {
  await open(page);
  await keyboardDown(page);
  expect(await state(page)).toEqual({ marks: 0, swell: 1 });
  await keyboardDown(page);
  expect(await state(page)).toEqual({ marks: 0, swell: 2 });
  await page.evaluate(() => window.__stage.show.reload());
  expect((await state(page)).swell).toBe(2);
  await page.reload();
  await page.waitForFunction(() => !!window.__stage?.show?.ch);
  expect((await state(page)).swell).toBe(2);
});

test("a mouse down still leaves a mark and does not swell", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const { brawl } = window.__stage.show;
    brawl.hits.daze = brawl.hits.koAt - 1;
    const random = Math.random;
    Math.random = () => 0.999;
    brawl.strike("hand", 0, 0, 0, 0);
    Math.random = random;
  });
  await page.evaluate(() => window.__stage.show.brawl.strike("hand", 0, 0, 0, 0));
  expect(await state(page)).toEqual({ marks: 1, swell: 0 });
});

test("one step at a time down after a rest, only up to step 3, and not again before the next keyboard down", async ({
  page,
}) => {
  await open(page);
  await seed(page, 3, 29);
  await page.evaluate(() => window.__stage.show.settleSwell());
  expect((await state(page)).swell).toBe(3);
  await seed(page, 3, 31);
  await page.evaluate(() => window.__stage.show.settleSwell());
  expect((await state(page)).swell).toBe(2);
  await page.evaluate(() => window.__stage.show.settleSwell(Date.now() + 90 * 60_000));
  expect((await state(page)).swell).toBe(2);
  for (const level of [4, 5]) {
    await seed(page, level, 600);
    await page.evaluate(() => window.__stage.show.settleSwell());
    expect((await state(page)).swell).toBe(level);
  }
});

test("the hand button shows with a swelling and ice takes it away, the marks stay", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    localStorage.setItem(`wounds.${window.__stage.show.ch.id}`, JSON.stringify([{ spot: "head", kind: "plaster" }]));
    window.__stage.show.reload();
  });
  await expect(page.locator("#ice")).toBeHidden();
  await seed(page, 4);
  await expect(page.locator("#ice")).toBeVisible();
  await expect(page.locator("#ice")).toHaveClass(/loud/);
  await page.locator("#ice").click();
  await expect(page.locator("#ice")).toBeHidden();
  await expect.poll(() => state(page), { timeout: 30000 }).toEqual({ marks: 1, swell: 0 });
});

test("with the setting off no treatment button shows", async ({ page }) => {
  await open(page, "&nocure");
  await page.evaluate(() => {
    localStorage.setItem(
      `wounds.${window.__stage.show.ch.id}`,
      JSON.stringify(
        Array(5)
          .fill(0)
          .map((_, i) => ({ spot: window.__spots[i], kind: "plaster" })),
      ),
    );
    window.__stage.show.reload();
  });
  await seed(page, 5);
  await page.waitForTimeout(300);
  await expect(page.locator("#ice")).toBeHidden();
  await expect(page.locator("#kit")).toBeHidden();
  await page.evaluate(() => window.__mock.settings.show_cure);
});

// Pictures of the five steps on the dashboard, for the eye.
for (const char of ["duck", "dog", "cat"])
  test(`the five steps look different (${char})`, async ({ page }) => {
    await open(page, `&char=${char}`);
    for (let level = 1; level <= 5; level++) {
      await seed(page, level);
      await page.waitForTimeout(400);
      await page.locator("#stage").screenshot({ path: `${shots}/swell-${char}-${level}.png` });
    }
  });

// The smallest and the default size of the character over the desktop, typing: the steps must tell apart there too.
for (const [name, box] of [
  ["xsmall", 105],
  ["medium", 190],
])
  test(`the five steps tell apart on screen at ${name}`, async ({ page }) => {
    await page.setViewportSize({ width: box + 130, height: box + 180 });
    await open(page, "&window=overlay");
    await page.evaluate(
      (size) => window.__mock.emit("overlay-room", { size, left: 700, right: 700, top: 500, bottom: 500 }),
      box,
    );
    await page.evaluate(() => window.__mock.emit("holder", "overlay"));
    for (let level = 1; level <= 5; level++) {
      await seed(page, level);
      await page.evaluate(() => window.__mock.type(8));
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${shots}/swell-screen-${name}-${level}.png` });
    }
  });
