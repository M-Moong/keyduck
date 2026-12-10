// Where the plasters and bandages sit, measured on the real picture: each mark is drawn on its own and compared
// pixel by pixel with the body, the face parts and the rest of the scene. E2E_TABLE=1 prints every number.
const CHARS = ["duck", "dog", "cat"];
// How the character is held while it is measured; `rest` plays a rest of the rage gauge `at` seconds in.
const POSES = {
  stand: { motion: "idle" },
  "glancing left": { motion: "idle", gaze: { x: -1, y: 0.6 } }, // brings the left eye towards the marks there
  knockout: { motion: "down" },
  "exhausted lying": { rest: { care: 2 }, at: 4 }, // the "timber" collapse
  "resting lying": { rest: { care: 3 }, at: 9 }, // the drip, on its side
};

// Runs in the page: puts the character in a pose and measures every spot with every kind of mark.
async function measure(who, pose, spots, kinds, shot, done) {
  const stage = window.__stage;
  const show = stage.show;
  stage.sleep(); // nothing moves while it is measured
  const random = Math.random;
  let seed = 1;
  Math.random = () => (seed = (seed * 48271) % 2147483647) / 2147483647; // the same glances and blinks every run
  // A new character and the same clock, so that it stands the same whatever ran before.
  stage.chars.delete(who);
  show.character(await stage.built(show, who));
  show.now = show.lastStir = 100;
  show.orbit = show.orbitTo = 0;
  show.setRunning(true);
  show.setCalm(true);
  show.petTool = false; // another test may have left the petting hand chosen, which would float in front
  show.rage(0, null);
  show.play("idle");
  const run = (seconds) => {
    for (let i = 0; i < seconds * 60; i++) show.step(1 / 60);
  };
  // The glance of the test before would stay: its next one is due by a clock that is set back here.
  [show.lookTo, show.lookNext] = pose.gaze ? [pose.gaze, 1e9] : [{ x: 0, y: 0 }, 0];
  run(1);
  if (pose.rest)
    show.rage(100, {
      boom: false,
      hospital: false,
      preview: true,
      ...pose.rest,
      until: performance.now() + (20 - pose.at) * 1000,
    });
  else show.play(pose.motion);
  run(2);
  show.draw();

  const { r, scene, cam } = show.st;
  const ch = show.ch;
  const marks = show.marks;
  const gl = r.getContext();
  const W = gl.drawingBufferWidth;
  const H = gl.drawingBufferHeight;
  const drawn = [];
  scene.traverse((o) => (o.isMesh || o.isPoints || o.isLine || o.isSprite) && drawn.push([o, o.visible]));
  const within = (o, top) => {
    for (; o; o = o.parent) if (o === top) return true;
    return false;
  };
  const only = (test) => {
    for (const [o, was] of drawn) o.visible = was && test(o);
    for (const g of marks.root.children) g.traverse((o) => o.isMesh && (o.visible = test(o)));
  };
  const pixels = () => {
    const buf = new Uint8Array(W * H * 4);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    const on = [];
    for (let i = 0; i < W * H; i++) if (buf[i * 4 + 3] > 127) on.push(i);
    return on;
  };
  const alone = (test) => {
    only(test);
    r.render(scene, cam);
    return pixels();
  };
  // The pixels of `of` that are not behind `front`.
  const over = (front, of) => {
    only(front);
    r.render(scene, cam);
    r.autoClear = false;
    r.clearColor();
    only(of);
    r.render(scene, cam);
    r.autoClear = true;
    return pixels();
  };
  const body = ch.root.children[0];
  const onBody = new Set(alone((o) => o === body));
  const onFace = new Set(alone((o) => within(o, ch.faceGroup)));
  // Where the vertex shader puts the skin of the limbs (the vertices that follow their limb alone).
  const skin = [];
  const geo = body.geometry.attributes;
  for (let i = 0; i < geo.position.count; i++) {
    if (geo.aLimb.getY(i) < 0.9) continue;
    const p = ch.root.position.clone().fromBufferAttribute(geo.position, i);
    const bone = Math.round(geo.aLimb.getX(i));
    skin.push(
      p
        .clone()
        .applyMatrix4(ch.bones[bone])
        .lerp(p.applyMatrix4(ch.bones[bone + 1]), geo.aLimb.getZ(i)),
    );
  }
  const out = [];
  const css = r.domElement.getBoundingClientRect();
  const look = (spot, kind, group) => {
    const mine = (o) => within(o, group);
    const all = alone(mine);
    const seen = over((o) => !mine(o), mine);
    const kept = group.matrix.clone();
    // Pushed into the body by its own thickness and a gap of 0.1: what still shows past the body was floating.
    let deep = 0;
    const inside = group.matrixWorld.clone().invert();
    group.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry.computeBoundingBox();
      deep = Math.max(deep, o.geometry.boundingBox.clone().applyMatrix4(inside.clone().multiply(o.matrixWorld)).max.z);
    });
    const sunk = group.matrixWorld
      .clone()
      .identity()
      .makeTranslation(0, 0, -(deep + 0.1));
    group.matrix.multiply(sunk);
    group.matrixWorldNeedsUpdate = true;
    const float = over((o) => o === body, mine);
    group.matrix.copy(kept);
    group.matrixWorldNeedsUpdate = true;
    const share = (n) => Math.round((100 * n) / (all.length || 1));
    let picked = null;
    if (seen.length) {
      // The click goes where the mark can be seen: the seen pixel nearest to their middle.
      const mx = seen.reduce((s, i) => s + (i % W), 0) / seen.length;
      const my = seen.reduce((s, i) => s + Math.floor(i / W), 0) / seen.length;
      const i = seen.reduce((best, i) =>
        Math.hypot((i % W) - mx, Math.floor(i / W) - my) < Math.hypot((best % W) - mx, Math.floor(best / W) - my)
          ? i
          : best,
      );
      picked = [((i % W) / W) * css.width, ((H - 1 - Math.floor(i / W)) / H) * css.height];
    }
    out.push({
      spot,
      kind,
      px: all.length,
      seen: share(seen.length),
      body: share(all.filter((i) => onBody.has(i)).length),
      face: share(all.filter((i) => onFace.has(i)).length),
      float: share(float.length),
      picked,
    });
  };
  for (const spot of spots)
    for (const kind of kinds) {
      marks.set([{ spot, kind }]);
      marks.after(ch, 1, true);
      scene.updateMatrixWorld();
      const row = (look(spot, kind, marks.items.get(spot).g), out.at(-1));
      // A mark on a limb: how far its middle is from the skin (0.03 is how far out it is put).
      if (/^tail/.test(spot) || (/^hand/.test(spot) && kind !== "bandage")) {
        const at = ch.root.position.clone().setFromMatrixPosition(marks.items.get(spot).g.matrix);
        row.gap = Math.round(100 * Math.min(...skin.map((p) => p.distanceTo(at))));
      }
      if (row.picked) {
        only(() => true);
        marks.root.updateWorldMatrix(true, true);
        row.pick = marks.pick(cam, css.width, css.height, row.picked[0], row.picked[1], 34);
      }
    }
  // Wrapped from top to toe, and the bands across the body.
  marks.set(spots.map((spot) => ({ spot, kind: "plaster" })));
  marks.after(ch, 1, true);
  scene.updateMatrixWorld();
  if (marks.straps.visible) {
    for (const spot of spots) look(spot, "wrapped", marks.items.get(spot).g);
    marks.straps.children.forEach((s, i) => look(`strap${i}`, "wrapped", s));
  }
  // Left on screen for the picture: every kind at once, one spot short of wrapped (without cheekR).
  for (const [o, was] of drawn) o.visible = was;
  for (const g of marks.root.children) g.traverse((o) => (o.visible = true));
  marks.set(spots.filter((s) => s !== "cheekR").map((spot, i) => ({ spot, kind: kinds[i % kinds.length] })));
  marks.after(ch, 1, true);
  show.draw();
  // For the E2E_SHOT picture, which is small: the stage alone, filling the window.
  document.querySelector("#e2e-shot")?.remove();
  if (shot) {
    const cut = Object.assign(document.createElement("canvas"), { width: W * 0.7, height: H * 0.6 });
    cut
      .getContext("2d")
      .drawImage(r.domElement, W * 0.15, H * 0.25, cut.width, cut.height, 0, 0, cut.width, cut.height);
    const img = Object.assign(document.createElement("img"), { id: "e2e-shot", src: cut.toDataURL() });
    img.style.cssText =
      "position:fixed;inset:0;width:100%;height:100%;object-fit:contain;background:#bfe6d3;z-index:99";
    document.body.append(img);
    await img.decode();
  }
  Math.random = random;
  done(out);
}

