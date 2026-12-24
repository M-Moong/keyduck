// The games with the wall, in the lower corners: the character stays on the screen's side of the wall, on the floor and
// in the window, touches the wall, never jumps from one frame to the next, and typing, a drag or a fall cut in at once.
// SHEET=1 writes a sheet of each to ui/shots.
import { expect, test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { open, shots } from "./helpers.mjs";

const PLAYS = ["wallClimb", "wallKick", "wallHang", "wallStand", "wallPush", "wallSpy"];
const DUR = { wallClimb: 6.5, wallKick: 4.6, wallHang: 8, wallStand: 7.2, wallPush: 8, wallSpy: 6.5 };

async function corner(page, side, { size = 175, who, hat } = {}) {
  await page.setViewportSize({ width: Math.max(440, size + 120), height: Math.max(600, size + 180) });
  await open(page, "&window=overlay");
  const near = { [side]: Math.round(size * 0.42), bottom: Math.round(size * 0.44) };
  const room = { size, left: 700, right: 700, top: 700, ...near, walls: [true, true, true, true] };
  await expect(async () => {
    await page.evaluate((r) => window.__mock.emit("overlay-room", r), room);
    expect(await page.evaluate(() => document.documentElement.style.getPropertyValue("--box"))).toBe(`${size}px`);
  }).toPass();
  await page.evaluate(() => window.__mock.emit("holder", "overlay"));
  await expect.poll(() => page.evaluate(() => window.__stage.show.id)).toBe("nook");
  await page.evaluate(
    async ([who, hat]) => {
      const stage = window.__stage;
      if (who) {
        stage.chars.delete(who);
        const ch = await stage.built(stage.show, who);
        ch.setHat(hat);
        stage.show.character(ch);
      }
      // The frames are stepped here, at once.
      stage.next = () => {};
      stage.sleep();
      for (let i = 0; i < 90; i++) stage.show.step(1 / 30);
    },
    [who, hat],
  );
}

// Plays `id` at the side as `wander` does, and looks at every frame. `type` is when keys come, in seconds.
const run = (page, { id, side, type = [], shotsAt = [] }) =>
  page.evaluate(
    ({ id, side, type, shotsAt, seconds }) => {
      const { show } = window.__stage;
      const d = side === "left" ? -1 : 1;
      const box = parseFloat(document.documentElement.style.getPropertyValue("--box"));
      const [W, H, unit] = [innerWidth, innerHeight, box / 3.5];
      const wallAt = W / 2 + d * show.walls[side] * unit;
      const floorAt = H / 2 + show.walls.bottom * unit;
      // From the corner it was in.
      show.play("nook", d);
      for (let i = 0; i < 45; i++) show.step(1 / 30);
      const x0 = d * (show.walls[side] - 1.02);
      const half = ((show.frame.width / 2) * 3.5) / show.frame.box.width - 1.1;
      const far = Math.min(Math.abs(-d * half - x0), 2.4);
      show.play(id, d);
      Object.assign(show.c.m, { a: x0, p: x0 - d * far });
      show.alone = true;
      const g = Object.assign(document.createElement("canvas"), { width: W, height: H }).getContext("2d", {
        willReadFrequently: true,
      });
      const { r, cam, scene } = show.st;
      // The character alone: no floor, shadow or confetti.
      const look = () => {
        show.draw();
        const hidden = scene.children.filter((o) => o.visible && o !== show.ch.root && !o.isLight);
        for (const o of hidden) o.visible = false;
        r.render(scene, cam);
        for (const o of hidden) o.visible = true;
        g.clearRect(0, 0, W, H);
        g.drawImage(r.domElement, 0, 0, W, H);
        const a = g.getImageData(0, 0, W, H).data;
        let [l, t, rt, b] = [W, H, -1, -1];
        for (let y = 0; y < H; y++)
          for (let x = 0; x < W; x++)
            if (a[(y * W + x) * 4 + 3] > 127) {
              l = Math.min(l, x);
              rt = Math.max(rt, x);
              t = Math.min(t, y);
              b = y;
            }
        return { l, t, r: rt + 1, b: b + 1 };
      };
      const sheet = Object.assign(document.createElement("canvas"), { width: 260 * shotsAt.length, height: 330 });
      const s = sheet.getContext("2d");
      // Distances in the scene's units. past: beyond the wall; under: below the floor; near: how close it got to it.
      const out = { past: -9, under: -9, cut: false, jump: 0, half: 0, ids: [], at: {}, after: {} };
      let was = null;
      let shot = 0;
      const n = Math.round(seconds * 30);
      for (let i = 1; i <= n; i++) {
        const t = i / 30;
        const keyed = type.some((at) => t >= at && t - 1 / 30 < at);
        if (keyed) show.keys(1, 0.1);
        show.step(1 / 30);
        if (out.ids.at(-1) !== show.id) out.ids.push(show.id);
        if (keyed) out.after[type.findIndex((at) => t >= at && t - 1 / 30 < at)] = show.id;
        // Nothing but the pose is looked at in the frames after it: the keyboard and the typing are as ever.
        const c = look();
        const past = (d > 0 ? c.r - wallAt : wallAt - c.l) / unit;
        // The first moments carry on from the corner pose, which lies a little past the edge.
        if (show.id === id && t > 0.35) {
          if (past > out.past) [out.past, out.at.past] = [past, +t.toFixed(2)];
          if ((c.b - floorAt) / unit > out.under) [out.under, out.at.under] = [(c.b - floorAt) / unit, +t.toFixed(2)];
          // Half of it at least is still on the screen.
          out.half = Math.max(out.half, (d > 0 ? (c.l + c.r) / 2 - wallAt : wallAt - (c.l + c.r) / 2) / unit);
        }
        // The window's other sides.
        if (c.t <= 0 || (d > 0 ? c.l <= 0 : c.r >= W) || c.r < 0) out.cut = true;
        const p = show.ch.bodyPoint(0, 0.75, 0).applyMatrix4(show.ch.root.matrix);
        if (was) {
          const moved = p.distanceTo(was);
          if (moved > out.jump) [out.jump, out.at.jump] = [moved, +t.toFixed(2)];
        }
        was = p;
        if (shot < shotsAt.length && t >= shotsAt[shot]) {
          show.draw();
          const cx = d > 0 ? wallAt - 230 : wallAt - 30;
          const k = r.domElement.width / W;
          s.fillStyle = "#cfd6dd";
          s.fillRect(260 * shot, 0, 260, 330);
          s.drawImage(r.domElement, cx * k, (floorAt - 300) * k, 260 * k, 330 * k, 260 * shot, 0, 260, 330);
          s.fillStyle = "#e0245e";
          s.fillRect(260 * shot + wallAt - cx, 0, 1, 330);
          s.fillRect(260 * shot, 300, 260, 1);
          s.fillStyle = "#000";
          s.fillText(`${show.id} ${t.toFixed(1)}s`, 260 * shot + 4, 12);
          shot++;
        }
      }
      out.sheet = shotsAt.length ? sheet.toDataURL() : "";
      out.x = show.pose.x;
      return out;
    },
    { id, side, type, shotsAt, seconds: DUR[id] + 0.5 },
  );

function save(name, data) {
  if (!process.env.SHEET || !data) return;
  mkdirSync(shots, { recursive: true });
  writeFileSync(join(shots, `${name}.png`), Buffer.from(data.split(",")[1], "base64"));
}

function judge(got, id, what) {
  const info = `${what} ${id} ${JSON.stringify({ ...got, sheet: undefined })}`;
  expect(got.cut, `cut off by the window: ${info}`).toBe(false);
  expect(got.under, `under the floor: ${info}`).toBeLessThan(0.25);
  expect(got.jump, `jumped: ${info}`).toBeLessThan(0.3);
  expect(got.ids, info).toEqual([id, "nook"]);
  if (id === "wallSpy") {
    expect(got.past, `never looked past the edge: ${info}`).toBeGreaterThan(0.5);
    expect(got.half, `more than half gone: ${info}`).toBeLessThan(0.1);
  } else {
    expect(got.past, `into the wall: ${info}`).toBeLessThanOrEqual(0.12);
    expect(got.past, `never touched the wall: ${info}`).toBeGreaterThan(-0.1);
  }
}

for (const side of ["right", "left"]) {
  test(`in the lower ${side} corner each stays by the wall and on the floor, from start to end`, async ({ page }) => {
    test.setTimeout(600_000);
    await corner(page, side);
    for (const id of PLAYS) {
      const shotsAt = [0.14, 0.3, 0.45, 0.6, 0.75, 0.9].map((u) => u * DUR[id]);
      const got = await run(page, { id, side, shotsAt });
      save(`${side}-${id}`, got.sheet);
      judge(got, id, side);
    }
  });

  test(`in the lower ${side} corner a key at the start, middle or end goes back to the keyboard`, async ({ page }) => {
    test.setTimeout(600_000);
    await corner(page, side);
    for (const id of PLAYS)
      for (const at of [0.1, DUR[id] / 2, DUR[id] - 0.6]) {
        const got = await run(page, { id, side, type: [at], shotsAt: [at, at + 0.1, at + 0.5] });
        save(`${side}-${id}-typed-${Math.round(at * 10)}`, got.sheet);
        const info = `${side} ${id} at ${at}: ${JSON.stringify({ ...got, sheet: undefined })}`;
        const hung = id === "wallHang" && at === DUR[id] / 2;
        if (hung) expect(got.after[0], info).toBe("wallHangType");
        else expect(PLAYS, info).not.toContain(got.after[0]);
        expect(got.cut, info).toBe(false);
        expect(got.jump, info).toBeLessThan(0.6);
      }
    // Typing on while it hangs: a moment up there with one paw, then down to the keys.
    const got = await run(page, { id: "wallHang", side, type: [3, 3.3, 3.6, 4, 4.3], shotsAt: [3.05, 3.4, 3.9, 4.2] });
    save(`${side}-hang-typing`, got.sheet);
    expect([got.after[0], got.after[2]]).toEqual(["wallHangType", "wallHangType"]);
    expect(got.after[3]).not.toContain("wall");
    expect(got.jump).toBeLessThan(0.6);
  });
}

// The smallest and the largest, and every character with the widest hat on.
for (const [who, hat, size] of [
  ["duck", "straw", 35],
  ["dog", "straw", 175],
  ["cat", "beanie", 350],
  ["duck", "straw", 350],
])
  test(`${who} with the ${hat} at ${size} pt stays by the wall`, async ({ page }) => {
    test.setTimeout(600_000);
    await corner(page, "right", { size, who, hat });
    for (const id of PLAYS) {
      const got = await run(page, {
        id,
        side: "right",
        shotsAt: size === 175 ? [0.3, 0.5, 0.7].map((u) => u * DUR[id]) : [],
      });
      save(`${who}-${size}-${id}`, got.sheet);
      judge(got, id, `${who} ${size}`);
    }
  });

test("a drag or a fall cuts in, and reduced motion or a second screen beside it leaves them out", async ({ page }) => {
  await corner(page, "right");
  const got = await page.evaluate(() => {
    const { show } = window.__stage;
    const from = (fn) => {
      show.play("wallStand", 1);
      show.alone = true;
      for (let i = 0; i < 90; i++) show.step(1 / 30);
      fn();
      show.step(1 / 30);
      return show.id;
    };
    return [from(() => show.lift(true)), from(() => show.fall())];
  });
  expect(got).toEqual(["held", "down"]);
  // What it does by itself in eight minutes.
  const done = () =>
    page.evaluate(() => {
      const { show } = window.__stage;
      show.brawl.reset();
      show.sleepAfter = 1e9;
      show.home();
      const ids = [];
      let was = false;
      for (let i = 0; i < 480 * 30; i++) {
        show.step(1 / 30);
        if (show.alone && !was) ids.push(show.id);
        was = show.alone;
      }
      return ids;
    });
  const ids = await done();
  // Turn and turn about, and every one of them soon.
  const onWall = ids.slice(0, 12).map((id) => id.startsWith("wall"));
  expect(onWall.every((on, i) => !i || on !== onWall[i - 1])).toBe(true);
  expect(new Set(ids.slice(0, 24).filter((id) => id.startsWith("wall"))).size).toBe(6);
  expect(ids.some((id, i) => id === ids[i - 1])).toBe(false);
  await page.evaluate(() => window.__stage.show.setCalm(true));
  expect(await done()).toEqual([]);
  await page.evaluate(() => {
    const { show } = window.__stage;
    show.setCalm(false);
    show.setWalls({ bottom: show.walls.bottom }); // another display lies beyond the side
  });
  expect((await done()).filter((id) => id.startsWith("wall"))).toEqual([]);
});
