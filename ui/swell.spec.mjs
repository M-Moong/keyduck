// A keyboard down leaves no mark but swells the hands, four steps; a mouse down still marks. Slight swelling goes down
// with rest, step 4 only with the ice treatment, and the settings can hide the treatment buttons.
import { expect, test } from "@playwright/test";
import { SWOLLEN_LINES } from "../src/says.ts";
import { open, resize, shots } from "./helpers.mjs";

const state = (page) =>
  page.evaluate(() => ({ marks: window.__stage.show.marked.length, swell: window.__stage.show.swell.level }));

const seed = (page, level, minutesAgo = 0) =>
  page.evaluate(
    ([level, ago]) => {
      const { show } = window.__stage;
      localStorage.setItem(
        `swell.${show.ch.id}`,
        JSON.stringify({ level, at: Date.now() - ago * 60_000, dropped: false }),
      );
      show.reload();
    },
    [level, minutesAgo],
  );

const keyboardDown = async (page) => {
  await page.evaluate(() => window.__mock.rage(100, { boom: false, care: 2 }));
  await page.waitForTimeout(2500);
  await page.evaluate(() => window.__mock.rage(0));
  await page.waitForTimeout(2500);
};

test("a keyboard down swells the hands one step and leaves no mark; the steps stay after a restart", async ({
  page,
}) => {
  await open(page);
  await keyboardDown(page);
  expect(await state(page)).toEqual({ marks: 0, swell: 1 });
  await keyboardDown(page);
  expect(await state(page)).toEqual({ marks: 0, swell: 2 });
  await page.evaluate(() => window.__stage.show.reload());
  expect((await state(page)).swell).toBe(2);
  await page.reload();
  await page.waitForFunction(() => !!window.__stage?.show?.ch);
  expect((await state(page)).swell).toBe(2);
});

test("a mouse down still leaves a mark and does not swell", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const { brawl } = window.__stage.show;
    brawl.hits.daze = brawl.hits.koAt - 1;
    const random = Math.random;
    Math.random = () => 0.999;
    brawl.strike("hand", 0, 0, 0, 0);
    Math.random = random;
  });
  await page.evaluate(() => window.__stage.show.brawl.strike("hand", 0, 0, 0, 0));
  expect(await state(page)).toEqual({ marks: 1, swell: 0 });
});

test("one step at a time down after a rest, only up to step 3, and not again before the next keyboard down", async ({
  page,
}) => {
  await open(page);
  await seed(page, 3, 29);
  await page.evaluate(() => window.__stage.show.settleSwell());
  expect((await state(page)).swell).toBe(3);
  await seed(page, 3, 31);
  await page.evaluate(() => window.__stage.show.settleSwell());
  expect((await state(page)).swell).toBe(2);
  await page.evaluate(() => window.__stage.show.settleSwell(Date.now() + 90 * 60_000));
  expect((await state(page)).swell).toBe(2);
  for (const level of [4]) {
    await seed(page, level, 600);
    await page.evaluate(() => window.__stage.show.settleSwell());
    expect((await state(page)).swell).toBe(level);
  }
});

test("the hand button shows with a swelling and ice takes it away, the marks stay", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    localStorage.setItem(`wounds.${window.__stage.show.ch.id}`, JSON.stringify([{ spot: "head", kind: "plaster" }]));
    window.__stage.show.reload();
  });
  await expect(page.locator("#ice")).toBeHidden();
  await seed(page, 4);
  await expect(page.locator("#ice")).toBeVisible();
  await expect(page.locator("#ice")).not.toHaveClass(/loud/);
  await page.locator("#ice").click();
  await expect(page.locator("#ice")).toBeHidden();
  await expect.poll(() => state(page), { timeout: 30000 }).toEqual({ marks: 1, swell: 0 });
});

test("with the setting off no treatment button shows over the desktop", async ({ page }) => {
  await open(page, "&nocure&window=overlay");
  await page.evaluate(() => {
    localStorage.setItem(
      `wounds.${window.__stage.show.ch.id}`,
      JSON.stringify(
        Array(5)
          .fill(0)
          .map((_, i) => ({ spot: window.__spots[i], kind: "plaster" })),
      ),
    );
    window.__stage.show.reload();
  });
  await seed(page, 4);
  await page.waitForTimeout(300);
  await expect(page.locator("#ice")).toBeHidden();
  await expect(page.locator("#kit")).toBeHidden();
  await page.evaluate(() => window.__mock.settings.show_cure);
});

// Pictures of the five steps on the dashboard, for the eye.
for (const char of ["duck", "dog", "cat"])
  test(`the four steps look different (${char})`, async ({ page }) => {
    await open(page, `&char=${char}`);
    for (let level = 1; level <= 4; level++) {
      await seed(page, level);
      await page.waitForTimeout(400);
      await page.locator("#stage").screenshot({ path: `${shots}/swell-${char}-${level}.png` });
    }
  });

