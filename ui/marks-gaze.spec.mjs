// The real path of the owner's hands: the mouse presses the character, drags (turns it in the dashboard, lifts it over the
// desktop in the overlay), lets go; and the waiting motions that turn its gaze. Through all of it every mark stays put:
// never undrawn, never moved, never made again, no pop-up or sparkle starting over. Drawn by the real frame loop.
import { expect, test } from "@playwright/test";
import { open } from "./helpers.mjs";

const SIZES = [140, 260];
const emit = (page, event, payload) => page.evaluate(([e, p]) => window.__mock.emit(e, p), [event, payload]);

// Runs in the page: marks of every kind, settled; from here every frame is watched.
function arm(all) {
  const { show } = window.__stage;
  window.__stage.sleep();
  show.home();
  show.setCalm(true);
  const spots = all
    ? ["head", "forehead", "temple", "sideL", "sideR", "cheekL", "cheekR", "belly", "hip", "handL", "handR"] // not the last: with every spot taken it lies down for good
    : ["head", "forehead", "belly", "hip", "handL", "tail"];
  const kinds = ["plaster", "bandage", "patch", "ice"];
  show.marked = spots.map((spot, i) => ({ spot, kind: kinds[i % 4] }));
  show.marks.set(show.marked);
  const w = (window.__watch = {
    frames: 0,
    vanished: 0,
    moved: 0,
    again: 0,
    rebuilt: 0,
    shrunk: 0,

    log: [],
  });
  const last = new Map();
  const after = show.marks.after.bind(show.marks);
  show.marks.after = (ch, dt, visible) => {
    after(ch, dt, visible);
    if (!w.on) return;
    w.frames++;
    for (const it of show.marks.items.values()) {
      const now = {
        vis: it.g.visible,
        age: it.age,
        away: it.away,
        leave: it.leave,
        part: it.g.children[0],
        k: it.g.matrix.getMaxScaleOnAxis(),
      };
      const was = last.get(it);
      if (was && visible) {
        const tag = `${it.spot}@${show.id}`;
        if (was.vis && !now.vis && it.spot !== show.fresh) {
          w.vanished++;
          w.log.push(`vanish ${tag}`);
        }
        if (now.away !== was.away || now.leave !== undefined) {
          w.moved++;
          w.log.push(`move ${tag}`);
        }
        if (now.age < was.age) {
          w.again++;
          w.log.push(`age ${tag}`);
        }
        if (now.part !== was.part) {
          w.rebuilt++;
          w.log.push(`rebuilt ${tag}`);
        }
        if (now.vis && was.vis && now.k < was.k * 0.9) {
          w.shrunk++;
          w.log.push(`shrunk ${tag}`);
        }
      }
      last.set(it, now);
    }
  };
}

async function settle(page, ms = 1500) {
  await page.waitForTimeout(ms);
  await page.evaluate(() => (window.__watch.on = true));
}

async function verdict(page, label) {
  const w = await page.evaluate(() => {
    window.__watch.on = false;
    const { frames, vanished, moved, again, rebuilt, shrunk, log } = window.__watch;
    return { frames, vanished, moved, again, rebuilt, shrunk, log: [...new Set(log)].slice(0, 14) };
  });
  if (process.env.E2E_TABLE) console.log(label, JSON.stringify(w));
  expect(w.frames, label).toBeGreaterThan(20);
  expect(w, label).toMatchObject({ vanished: 0, moved: 0, again: 0, rebuilt: 0, shrunk: 0 });
}

for (const all of [false, true])
  test(`dashboard: pressing and turning the character keeps its marks (${all ? "all spots" : "some"})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1100, height: 760 });
    await open(page);
    await page.evaluate(arm, all);
    await settle(page);
    const box = await page.locator("#stage canvas").first().boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    for (let round = 0; round < 3; round++) {
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (const d of [20, 60, 120, 200, 260, 200, 100, 0]) {
        await page.mouse.move(x - d, y, { steps: 3 });
        await page.waitForTimeout(150);
      }
      await page.waitForTimeout(500);
      await page.mouse.move(x + 150, y, { steps: 5 });
      await page.waitForTimeout(600);
      await page.mouse.up();
      await page.waitForTimeout(1200);
    }
    await verdict(page, `dashboard ${all}`);
  });

for (const size of SIZES)
  for (const all of [false, true])
    test(`overlay ${size}: picking the character up and putting it down keeps its marks (${all ? "all spots" : "some"})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: size + 130, height: size + 180 });
      await open(page, "&window=overlay");
      await emit(page, "overlay-room", { size, left: 700, right: 700, top: 500, bottom: 500 });
      await emit(page, "holder", "overlay");
      await page.evaluate(arm, all);
      await settle(page);
      const box = await page.locator("canvas").first().boundingBox();
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      for (let round = 0; round < 3; round++) {
        await page.mouse.move(x, y);
        await page.mouse.down();
        for (const d of [10, 30, 60, 30, 0]) {
          await page.mouse.move(x + d, y, { steps: 3 });
          await page.waitForTimeout(250);
        }
        await page.waitForTimeout(1200);
        await page.mouse.up();
        await page.waitForTimeout(1500);
      }
      await verdict(page, `overlay ${size} ${all}`);
    });

