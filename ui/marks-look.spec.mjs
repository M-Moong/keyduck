// How hurt it looks: marks at three degrees, at every size of the on-screen character and on the dashboard, from the front and the side.
import { expect, test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { open, shots } from "./helpers.mjs";

const SIZES = [35, 105, 140, 190, 260, 350]; // overlay.rs
const emit = (page, event, payload) => page.evaluate(([e, p]) => window.__mock.emit(e, p), [event, payload]);
const DEGREES = { light: 2, middle: 6, heavy: 11 };

// Puts n marks on the character (seen from the front, or from the side) and says how many are drawn.
function mark([n, side]) {
  const { show } = window.__stage;
  window.__stage.sleep();
  show.home();
  show.setCalm(true);
  const kinds = ["plaster", "bandage", "patch", "ice"];
  const spots = [
    "head",
    "forehead",
    "temple",
    "sideL",
    "sideR",
    "cheekL",
    "cheekR",
    "belly",
    "hip",
    "handL",
    "handR",
    "tail",
  ];
  show.marked = spots.slice(0, n).map((spot, i) => ({ spot, kind: kinds[i % 4] }));
  show.marks.set(show.marked);
  show.orbit = show.orbitTo = side ? 1.2 : 0;
  for (let i = 0; i < 120; i++) show.step(1 / 60);
  show.draw();
  return [...show.marks.items.values()].filter((it) => it.g.visible).length;
}

for (const where of ["overlay", "dashboard"])
  test(`marks of three degrees are drawn, all five sizes: ${where}`, async ({ page }) => {
    mkdirSync(shots, { recursive: true });
    for (const size of where === "overlay" ? SIZES : [0]) {
      await page.setViewportSize(size ? { width: size + 130, height: size + 180 } : { width: 1100, height: 760 });
      await open(page, size ? "&window=overlay" : "");
      if (size) {
        await emit(page, "overlay-room", { size, left: 700, right: 700, top: 500, bottom: 500 });
        await emit(page, "holder", "overlay");
      }
      for (const [name, n] of Object.entries(DEGREES))
        for (const view of ["front", "side"]) {
          const r = await page.evaluate(mark, [n, view === "side"]);
          expect(r, `${where} ${size} ${name} ${view}`).toBeGreaterThanOrEqual(view === "front" ? n : 1);
          if (process.env.E2E_SHOT) await page.waitForTimeout(1500); // the entrance fade
          if (process.env.E2E_SHOT)
            await page.screenshot({ path: `${shots}/marks-${where}-${size}-${name}-${view}.png` });
        }
    }
  });
