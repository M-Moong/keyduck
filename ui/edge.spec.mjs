// The character put against an edge of the screen (over the desktop).
import { expect, test } from "@playwright/test";
import { open, shots } from "./helpers.mjs";

const far = { size: 190, left: 700, right: 700, top: 500, bottom: 500, walls: [true, true, true, true] };
const emit = (page, event, payload) => page.evaluate(([e, p]) => window.__mock.emit(e, p), [event, payload]);
const motion = (page) => page.evaluate(() => window.__stage.show.id);
const at = async (page, edges) => emit(page, "overlay-room", { ...far, ...edges });

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 370 });
  await open(page, "&window=overlay");
  await expect(async () => {
    await at(page, {});
    expect(await page.evaluate(() => document.documentElement.style.getPropertyValue("--box"))).toBe("190px");
  }).toPass();
  await emit(page, "holder", "overlay");
});

test("each edge has its pose, and typing answers at once", async ({ page }) => {
  for (const [edges, pose] of [
    [{ left: 80 }, "wall"],
    [{ right: 80 }, "wall"],
    [{ top: 86 }, "hang"],
    [{ bottom: 84 }, "perch"],
    [{ bottom: 84, left: 80 }, "nook"],
    [{ bottom: 84, right: 80 }, "nook"],
    [{ top: 86, left: 80 }, "ceil"],
    [{ top: 86, right: 80 }, "ceil"],
  ]) {
    await at(page, edges);
    await expect.poll(() => motion(page)).toBe(pose);
    await at(page, {});
    await expect.poll(() => motion(page)).toBe("idle");
  }
  await at(page, { bottom: 84 });
  await expect.poll(() => motion(page)).toBe("perch");
  const typed = await page.evaluate(() => {
    window.__stage.show.keys(1, 1);
    return window.__stage.show.id;
  });
  expect(typed).not.toBe("perch");
});

test("a side that another display continues is no wall", async ({ page }) => {
  await at(page, { right: 80, walls: [true, false, true, true] });
  await page.waitForTimeout(400);
  expect(await motion(page)).toBe("idle");
});

test("knocked off the top, it falls and climbs back", async ({ page }) => {
  await at(page, { top: 86 });
  await expect.poll(() => motion(page)).toBe("hang");
  await page.evaluate(() => window.__stage.show.knockOff());
  expect(await motion(page)).toBe("drop");
  await expect.poll(() => motion(page), { timeout: 5000 }).toBe("hang");
});

test("thrown keycaps come back off the edge of the screen", async ({ page }) => {
  await at(page, { right: 80 });
  const far = await page.evaluate(async () => {
    const { show } = window.__stage;
    const { kb } = show;
    kb.fly(0, kb.keys[0].vel.clone().set(6, 2, 0), 5);
    let most = -9;
    for (let i = 0; i < 40; i++) {
      show.step(1 / 30);
      most = Math.max(most, kb.keys[0].o.position.x);
    }
    return { most, wall: kb.walls.right };
  });
  expect(far.most).toBeLessThanOrEqual(far.wall + 0.01);
});

test("the smallest character's bubble stays on screen with its tail on the character", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 285 });
  const texts = ["네?", "깃털 하나 안 빠졌거든요?", "오늘은 어제보다 훨씬 더 많이 두드렸네요, 조금 쉬어도 괜찮아요!"];
  for (const [name, edges] of [
    ["right", { right: 44, bottom: 46 }],
    ["left", { left: 44, bottom: 46 }],
    ["top-right", { right: 44, top: 47 }],
    ["middle", {}],
  ]) {
    await at(page, { size: 105, ...edges });
    for (const [i, text] of texts.entries()) {
      const b = await page.evaluate((t) => {
        const say = document.querySelector("#say");
        say.textContent = t;
        const r = say.getBoundingClientRect();
        const tail = r.left + parseFloat(getComputedStyle(say, "::after").left);
        return { l: r.left, r: r.right, tail };
      }, text);
      const label = `${name} ${text}`;
      expect(b.l, label).toBeGreaterThanOrEqual(160 - (edges.left ?? 160) + 5.9);
      expect(b.r, label).toBeLessThanOrEqual(160 + (edges.right ?? 160) - 5.9);
      expect(Math.abs(b.tail - 160), label).toBeLessThan(1);
      if (name === "middle") expect(Math.abs((b.l + b.r) / 2 - 160), label).toBeLessThan(1);
      if (process.env.E2E_SHOT) await page.screenshot({ path: `${shots}/bubble-${name}-${i}.png` });
    }
  }
});

