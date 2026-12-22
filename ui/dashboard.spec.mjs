import { expect, test } from "@playwright/test";
import { open, rectOf } from "./helpers.mjs";

test.beforeEach(({ page }) => open(page));

test("switches to the second tab", async ({ page }) => {
  await page.click("#tab-hits");
  await expect(page.locator("#page-hits")).toBeVisible();
  await expect(page.locator("#page-typing")).toBeHidden();
  await page.click("#tab-typing");
  await expect(page.locator("#page-typing")).toBeVisible();
});

test("selects a weapon", async ({ page }) => {
  await page.click('#weapons [data-weapon="hammer"]');
  await expect(page.locator('#weapons [data-weapon="hammer"]')).toHaveAttribute("aria-pressed", "true");
});

test("a weapon button shows its name as a tooltip on hover and on keyboard focus", async ({ page }) => {
  const b = page.locator('#weapons [data-weapon="hammer"]');
  const tip = () => b.evaluate((el) => getComputedStyle(el, "::after").content);
  expect(await tip()).toBe("none");
  await b.hover();
  expect(await tip()).toBe('"뿅망치"');
  await page.mouse.move(0, 0);
  await page.keyboard.press("Shift");
  await b.focus();
  expect(await tip()).toBe('"뿅망치"');
});

test("the palm is the first weapon, and there is no fist", async ({ page }) => {
  const list = await page.$$eval("#weapons button", (all) => all.map((b) => b.dataset.weapon));
  expect(list).toEqual(["pet", "hand", "hammer", "cap", "rubber", "plunger"]);
  // Someone who had the fist chosen gets the palm.
  await page.evaluate(() => localStorage.setItem("weapon", "fist"));
  await open(page);
  await expect(page.locator('#weapons [data-weapon="hand"]')).toHaveAttribute("aria-pressed", "true");
});

// How many weapons of the chosen kind are in the air after `clicks` quick clicks.
const inTheAir = (page, weapon, clicks) =>
  page.evaluate(
    ([w, n]) => {
      const { brawl } = window.__stage.show;
      window.__stage.sleep();
      for (let i = 0; i < n; i++) {
        brawl.strike(w, 0.2, 0, 0, 0);
        brawl.after(0.04);
      }
      return brawl.swings.filter((s) => s.id === w && s.g.visible).length;
    },
    [weapon, clicks],
  );

test("keycaps keep flying while more are thrown", async ({ page }) => {
  expect(await inTheAir(page, "cap", 5)).toBeGreaterThanOrEqual(5);
  // A swung weapon takes them all down and is alone.
  expect(await inTheAir(page, "hammer", 3)).toBe(1);
  expect(await page.evaluate(() => window.__stage.show.brawl.swings.length)).toBe(1);
});

test("the rubber duck is on the bar and is thrown", async ({ page }) => {
  await page.click('#weapons [data-weapon="rubber"]');
  expect(await page.evaluate(() => window.__stage.tool)).toBe("rubber");
  expect(await inTheAir(page, "rubber", 4)).toBeGreaterThanOrEqual(4);
});

// Throwing on and on: what is in the air stays within the six copies of each, and no geometry, material or mesh piles up.
test("thrown keycaps and ducks do not pile up", async ({ page }) => {
  const rounds = await page.evaluate(() => {
    const { show } = window.__stage;
    window.__stage.sleep();
    const { brawl, st } = show;
    const count = () => {
      const mats = new Set();
      let meshes = 0;
      st.scene.traverse((o) => {
        if (!o.isMesh || show.ch.bruises.includes(o)) return; // bruises are kept, at most eight
        meshes++;
        for (const m of [o.material].flat()) mats.add(m);
      });
      return { geo: st.r.info.memory.geometries, mats: mats.size, meshes };
    };
    const out = [];
    for (let round = 0; round < 5; round++) {
      let most = 0;
      for (const w of ["cap", "rubber"]) {
        // Eight throws are fewer than a KO, and a few seconds of peace clear the head again.
        for (let i = 0; i < 8; i++) {
          brawl.strike(w, 0.2, 0, 0, 0);
          show.step(0.05);
          show.draw();
          most = Math.max(most, brawl.swings.filter((s) => s.g.visible).length);
        }
        for (let i = 0; i < 60; i++) show.step(0.05);
      }
      show.draw();
      out.push({ ...count(), most, left: brawl.swings.length, kept: show.marked.length });
    }
    return out;
  });
  for (const r of rounds) {
    expect(r.most).toBeGreaterThanOrEqual(6);
    expect(r.most).toBeLessThanOrEqual(12);
    expect(r).toMatchObject({ left: 0, kept: 0 });
  }
  const [first, ...rest] = rounds;
  for (const r of rest) expect(r).toMatchObject({ mats: first.mats, meshes: first.meshes });
  // Geometries are uploaded the first time they are drawn, so props of the idle tricks still show up late (six at a
  // time); a leak would add some with every throw, and there are sixty-four after the first round.
  expect(rounds.at(-1).geo - first.geo).toBeLessThanOrEqual(30);
});

