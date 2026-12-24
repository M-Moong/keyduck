// The hats: choosing one, what follows it, and every motion under the biggest two. A hat that is on must not be under
// the floor, in the keyboard or upside down, nor away from its head, nor cut off by the window; while something is
// where it goes it is taken off. LOG=1 prints for each act the share of its frames the hat was off.
import { expect, test } from "@playwright/test";
import { open, rectOf, resize } from "./helpers.mjs";

const HATS = ["sprout", "egg", "tangerine", "beanie", "hardhat", "straw", "rubberduck", "crown", "bow"];
const panel = async (page) => {
  await page.evaluate(() => document.querySelector("#devpanel")?.remove());
  await page.click("#open-settings");
};
const settings = (page) => page.evaluate(() => window.__TAURI_INTERNALS__.invoke("get_settings"));
const hatOn = (page) => page.evaluate(() => window.__stage.show.ch.hat?.id ?? "");
const tileSources = (page) => page.$$eval("[data-char] img", (all) => all.map((i) => i.src));

test("choosing a hat: saved, worn at once, kept across characters, not on the character tiles", async ({ page }) => {
  await open(page);
  await panel(page);
  await expect(page.locator("[data-hat]")).toHaveCount(HATS.length + 1);
  await expect(page.locator('[data-hat=""]')).toHaveAttribute("aria-checked", "true");
  await expect(page.locator('[data-hat="beanie"] span')).toHaveText("비니");
  const plain = await tileSources(page);

  await page.click('[data-hat="crown"]');
  await expect.poll(() => hatOn(page)).toBe("crown");
  expect((await settings(page)).hat).toBe("crown");
  await expect(page.locator('[data-hat="crown"]')).toHaveAttribute("aria-checked", "true");
  await page.waitForTimeout(800); // long enough for a picture with the hat to have been taken
  expect(await tileSources(page)).toEqual(plain);

  await page.click('.tile[data-char="cat"]');
  await expect.poll(() => page.evaluate(() => window.__stage.show.ch.id)).toBe("cat");
  expect(await hatOn(page)).toBe("crown");
  expect((await settings(page)).hat).toBe("crown");

  await page.locator('[data-hat="crown"]').press("ArrowRight");
  await expect.poll(() => hatOn(page)).toBe("bow");

  await page.click('[data-hat=""]');
  await expect.poll(() => hatOn(page)).toBe("");
  expect(await page.evaluate(() => window.__stage.show.ch.legend.material.visible)).toBe(true);
});

test("a hat chosen in another window shows here: the character, its window over the desktop and the panel", async ({
  page,
}) => {
  const change = (hat) =>
    page.evaluate(async (hat) => {
      const s = await window.__TAURI_INTERNALS__.invoke("get_settings");
      window.__mock.emit("settings-changed", { ...s, hat });
    }, hat);
  await open(page);
  await change("egg");
  await expect.poll(() => hatOn(page)).toBe("egg");
  await open(page, "&window=overlay&hat=straw");
  expect(await hatOn(page)).toBe("straw");
  await change("sprout");
  await expect.poll(() => hatOn(page)).toBe("sprout");

  await page.goto("/panel.html?lang=ko");
  const picture = () => page.evaluate(() => document.querySelector("#stage canvas").toDataURL());
  await page.waitForTimeout(800);
  const bare = await picture();
  await change("beanie");
  await expect.poll(picture, { timeout: 20_000 }).not.toBe(bare);
  await page.waitForTimeout(500);
  const hatted = await picture();
  await change("");
  await expect.poll(picture).not.toBe(hatted);
});

test("reduced motion: the hat only rides, and is taken off at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "&hat=crown");
  const seen = await page.evaluate(() => {
    const { hat } = window.__stage.show.ch;
    hat.knock(1);
    hat.step(-100, 1 / 60);
    const riding = [hat.worn, hat.lift, hat.tossed >= 1.8];
    hat.block();
    hat.step(0, 1 / 60);
    return [...riding, hat.worn];
  });
  expect(seen).toEqual([1, 0, true, 0]);
});