// Runs in the page: all twelve marks on, first aid on, and one click on each mark where it can be seen.
async function pluck(who, spots, done) {
  document.querySelector("#e2e-shot")?.remove();
  const stage = window.__stage;
  const show = stage.show;
  stage.sleep();
  if (show.ch.id !== who) show.character(await stage.built(show, who));
  show.setRunning(true);
  show.setCalm(true);
  show.rage(0, null);
  show.play("idle");
  const run = () => {
    for (let i = 0; i < 90; i++) show.step(1 / 60);
  };
  show.marked = spots.map((spot) => ({ spot, kind: "plaster" }));
  show.marks.set(show.marked);
  run();
  const canvas = show.st.r.domElement;
  const box = canvas.getBoundingClientRect();
  stage.heal();
  const out = [];
  while (show.marked.length) {
    stage.sleep();
    show.draw();
    // The mark in front is clicked first: the one whose middle is nearest to the camera.
    const next = show.marks
      .centers()
      .sort((a, b) => a.at.distanceTo(show.st.cam.position) - b.at.distanceTo(show.st.cam.position))[0];
    const n = next.at.clone().project(show.st.cam);
    const at = {
      clientX: box.x + ((n.x + 1) / 2) * box.width,
      clientY: box.y + ((1 - n.y) / 2) * box.height,
      button: 0,
      pointerId: 1,
      bubbles: true,
    };
    const before = show.marked.length;
    canvas.dispatchEvent(new PointerEvent("pointerup", at));
    const gone = !show.marked.some((w) => w.spot === next.spot);
    out.push({ spot: next.spot, took: before - show.marked.length, gone });
    if (before === show.marked.length) break;
  }
  done({ out, healing: show.healing });
}