// The smallest and the default size of the character over the desktop, typing: the steps must tell apart there too.
for (const [name, box] of [
  ["xsmall", 105],
  ["medium", 190],
])
  test(`the four steps tell apart on screen at ${name}`, async ({ page }) => {
    await page.setViewportSize({ width: box + 130, height: box + 180 });
    await open(page, "&window=overlay");
    await page.evaluate(
      (size) => window.__mock.emit("overlay-room", { size, left: 700, right: 700, top: 500, bottom: 500 }),
      box,
    );
    await page.evaluate(() => window.__mock.emit("holder", "overlay"));
    for (let level = 1; level <= 4; level++) {
      await seed(page, level);
      await page.evaluate(() => window.__mock.type(8));
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${shots}/swell-screen-${name}-${level}.png` });
    }
  });

// Only the buttons that show stack, from the bottom up: one alone takes the bottom place, two go kit, then hands.
const wound = (page, marks) =>
  page.evaluate((n) => {
    localStorage.setItem(
      `wounds.${window.__stage.show.ch.id}`,
      JSON.stringify(
        Array(n)
          .fill(0)
          .map((_, i) => ({ spot: window.__spots[i], kind: "plaster" })),
      ),
    );
    window.__stage.show.reload();
  }, marks);
const bottoms = (page) =>
  page.evaluate(() =>
    Object.fromEntries(
      ["kit", "ice"].map((id) => {
        const el = document.getElementById(id);
        return [id, el.hidden ? null : Math.round(el.getBoundingClientRect().bottom)];
      }),
    ),
  );

for (const query of ["", "&window=overlay"])
  test(`the treatment buttons stack from the bottom (${query || "dashboard"})`, async ({ page }) => {
    await open(page, query);
    await wound(page, 5);
    await page.waitForTimeout(300);
    const kitOnly = await bottoms(page);
    expect(kitOnly.ice).toBeNull();
    await seed(page, 3);
    await page.waitForTimeout(300);
    const both = await bottoms(page);
    await wound(page, 0);
    await page.waitForTimeout(300);
    const iceOnly = await bottoms(page);
    expect(iceOnly.kit).toBeNull();
    expect(iceOnly.ice).toBe(kitOnly.kit); // alone, the hands take the bottom place
    expect(both.kit).toBe(kitOnly.kit);
    expect(both.ice).toBeLessThan(both.kit - 40); // together, the hands sit above the kit
  });

test("over the desktop the buttons grow and shrink with the character, whole beside it", async ({ page }) => {
  await open(page, "&window=overlay");
  await wound(page, 5);
  await seed(page, 3);
  await expect(page.locator("#kit")).toBeVisible();
  await expect(page.locator("#ice")).toBeVisible();
  // The character's box at 10, 50 and 100 %, in the window it gets (overlay.rs).
  for (const [size, button, width] of [
    [35, 24, 440],
    [175, 40, 440],
    [350, 48, 470],
  ]) {
    await page.setViewportSize({ width, height: 600 });
    await expect(async () => {
      await page.evaluate(
        (size) => window.__mock.emit("overlay-room", { size, left: 700, right: 700, top: 500, bottom: 500 }),
        size,
      );
      const [kit, ice, stage] = await page.evaluate(() =>
        ["kit", "ice", "stage"].map((id) => document.getElementById(id).getBoundingClientRect().toJSON()),
      );
      expect(stage.width).toBeCloseTo(size, 0);
      for (const r of [kit, ice]) {
        expect(r.width).toBeCloseTo(button, 0);
        expect(r.height).toBeCloseTo(button, 0);
        expect(r.left).toBeGreaterThanOrEqual(stage.right - size * 0.1); // in the empty rim of the box
        expect(r.right).toBeLessThanOrEqual(width - 5); // room for the ring under the pointer
      }
      expect(kit.top - ice.bottom).toBeCloseTo(6, 0);
    }).toPass({ timeout: 5000 });
  }
});

test("the settings switch is kept, and the dashboard shows both buttons either way", async ({ page }) => {
  await open(page);
  await wound(page, 5);
  await seed(page, 3);
  await page.waitForTimeout(300);
  await page.click("#open-settings");
  await page.click("#stab-overlay");
  const box = page.locator("#show-cure");
  const toggle = page.locator("#spage-overlay .row-set:has(#show-cure) .switch span");
  await expect(toggle).toBeVisible();
  await expect(box).toBeChecked();
  await toggle.click();
  await expect(page.locator("#kit")).toBeVisible();
  await expect(page.locator("#ice")).toBeVisible();
  expect(await page.evaluate(() => window.__mock.settings.show_cure)).toBe(false);
  await toggle.click();
  await expect(page.locator("#kit")).toBeVisible();
  await expect(page.locator("#ice")).toBeVisible();
  expect(await page.evaluate(() => window.__mock.settings.show_cure)).toBe(true);
  // The same round button as the first aid kit, only another picture.
  const frame = (sel) =>
    page.locator(sel).evaluate((el) => {
      const c = getComputedStyle(el);
      return [c.width, c.height, c.padding, c.borderRadius, c.backgroundColor, c.boxShadow];
    });
  expect(await frame("#ice")).toEqual(await frame("#kit"));
  expect((await frame("#ice"))[5]).not.toBe("none");
});

for (const level of [1, 3, 4])
  test(`swollen hands (step ${level}) at rest show no heat, flush or panting`, async ({ page }) => {
    await open(page);
    await seed(page, level);
    for (let i = 0; i < 6; i++) {
      await page.waitForTimeout(700);
      const now = await page.evaluate(() => {
        const s = window.__stage.show;
        return { id: s.id, heat: s.heat, hot: s.pose?.hot ?? 0, blush: s.pose?.blush ?? 0 };
      });
      expect(now.id).not.toBe("pant");
      expect(now).toMatchObject({ heat: 0, hot: 0, blush: 0 });
    }
  });

test("the ice treatment takes about 3 seconds and ends with a normal bubble, not a big word", async ({ page }) => {
  await open(page);
  await seed(page, 3);
  const started = Date.now();
  await page.locator("#ice").click();
  await page.waitForFunction(() => window.__stage.treating);
  await page.waitForFunction(() => !window.__stage.treating, null, { timeout: 8000 });
  expect(Date.now() - started).toBeGreaterThan(2500);
  expect(Date.now() - started).toBeLessThan(3500);
  await expect(page.locator("#stage .pop.healed")).toHaveCount(0);
  await expect(page.locator("#say")).toHaveText(/시원하다~|손이 가벼워졌어!|후~ 살았다|얼음 최고!/);
});

// The button shows from step 1, so step 1 must already be plain to see on the hands: skin out by a visible bit, colour mostly red.
test("the ice button shows from step 3 only, and steps 1 and 2 already show on the hands", async ({ page }) => {
  await open(page);
  for (const level of [1, 2]) {
    await seed(page, level);
    await page.waitForTimeout(300);
    await expect(page.locator("#ice")).toBeHidden();
    const look = await page.evaluate(() => {
      const { uSw, uSwC } = window.__stage.show.ch.u;
      return { out: uSw.value.x, mix: uSwC.value.w };
    });
    expect(look.out).toBeGreaterThanOrEqual(0.012);
    expect(look.mix).toBeGreaterThanOrEqual(0.7);
  }
  await seed(page, 3);
  await expect(page.locator("#ice")).toBeVisible();
  await expect(page.locator("#ice svg path.face")).toHaveCount(3); // a three-faced ice cube, not a bucket
});

// The clock is pushed past the bubble's gaps, so each key press gets a line.
test("swollen hands mix their own lines into the ordinary ones, by step, and none once cured", async ({ page }) => {
  await page.addInitScript(() => {
    const now = Date.now;
    window.__ahead = 0;
    Date.now = () => now() + window.__ahead;
    // The typing rate goes by this one: without it the presses count as one rush, with a single kind of line.
    const tick = performance.now.bind(performance);
    performance.now = () => tick() + window.__ahead;
  });
  await open(page);
  const talk = async (level) => {
    await seed(page, level);
    await page.waitForTimeout(500);
    return page.evaluate(() =>
      Array.from({ length: 80 }, () => {
        window.__ahead += 290_000; // past the gap, short of a "welcome back"
        window.__mock.type(1);
        return document.querySelector("#say").textContent;
      }),
    );
  };
  const kinds = (said) => {
    const of = (kind) => said.filter((s) => SWOLLEN_LINES[kind].some(([ko]) => ko === s)).length;
    return { sore: of("sore"), puffy: of("puffy"), plain: said.length - of("sore") - of("puffy") };
  };
  for (const [level, own, other] of [
    [2, "sore", "puffy"],
    [4, "puffy", "sore"],
  ]) {
    const said = await talk(level);
    const n = kinds(said);
    expect(n[own]).toBeGreaterThan(10);
    expect(n.plain).toBeGreaterThan(20);
    expect(n[other]).toBe(0);
    expect(said.some((s, i) => s === said[i - 1] && SWOLLEN_LINES[own].some(([ko]) => ko === s))).toBe(false);
  }
  expect(kinds(await talk(0))).toEqual({ sore: 0, puffy: 0, plain: 80 });
});

test("the longest swollen line is not cut off in the bubble of the smallest window", async ({ page }) => {
  await resize(page, 800, 600);
  for (const [i, lang] of ["ko", "en"].entries()) {
    await page.goto(`/?lang=${lang}`);
    const longest = Object.values(SWOLLEN_LINES)
      .flat()
      .map((l) => l[i])
      .reduce((a, b) => (b.length > a.length ? b : a));
    const cut = await page.evaluate((text) => {
      const el = document.querySelector("#say");
      el.textContent = text;
      const r = el.getBoundingClientRect();
      // The words themselves: the bubble's tail counts into its scroll height.
      const words = document.createRange();
      words.selectNodeContents(el);
      const w = words.getBoundingClientRect();
      return w.top < r.top || w.bottom > r.bottom || w.left < r.left || w.right > r.right || r.right > innerWidth;
    }, longest);
    expect(cut).toBe(false);
  }
});