// Called for every frame drawn. A thing is wrong only when it stays so: taking a hat off takes a few frames.
function watch() {
  const { show } = window.__stage;
  // The real drawing first: it is what aims the camera.
  Object.getPrototypeOf(show).draw.call(show);
  const ch = show.ch,
    hat = ch.hat,
    seen = window.__seen;
  seen.frames++;
  if (!ch.root.visible || !hat.g.visible || hat.worn < 0.9) {
    seen.off++;
    seen.run = {};
    return;
  }
  ch.root.updateMatrixWorld();
  const V3 = ch.headTop().constructor;
  const world = hat.g.matrix.clone().premultiply(ch.root.matrixWorld);
  const points = hat.points.map((p) => p.clone().applyMatrix4(world));
  const tossed = hat.tossed < 1.8;
  const wrong = {};
  if (!tossed) {
    if (new V3(0, 1, 0).transformDirection(world).y < -0.2) wrong.upsideDown = true;
    if (show.st.floor.visible && Math.min(...points.map((p) => p.y)) < -0.12) wrong.underFloor = true;
    if (show.kb.group.visible) {
      const inverse = show.kb.group.matrix.clone().invert();
      // The keyboard's own box (props.ts): 3.0 by 1.88, 0.31 high.
      const inside = points.some((p) => {
        const q = p.clone().applyMatrix4(inverse);
        return Math.abs(q.x) < 1.45 && Math.abs(q.z) < 0.9 && q.y > 0.02 && q.y < 0.29;
      });
      if (inside) wrong.inKeyboard = true;
    }
    const head = ch.skin(hat.anchor.x, hat.anchor.y, hat.anchor.z, new V3());
    if (new V3().setFromMatrixPosition(hat.g.matrix).distanceTo(head) > 0.6) wrong.floating = true;
  }
  const on = (p) => {
    const v = p.clone().project(show.st.cam);
    // A pixel or two at the very edge is let be.
    return Math.abs(v.x) <= 1.02 && Math.abs(v.y) <= 1.02;
  };
  // Where the body itself reaches out of the window, the hat (narrower than it) goes with it.
  const body = [-1, 1].map((s) => ch.bodyPoint(s, 0.75, 0).applyMatrix4(ch.root.matrixWorld));
  if ([...body, ch.headTop().applyMatrix4(ch.root.matrixWorld)].every(on) && !points.every(on)) wrong.cutOff = true;
  for (const k of Object.keys(wrong)) {
    seen.run[k] = (seen.run[k] ?? 0) + 1;
    if (seen.run[k] === 5) seen.wrong.push(`${k} at frame ${seen.frames}`);
  }
  for (const k of Object.keys(seen.run)) if (!wrong[k]) delete seen.run[k];
}

async function prepare(page, who, hat) {
  page.on("pageerror", (e) => {
    throw e;
  });
  await page.evaluate(
    async ([who, hat, src]) => {
      const stage = window.__stage;
      stage.chars.delete(who);
      const ch = await stage.built(stage.show, who);
      ch.setHat(hat);
      stage.show.character(ch);
      // Only where things are is looked at: the camera is aimed as ever, nothing is drawn.
      stage.show.st.r.render = () => {};
      window.__watch = new Function("return " + src)();
      let n = 1;
      Math.random = () => (n = (n * 48271) % 2147483647) / 2147483647;
    },
    [who, hat, watch.toString()],
  );
  await page.clock.install();
  await page.waitForTimeout(300);
}

// Plays each act through, watching every frame. `start` runs in the page and begins one.
async function playAll(page, acts, start) {
  const found = [];
  let frames = 0;
  for (const [act, seconds, group] of acts) {
    await page.evaluate(
      ([src, act, group]) => {
        const { show } = window.__stage;
        window.__seen = { frames: 0, off: 0, run: {}, wrong: [] };
        clearInterval(window.__typing);
        new Function("return " + src)()(show, act, group);
        show.draw = window.__watch;
      },
      [start.toString(), act, group],
    );
    await page.clock.runFor(seconds * 1000);
    const seen = await page.evaluate(() => window.__seen);
    frames += seen.frames;
    if (process.env.LOG && seen.off) console.log(act, `${Math.round((100 * seen.off) / seen.frames)}% off`);
    found.push(...seen.wrong.map((w) => `${act}: ${w}`));
  }
  expect(frames, "hardly anything was looked at").toBeGreaterThan(2000);
  return found;
}

const BIGGEST = ["straw", "beanie"]; // the widest and the tallest
const CHARS = ["duck", "dog", "cat"];

