// What the character does while there is nothing to do: games with the keyboard, and the ways it goes to sleep.
import { expect, test } from "@playwright/test";
import { open } from "./helpers.mjs";

const PLAYS = ["balance", "pluck", "slide", "slot"];

test.beforeEach(async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    window.__stage.sleep(); // the clock is ours
    window.__run = (seconds, each = () => {}) => {
      for (let i = 0; i < seconds * 30; i++) {
        window.__stage.show.step(1 / 30);
        each(window.__stage.show);
      }
    };
    const { show } = window.__stage;
    show.fidNext = Infinity;
    show.setCalm(false);
    show.play("idle");
  });
});

test("left alone it plays with the keyboard, every game in turn, and comes back from each", async ({ page }) => {
  const seen = await page.evaluate(() => {
    const ids = [];
    const { show } = window.__stage;
    show.sleepAfter = Infinity;
    window.__run(110, (s) => ids.at(-1) !== s.id && ids.push(s.id));
    return ids;
  });
  expect([...new Set(seen.filter((id) => id !== "idle"))].sort()).toEqual(PLAYS);
  seen.forEach((id, i) => i && expect(id === "idle" || seen[i - 1] === "idle", seen.join()).toBe(true));
});

test("playing does not keep it awake, and a key wakes it from any of the sleeps", async ({ page }) => {
  for (const [pick, sleep] of [
    [0, "sleep"],
    [0.5, "mask"],
    [0.9, "pillow"],
  ]) {
    const out = await page.evaluate((r) => {
      const { show } = window.__stage;
      const random = Math.random;
      show.play("idle");
      show.sleepAfter = 22;
      Math.random = () => r;
      let id;
      try {
        window.__run(40, (s) => (id ??= ["sleep", "mask", "pillow"].includes(s.id) ? s.id : undefined));
      } finally {
        Math.random = random;
      }
      const slept = show.id;
      show.stir(0);
      return [id, slept, show.id];
    }, pick);
    expect(out).toEqual([sleep, sleep, "idle"]);
  }
});

test("a key in the middle of a game puts the keyboard, its keys and the character back as they were", async ({
  page,
}) => {
  for (const [id, at] of [
    ["slot", 5],
    ["slide", 2.5],
    ["pluck", 3],
    ["balance", 4],
  ]) {
    const out = await page.evaluate(
      ([id, at]) => {
        const { show } = window.__stage;
        show.play(id);
        window.__run(at);
        show.keys(1, 1);
        window.__run(1.5);
        return {
          id: show.id,
          ks: show.pose.ks,
          size: show.pose.size,
          held: show.kb.keys.filter((k) => k.mode === 3).length,
        };
      },
      [id, at],
    );
    expect(out.id, id).not.toBe(id);
    expect(out.ks, id).toBeCloseTo(1, 1);
    expect(out.size, id).toBeCloseTo(1, 1);
    expect(out.held, id).toBe(0);
  }
});

test("as a key of the big keyboard it is the size of one", async ({ page }) => {
  const out = await page.evaluate(() => {
    const { show } = window.__stage;
    show.play("slot");
    window.__run(5);
    return { ks: show.pose.ks, size: show.pose.size, scale: show.ch.root.scale.x };
  });
  expect(out.ks).toBeGreaterThan(1.5);
  expect(out.scale).toBeLessThan(0.32);
});

test("with reduced motion it neither plays nor picks a special way to sleep", async ({ page }) => {
  const seen = await page.evaluate(() => {
    const { show } = window.__stage;
    show.setCalm(true);
    show.play("idle");
    show.sleepAfter = 22;
    const ids = new Set();
    window.__run(60, (s) => ids.add(s.id));
    return [...ids].sort();
  });
  expect(seen).toEqual(["idle", "sleep"]);
});
