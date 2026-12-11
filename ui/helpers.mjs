import { test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

export const shots = new URL("shots", import.meta.url).pathname;

// E2E_SHOT=1: a small PNG (about 400 px wide) per test, in ui/shots. macOS sips does the scaling.
test.afterEach(async ({ page }, info) => {
  if (!process.env.E2E_SHOT) return;
  mkdirSync(shots, { recursive: true });
  const file = join(shots, `${info.title.replace(/\W+/g, "-")}.png`);
  await page.screenshot({ path: file });
  execFileSync("sips", ["--resampleWidth", "400", file], { stdio: "ignore" });
});

// The page of an app window of this size: its title bar takes 28 px.
export const resize = (page, w, h) => page.setViewportSize({ width: w, height: h - 28 });

// The app with its 3D character up.
export async function open(page, query = "") {
  await page.goto(`/?lang=ko${query}`);
  await page.waitForFunction(
    () => !!window.__stage?.show?.ch && document.querySelector("#stage").classList.contains("live"),
  );
}

// No transition or finite animation is still running.
export const settled = (page) =>
  page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== "running" || a.effect.getComputedTiming().endTime === Infinity),
  );

export const rectOf = (page, sel) =>
  page.evaluate((s) => {
    const r = document.querySelector(s).getBoundingClientRect();
    return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height };
  }, sel);