for (const hat of BIGGEST)
  for (const who of CHARS) {
    test(`every act on the dashboard under the ${hat}, ${who}`, async ({ page }) => {
      test.setTimeout(600_000);
      await open(page);
      await prepare(page, who, hat);
      const acts = await page.evaluate(async () => {
        const { MOTIONS, FIDGETS } = await import("/src/character/motions.ts");
        return (
          [...document.querySelectorAll("#devpanel section button")]
            .map((b) => b.dataset.act)
            // Looking past the edge is what that one is for.
            .filter((a) => !/^(marks:|char:|reset)|wallSpy/.test(a))
            .map((a) => {
              const m = a.startsWith("motion:") && MOTIONS[a.slice(7)];
              const D = m
                ? (m.dur ?? { nook: 26, ceil: 13, mask: 10, pillow: 8 }[a.slice(7)] ?? 5)
                : a.startsWith("fall:")
                  ? 13
                  : a.startsWith("brink")
                    ? 8
                    : /^(care:|heal|ambulance|revive)/.test(a)
                      ? 18
                      : a.startsWith("fidget:")
                        ? FIDGETS[a.slice(7)].d + 0.3
                        : a === "pet:long"
                          ? 11
                          : 8;
              return [a, D];
            })
        );
      });
      const found = await playAll(page, acts, (show, act) => {
        document.querySelector('#devpanel [data-act="reset"]').click();
        document.querySelector(`#devpanel [data-act="${act}"]`).click();
      });
      expect(found).toEqual([]);
    });

    // Over the desktop: with room all round, and standing on the bottom edge of the screen in a corner.
    test(`every motion over the desktop under the ${hat}, ${who}`, async ({ page }) => {
      test.setTimeout(600_000);
      await page.setViewportSize({ width: 320, height: 370 });
      await open(page, "&window=overlay");
      const rooms = [
        { size: 190, left: 700, right: 700, top: 500, bottom: 500 },
        { size: 190, left: 95, right: 700, top: 500, bottom: 83 },
      ];
      const room = async (box) => {
        await expect(async () => {
          await page.evaluate((b) => window.__mock.emit("overlay-room", b), box);
          expect(await page.evaluate(() => document.documentElement.style.getPropertyValue("--box"))).toBe("190px");
        }).toPass();
      };
      await room(rooms[0]);
      await page.evaluate(() => window.__mock.emit("holder", "overlay"));
      await prepare(page, who, hat);
      const acts = await page.evaluate(async () => {
        const { MOTIONS } = await import("/src/character/motions.ts");
        return Object.entries(MOTIONS)
          .filter(([id]) => id !== "blown")
          .map(([id, m]) => [id, m.dur ?? 5, m.group]);
      });
      const found = [];
      for (const box of rooms) {
        await page.evaluate((b) => window.__mock.emit("overlay-room", { ...b, walls: [true, true, true, true] }), box);
        // The games with the wall go with one at their side: only in the corner, the left one.
        const here = box === rooms[0] ? acts.filter(([id]) => !id.startsWith("wall") || id === "wallslam") : acts;
        found.push(
          ...(await playAll(page, here, (show, id, group) => {
            show.setRunning(true);
            show.play(id, id.startsWith("wall") && id !== "wallslam" && id !== "wall" ? -1 : undefined);
            // Typing motions only go on while keys come in.
            const pace = { slow: 500, normal: 200, fast: 100 }[group];
            if (pace) window.__typing = setInterval(() => show.keys(1, 0.1), pace);
          })),
        );
      }
      expect(found).toEqual([]);
    });
  }

// Where on the page the hat's points are.
const onPage = (page) =>
  page.evaluate(() => {
    const { show } = window.__stage;
    const ch = show.ch;
    ch.root.updateMatrixWorld();
    const world = ch.hat.g.matrix.clone().premultiply(ch.root.matrixWorld);
    const r = document.querySelector("#stage canvas:not(.still canvas)").getBoundingClientRect();
    return ch.hat.points.map((p) => {
      const v = p.clone().applyMatrix4(world).project(show.st.cam);
      return [r.x + ((v.x + 1) / 2) * r.width, r.y + ((1 - v.y) / 2) * r.height];
    });
  });
const top = (points) => points.reduce((a, b) => (b[1] < a[1] ? b : a));