// Runs in the page: bandages on both hands, then the petting hand pressed at `at` (as in Show.locate), and let go.
async function stroke(who, at, motion, done) {
  const stage = window.__stage;
  const show = stage.show;
  stage.sleep();
  stage.chars.delete(who);
  show.character(await stage.built(show, who));
  show.setRunning(true);
  show.setCalm(false);
  show.rage(0, null);
  show.play(motion);
  show.marked = ["handL", "handR"].map((spot) => ({ spot, kind: "bandage" }));
  show.marks.set(show.marked);
  localStorage.setItem(`wounds.${who}`, JSON.stringify(show.marked));
  const run = (seconds) => {
    for (let i = 0; i < seconds * 60; i++) {
      if (show.pet.down) show.pet.point(point[0] + 12 * Math.sin(i / 5), point[1], true); // rubbing, not only held
      show.step(1 / 60);
      if (i % 6 === 5) show.draw(); // the stage looks at what can be seen as it draws
    }
  };
  let point;
  run(2);
  let near = Infinity;
  for (let y = 0; y < show.frame.height; y += 4)
    for (let x = 0; x < show.frame.width; x += 4) {
      const a = show.locate(x, y);
      const d = a ? Math.hypot(a.x - at[0], a.y - at[1]) : Infinity;
      if (d < near) [near, point] = [d, [x, y]];
    }
  show.petTool = true;
  show.pet.point(...point, true);
  show.pet.down = motion === "idle"; // pressing would get a knocked-out one up: it only hovers over that
  run(3);
  show.pet.point(...point, true);
  show.step(1 / 60);

  // Of the pixels of the hand drawn alone, how many the stage's own picture shows.
  const { r, scene, cam } = show.st;
  const gl = r.getContext();
  const pixels = () => {
    const buf = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
    gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    return buf;
  };
  show.draw();
  const whole = pixels();
  const others = scene.children.filter((o) => o.visible && o !== show.pet.root && !o.isLight);
  for (const o of others) o.visible = false;
  r.render(scene, cam);
  const hand = pixels();
  for (const o of others) o.visible = true;
  let all = 0;
  let seen = 0;
  for (let i = 0; i < hand.length; i += 4) {
    if (hand[i + 3] < 255) continue; // not the soft edge
    all++;
    if ([0, 1, 2].every((k) => Math.abs(hand[i + k] - whole[i + k]) <= 8)) seen++;
  }

  show.pet.down = false;
  show.pet.point(0, 0, false);
  show.petTool = false;
  run(4);
  done({
    all,
    seen: Math.round((100 * seen) / (all || 1)),
    saved: JSON.parse(localStorage.getItem(`wounds.${who}`) ?? "null"),
    marked: show.marked.length,
    drawn: [...show.marks.items.values()].filter((it) => it.g.visible && it.wrapped && it.away === undefined).length,
  });
}

