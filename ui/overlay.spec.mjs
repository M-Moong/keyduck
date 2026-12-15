// The character over the desktop: the page of the "overlay" window, and the hand-over with the dashboard.
import { expect, test } from "@playwright/test";
import { open, rectOf } from "./helpers.mjs";

const SIZE = { width: 320, height: 370 }; // the window at the medium size (overlay.rs)
const MID = { x: 160, y: 185 };
const roomy = { size: 190, left: 700, right: 700, top: 500, bottom: 500 };

const emit = (page, event, payload) => page.evaluate(([e, p]) => window.__mock.emit(e, p), [event, payload]);
const sent = (page, cmd) => page.evaluate((c) => window.__mock.sent.filter(([x]) => x === c).map(([, a]) => a), cmd);
const motion = (page) => page.evaluate(() => window.__stage.show.id);

async function overlay(page, query = "") {
  await page.setViewportSize(SIZE);
  await open(page, `&window=overlay${query}`);
  // Its listeners are up once it follows a room.
  await expect(async () => {
    await emit(page, "overlay-room", roomy);
    expect(await page.evaluate(() => document.documentElement.style.getPropertyValue("--box"))).toBe("190px");
  }).toPass();
  await emit(page, "holder", "overlay");
}

test("only the character, its bubble and the first-aid button are there", async ({ page }) => {
  await overlay(page);
  for (const sel of [".topbar", ".controls", ".sheet", "#weapons"]) await expect(page.locator(sel)).toBeHidden();
  await expect(page.locator("#say")).toBeVisible();
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
});

test("clicks are caught on the character only", async ({ page }) => {
  await overlay(page);
  await emit(page, "overlay-cursor", [6, 6]);
  expect(await sent(page, "overlay_hit")).toEqual([]);
  await emit(page, "overlay-cursor", [MID.x, MID.y]);
  expect(await sent(page, "overlay_hit")).toEqual([{ solid: true }]);
  await emit(page, "overlay-cursor", [300, 355]);
  expect(await sent(page, "overlay_hit")).toEqual([{ solid: true }, { solid: false }]);
});

test("the bubble and the button turn to the side with room, and the character stays", async ({ page }) => {
  await overlay(page);
  const stage = await rectOf(page, "#stage");
  const layout = async (room) => {
    await emit(page, "overlay-room", { ...roomy, ...room });
    return {
      say: await rectOf(page, ".say span"),
      kit: await rectOf(page, "#kit"),
      stage: await rectOf(page, "#stage"),
    };
  };
  // Five marks, and the first-aid kit shows up.
  await page.evaluate(() => {
    const marks = ["head", "forehead", "temple", "belly", "hip"].map((spot) => ({ spot, kind: "plaster" }));
    localStorage.setItem("wounds.duck", JSON.stringify(marks));
    window.__stage.show.reload();
  });
  await expect(page.locator("#kit")).toBeVisible();

  const usual = await layout({});
  expect(usual.say.b).toBeLessThanOrEqual(stage.t);
  expect(usual.kit.l).toBeGreaterThanOrEqual(stage.r);

  const top = await layout({ top: 95 });
  expect(top.say.t).toBeGreaterThanOrEqual(stage.b);
  expect(top.stage).toEqual(stage);

  // 95 pt from the right edge: the window's last 65 px are off the screen.
  const right = await layout({ right: 95 });
  expect(right.say.r).toBeLessThanOrEqual(SIZE.width - 65);
  expect(right.kit.r).toBeLessThanOrEqual(stage.l);
  expect(right.stage).toEqual(stage);

  const left = await layout({ left: 95 });
  expect(left.say.l).toBeGreaterThanOrEqual(65);
  expect(left.kit.l).toBeGreaterThanOrEqual(stage.r);
});