for (const hat of ["beanie", "crown"])
  test(`a click on the ${hat} is a click on the character`, async ({ page }) => {
    await open(page, `&hat=${hat}`);
    await page.waitForTimeout(800);
    const [x, y] = top(await onPage(page));
    // A little under its very top, on the hat itself.
    const at = [x, y + 6];
    expect(await page.evaluate(([x, y]) => window.__stage.solid(x, y), at)).toBe(true);
    await page.evaluate(() => {
      const { show } = window.__stage;
      window.__struck = 0;
      const strike = show.brawl.strike.bind(show.brawl);
      show.brawl.strike = (...a) => (window.__struck++, strike(...a));
    });
    await page.mouse.click(...at);
    expect(await page.evaluate(() => window.__struck)).toBe(1);
  });

for (const hat of BIGGEST.concat("crown"))
  test(`over the desktop neither the bubble nor the buttons lie on the ${hat}, and it is inside the window`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 370 });
    await open(page, `&window=overlay&hat=${hat}`);
    const box = { size: 190, left: 700, right: 700, top: 500, bottom: 500 };
    await expect(async () => {
      await page.evaluate((b) => window.__mock.emit("overlay-room", b), box);
      expect(await page.evaluate(() => document.documentElement.style.getPropertyValue("--box"))).toBe("190px");
    }).toPass();
    await page.evaluate(() => {
      window.__mock.emit("holder", "overlay");
      document.getElementById("say").textContent = "오늘도 열심히 두드려 볼까?";
    });
    await page.waitForTimeout(800);
    const points = await onPage(page);
    // Shown only now: the app puts them away again while there is nothing to treat.
    await page.evaluate(() => {
      for (const id of ["kit", "ice"]) document.getElementById(id).hidden = false;
    });
    const rects = await page.$$eval(".say span, .kit:not([hidden])", (all) =>
      all.map((e) => e.getBoundingClientRect().toJSON()),
    );
    expect(rects.length).toBeGreaterThan(1);
    for (const [x, y] of points) {
      expect(x > 0 && x < 320 && y > 0 && y < 370, `hat at ${x} ${y}`).toBe(true);
      for (const r of rects) expect(x > r.left && x < r.right && y > r.top && y < r.bottom).toBe(false);
    }
  });