test("hanging from the top, its hands hold the edge and its head is under it", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 285 });
  await at(page, { size: 105, top: 47 });
  await expect.poll(() => motion(page)).toBe("hang");
  await page.waitForTimeout(1200);
  for (let i = 0; i < 6; i++) {
    const [left, right, head] = await page.evaluate(() => {
      const { ch, c } = window.__stage.show;
      const edge = 0.9 + c.walls.top;
      const tip = (l) => l.t.clone().applyMatrix4(ch.bones[l.i]).y - edge;
      return [tip(ch.limbs.armL), tip(ch.limbs.armR), ch.headTop().y - edge];
    });
    expect(Math.abs(left)).toBeLessThan(0.1);
    expect(Math.abs(right)).toBeLessThan(0.1);
    expect(head).toBeLessThan(0);
    await page.waitForTimeout(300);
  }
});

// How the body is turned (radians, positive: the face to the right) once the pose has set in.
const facing = (page) =>
  page.evaluate(() => {
    const { show } = window.__stage;
    show.c.t = 2;
    show.aloneAt = Infinity; // it would get up by itself
    for (let i = 0; i < 45; i++) show.step(1 / 30);
    return show.pose.yaw;
  });

for (const [pose, edge] of [
  ["nook", { bottom: 84 }],
  ["ceil", { top: 86 }],
])
  test(`${pose}: side on in either corner, looking away from the wall`, async ({ page }) => {
    await at(page, { ...edge, right: 80 });
    await expect.poll(() => motion(page)).toBe(pose);
    expect(await facing(page)).toBeLessThan(-0.6);
    await at(page, { ...edge, left: 80 });
    await expect.poll(() => page.evaluate(() => window.__stage.show.c.m.v)).toBe(-1);
    expect(await facing(page)).toBeGreaterThan(0.6);
  });

test("knocked off an upper corner, it falls", async ({ page }) => {
  await at(page, { top: 86, right: 80 });
  await expect.poll(() => motion(page)).toBe("ceil");
  await page.evaluate(() => window.__stage.show.knockOff());
  expect(await motion(page)).toBe("drop");
  await expect.poll(() => motion(page), { timeout: 5000 }).toBe("ceil");
});

test("squeezed into a corner it dozes there instead of getting up to sleep", async ({ page }) => {
  await at(page, { bottom: 84, right: 80 });
  await expect.poll(() => motion(page)).toBe("nook");
  const after = await page.evaluate(() => {
    const { show } = window.__stage;
    for (let i = 0; i < (show.sleepAfter + 5) * 30; i++) show.step(1 / 30);
    return { id: show.id, eyes: show.pose.open };
  });
  expect(after.id).toBe("corner");
  expect(after.eyes).toBeLessThan(0.05);
  await page.evaluate(() => window.__stage.show.keys(1, 1));
  expect(await motion(page)).not.toBe("corner");
});

test("counting stopped, a character in a corner dozes after the pause's 10 seconds, not the 120 of waiting", async ({
  page,
}) => {
  await at(page, { bottom: 84, right: 80 });
  await expect.poll(() => motion(page)).toBe("nook");
  const dozes = (seconds) =>
    page.evaluate((n) => {
      const { show } = window.__stage;
      show.sleepAfter = 120; // as over the desktop
      for (let i = 0; i < n * 30; i++) show.step(1 / 30);
      return { id: show.id, dozing: show.dozing };
    }, seconds);
  expect(await dozes(12)).toEqual({ id: "nook", dozing: false }); // counting: it waits for the 120 seconds
  await page.evaluate(() => window.__stage.setRunning(false));
  expect((await dozes(1)).id).toBe("nook"); // a pause pose does not replace the edge
  expect((await dozes(12)).dozing).toBe(true);
});

