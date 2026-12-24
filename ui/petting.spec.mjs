import { expect, test } from "@playwright/test";
import { open } from "./helpers.mjs";

const marks = (page) =>
  page.evaluate(() => {
    const show = window.__stage.show;
    const id = show.ch.id;
    const kept = (k) => JSON.parse(localStorage.getItem(`${k}.${id}`) ?? "[]").length;
    return { marks: kept("wounds"), bruises: kept("bruises"), drawn: show.marks.items.size, swell: show.swell.level };
  });

const wear = (page, spots) =>
  page.evaluate((list) => {
    const id = window.__stage.show.ch.id;
    localStorage.setItem(`wounds.${id}`, JSON.stringify(list.map((spot) => ({ spot, kind: "plaster" }))));
    // Under the forehead's mark, which is the latest one.
    localStorage.setItem(`bruises.${id}`, JSON.stringify([{ p: [0, 1.15, 0.7], n: [0, 0, 1], level: 2 }]));
    localStorage.setItem(`swell.${id}`, JSON.stringify({ level: 2, at: Date.now(), dropped: false }));
    window.__stage.show.reload();
  }, spots);

// A real drag, to and fro over the character, for this long.
async function rub(page, ms) {
  const box = await page.locator("#stage").boundingBox();
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  const end = Date.now() + ms;
  for (let i = 0; Date.now() < end; i++) {
    await page.mouse.move(x + (i % 2 ? 25 : -25), y, { steps: 3 });
    await page.waitForTimeout(60);
  }
}

test("stroked for 8 seconds one mark comes off, for 16 two; a stop starts the count over", async ({ page }) => {
  test.setTimeout(90_000);
  await open(page);
  await wear(page, ["head", "cheekL", "forehead"]);
  await page.evaluate(() => (window.__stage.tool = "pet"));
  await rub(page, 100);
  await page.mouse.down();
  await rub(page, 5000);
  await page.waitForTimeout(1800); // held still: not counted, and long enough to start over
  await rub(page, 6000);
  expect(await marks(page)).toMatchObject({ marks: 3, drawn: 3 });
  await rub(page, 4000);
  expect(await marks(page)).toEqual({ marks: 2, bruises: 0, drawn: 2, swell: 2 });
  await rub(page, 9000); // 16 s of stroking, with a second to spare
  expect(await marks(page)).toMatchObject({ marks: 1, drawn: 1 });
  await page.mouse.up();
});

test("with the switch off the dashboard still offers a treatment, the character over the desktop does not", async ({
  page,
}) => {
  for (const [query, shown] of [
    ["&nocure", true],
    ["&nocure&window=overlay", false],
  ]) {
    await open(page, query);
    await wear(page, ["head", "forehead", "temple", "sideL", "sideR"]);
    await expect(page.locator("#kit")).toBeVisible({ visible: shown });
  }
});
