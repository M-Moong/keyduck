// An arm in front of the body shades the body under and around it (a soft contact shadow); arms held out to the sides leave none.
import { expect, test } from "@playwright/test";
import { open, shots } from "./helpers.mjs";

const shade = (page, id) =>
  page.evaluate(async (m) => {
    window.__stage.show.play(m);
    window.__stage.wake();
    await new Promise((r) => setTimeout(r, 2000));
    return window.__stage.show.ch.u.uAK.value.toArray().slice(0, 2);
  }, id);

for (const char of ["duck", "dog", "cat"])
  test(`arms in front shade the body, arms out do not (${char})`, async ({ page }) => {
    await open(page, `&char=${char}`);
    for (const id of ["rest", "phone", "pluck"]) {
      const [l, r] = await shade(page, id);
      expect(Math.min(l, r), id).toBeGreaterThan(0.9);
      await page.locator("#stage").screenshot({ path: `${shots}/arm-shade-${char}-${id}.png` });
    }
    for (const id of ["idle", "carry"]) expect(await shade(page, id), id).toEqual([0, 0]);
  });
