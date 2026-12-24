// The character over the desktop with nothing to do: what it does against a side, and looking at the window in front.
import { expect, test } from "@playwright/test";
import { open } from "./helpers.mjs";

const ASIDE = ["lookAbout", "lookUp", "kick", "leanStretch", "peer", "hug", "knock", "reseat"];
const far = { size: 190, left: 700, right: 700, top: 500, bottom: 500, walls: [true, true, true, true] };
const emit = (page, event, payload) => page.evaluate(([e, p]) => window.__mock.emit(e, p), [event, payload]);
const motion = (page) => page.evaluate(() => window.__stage.show.id);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 440, height: 600 });
  await open(page, "&window=overlay");
  await expect(async () => {
    await emit(page, "overlay-room", far);
    expect(await page.evaluate(() => document.documentElement.style.getPropertyValue("--box"))).toBe("190px");
  }).toPass();
  await emit(page, "holder", "overlay");
});

// What it gets up to by itself in this many seconds of the scene, stepped at once, from a freshly shuffled bag.
// Sleep is put off: a whole round of the bag takes longer than it stays awake.
const run = (page, seconds) =>
  page.evaluate((s) => {
    const { show } = window.__stage;
    show.sideBags = {};
    show.sleepAfter = 1e9;
    const done = [];
    let reach = 0; // how far from its place it got, in the scene's units
    const seen = new Set();
    let was = show.alone;
    for (let i = 0; i < s * 30; i++) {
      show.step(1 / 30);
      seen.add(show.id);
      reach = Math.max(reach, Math.abs(show.pose.x));
      if (show.alone && !was) done.push({ id: show.id, at: i / 30 });
      was = show.alone;
    }
    return { done, seen: [...seen], reach };
  }, seconds);

for (const [name, edges] of [
  ["lower left corner", { left: 80, bottom: 84 }],
  ["lower right corner", { right: 80, bottom: 84 }],
  ["left side", { left: 80 }],
  ["right side", { right: 80 }],
]) {
  test(`in the ${name} it keeps changing what it does`, async ({ page }) => {
    await emit(page, "overlay-room", { ...far, ...edges });
    const base = edges.bottom ? "nook" : "wall";
    await expect.poll(() => motion(page)).toBe(base);
    const { done, seen, reach } = await run(page, 540);
    const early = new Set(done.filter((d) => d.at < 220).map((d) => d.id));
    expect(early.size).toBeGreaterThanOrEqual(5);
    // Every other one is a game with the wall (wall-play.spec). One round of the rest: at a side the games with the
    // keyboard are in it too, in a corner they are not.
    const rest = done.map((d) => d.id).filter((id) => !id.startsWith("wall"));
    const round = rest.slice(0, base === "wall" ? 15 : 11);
    expect(ASIDE.filter((id) => !round.includes(id))).toEqual([]);
    expect(seen).toContain(base); // and sits back down
    expect(reach).toBeLessThan(2.5); // never off to the other side of the screen, out of the window
  });
}

test("typing cuts a thing done at the side short", async ({ page }) => {
  await emit(page, "overlay-room", { ...far, right: 80 });
  await expect.poll(() => motion(page)).toBe("wall");
  const after = await page.evaluate(() => {
    const { show } = window.__stage;
    show.play("hug", 1);
    show.alone = true;
    show.keys(1, 1);
    return show.id;
  });
  expect(after).not.toBe("hug");
});

// Where the head and eyes are after two seconds.
const face = (page) =>
  page.evaluate(() => {
    const { show } = window.__stage;
    for (let i = 0; i < 60; i++) {
      show.fidNext = show.playNext = 1e9;
      show.watchNext = show.now + 9; // the glances away are checked below
      show.step(1 / 30);
    }
    return { x: show.pose.lx, y: show.pose.ly, head: show.pose.tw };
  });

test("it turns head and eyes to the window in front, looks away now and then, and comes back", async ({ page }) => {
  await emit(page, "overlay-front", [-900, -600]); // up and to the left, as on a second display
  const left = await face(page);
  expect(left.x).toBeLessThan(-0.3);
  expect(left.head).toBeLessThan(-0.3);
  expect(left.y).toBeGreaterThan(0.4);
  await emit(page, "overlay-front", [900, 0]);
  const right = await face(page);
  expect(right.x).toBeGreaterThan(0.3);
  expect(right.head).toBeGreaterThan(0.3);

  const watching = await page.evaluate(() => {
    const { show } = window.__stage;
    const out = [];
    for (let i = 0; i < 60 * 30; i++) {
      show.step(1 / 30);
      if (out.at(-1) !== show.watching) out.push(show.watching);
    }
    return out;
  });
  expect(watching.filter(Boolean).length).toBeGreaterThan(1);
  expect(watching).toContain(false);

  // No window in front: it looks about as before.
  await emit(page, "overlay-front", null);
  expect(await page.evaluate(() => [window.__stage.show.front, window.__stage.show.watching])).toEqual([null, false]);
});