test("the three sizes frame the character in a smaller or larger box", async ({ page }) => {
  await overlay(page);
  for (const [size, window] of [
    [140, { width: 320, height: 320 }],
    [260, { width: 380, height: 440 }],
  ]) {
    await page.setViewportSize(window);
    await emit(page, "overlay-room", { ...roomy, size });
    expect((await rectOf(page, "#stage")).w).toBe(size);
    const canvas = await rectOf(page, "#stage > canvas");
    expect([canvas.l, canvas.t, canvas.w, canvas.h]).toEqual([0, 0, window.width, window.height]);
  }
});

test("a short press hits, a drag picks it up", async ({ page }) => {
  await overlay(page);
  await page.mouse.click(MID.x, MID.y);
  await expect.poll(async () => (await page.evaluate(() => window.__stage.show.brawl.busy)) || false).toBe(true);
  expect(await sent(page, "overlay_drag")).toEqual([]);

  await page.mouse.move(MID.x, MID.y);
  await page.mouse.down();
  await page.mouse.move(MID.x + 3, MID.y);
  expect(await sent(page, "overlay_drag")).toEqual([]);
  await page.mouse.move(MID.x + 30, MID.y + 10);
  await expect.poll(() => motion(page)).toBe("held");
  await page.evaluate(() => window.__mock.type(5));
  expect(await motion(page)).toBe("held");
  await page.mouse.up();
  expect(await sent(page, "overlay_drag")).toEqual([{ on: true }, { on: false }]);
  expect(await motion(page)).not.toBe("held");
});

test("a right click opens the menu", async ({ page }) => {
  await overlay(page);
  await page.mouse.click(MID.x, MID.y, { button: "right" });
  expect(await sent(page, "overlay_menu")).toHaveLength(1);
  const [{ tools, tool }] = await sent(page, "overlay_menu");
  expect(tools.map(([id]) => id)).toEqual(["hand", "hammer", "cap", "fish", "plunger", "pet"]);
  expect(tool).toBe("hand");
  // What the menu picks is what the dashboard's picker holds.
  await emit(page, "tool", "fish");
  await expect(page.locator('#weapons [data-weapon="fish"]')).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => [localStorage.getItem("weapon"), window.__stage.tool])).toEqual(["fish", "fish"]);
  await page.mouse.click(MID.x, MID.y, { button: "right" });
  expect((await sent(page, "overlay_menu"))[1].tool).toBe("fish");
});

test("the dashboard gives the character up with what happened to it", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    localStorage.setItem("wounds.duck", JSON.stringify([{ spot: "head", kind: "plaster" }]));
    const { show } = window.__stage;
    show.reload();
    show.brawl.hits.daze = 1000;
    show.brawl.strike("hand", 0, 0, 0, 0);
  });
  await emit(page, "holder", "overlay");
  const [handed] = await sent(page, "handoff");
  expect(handed.to).toBe("overlay");
  expect(handed.stage.show.marked).toHaveLength(1);

  // Away, a blow-up leaves no mark here: that is for the window the character is on.
  await page.evaluate(() => window.__mock.rage(100, { boom: true, care: 0 }));
  expect(await page.evaluate(() => window.__stage.show.marked.length)).toBe(1);
});

test("the overlay carries on with what was handed to it", async ({ page }) => {
  await overlay(page);
  await emit(page, "holder", "main");
  await emit(page, "holder", "overlay");
  const state = await page.evaluate(() => window.__stage.snapshot());
  state.show.marked = [{ spot: "belly", kind: "plaster" }];
  state.show.brawl.hits = { ...state.show.brawl.hits, down: 8, grudge: 15 };
  state.show.hurt = { id: "down", age: 2 };
  await emit(page, "handoff", { to: "overlay", stage: state, page: { milestone: null } });
  expect(await motion(page)).toBe("down");
  expect(await page.evaluate(() => window.__stage.show.brawl.hits.down)).toBe(true);
  expect(await page.evaluate(() => window.__stage.show.marked)).toEqual(state.show.marked);
});