// Waiting motions that turn the gaze away and back: a side view, a look at the far hills, turning round and a peek back.
const GAZES = [
  "glance",
  "wall",
  "stroll",
  "nook",
  "ceil",
  "hang",
  "perch",
  "bigyawn",
  "wiggle",
  "huff",
  "crane",
  "peep",
];
for (const where of ["dashboard", "overlay"])
  test(`${where}: waiting motions that turn its gaze keep the marks`, async ({ page }) => {
    const size = 260;
    if (where === "overlay") {
      await page.setViewportSize({ width: size + 130, height: size + 180 });
      await open(page, "&window=overlay");
      await emit(page, "overlay-room", { size, left: 700, right: 700, top: 500, bottom: 500 });
      await emit(page, "holder", "overlay");
    } else {
      await page.setViewportSize({ width: 1100, height: 760 });
      await open(page);
    }
    await page.evaluate(arm, true);
    await settle(page);
    for (const id of GAZES) {
      await page.evaluate((m) => (window.__stage.show.play(m), window.__stage.wake()), id);
      await page.waitForTimeout(4500);
    }
    await verdict(page, `${where} gazes`);
  });

// A new mark sticks at once where it is hit: a small quick bump at most, no sparkle, and it is never made again.
test("a mark that lands sticks without a sparkle", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 760 });
  await open(page);
  const r = await page.evaluate(() => {
    const { show } = window.__stage;
    window.__stage.sleep();
    show.home();
    show.setCalm(true);
    show.marked = [{ spot: "belly", kind: "plaster" }];
    show.marks.set(show.marked);
    for (let i = 0; i < 60; i++) {
      show.step(1 / 60);
      show.draw();
    }
    const first = show.marks.items.get("belly");
    show.fall();
    show.brawl.hits.downUntil = show.brawl.now + 1; // lying there a moment
    // Every burst of stars or light the stage makes (not the dust of getting up), from the frame the mark is let go until a second later.
    let released = -1;
    let sparks = 0;
    const release = show.marks.release.bind(show.marks);
    show.marks.release = () => {
      if (released === -1) released = 0;
      release();
    };
    for (const name of ["hit", "party", "love", "heal"]) {
      const f = show.fx[name];
      show.fx[name] = (...a) => {
        if (released >= 0) sparks++;
        return f.apply(show.fx, a);
      };
    }
    for (let i = 0; i < 60 * 12; i++) {
      show.step(1 / 60);
      show.draw();
      if (released >= 0 && ++released > 60) released = -2;
    }
    return { sparks, still: show.marks.items.get("belly") === first };
  });
  expect(r.still).toBe(true);
  expect(r.sparks).toBe(0);
});

test("a mark that lands grows to its size quickly, never past it", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 760 });
  await open(page);
  const r = await page.evaluate(() => {
    const { show } = window.__stage;
    window.__stage.sleep();
    show.home();
    show.setCalm(true);
    show.marked = [
      { spot: "belly", kind: "plaster" },
      { spot: "hip", kind: "patch" },
    ];
    show.marks.set(show.marked, "hip");
    const run = (n, each) => {
      for (let i = 0; i < n; i++) {
        show.step(1 / 60);
        show.draw();
        each?.(i);
      }
    };
    run(60);
    const hip = show.marks.items.get("hip");
    const sizes = [];
    show.marks.release();
    run(40, () => sizes.push(hip.g.visible ? hip.g.matrix.getMaxScaleOnAxis() : 0));
    return { sizes, full: show.marks.items.get("belly").g.matrix.getMaxScaleOnAxis() };
  });
  const full = r.sizes.at(-1);
  expect(r.sizes[0]).toBeLessThan(full * 0.9);
  expect(Math.max(...r.sizes)).toBeLessThanOrEqual(full * 1.01); // no overshoot
  expect(r.sizes[15]).toBeGreaterThan(full * 0.99); // there within a quarter of a second
  r.sizes.forEach((k, i) => i && expect(k).toBeGreaterThanOrEqual(r.sizes[i - 1] * 0.995)); // growing only, never back
});

// The swollen hands follow the same rule: pressing and turning the character, or a gaze that turns away, keeps the step
// and the look (size, colour) of both, and never hides them.
test("swollen hands keep their step and look through turning and gazes", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 760 });
  await open(page);
  await page.evaluate(() => {
    const { show } = window.__stage;
    window.__stage.sleep();
    show.home();
    show.setCalm(true);
    localStorage.setItem(`swell.${show.ch.id}`, JSON.stringify({ level: 3, at: Date.now(), dropped: false }));
    show.reload();
    const look = () =>
      show.ch.swellOf
        .map((o) =>
          [o.scale.x, o.material.color.getHexString(), o.visible && o.parent ? 1 : 0, show.swell.level].join(),
        )
        .join("|");
    const w = (window.__swelled = { first: "", changed: 0, frames: 0 });
    const apply = show.ch.apply.bind(show.ch);
    show.ch.apply = (...a) => {
      apply(...a);
      w.frames++;
      w.first ||= look();
      if (look() !== w.first) w.changed++;
    };
  });
  await page.waitForTimeout(1000);
  const box = await page.locator("#stage canvas").first().boundingBox();
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (const d of [60, 160, 260, 100, 0]) {
    await page.mouse.move(x - d, y, { steps: 3 });
    await page.waitForTimeout(300);
  }
  await page.mouse.up();
  for (const id of ["glance", "wall", "wiggle", "nook"]) {
    await page.evaluate((m) => {
      window.__stage.show.play(m);
      window.__stage.wake();
    }, id);
    await page.waitForTimeout(3500);
  }
  const r = await page.evaluate(() => window.__swelled);
  expect(r.frames).toBeGreaterThan(100);
  expect(r.first).toMatch(/,1,3\|/);
  expect(r.changed).toBe(0);
});