// A mark on a limb may be out of sight lying down at its own spot, which is what is measured here: under the body,
// with the hand or ear it is on. The stage then draws it elsewhere; wounds-poses.e2e.mjs checks that.
const onLimb = (spot) => /^(hand|tail)/.test(spot);

describe("Wounds", function () {
  // On the suite: WDIO reads a test's time limit before its body runs, so this.timeout() inside one does nothing.
  this.timeout(60000);
  let spots;
  const kinds = ["plaster", "bandage", "patch", "ice"];
  before(async () => {
    await browser.switchToWindow("main");
    await browser.setWindowSize(880, 740);
    await browser.waitUntil(() => browser.execute(() => !!window.__stage?.show?.ch), {
      timeout: 20000,
      timeoutMsg: "no stage",
    });
    await browser.setTimeout({ script: 60000 });
    spots = await browser.execute(() => window.__spots);
  });

  for (const who of CHARS)
    for (const [name, pose] of Object.entries(POSES))
      it(`${who} ${name}: every mark is on the body, clear of the face`, async function () {
        const rows = await browser.executeAsync(measure, who, pose, spots, kinds, !!process.env.E2E_SHOT);
        if (process.env.E2E_TABLE)
          for (const m of rows)
            console.log(
              "ROW",
              who,
              name,
              m.spot,
              m.kind,
              m.px,
              m.seen,
              m.body,
              m.face,
              m.float,
              m.pick ?? "-",
              m.gap ?? "",
            );
        const stands = name === "stand";
        const bad = [];
        const want = (ok, m, what) =>
          ok ||
          bad.push(
            `${m.spot} ${m.kind}: ${what} (seen ${m.seen} body ${m.body} face ${m.face} float ${m.float} gap ${m.gap} pick ${m.pick})`,
          );
        for (const m of rows) {
          const strap = m.spot.startsWith("strap");
          const winds = m.spot.startsWith("hand") && (m.kind === "bandage" || m.kind === "wrapped");
          want(m.px > 100, m, "not drawn");
          // A bandage across the belly may pass behind a tongue that hangs out.
          want(m.face <= (strap ? 35 : 12), m, "on the eyes, nose, bill or mouth");
          // Bandages wound round a hand have a far side, and the bands across the body end inside it.
          if (stands) want(m.seen >= (strap ? 55 : winds ? 35 : 90), m, "hidden");
          else if (!onLimb(m.spot)) want(m.seen >= 25, m, "hidden");
          if (!onLimb(m.spot)) want(m.float <= 10, m, "floating off the body");
          if (m.gap !== undefined) want(m.gap <= 5, m, "off the skin of the limb");
          // An ear, a tuft or a paw is smaller than an ice pack; so is the rounded edge of the keycap.
          if (stands && !strap) want(m.body >= (onLimb(m.spot) ? 55 : 70), m, "past the outline of the body");
          if (m.pick !== undefined && m.seen >= 25) want(m.pick === m.spot, m, "a click on it takes another");
        }
        expect(bad).toEqual([]);
      });

  // Forehead, cheek, belly (the dog rolls over there, paws up), and over one that lies knocked out.
  const PLACES = [
    ["forehead", [0, 0.9], "idle"],
    ["cheek", [0.8, -0.3], "idle"],
    ["belly", [0, -0.8], "idle"],
    ["lying", [0, 0], "down"],
  ];
  for (const who of CHARS)
    it(`${who}: the petting hand stays in sight and the bandages stay on`, async function () {
      for (const [name, at, motion] of PLACES) {
        const m = await browser.executeAsync(stroke, who, at, motion);
        if (process.env.E2E_TABLE) console.log("PET", who, name, JSON.stringify(m));
        expect(m.all).toBeGreaterThan(500);
        expect([name, m.seen >= 95 || m.seen]).toEqual([name, true]);
        expect([name, m.marked, m.saved?.length]).toEqual([name, 2, 2]);
        // Knocked out, the arms are under the body: the marks may then be elsewhere or out of sight.
        if (motion === "idle") expect([name, m.drawn]).toEqual([name, 2]);
      }
    });

  for (const who of CHARS)
    it(`${who}: first aid takes each of the twelve off at a click on it`, async function () {
      const { out, healing } = await browser.executeAsync(pluck, who, spots);
      expect(out.filter((c) => !c.gone || c.took !== 1)).toEqual([]);
      expect(out.length).toBe(12);
      expect(healing).toBe(false);
    });
});
