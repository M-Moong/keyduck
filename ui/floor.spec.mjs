// The character over the desktop on the bottom edge of the screen: it stands, crouches and lands on that line.
import { expect, test } from "@playwright/test";
import { open } from "./helpers.mjs";

// How far the lowest solid pixel is above the screen's edge, in points, over the frames of one motion.
const gaps = (page, [id, bottom, from]) =>
  page.evaluate(
    ([id, bottom, from]) => {
      const { show } = window.__stage;
      const canvas = document.querySelector("#stage canvas");
      const copy = document.createElement("canvas");
      const x = copy.getContext("2d", { willReadFrequently: true });
      const low = () => {
        show.draw();
        [copy.width, copy.height] = [canvas.width, canvas.height];
        x.drawImage(canvas, 0, 0);
        const { data } = x.getImageData(0, 0, copy.width, copy.height);
        const box = canvas.getBoundingClientRect();
        // The shadows are fainter than this.
        for (let i = data.length - 1; i >= 0; i -= 4)
          if (data[i] > 200) return box.top + ((Math.floor(i / 4 / copy.width) + 1) * box.height) / copy.height;
        return 0;
      };
      show.mood.step = () => null;
      show.play(id, 1);
      show.alone = true;
      const out = [];
      // Stepped by hand, so no frame of its own comes in between; before `from` it still blends from the pose before.
      for (let i = 0; i < 80; i++) {
        show.fidNext = show.playNext = show.aloneAt = 1e9;
        show.step(1 / 30);
        if (show.id !== id) break;
        if (i >= from) out.push(innerHeight / 2 + bottom - low());
      }
      return out;
    },
    [id, bottom, from],
  );

for (const percent of [10, 50, 100]) {
  test(`at ${percent}%, with the bubble and the first-aid button, it stands and jumps off the bottom line`, async ({
    page,
  }) => {
    const size = 3.5 * percent;
    const bottom = Math.round(0.44 * size); // overlay.rs REACH
    await page.setViewportSize({ width: Math.max(size + 120, 440), height: Math.max(size + 180, 600) });
    await open(page, "&window=overlay");
    const room = { size, left: 700, right: 700, top: 700, bottom, walls: [false, false, false, true] };
    await expect(async () => {
      await page.evaluate((r) => window.__mock.emit("overlay-room", r), room);
      expect(await page.evaluate(() => document.documentElement.style.getPropertyValue("--box"))).toBe(`${size}px`);
    }).toPass();
    await page.evaluate(() => {
      window.__mock.emit("holder", "overlay");
      const marks = ["head", "forehead", "temple", "belly", "hip"].map((spot) => ({ spot, kind: "plaster" }));
      localStorage.setItem("wounds.duck", JSON.stringify(marks));
      window.__stage.show.reload();
    });
    await expect(page.locator("#kit")).toBeVisible();
    await expect(page.locator("#say")).toBeVisible();

    const close = Math.max(1.5, size / 100);
    for (const g of await gaps(page, ["glance", bottom, 40])) expect(Math.abs(g)).toBeLessThanOrEqual(close);

    const jump = await gaps(page, ["bounce", bottom, 3]);
    expect(Math.min(...jump)).toBeGreaterThanOrEqual(-close); // nothing goes past the edge as it crouches or lands
    expect(Math.max(...jump)).toBeGreaterThan(size * 0.05); // and it leaves the ground
    expect(Math.abs(jump.at(-1))).toBeLessThanOrEqual(close);
  });
}