// Runs in the page. Poses the character, then counts the edges of the ears' skin that go through the hat, and (for the
// hats that sit between the ears) the places of the hat that lie under an ear.
async function earsAgainstHat([hats, poses]) {
  const { REST } = await import("/src/character/rig.ts");
  const THREE = await import("/node_modules/.vite/deps/three.js");
  const ch = window.__stage.show.ch;
  const { position, aLimb } = ch.shapes.body.attrs;
  const ears = new Set(["earL", "earR"].map((n) => ch.limbs[n].i));
  const index = ch.shapes.body.index;
  const ofEar = (i) => ears.has(aLimb.data[i * 3]) && aLimb.data[i * 3 + 1] > 0.6;
  const edges = new Map();
  const tris = [];
  for (let t = 0; t < index.length; t += 3) {
    const v = [index[t], index[t + 1], index[t + 2]];
    if (!v.every(ofEar)) continue;
    tris.push(v);
    for (let k = 0; k < 3; k++) {
      const [a, b] = [v[k], v[(k + 1) % 3]];
      edges.set(a < b ? `${a} ${b}` : `${b} ${a}`, [a, b]);
    }
  }
  const out = {};
  const ray = new THREE.Raycaster();
  for (const hat of hats) {
    ch.setHat(hat);
    for (const [name, pose] of Object.entries(poses)) {
      for (let i = 0; i < 300; i++) ch.apply({ ...REST, ...pose }, 1 / 60);
      ch.root.updateMatrixWorld(true);
      // The shader's skinning, as rig.ts outline() does it.
      const at = new Map();
      const skinned = (i) => {
        if (!at.has(i)) {
          const [x, y, z] = position.data.slice(i * 3, i * 3 + 3);
          const [bone, w, w2] = aLimb.data.slice(i * 3, i * 3 + 3);
          const p = ch.skin(x, y, z, new THREE.Vector3());
          const outer = new THREE.Vector3(x, y, z).applyMatrix4(ch.bones[bone + 1]);
          const inner = new THREE.Vector3(x, y, z).applyMatrix4(ch.bones[bone]);
          at.set(i, p.lerp(inner.lerp(outer, w2), w).applyMatrix4(ch.root.matrixWorld));
        }
        return at.get(i);
      };
      const meshes = ch.hat.g.children;
      for (const m of meshes) m.material.side = THREE.DoubleSide;
      let through = 0;
      for (const [a, b] of edges.values()) {
        const from = skinned(a),
          to = skinned(b);
        const length = from.distanceTo(to);
        ray.set(from, to.clone().sub(from).normalize());
        ray.far = length;
        if (ray.intersectObjects(meshes, false).length) through++;
      }
      let under = 0;
      if (!["beanie", "hardhat", "straw", "bow"].includes(hat)) {
        const skin = new THREE.BufferGeometry().setFromPoints(tris.flat().map(skinned));
        const ear = new THREE.Mesh(skin, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
        const up = new THREE.Vector3(0, 1, 0).transformDirection(
          ch.hat.g.matrix.clone().premultiply(ch.root.matrixWorld),
        );
        ray.far = 2;
        for (const m of meshes) {
          const hp = m.geometry.attributes.position,
            corners = m.geometry.index;
          for (let i = 0; i < corners.count; i += 7) {
            const p = new THREE.Vector3().fromBufferAttribute(hp, corners.getX(i)).applyMatrix4(ch.hat.g.matrix);
            ray.set(p.applyMatrix4(ch.root.matrixWorld), up);
            if (ray.intersectObject(ear).length) under++;
          }
        }
      }
      if (through || under) out[`${hat} ${name}`] = { through, under };
    }
  }
  return { edges: edges.size, out };
}

const EAR_POSES = {
  rest: {},
  down: { earL: -0.9, earR: -0.9 },
  forward: { earF: 1 },
  back: { earF: -1 },
  up: { earL: 1, earR: 1 },
};

for (const [who, query] of [
  ["cat", "&char=cat"],
  ["the user's own keycap with pointed ears", "&pic&char=cat"],
])
  test(`no hat goes through the ears or lies under them: ${who}`, async ({ page }) => {
    await open(page, query);
    const { edges, out } = await page.evaluate(earsAgainstHat, [HATS, EAR_POSES]);
    expect(edges, "no ears were looked at").toBeGreaterThan(500);
    expect(out).toEqual({});
  });

test("a hat goes on the user's own keycap too, and the word on top gives way", async ({ page }) => {
  await open(page, "&pic&hat=bow");
  const worn = () =>
    page.evaluate(() => {
      const ch = window.__stage.show.ch;
      return [!!ch.own, ch.hat?.id, ch.legend.material.visible];
    });
  await expect.poll(worn).toEqual([true, "bow", false]);
});

const tile = (page, hat) => page.locator(`[data-hat="${hat}"]`);
const titles = (page) => page.locator("[data-title]:visible");

test("a hat opens at its count and not one key before, also while the settings are open", async ({ page }) => {
  await open(page, "&total=9999");
  await panel(page);
  await expect(tile(page, "sprout")).toHaveAttribute("aria-disabled", "true");
  await expect(tile(page, "sprout")).toHaveAccessibleName("새싹, 잠김. 누적 10,000타에 열려요.");
  await expect(tile(page, "sprout").locator("small")).toHaveText("1만 타 필요");
  await expect(tile(page, "sprout").locator(".lock")).toBeVisible();
  await expect(tile(page, "bow")).toHaveAttribute("aria-disabled", "false");
  await expect(page.locator("#hat-progress")).toHaveText("지금까지 9,999타 · 새싹까지 1타");
  await expect(titles(page)).toHaveText(["없음"]);
  await tile(page, "sprout").click({ force: true });
  expect((await settings(page)).hat).toBe("");

  await page.evaluate(() => window.__mock.type(1));
  await expect(tile(page, "sprout")).toHaveAttribute("aria-disabled", "false");
  await expect(tile(page, "sprout").locator("small")).toHaveText("1만 타 달성");
  await expect(tile(page, "sprout").locator(".lock")).toBeHidden();
  await expect(page.locator("#hat-progress")).toHaveText("지금까지 10,000타 · 달걀 프라이까지 40,000타");
  await expect(titles(page)).toHaveText(["없음", "새싹 타자"]);
  // Nothing is put on by itself.
  expect((await settings(page)).hat).toBe("");

  // Clearing the records leaves it open.
  await page.evaluate(() => window.__TAURI_INTERNALS__.invoke("clear_records", { all: true }));
  await page.evaluate(() => window.__mock.type(1));
  await expect(tile(page, "sprout")).toHaveAttribute("aria-disabled", "false");
});

test("a hat tile is two lines at most, and a locked one does not answer a press", async ({ page }) => {
  await open(page, "&total=10000");
  await panel(page);
  await expect(tile(page, "")).toHaveText("없음");
  await expect(tile(page, "bow").locator("small")).toHaveText("기본 모자");
  for (const [scheme, lang] of [
    ["light", "ko"],
    ["dark", "en"],
  ]) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.click("#stab-general");
    await page.click(`[data-lang="${lang}"]`);
    await page.click("#stab-look");
    const tiles = await page.$$eval("[data-hat]", (all) =>
      all.map((b) => ({
        height: Math.round(b.getBoundingClientRect().height),
        // A text wider than its tile, or over more than one line.
        spills: [...b.querySelectorAll("span, small")].some(
          (e) => e.getClientRects().length > 0 && (e.scrollWidth > b.clientWidth || e.offsetHeight > 20),
        ),
      })),
    );
    expect(new Set(tiles.map((x) => x.height)).size, `${scheme} ${lang}`).toBe(1);
    expect(tiles.filter((x) => x.spills).length, `${scheme} ${lang}`).toBe(0);
  }
  const locked = tile(page, "egg");
  await expect(locked).toHaveCSS("cursor", "default");
  await expect(locked).toHaveAttribute("aria-disabled", "true");
  await locked.hover({ force: true });
  await page.mouse.down();
  await expect(locked).toHaveCSS("transform", "none");
  await page.mouse.up();
  expect((await settings(page)).hat).toBe("");
});