test("it dozes with far fewer frames, and a key wakes it", async ({ page }) => {
  await overlay(page);
  await page.evaluate(() => {
    const { show } = window.__stage;
    show.sleepAfter = 0.3;
    const draw = show.draw.bind(show);
    window.__frames = 0;
    show.draw = () => (window.__frames++, draw());
  });
  await expect.poll(() => page.evaluate(() => window.__stage.show.dozing), { timeout: 20_000 }).toBe(true);
  const frames = async (ms) => {
    await page.evaluate(() => (window.__frames = 0));
    await page.waitForTimeout(ms);
    return page.evaluate(() => window.__frames);
  };
  await page.waitForTimeout(800);
  expect(await frames(1000)).toBeLessThanOrEqual(7);
  await page.evaluate(() => window.__mock.type(3));
  expect(await motion(page)).not.toBe("sleep");
  expect(await frames(500)).toBeGreaterThan(10);
});

test("the line goes away after a few seconds and a new one brings it back", async ({ page }) => {
  await overlay(page);
  const bubble = page.locator(".say");
  await emit(page, "milestone", { keys: 10000 });
  await expect(bubble).toHaveCSS("opacity", "1");
  await expect(bubble).toHaveCSS("opacity", "0", { timeout: 7000 });
  await emit(page, "milestone", { keys: 20000 });
  await expect(bubble).toHaveCSS("opacity", "1");
});

test("the dashboard's line stays", async ({ page }) => {
  await open(page);
  await page.waitForTimeout(5000);
  await expect(page.locator(".say")).toHaveCSS("opacity", "1");
});

test("over the desktop it draws 30 frames a second at most", async ({ page }) => {
  await overlay(page);
  await emit(page, "tracking-changed", true);
  await page.evaluate(() => window.__mock.type(40));
  const frames = await page.evaluate(async () => {
    const show = window.__stage.show;
    const draw = show.draw.bind(show);
    let n = 0;
    show.draw = () => (n++, draw());
    await new Promise((done) => setTimeout(done, 1000));
    show.draw = draw;
    return n;
  });
  expect(frames).toBeGreaterThan(10);
  expect(frames).toBeLessThanOrEqual(34);
});

test("counts from while it was away are not acted out", async ({ page }) => {
  await overlay(page);
  await emit(page, "tracking-changed", true);
  const counts = (keys, catch_up) =>
    emit(page, "counts-updated", {
      keys,
      clicks: { left: 0, right: 0, middle: 0 },
      distance_m: 0,
      wheel_turns: 0,
      tracking_since: null,
      top_keys: [],
      hour: Array(24).fill(0),
      hour_keys: [],
      catch_up,
    });
  await page.evaluate(() => {
    window.__keys = [];
    const keys = window.__stage.keys.bind(window.__stage);
    window.__stage.keys = (n) => (window.__keys.push(n), keys(n));
  });
  await counts(100_000, true);
  expect(await page.evaluate(() => window.__keys)).toEqual([]);
  await counts(100_003, false);
  expect(await page.evaluate(() => window.__keys)).toEqual([3]);
});

test("the dashboard picks one of five sizes", async ({ page }) => {
  await open(page);
  await page.locator("#open-settings").click();
  const sizes = page.locator("[data-set-size]");
  await expect(sizes).toHaveCount(5);
  await expect(page.locator('[data-set-size="medium"]')).toHaveAttribute("aria-pressed", "true");
  await page.locator('[data-set-size="xlarge"]').click();
  await expect(page.locator('[data-set-size="xlarge"]')).toHaveAttribute("aria-pressed", "true");
});

test("the backend hears when the character is down or being treated", async ({ page }) => {
  await overlay(page);
  await page.evaluate(() => {
    const marks = ["head", "forehead", "temple", "belly", "hip"].map((spot) => ({ spot, kind: "plaster" }));
    localStorage.setItem("wounds.duck", JSON.stringify(marks));
    window.__stage.show.reload();
  });
  await page.evaluate(() => window.__stage.treat(1, false, 5.2));
  await expect.poll(() => sent(page, "overlay_resting")).toEqual([{ on: true }]);
  await expect.poll(() => sent(page, "overlay_resting"), { timeout: 20000 }).toEqual([{ on: true }, { on: false }]);
});
