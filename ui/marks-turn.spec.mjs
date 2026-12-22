// Turning the character to its back and again to the front keeps the same marks in place: no moving, no pop-up again.
import { expect, test } from "@playwright/test";
import { open } from "./helpers.mjs";

const SIZES = [35, 105, 140, 190, 260, 350]; // overlay.rs
const emit = (page, event, payload) => page.evaluate(([e, p]) => window.__mock.emit(e, p), [event, payload]);

function turn() {
  const { show } = window.__stage;
  window.__stage.sleep();
  show.home();
  show.setCalm(true);
  const spots = ["head", "forehead", "belly", "hip", "handL", "tail"];
  const kinds = ["plaster", "bandage", "patch", "ice"];
  show.marked = spots.map((spot, i) => ({ spot, kind: kinds[i % 4] }));
  show.marks.set(show.marked);
  show.orbit = show.orbitTo = 0;
  const run = (s) => {
    for (let i = 0; i < s * 60; i++) {
      show.step(1 / 60);
      show.draw();
    }
  };
  run(2);
  const items = [...show.marks.items.values()];
  const ages = new Map(items.map((it) => [it, it.age]));
  const homes = new Map(items.map((it) => [it, it.away]));
  let reset = 0;
  let moved = 0;
  for (const to of [Math.PI, 0]) {
    show.orbit = show.orbitTo = to;
    for (let i = 0; i < 180; i++) {
      show.step(1 / 60);
      show.draw();
      for (const it of items) {
        if (it.away !== homes.get(it) || it.leave !== undefined) moved++;
        if (it.age < ages.get(it)) reset++;
        ages.set(it, it.age);
      }
    }
  }
  return { moved, reset, n: items.length };
}

for (const where of ["overlay", "dashboard"])
  test(`marks stay put when turned to the back and again to the front: ${where}`, async ({ page }) => {
    for (const size of where === "overlay" ? SIZES : [0]) {
      await page.setViewportSize(size ? { width: size + 130, height: size + 180 } : { width: 1100, height: 760 });
      await open(page, size ? "&window=overlay" : "");
      if (size) {
        await emit(page, "overlay-room", { size, left: 700, right: 700, top: 500, bottom: 500 });
        await emit(page, "holder", "overlay");
      }
      const r = await page.evaluate(turn);
      expect(r.n).toBeGreaterThan(0);
      expect(r, `${where} ${size}`).toMatchObject({ moved: 0, reset: 0 });
    }
  });