test("the keyboard reaches a locked hat without putting it on", async ({ page }) => {
  await open(page, "&total=10000");
  await panel(page);
  await tile(page, "").press("ArrowRight");
  await expect.poll(() => hatOn(page)).toBe("sprout");
  await tile(page, "sprout").press("ArrowRight");
  await expect(tile(page, "egg")).toBeFocused();
  expect((await settings(page)).hat).toBe("sprout");
  await tile(page, "egg").press("Enter");
  expect((await settings(page)).hat).toBe("sprout");
  // The chips of titles not yet open are not in the way of the arrows.
  await page.locator('[data-title=""]').press("ArrowRight");
  await expect.poll(async () => (await settings(page)).title).toBe("sprout");
  await page.locator('[data-title="sprout"]').press("ArrowRight");
  await expect.poll(async () => (await settings(page)).title).toBe("");
});

test("a sprout worn from before stays open, its title does not", async ({ page }) => {
  await open(page, "&total=0&hat=sprout&kept");
  await panel(page);
  await expect(tile(page, "sprout")).toHaveAttribute("aria-disabled", "false");
  await expect(tile(page, "sprout").locator("small")).toHaveText("");
  await expect(tile(page, "egg")).toHaveAttribute("aria-disabled", "true");
  await expect(titles(page)).toHaveText(["없음"]);
  await tile(page, "").click();
  await tile(page, "sprout").click();
  await expect.poll(() => hatOn(page)).toBe("sprout");
});

test("the title is chosen apart from the hat and shows on the name tag, in either language", async ({ page }) => {
  await open(page, "&total=250000&hat=sprout");
  const tag = page.locator("#nametag");
  await expect(tag).toHaveText("오리");
  await panel(page);
  await expect(titles(page)).toHaveText(["없음", "새싹 타자", "손끝이 뜨끈", "손끝이 상큼", "꾹꾹이 장인"]);
  await page.click('[data-title="tangerine"]');
  await expect(tag).toHaveText("오리손끝이 상큼");
  expect(await hatOn(page)).toBe("sprout");
  await page.click('[data-hat="egg"]');
  await expect.poll(() => hatOn(page)).toBe("egg");
  await expect(tag.locator("span")).toHaveText("손끝이 상큼");
  await page.click('.tile[data-char="cat"]');
  await expect(tag).toHaveText("고양이손끝이 상큼");

  await page.click("#stab-general");
  await page.click('[data-lang="en"]');
  await expect(tag).toHaveText("CatZesty Fingers");
  await page.click("#stab-look");
  await expect(page.locator("#hat-progress")).toHaveText("250,000 keys so far · 50,000 to Hard hat");
  await expect(tile(page, "crown").locator("small")).toHaveText("Need 1M");
  await expect(tile(page, "egg").locator("small")).toHaveText("50K reached");
  await page.click('[data-title=""]');
  await expect(tag.locator("span")).toBeHidden();
  await expect(tag).toHaveText("Cat");
});

