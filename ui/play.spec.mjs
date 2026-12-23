// What the character does while there is nothing to do: games with the keyboard, and the ways it goes to sleep.
import { expect, test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { open, shots } from "./helpers.mjs";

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

test("play slot", async ({ page }) => {
  const out = await page.evaluate(() => {
    const { show } = window.__stage;
    show.play("slot");
    window.__run(5);
    show.draw();
    return {
      picture: show.st.r.domElement.toDataURL(), // the clock is stopped: only now is this moment on the canvas
      ks: show.pose.ks,
      scale: show.ch.root.scale.x,
      held: show.kb.keys.flatMap((k, i) => (k.mode === 3 ? [i] : [])),
    };
  });
  if (process.env.E2E_SHOT) {
    mkdirSync(shots, { recursive: true });
    writeFileSync(join(shots, "play-slot-stage.png"), Buffer.from(out.picture.split(",")[1], "base64"));
  }
  expect(out.ks).toBeGreaterThan(1.5);
  // Two keys by two: four caps make room for it.
  expect(out.held).toEqual([1, 2, 6, 7]);
  expect(out.scale).toBeGreaterThan(0.45);
  expect(out.scale).toBeLessThan(0.65);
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

const DAILY = ["neck", "rub", "doze", "wrists", "scratch", "hum"];

test("everyday fidgets start and end in the waiting pose, move smoothly, and give way to a key", async ({ page }) => {
  const out = await page.evaluate(async (ids) => {
    const { FIDGETS, FAVOURITES } = await import("/src/character/motions.ts");
    const { show } = window.__stage;
    show.sleepAfter = Infinity;
    show.playNext = Infinity;
    const run = (id, seconds) => {
      show.play("idle");
      window.__run(1);
      show.fid = { ...FIDGETS[id], t: 0, side: 1 };
      let last = { ...show.pose },
        jump = 0,
        moved = 0;
      window.__run(seconds, (s) => {
        for (const k of ["hLy", "hRy", "hRx", "bx", "bz", "y", "fLy", "kx"]) {
          const d = Math.abs(s.pose[k] - last[k]);
          jump = Math.max(jump, d);
          moved += d;
        }
        last = { ...s.pose };
      });
      return { jump, moved };
    };
    return Object.values(ids).map((id) => {
      const whole = run(id, FIDGETS[id].d + 0.5);
      const over = !show.fid && Math.abs(show.pose.hRy - 0.34) < 0.1 && Math.abs(show.pose.kx) < 0.05;
      run(id, FIDGETS[id].d / 2);
      show.keys(1, 1);
      window.__run(1);
      return {
        id,
        ...whole,
        over,
        cut: !show.fid && show.id !== "idle",
        all: Object.values(FAVOURITES).every((f) => f.includes(id)),
      };
    });
  }, DAILY);
  for (const o of out) {
    expect(o.moved, o.id).toBeGreaterThan(1);
    expect(o.jump, o.id).toBeLessThan(0.3); // in a 30th of a second
    expect([o.over, o.cut, o.all], o.id).toEqual([true, true, true]);
  }
});

test("with reduced motion none of them starts by itself", async ({ page }) => {
  const seen = await page.evaluate(() => {
    const { show } = window.__stage;
    show.setCalm(true);
    show.sleepAfter = Infinity;
    show.fidNext = 0;
    let n = 0;
    window.__run(30, (s) => (n += !!s.fid));
    return n;
  });
  expect(seen).toBe(0);
});