// A hit stops time for a moment; in a barrage that would stop everything still flying, again and again.
test("one throw stops time when it lands, a barrage does not", async ({ page }) => {
  const frozen = await page.evaluate(() => {
    const { show } = window.__stage;
    window.__stage.sleep();
    Math.random = () => 0.5; // every blow a plain hit
    const run = (throws) => {
      show.brawl.reset();
      let n = 0;
      for (let i = 0; i < 90; i++) {
        if (i % 8 === 0 && i / 8 < throws) show.brawl.strike("rubber", 0.2, 0, 0, 0);
        if (show.brawl.freeze > 0) n++;
        show.step(1 / 60);
      }
      return n;
    };
    return { one: run(1), many: run(8) };
  });
  expect(frozen.one).toBeGreaterThan(0);
  // Only the last of them, with nothing else left in the air, may stop it.
  expect(frozen.many).toBeLessThanOrEqual(frozen.one);
});

test("there is no fish, and a saved one becomes the palm", async ({ page }) => {
  await expect(page.locator('[data-weapon="fish"], #w-fish')).toHaveCount(0);
  await page.evaluate(() => localStorage.setItem("weapon", "fish"));
  await open(page);
  await expect(page.locator('#weapons [data-weapon="hand"]')).toHaveAttribute("aria-pressed", "true");
});

for (const [lang, name] of [
  ["ko", "기록"],
  ["en", "Records"],
])
  test(`the second tab is called ${name}`, async ({ page }) => {
    await page.goto(`/?lang=${lang}`);
    await expect(page.locator("#tab-hits")).toHaveText(name);
  });

// Counting stopped before the 3D stage is built: it still comes up, sitting a pause out.
test("opened with counting stopped, the 3D character is there", async ({ page }) => {
  await open(page, "&mock=stopped");
  expect(await page.evaluate(() => window.__stage.show.id)).not.toBe("idle");
});

test("the on-screen character button shows whether it is on, and switches it", async ({ page }) => {
  const b = page.locator("#overlay-toggle");
  await expect(b).toHaveText("화면 캐릭터 켜짐");
  await expect(b).toHaveAttribute("aria-pressed", "true");
  const [gear, toggle] = await Promise.all([rectOf(page, "#open-settings"), rectOf(page, "#overlay-toggle")]);
  expect(toggle.r).toBeLessThan(gear.l); // by the gear, not over it
  await b.click();
  await expect(b).toHaveText("화면 캐릭터 꺼짐");
  await expect(b).toHaveAttribute("aria-pressed", "false");
  expect(await page.evaluate(() => window.__mock.settings.overlay)).toBe(false);
});

// One click throws exactly one, in every way of throwing; quick clicks throw as many (up to the six in the air).
for (const [weapon, styles] of [
  ["cap", ["lob", "fast", "skip", "drop", "scatter"]],
  ["rubber", ["toss", "plop", "flock"]],
])
  for (const style of styles)
    for (const clicks of [1, 4])
      test(`${clicks} click(s) throw ${clicks} ${weapon} (${style})`, async ({ page }) => {
        const n = await page.evaluate(
          ([w, s, n]) => {
            const { brawl } = window.__stage.show;
            window.__stage.sleep();
            brawl.calm = true; // no random critical, which takes the scene and puts the others away
            for (let i = 0; i < n; i++) {
              brawl.strike(w, 0.2, 0, 0, 0, s);
              brawl.after(0.01);
            }
            return brawl.swings.filter((x) => x.id === w && x.g.visible).length;
          },
          [weapon, style, clicks],
        );
        expect(n).toBe(clicks);
      });