const ALONE = ["stroll", "glance", "reach", "bounce", "balance", "pluck", "slide", "slot"];
const run = (page, seconds, wake) =>
  page.evaluate(
    ([n, s]) => {
      const { show } = window.__stage;
      const seen = { ids: [], xs: [], after: null };
      for (let i = 0; i < n * 30; i++) {
        show.step(1 / 30);
        if (seen.ids.at(-1) !== show.id) seen.ids.push(show.id);
        if (show.id === "stroll" && show.age > 0.5) seen.xs.push(show.pose.x);
        if (s && !seen.after && show.id === "stroll" && show.age > 2) {
          show.keys(1, 1);
          seen.after = show.id;
        }
      }
      return seen;
    },
    [seconds, wake],
  );

test("left alone at an edge it walks about inside the window, does other things, and goes back to the edge pose", async ({
  page,
}) => {
  await at(page, { left: 80 });
  await expect.poll(() => motion(page)).toBe("wall");
  const limit = await page.evaluate(() => {
    const { show } = window.__stage;
    window.__stage.sleep(); // the clock is ours
    show.fidNext = Infinity;
    show.sleepAfter = Infinity;
    show.setCalm(false);
    const f = show.frame;
    return (f.width / 2) * (3.5 / f.box.width) - 1; // half the window in world units, less the character's half
  });
  const seen = await run(page, 400);
  const ids = new Set(seen.ids);
  expect(ids.has("stroll"), seen.ids.join()).toBe(true);
  expect(ALONE.filter((id) => ids.has(id)).length).toBeGreaterThanOrEqual(3);
  // Never out of the window, nor past the screen's edge (80 px of 190 is 1.47 on the left).
  expect(Math.max(...seen.xs)).toBeLessThanOrEqual(limit);
  expect(Math.min(...seen.xs)).toBeGreaterThanOrEqual(-(1.47 - 0.4));
  // Each one ends back at the pose of the edge.
  seen.ids.forEach((id, i) => ALONE.includes(id) && expect(["wall", "idle"]).toContain(seen.ids[i + 1] ?? "wall"));
  expect(await motion(page)).toMatch(/wall|stroll|glance|reach|bounce|balance|pluck|slide|slot|idle/);
});

test("a key stops what it does by itself at once, and it does nothing by itself asleep", async ({ page }) => {
  await at(page, { bottom: 84 });
  await expect.poll(() => motion(page)).toBe("perch");
  await page.evaluate(() => {
    window.__stage.sleep();
    window.__stage.show.fidNext = Infinity;
    window.__stage.show.setCalm(false);
  });
  // Keys while it walks: it is not "stroll" any more the very next frame.
  const seen = await page.evaluate(() => {
    const { show } = window.__stage;
    for (let i = 0; i < 30 * 200 && show.id !== "stroll"; i++) show.step(1 / 30);
    const walked = show.id;
    show.keys(1, 1);
    return [walked, show.id];
  });
  expect(seen[0]).toBe("stroll");
  expect(seen[1]).not.toBe("stroll");
  // Asleep for good: nothing by itself over a long time.
  const slept = await page.evaluate(() => {
    const { show } = window.__stage;
    show.stir(0);
    show.sleepAfter = 5;
    const ids = new Set();
    for (let i = 0; i < 30 * 300; i++) {
      show.step(1 / 30);
      if (i > 30 * 60) ids.add(show.id);
    }
    return [...ids];
  });
  expect(slept).toEqual(slept.filter((id) => !["stroll", "glance", "reach", "bounce"].includes(id)));
});
