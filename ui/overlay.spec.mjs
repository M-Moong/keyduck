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
  for (const sel of [".topbar", ".controls", ".sheet", "#weapons", "#open-settings"])
    await expect(page.locator(sel)).toBeHidden();
  await expect(page.locator("#say")).toBeVisible();
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
});

test("the game HUD layout does not move the character on screen", async ({ page }) => {
  await overlay(page, "&layout=hud");
  const stage = await rectOf(page, "#stage");
  expect(stage.l + stage.w / 2).toBe(MID.x);
  expect(stage.t + stage.h / 2).toBe(MID.y);
  expect(await rectOf(page, "#stage canvas")).toMatchObject({ l: 0, t: 0, w: SIZE.width, h: SIZE.height });
  await expect(page.locator("#stage")).toHaveClass(/live/);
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

  const rim = stage.w * 0.1; // the box is wider than the body: the button may lie in that rim
  const usual = await layout({});
  expect(usual.say.b).toBeLessThanOrEqual(stage.t);
  expect(usual.kit.l).toBeGreaterThanOrEqual(stage.r - rim);

  const top = await layout({ top: 95 });
  expect(top.say.t).toBeGreaterThanOrEqual(stage.b);
  expect(top.stage).toEqual(stage);

  // 95 pt from the right edge: the window's last 65 px are off the screen.
  const right = await layout({ right: 95 });
  expect(right.say.r).toBeLessThanOrEqual(SIZE.width - 65);
  expect(right.kit.r).toBeLessThanOrEqual(stage.l + rim);
  expect(right.stage).toEqual(stage);

  const left = await layout({ left: 95 });
  expect(left.say.l).toBeGreaterThanOrEqual(65);
  expect(left.kit.l).toBeGreaterThanOrEqual(stage.r - rim);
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

test("a right click opens the menu, with the size bar at its middle step", async ({ page }) => {
  await overlay(page);
  await page.mouse.click(MID.x, MID.y, { button: "right" });
  const menu = page.locator("#omenu");
  await expect(menu).toBeVisible();
  await expect(menu.locator(".omenu-title")).toHaveText(["아이템", "화면"]);
  await expect(menu.locator("button")).toHaveCount(9);
  await expect(menu.locator("button").nth(6)).toHaveText("말풍선 보이기");
  await expect(menu.locator("button").nth(7)).toHaveText("설정 열기");
  await expect(menu.locator("button").nth(8)).toHaveText("오버레이 숨기기");
  await expect(menu.locator('input[type="range"]')).toHaveValue("50");
  await expect(menu.locator(".omenu-pct")).toHaveText("50%");
  await expect(menu.locator('[aria-checked="true"]')).toHaveCount(1); // the bubble
  // The tools are one row of line icon buttons with no words or emoji; the name is the label and the tooltip.
  const tools = menu.locator(".omenu-tools button");
  await expect(tools).toHaveText(["", "", "", "", "", ""]);
  await expect(tools.locator("svg")).toHaveCount(6);
  expect(new Set(await tools.evaluateAll((bs) => bs.map((b) => b.innerHTML))).size).toBe(6);
  await expect(tools.nth(3)).toHaveAttribute("aria-label", "고무 오리");
  expect(new Set(await tools.evaluateAll((bs) => bs.map((b) => b.getBoundingClientRect().top))).size).toBe(1);
  await expect(menu.locator('.omenu-tools [aria-pressed="true"]')).toHaveCount(1);
  const tip = menu.locator(".omenu-tip");
  await tools.nth(1).hover();
  await expect(tip).toHaveText("뿅망치");
  await tools.nth(2).hover();
  await expect(tip).toHaveText("키캡 던지기");
  const gap = await tools.evaluateAll((bs) => {
    const [a, b] = [bs[1].getBoundingClientRect(), bs[2].getBoundingClientRect()];
    return [(a.right + b.left) / 2, a.top + a.height / 2];
  });
  await page.mouse.move(gap[0], gap[1]);
  await expect(tip).toBeHidden();
  await tools.nth(1).hover();
  await menu.locator(".omenu-title").first().hover();
  await expect(tip).toBeHidden();
  await tools.nth(2).focus();
  await expect(menu.locator(".omenu-tip")).toHaveText("키캡 던지기");
  // What the menu picks is what the dashboard's picker holds.
  await tools.nth(3).click();
  await expect(menu).toBeHidden();
  await expect(page.locator('#weapons [data-weapon="rubber"]')).toHaveAttribute("aria-pressed", "true");
  await page.mouse.click(MID.x, MID.y, { button: "right" });
  await expect(menu.locator('.omenu-tools [aria-pressed="true"]')).toHaveAttribute("aria-label", "고무 오리");
});

test("the size bar changes the size at once, and the window takes clicks only while the menu is open", async ({
  page,
}) => {
  await overlay(page);
  await page.mouse.click(MID.x, MID.y, { button: "right" });
  const bar = page.locator("#omenu input");
  await bar.focus();
  await page.keyboard.press("ArrowRight");
  await expect(bar).toHaveValue("51"); // one percent at a time
  await expect(page.locator(".omenu-pct")).toHaveText("51%");
  expect(await page.evaluate(() => window.__mock.settings.overlay_size)).toBe(51);
  await bar.fill("10");
  await expect(page.locator(".omenu-pct")).toHaveText("10%");
  expect(await page.evaluate(() => window.__mock.settings.overlay_size)).toBe(10);
  // The character does not move when it opens.
  const stage = await rectOf(page, "#stage");
  expect([stage.l + stage.w / 2, stage.t + stage.h / 2]).toEqual([MID.x, MID.y]);
  // The window takes clicks anywhere while the menu is open, and a click outside the menu closes it.
  await emit(page, "overlay-cursor", [5, 5]);
  await expect.poll(async () => (await sent(page, "overlay_hit")).at(-1)).toEqual({ solid: true });
  await page.mouse.click(5, 5);
  await expect(page.locator("#omenu")).toBeHidden();
  await emit(page, "overlay-cursor", [5, 6]);
  await expect.poll(async () => (await sent(page, "overlay_hit")).at(-1)).toEqual({ solid: false });
});

test("the menu sets its sections apart and shows a pointer only on what can be pressed", async ({ page }) => {
  await overlay(page);
  await page.mouse.click(MID.x, MID.y, { button: "right" });
  const menu = page.locator("#omenu");
  const css = (loc, prop) => loc.evaluate((el, p) => getComputedStyle(el)[p], prop);
  const second = menu.locator(".omenu-title").nth(1);
  expect(await css(second, "borderTopWidth")).toBe("1px");
  expect(parseFloat(await css(second, "marginTop"))).toBeGreaterThanOrEqual(8);
  expect(await css(menu.locator(".omenu-title").first(), "borderTopWidth")).toBe("0px");
  for (const b of await menu.locator("button").all()) expect(await css(b, "cursor")).toBe("pointer");
  expect(await css(menu.locator("input"), "cursor")).toBe("pointer");
  expect(await css(menu, "cursor")).toBe("default");
  expect(await css(menu.locator(".omenu-title").first(), "cursor")).toBe("default");
});

test("the row under the backend's pointer is marked and asks for the pointing hand (no hover behind other apps)", async ({
  page,
}) => {
  await overlay(page);
  await page.mouse.click(MID.x, MID.y, { button: "right" });
  const menu = page.locator("#omenu");
  const centre = (loc) => loc.evaluate((el) => [el.getBoundingClientRect().x + 20, el.getBoundingClientRect().y + 5]);
  const row = menu.locator("button").nth(7);
  await emit(page, "overlay-cursor", await centre(row));
  await expect(row).toHaveClass(/hot/);
  expect(await sent(page, "overlay_hand")).toContainEqual({ on: true });
  await emit(page, "overlay-cursor", await centre(menu.locator(".omenu-title").first()));
  await expect(menu.locator(".hot")).toHaveCount(0);
  expect((await sent(page, "overlay_hand")).at(-1)).toEqual({ on: false });
  await emit(page, "overlay-cursor", await centre(menu.locator("input")));
  await expect(menu.locator("input")).toHaveClass(/hot/);
  // Each row is set apart from the next by a line, and the one under the pointer is filled.
  expect(
    await menu
      .locator("button")
      .nth(8)
      .evaluate((b) => getComputedStyle(b, "::after").height),
  ).toBe("1px");
});

test("the menu closes on Esc and when the pointer leaves the window; hide and settings work", async ({ page }) => {
  await overlay(page);
  const menu = page.locator("#omenu");
  await page.mouse.click(MID.x, MID.y, { button: "right" });
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await page.mouse.click(MID.x, MID.y, { button: "right" });
  await emit(page, "overlay-cursor", null);
  await expect(menu).toBeHidden();
  await page.mouse.click(MID.x, MID.y, { button: "right" });
  await menu.getByText("설정 열기").click();
  expect(await sent(page, "overlay_settings")).toHaveLength(1);
  await page.mouse.click(MID.x, MID.y, { button: "right" });
  await menu.getByText("말풍선 보이기").click();
  expect(await page.evaluate(() => window.__mock.settings.overlay_bubble)).toBe(false);
  await page.mouse.click(MID.x, MID.y, { button: "right" });
  await menu.getByText("오버레이 숨기기").click();
  expect(await page.evaluate(() => window.__mock.settings.overlay)).toBe(false);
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

test("with the bubble turned off, the character on screen says nothing; turned on, it talks again", async ({
  page,
}) => {
  await overlay(page, "&quiet");
  const bubble = page.locator(".say");
  await emit(page, "milestone", { keys: 10000 });
  await expect(page.locator("#say")).not.toBeEmpty();
  await expect(bubble).toBeHidden();
  const settings = await page.evaluate(() => window.__mock.settings ?? null);
  await emit(page, "settings-changed", {
    ...(settings ?? {}),
    language: "ko",
    character: "duck",
    layout: "default",
    overlay: true,
    overlay_size: 50,
    milestone_notifications: true,
    picture: null,
    overlay_bubble: true,
  });
  await emit(page, "milestone", { keys: 20000 });
  await expect(bubble).toBeVisible();
});

test("the dashboard's line stays", async ({ page }) => {
  await open(page);
  await page.waitForTimeout(5000);
  await expect(page.locator(".say")).toHaveCSS("opacity", "1");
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

test("the smallest size (10%) still draws the character, with its bubble and menu", async ({ page }) => {
  await page.setViewportSize({ width: 440, height: 600 });
  await open(page, "&window=overlay");
  await emit(page, "overlay-room", { size: 35, left: 700, right: 700, top: 500, bottom: 500 });
  await emit(page, "holder", "overlay");
  await expect(page.locator("#stage")).toHaveClass(/live/); // the 3D stage, not the still picture
  await page.waitForTimeout(800);
  const box = { x: 205, y: 288, width: 30, height: 30 }; // inside the 35 px box, below the bubble
  // The camera must reach the character however far it backs off to fit the window around a box this small.
  await expect
    .poll(async () => {
      const png = await page.screenshot({ clip: box });
      return page.evaluate(async (b64) => {
        const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
        const c = new OffscreenCanvas(img.width, img.height).getContext("2d");
        c.drawImage(img, 0, 0);
        const px = c.getImageData(0, 0, img.width, img.height).data;
        let inked = 0;
        for (let i = 0; i < px.length; i += 4) if (px[i + 2] < 150) inked++; // the yellow of the duck
        return inked > 30;
      }, png.toString("base64"));
    })
    .toBe(true);
  await page.mouse.click(220, 300, { button: "right" });
  await expect(page.locator("#omenu")).toBeVisible();
});

test("the dashboard sets the size in percent, as the menu does", async ({ page }) => {
  await open(page);
  await page.locator("#open-settings").click();
  await page.locator("#stab-overlay").click();
  const bar = page.locator("#overlay-size");
  const percent = page.locator(".size-set output");
  expect([await bar.getAttribute("min"), await bar.getAttribute("max"), await bar.getAttribute("step")]).toEqual([
    "10",
    "100",
    "1",
  ]);
  await expect(bar).toHaveValue("50");
  await expect(percent).toHaveText("50%");
  await bar.fill("73");
  await expect(percent).toHaveText("73%");
  expect(await page.evaluate(() => window.__mock.settings.overlay_size)).toBe(73);
  await bar.fill("100");
  expect(await page.evaluate(() => window.__mock.settings.overlay_size)).toBe(100);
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

test("both windows show the character: the one that does not keep the record still reacts to keys", async ({
  page,
}) => {
  await overlay(page);
  await emit(page, "tracking-changed", true);
  await emit(page, "holder", "main"); // the dashboard keeps the record
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => window.__stage.show.elsewhere)).toBe(true);
  await page.evaluate(() => window.__mock.type(3));
  expect(await motion(page)).not.toBe("idle");
  // It records nothing: a blow-up leaves no mark here.
  await page.evaluate(() => window.__mock.rage(100, { boom: true, care: 0 }));
  expect(await page.evaluate(() => window.__stage.show.marked.length)).toBe(0);
});

test("what happens in one window is told to the other, and what the other tells is shown", async ({ page }) => {
  await overlay(page);
  await page.waitForTimeout(600); // what it started with is not told
  expect(await sent(page, "sync")).toEqual([]);
  const marks = ["head", "forehead", "temple", "belly", "hip"].map((spot) => ({ spot, kind: "plaster" }));
  await page.evaluate((m) => {
    localStorage.setItem("wounds.duck", JSON.stringify(m));
    window.__stage.show.reload();
  }, marks);
  await expect.poll(() => sent(page, "sync")).toHaveLength(1);
  expect((await sent(page, "sync"))[0]).toMatchObject({ to: "main", stage: { show: { marked: marks } } });
  // A treatment started here is told.
  await page.evaluate(() => window.__stage.treat(1, false, 5.2));
  await expect.poll(async () => (await sent(page, "sync")).length).toBe(2);
  expect((await sent(page, "sync"))[1].stage.cure).toMatchObject({ care: 1, hospital: false });
  // And one told from there is taken, without being told back.
  const before = (await sent(page, "sync")).length;
  const state = await page.evaluate(() => window.__stage.snapshot());
  state.show.marked = [{ spot: "belly", kind: "plaster" }];
  state.cure = null;
  await emit(page, "sync", { to: "overlay", stage: state });
  expect(await page.evaluate(() => window.__stage.show.marked)).toEqual(state.show.marked);
  await page.waitForTimeout(600);
  expect(await sent(page, "sync")).toHaveLength(before);
  // Meant for the other window: left alone.
  await emit(page, "sync", { to: "main", stage: { ...state, show: { ...state.show, marked: [] } } });
  expect(await page.evaluate(() => window.__stage.show.marked)).toHaveLength(1);
});

test("a weapon picked here is told to the other window; one told from there is taken without an echo", async ({
  page,
}) => {
  await open(page);
  await page.locator('#weapons [data-weapon="rubber"]').click();
  expect(await sent(page, "tool")).toEqual(["rubber"]);
  await emit(page, "tool", "plunger");
  await expect(page.locator('#weapons [data-weapon="plunger"]')).toHaveAttribute("aria-pressed", "true");
  expect(await sent(page, "tool")).toEqual(["rubber"]);
});

test("the dashboard's settings gear stays on the dashboard only", async ({ page }) => {
  await overlay(page, "&layout=hud");
  await expect(page.locator("#open-settings")).toBeHidden();
  await page.setViewportSize({ width: 900, height: 700 });
  await open(page, "&layout=hud");
  await expect(page.locator("#open-settings")).toBeVisible();
});

// Fed the refreshes of a 60 Hz screen by hand, so the count does not hang on how busy the machine is.
test("waiting it draws 30 frames a second, and every refresh once something moves", async ({ page }) => {
  await overlay(page);
  const drawn = await page.evaluate(() => {
    const stage = window.__stage;
    const { show } = stage;
    stage.sleep();
    stage.next = () => {};
    let draws = 0;
    const draw = show.draw.bind(show);
    show.draw = () => (draws++, draw());
    let now = performance.now();
    const second = () => {
      Object.assign(stage, { fastUntil: 0, last: now });
      draws = 0;
      for (let i = 0; i < 60; i++) stage.tick((now += 1000 / 60));
      return draws;
    };
    Object.assign(show, { fid: null, fidNext: 1e9, playNext: 1e9, aloneAt: 1e9 });
    second(); // whatever was still in the air comes down
    const waiting = second();
    show.play("stroll", 1);
    const walking = second();
    show.home();
    show.keys(3, 0.1);
    const typing = second();
    // As at each step of a drag: the size it has is not set, and so not drawn, again.
    draws = 0;
    stage.resize();
    return { waiting, walking, typing, resized: draws };
  });
  expect(drawn).toEqual({ waiting: 30, walking: 60, typing: 60, resized: 0 });
});

// Fed the refreshes of a 120 Hz screen by hand.
test("on the dashboard waiting draws 60 frames a second, and every refresh once something moves", async ({ page }) => {
  await open(page);
  const drawn = await page.evaluate(() => {
    const stage = window.__stage;
    const { show } = stage;
    stage.sleep();
    stage.next = () => {};
    let draws = 0;
    const draw = show.draw.bind(show);
    show.draw = () => (draws++, draw());
    let now = performance.now();
    const second = () => {
      Object.assign(stage, { fastUntil: 0, last: now });
      draws = 0;
      for (let i = 0; i < 120; i++) stage.tick((now += 1000 / 120));
      return draws;
    };
    Object.assign(show, { fid: null, fidNext: 1e9, playNext: 1e9, aloneAt: 1e9 });
    second();
    const waiting = second();
    show.keys(3, 0.1);
    return { waiting, typing: second() };
  });
  expect(drawn).toEqual({ waiting: 60, typing: 120 });
});

test("the dashboard dozes too, a pause sooner, and a key wakes it", async ({ page }) => {
  await open(page);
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
  expect(await frames(500)).toBeGreaterThan(10);
  // Paused it dozes 10 seconds after the last stir, waiting only after 22.
  const dozing = await page.evaluate(() => {
    const { show } = window.__stage;
    show.sleepAfter = 22;
    const at = (id) => (show.play(id), (show.lastStir = show.now - 11), show.dozing);
    return { idle: at("idle"), paused: at("rest") };
  });
  expect(dozing).toEqual({ idle: false, paused: true });
});

test("the shadow map is drawn again only when something that casts a shadow has moved", async ({ page }) => {
  await open(page);
  const got = await page.evaluate(() => {
    const { show } = window.__stage;
    Object.assign(show, { fid: null, fidNext: 1e9, playNext: 1e9, aloneAt: 1e9 });
    show.home();
    show.shadowStale(); // the first is always due
    const still = show.shadowStale();
    show.ch.u.uJ0.value.x += 0.5;
    const waiting = show.shadowStale(); // moved, but waiting: not within the 66 ms of the last
    show.now += 1;
    const later = show.shadowStale();
    show.ch.u.uJ0.value.x += 0.5;
    show.keys(3, 0.1);
    const moving = show.shadowStale(); // typing: at once
    return { still, waiting, later, moving, lively: show.lively };
  });
  expect(got).toEqual({ still: false, waiting: false, later: true, moving: true, lively: true });
});

test("the pointer is probed only while the character moves", async ({ page }) => {
  await overlay(page);
  await page.evaluate(() => {
    const stage = window.__stage;
    const solid = stage.solid.bind(stage);
    Object.assign(stage.show, { fid: null, fidNext: 1e9, playNext: 1e9, aloneAt: 1e9 });
    window.__probes = 0;
    stage.solid = (x, y) => (window.__probes++, solid(x, y));
  });
  await emit(page, "overlay-cursor", [MID.x, MID.y]);
  await page.waitForTimeout(1500); // whatever was moving settles
  const probes = async (ms) => {
    await page.evaluate(() => (window.__probes = 0));
    await page.waitForTimeout(ms);
    return page.evaluate(() => window.__probes);
  };
  expect(await probes(1500)).toBeLessThanOrEqual(1);
  await page.evaluate(() => window.__mock.type(3));
  expect(await probes(1000)).toBeGreaterThanOrEqual(3);
  await page.waitForTimeout(1500);
  expect(await probes(1000)).toBeLessThanOrEqual(1);
});

const dir = new URL("shots/overlay-menu", import.meta.url).pathname;
for (const layout of ["default", "hud"]) {
  const q = layout === "hud" ? "&layout=hud" : "";
  test(`screenshots: dashboard button, ${layout}`, async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 640 });
    await open(page, q);
    await page.screenshot({ path: `${dir}-${layout}-dash-on.png` });
    await page.click("#overlay-toggle");
    await expect(page.locator("#overlay-toggle")).toHaveAttribute("aria-pressed", "false");
    await page.screenshot({ path: `${dir}-${layout}-dash-off.png` });
  });
  test(`screenshots: right click menu, ${layout}`, async ({ page }) => {
    await overlay(page, q);
    await page.mouse.click(MID.x, MID.y, { button: "right" });
    await expect(page.locator("#omenu")).toBeVisible();
    await page.screenshot({ path: `${dir}-${layout}-menu.png` });
  });
}

// The window in points per size (overlay.rs window_pt) and how far the character stands from each screen edge there.
const BOXES = { tiny: 35, xsmall: 105, small: 140, medium: 190, large: 260, xlarge: 350 }; // 10% to 100% of 350
const MIN_HEIGHT = 600;
for (const [name, box] of Object.entries(BOXES)) {
  test(`the whole menu is on screen at every corner, size ${name}`, async ({ page }) => {
    const w = Math.max(box + 120, 440);
    const h = Math.max(box + 180, MIN_HEIGHT);
    await page.setViewportSize({ width: w, height: h });
    await open(page, "&window=overlay");
    const near = box * 0.45; // as close to the edge as the character may stand (overlay.rs REACH)
    const far = 900;
    const sides = [
      ["top left", { left: near, top: near, right: far, bottom: far }],
      ["top right", { left: far, top: near, right: near, bottom: far }],
      ["bottom left", { left: near, top: far, right: far, bottom: near }],
      ["bottom right", { left: far, top: far, right: near, bottom: near }],
    ];
    for (const [corner, room] of sides) {
      await emit(page, "overlay-room", { size: box, walls: [true, true, true, true], ...room });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue("--box")))
        .toBe(`${box}px`);
      await emit(page, "holder", "overlay");
      await page.mouse.click(w / 2, h / 2, { button: "right" });
      const m = await rectOf(page, "#omenu");
      // the part of the window that is on screen
      const [x0, x1] = [Math.max(0, w / 2 - room.left), Math.min(w, w / 2 + room.right)];
      const [y0, y1] = [Math.max(0, h / 2 - room.top), Math.min(h, h / 2 + room.bottom)];
      expect(m.l, corner).toBeGreaterThanOrEqual(x0);
      expect(m.r, corner).toBeLessThanOrEqual(x1);
      expect(m.t, corner).toBeGreaterThanOrEqual(y0);
      expect(m.b, corner).toBeLessThanOrEqual(y1);
      // every row can be reached: the menu is not cut by its own height
      expect(
        await page.evaluate(
          () => document.querySelector("#omenu").scrollHeight - document.querySelector("#omenu").clientHeight,
        ),
        corner,
      ).toBeLessThanOrEqual(0);
      if (name === "tiny" || name === "xlarge")
        await page.screenshot({ path: `${dir}-fit-${name}-${corner.replace(" ", "-")}.png` });
      await page.keyboard.press("Escape");
    }
  });
}

for (const scheme of ["dark", "light"])
  test(`menu text rows stay readable on hover, hot and focus in the ${scheme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await overlay(page);
    await page.mouse.click(MID.x, MID.y, { button: "right" });
    const rows = page.locator("#omenu > button");
    await expect(rows).toHaveCount(3);
    const lum = (c) => {
      const [r, g, b] = c
        .match(/[\d.]+/g)
        .slice(0, 3)
        .map((v) => {
          v /= 255;
          return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = async (row) => {
      const [fg, bg] = await row.evaluate((b) => [getComputedStyle(b).color, getComputedStyle(b).backgroundColor]);
      const [a, z] = [lum(fg), lum(bg)].sort((x, y) => y - x);
      return (a + 0.05) / (z + 0.05);
    };
    for (let i = 0; i < 3; i++) {
      const row = rows.nth(i);
      await row.hover();
      await expect.poll(() => ratio(row)).toBeGreaterThanOrEqual(4.5);
      await page.mouse.move(MID.x, 2); // off the menu
      await row.evaluate((b) => b.classList.add("hot"));
      await expect.poll(() => ratio(row)).toBeGreaterThanOrEqual(4.5);
      await row.evaluate((b) => (b.classList.remove("hot"), b.focus()));
      await page.keyboard.press("Shift+Tab");
      await row.focus();
      await expect.poll(() => ratio(row)).toBeGreaterThanOrEqual(4.5);
    }
  });

// The window at the largest size, which the backend holds while the menu is open (overlay.rs place).
const FRAME = { width: 470, height: 600 };
const walls = { left: 80, right: 80, top: 86, bottom: 80 };
const SPOTS = {
  middle: { left: 700, right: 700, top: 500, bottom: 500 },
  left: { ...roomy, left: walls.left, walls: [true, false, false, false] },
  right: { ...roomy, right: walls.right, walls: [false, true, false, false] },
  top: { ...roomy, top: walls.top, walls: [false, false, true, false] },
  bottom: { ...roomy, bottom: walls.bottom, walls: [false, false, false, true] },
  "top left": { ...roomy, left: walls.left, top: walls.top, walls: [true, false, true, false] },
  "top right": { ...roomy, right: walls.right, top: walls.top, walls: [false, true, true, false] },
  "bottom left": { ...roomy, left: walls.left, bottom: walls.bottom, walls: [true, false, false, true] },
  "bottom right": { ...roomy, right: walls.right, bottom: walls.bottom, walls: [false, true, false, true] },
};

for (const [spot, room] of Object.entries(SPOTS)) {
  test(`the menu stays where it is on the screen while the size bar runs to the largest and back (${spot})`, async ({
    page,
  }) => {
    await overlay(page);
    await emit(page, "overlay-room", { ...room, size: 35 });
    await page.mouse.click(MID.x, MID.y, { button: "right" });
    // The backend is told, and holds the window at the largest frame around the same middle.
    expect(await sent(page, "overlay_menu")).toEqual([{ on: true }]);
    await page.setViewportSize(FRAME);
    // The menu is drawn from the window's middle, which is where the character stays: that is its place on the screen.
    const fromMiddle = () =>
      page.evaluate(() => {
        const r = document.getElementById("omenu").getBoundingClientRect();
        return [r.left - innerWidth / 2, r.top - innerHeight / 2];
      });
    const first = await fromMiddle();
    const bar = page.locator("#omenu input");
    for (const percent of [100, 10, 55, 10]) {
      await bar.fill(String(percent));
      await emit(page, "overlay-room", { ...room, size: (350 * percent) / 100 });
      const [dx, dy] = (await fromMiddle()).map((v, i) => v - first[i]);
      expect(Math.abs(dx)).toBeLessThan(1e-6);
      expect(Math.abs(dy)).toBeLessThan(1e-6);
      const stage = await rectOf(page, "#stage");
      expect([stage.l + stage.w / 2, stage.t + stage.h / 2]).toEqual([FRAME.width / 2, FRAME.height / 2]);
    }
    expect(await sent(page, "overlay_menu")).toEqual([{ on: true }]);
  });
}

test("every way the menu closes tells the backend to let the window go", async ({ page }) => {
  await overlay(page);
  const menu = page.locator("#omenu");
  const ways = {
    "an item": () => menu.getByText("말풍선 보이기").click(),
    "a tool": () => menu.locator(".omenu-tools button").first().click(),
    "a click outside": () => page.mouse.click(5, 5),
    Esc: () => page.keyboard.press("Escape"),
    "the pointer leaving the window": () => emit(page, "overlay-cursor", null),
    hiding: () => menu.getByText("오버레이 숨기기").click(),
  };
  let n = 0;
  for (const close of Object.values(ways)) {
    await page.mouse.click(MID.x, MID.y, { button: "right" });
    await expect(menu).toBeVisible();
    await close();
    await expect(menu).toBeHidden();
    n += 1;
    expect(await sent(page, "overlay_menu")).toHaveLength(2 * n);
    expect((await sent(page, "overlay_menu")).at(-1)).toEqual({ on: false });
  }
});

test("the menu, the settings switches and what shows agree with the saved bubble and treatment choices", async ({
  page,
}) => {
  for (const on of [true, false]) {
    await overlay(page, on ? "" : "&quiet&nocure");
    await emit(page, "milestone", { keys: 10000 });
    await expect(page.locator(".say")).toBeVisible({ visible: on });
    await expect(page.locator("html[data-no-cure]")).toHaveCount(on ? 0 : 1);
    await expect(page.locator("#overlay-bubble")).toBeChecked({ checked: on });
    await expect(page.locator("#show-cure")).toBeChecked({ checked: on });
    await page.mouse.click(MID.x, MID.y, { button: "right" });
    await expect(page.getByRole("menuitemcheckbox", { name: "말풍선 보이기" })).toBeChecked({ checked: on });
  }
});

test("a hot character steams only around the keys, and not once they stop", async ({ page }) => {
  await overlay(page);
  await page.evaluate(() => {
    const fx = window.__stage.show.fx;
    const real = fx.steam.bind(fx);
    window.__puffs = 0;
    fx.steam = (...a) => (window.__puffs++, real(...a));
    window.__mock.rage(99);
  });
  const puffs = () => page.evaluate(() => window.__puffs);
  // Keys for six seconds: more than one whole round of burst and rest.
  for (let i = 0; i < 30; i++) {
    await page.evaluate(() => window.__mock.type(2));
    await page.waitForTimeout(200);
  }
  expect(await puffs()).toBeGreaterThan(0);
  await page.waitForTimeout(2000);
  const after = await puffs();
  await page.waitForTimeout(5000);
  expect(await puffs()).toBe(after);
});