for (const scheme of ["light", "dark"])
  for (const layout of ["default", "hud"])
    test(`the name tag pushes nothing, ${layout} ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      for (const [w, h] of [
        [800, 700],
        [880, 760],
      ]) {
        await resize(page, w, h);
        await open(page, `&layout=${layout}&total=1000000&title=hardhat`);
        await page.evaluate(() => document.querySelector("#devpanel")?.remove());
        await expect(page.locator("#nametag")).toContainText("키보드 현장반장");
        const tag = await rectOf(page, "#nametag");
        expect(tag.l >= 0 && tag.r <= w && tag.t >= 0 && tag.b <= h - 28).toBe(true);
        const others = ["#weapons .bar", "#weapons .pet", ...(layout === "hud" ? [".stats", ".top"] : [".controls"])];
        for (const sel of others) {
          const o = await rectOf(page, sel);
          const apart = tag.r <= o.l || tag.l >= o.r || tag.b <= o.t || tag.t >= o.b;
          expect(apart, `${sel} at ${w}x${h}`).toBe(true);
        }
        const scrolls = await page.evaluate(() => {
          const el = document.documentElement;
          return el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth;
        });
        expect(scrolls).toBe(false);
      }
    });

test("the toast tells of opened hats, together with each other and with 10,000 keys", async ({ page }) => {
  await page.setViewportSize({ width: 340, height: 96 });
  const tell = (keys, hats) => page.evaluate((p) => window.__mock.emit("toast-show", p), { keys, hats, test: false });
  const picture = page.locator("#stage .still img").last();
  const load = async (query) => {
    await page.goto(`/toast.html?${query}`);
    await expect.poll(() => page.evaluate(() => window.__mock?.sent.some(([c]) => c === "toast_ready"))).toBe(true);
  };

  await load("lang=ko&char=dog");
  await tell(0, ["sprout"]);
  await expect(page.locator("#t-title")).toHaveText("새 모자: 새싹");
  await expect(page.locator("#t-line")).toHaveText("누적 1만 타 · 칭호 ‘새싹 타자’");
  // The character wearing it, which the settings are not told to put on.
  await expect(picture).toHaveAttribute("src", /^data:/, { timeout: 20_000 });
  expect((await settings(page)).hat).toBe("");

  await load("lang=ko");
  await tell(0, ["sprout", "egg", "tangerine", "beanie"]);
  await expect(page.locator("#t-title")).toHaveText("새 모자: 비니 외 3개");
  await expect(page.locator("#t-line")).toHaveText("누적 20만 타 · 칭호 ‘꾹꾹이 장인’ 외 3개");

  await load("lang=ko");
  await tell(10_000, []);
  await expect(page.locator("#t-title")).toHaveText("키보드 1만 타 돌파!");
  await tell(0, ["sprout"]);
  await expect(page.locator("#t-title")).toHaveText("키보드 1만 타 돌파!");
  await expect(page.locator("#t-line")).toHaveText("새 모자 새싹 · 칭호 ‘새싹 타자’");

  await load("lang=en&pic&hat=crown");
  await tell(50_000, ["sprout", "egg"]);
  await expect(page.locator("#t-title")).toHaveText("50,000 keystrokes!");
  await expect(page.locator("#t-line")).toHaveText("New hats: Fried egg +1 · “Toasty Tips” +1");
});

test("the milestone toast shows the hat being worn and the user's own keycap", async ({ page }) => {
  await page.setViewportSize({ width: 340, height: 96 });
  for (const query of ["hat=crown", "pic"]) {
    await page.goto(`/toast.html?lang=ko&${query}`);
    await expect.poll(() => page.evaluate(() => window.__mock?.sent.some(([c]) => c === "toast_ready"))).toBe(true);
    await page.evaluate(() => window.__mock.emit("toast-show", { keys: 10_000, hats: [], test: false }));
    await expect(page.locator("#stage .still img").last()).toHaveAttribute("src", /^data:/, { timeout: 20_000 });
  }
});
