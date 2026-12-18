// Every lying and resting pose of the "모션 보기" panel, with all marks on: each one can be seen (drawn on its own,
// then behind everything else on the stage). E2E_TABLE=1 prints every number, E2E_SHOT=1 keeps a picture of each.
import { expect, test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { open, shots } from "./helpers.mjs";

const CHARS = ["duck", "dog", "cat"];
const SEEN = 25; // percent of a mark that has to show for it to count as seen
const FACE = 60; // percent of a mark at its own place that may lie over the face
const OFF = 0.03; // share of the marks that may be left undrawn for lack of a place off the face

// The panel's buttons and the moments, in seconds after the click, at which they are looked at.
// A keyboard down lasts 10 s, a mouse down 5 s; a treatment is timed on a clock of 20 s that starts some way in.
const rests = [
  ...["boom", 0, 1, 2, 3, 4, 5].map((how) => [`fall:${how}`, [3.5, 9.5]]),
  ...Array.from({ length: 10 }, (_, i) => [`care:${i}`, [9.2, 15]]),
];
const POSES = [
  ...["motion:sleep", "motion:rest", "motion:bored", "motion:lounge", "motion:sit", "motion:pant", "motion:fan"].map(
    (a) => [a, [3]],
  ),
  ...["faceplant", "puddle", "timber", "soul", "crawl", "beetle"].map((m) => [`motion:${m}`, [3, 6]]),
  ["motion:nook", [3, 14]],
  ...["ceil", "balance", "mask", "pillow", "pluck"].map((m) => [`motion:${m}`, [3]]),
  ["motion:slot", [1.6]], // later on it is as small as a key, marks and all
  ["motion:overheat", [6]],
  ["motion:balloon", [5]],
  ["motion:cry", [3]],
  ["motion:strike", [3]],
  ["motion:guard", [3]],
  ["ko", [3, 6]], // gets up by itself at 5 s; held down below, as the looks take longer than that
  ["kick", [3]],
  ...[0, 1, 2].map((v) => [`getup:${v}`, [1.2]]),
  // 0.7 s of a critical is slow motion: these are looked at that much later.
  ...["hand", "hammer", "cap", "rubber", "plunger"].map((w) => [`crit:${w}`, [2.9]]),
  ["lump", [3.2]],
  ["bruise", [3.2]],
  ["motion:gone", [3]],
  ...rests,
];

// Runs in the page.
async function look([who, poses, spots, enough, picture]) {
  const stage = window.__stage;
  const show = stage.show;
  stage.sleep();
  const random = Math.random;
  let seed = 1;
  Math.random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const out = [];
  const sharp = show.st.r.getPixelRatio();
  // With every spot taken it could only lie there: here the places are looked at in every pose all the same.
  Object.defineProperty(show, "full", { configurable: true, get: () => false });
  // A motion whose keys have stopped goes back to waiting: no fidgets or games there.
  Object.defineProperty(show, "fidNext", { configurable: true, get: () => Infinity, set() {} });
  Object.defineProperty(show, "free", { configurable: true, get: () => false });
  try {
    stage.chars.delete(who);
    show.character(await stage.built(show, who));
    await stage.callDoctor();
    show.petTool = false;
    show.resize(show.frame, 1); // fewer pixels to read back
    const { r, scene, cam } = show.st;
    const gl = r.getContext();
    const marks = show.marks;
    const kinds = ["plaster", "bandage", "patch", "ice"];
    const within = (o, top) => {
      for (; o; o = o.parent) if (o === top) return true;
      return false;
    };
    // Particles and thrown keycaps come and go; the petting hand is the viewer's own.
    const passing = [show.fx.group, show.kb.loose, show.pet.root];
    for (const [act, at] of poses)
      for (const t of at) {
        show.now = show.lastStir = 100;
        document.querySelector('#devpanel [data-act="reset"]').click();
        for (let i = 0; i < 60; i++) show.step(1 / 60);
        document.querySelector(`#devpanel [data-act="${act}"]`).click();
        stage.sleep();
        const blown = stage.previewing;
        show.patient = null; // a treatment here is only looked at: it takes no mark off
        const long = blown?.cure ? 20 : 10;
        const wear = (list) => {
          show.marked = list;
          marks.set(list);
        };
        const run = (seconds) => {
          for (let i = 0; i < seconds * 60; i++) {
            if (blown) blown.until = performance.now() + (long - Math.min(t, i / 60 + Math.max(0, t - seconds))) * 1000;
            show.step(1 / 60);
          }
        };
        if (blown) {
          blown.until = performance.now() + (long - t) * 1000;
          for (let i = 0; i < 150; i++) {
            blown.until = performance.now() + (long - t) * 1000;
            show.step(1 / 60);
          }
        } else run(Math.max(0, t - 1.5));
        const shown = show.id;
        for (const [set, list] of [
          ["wrapped", spots.map((spot, i) => ({ spot, kind: kinds[i % 4] }))],
          ["mixed", spots.filter((s) => s !== "cheekR").map((spot, i) => ({ spot, kind: kinds[(i + 1) % 4] }))],
        ]) {
          wear(list);
          for (let i = 0; i < 150; i++) {
            // a moment for hidden marks to find their way, with the motion held at the moment that is looked at
            if (blown) blown.until = performance.now() + (long - t) * 1000;
            else show.c.t = Math.min(show.c.t, t);
            if (act === "ko" || act === "kick") show.brawl.hits.downUntil = show.brawl.now + 1;
            show.step(1 / 60);
            if (i % 6 === 5) show.draw(); // the stage looks at what can be seen as it draws
          }
          show.draw();
          scene.updateMatrixWorld();
          const W = gl.drawingBufferWidth;
          const H = gl.drawingBufferHeight;
          const buf = new Uint8Array(W * H * 4);
          // What is on the stage, and whether it shows. Listed anew after every step: a mark that moves is made anew.
          let drawn = [];
          const gather = () => {
            drawn = [];
            scene.traverse((o) => (o.isMesh || o.isPoints || o.isLine || o.isSprite) && drawn.push([o, o.visible]));
          };
          gather();
          const only = (test) => {
            for (const [o, was] of drawn) o.visible = was && test(o);
          };
          const pixels = (also) => {
            gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, buf);
            let n = 0;
            for (let i = 3; i < buf.length; i += 4) if (buf[i] > 127 && (!also || also[i >> 2])) n++;
            return n;
          };
          const rows = list.map(({ spot }) => ({
            act,
            t,
            id: shown,
            set,
            spot,
            px: 0,
            seen: 0,
            face: 0,
            moved: false,
            off: false,
            over: 0,
          }));
          // A swinging paw, or the body as it crawls, covers a mark for a moment: what is covered is looked at again
          // every 0.25 s, for up to a second.
          for (let again = 0; again < 5; again++) {
            if (again) {
              if (rows.every((m) => m.seen >= enough)) break;
              for (const [o, was] of drawn) o.visible = was;
              for (let i = 0; i < 15; i++) {
                if (blown) blown.until = performance.now() + (long - t) * 1000;
                else show.c.t = Math.min(show.c.t, t);
                show.step(1 / 60);
              }
              show.draw();
              scene.updateMatrixWorld();
              gather();
            }
            // The face as it shows: not what the body, a paw or a prop is in front of.
            only((o) => !within(o, marks.root) && !passing.some((p) => within(o, p)));
            r.render(scene, cam);
            r.autoClear = false;
            r.clearColor();
            only((o) => within(o, show.ch.faceGroup));
            r.render(scene, cam);
            r.autoClear = true;
            pixels();
            const onFace = Uint8Array.from({ length: W * H }, (_, i) => buf[i * 4 + 3] > 127);
            for (const m of rows.filter((m) => m.seen < enough)) {
              const it = marks.items.get(m.spot);
              const g = it.g;
              // Moved from its own place, and then possibly not drawn at all rather than over the face.
              m.moved = it.away !== undefined;
              m.off = m.moved && !g.visible;
              const mine = (o) => within(o, g);
              only(mine);
              r.render(scene, cam);
              const all = pixels();
              only((o) => !mine(o) && !passing.some((p) => within(o, p)));
              r.render(scene, cam);
              r.autoClear = false;
              r.clearColor();
              only(mine);
              r.render(scene, cam);
              r.autoClear = true;
              const share = (n) => (all ? Math.round((100 * n) / all) : 0);
              const seen = share(pixels());
              // How much of it is drawn over the eyes, nose, bill or mouth; for a moved one every pixel counts.
              const over = pixels(onFace);
              if (m.moved) m.over = Math.max(m.over, over);
              if (seen >= m.seen) Object.assign(m, { px: all, seen, face: share(over) });
            }
          }
          out.push(...rows);
          for (const [o, was] of drawn) o.visible = was;
          if (picture && set === "mixed") {
            show.draw();
            const cut = Object.assign(document.createElement("canvas"), {
              width: 240,
              height: Math.round((240 * H * 0.7) / (W * 0.8)),
            });
            cut
              .getContext("2d")
              .drawImage(r.domElement, W * 0.1, H * 0.2, W * 0.8, H * 0.7, 0, 0, cut.width, cut.height);
            out.push({
              picture: `${who}-${act}-${t}`.replace(/[^\w.-]+/g, "-"),
              data: cut.toDataURL("image/jpeg", 0.5),
            });
          }
        }
      }
    document.querySelector('#devpanel [data-act="reset"]').click();
    return { out };
  } catch (e) {
    return { out, error: String(e && e.stack) + " " + String(e) };
  } finally {
    Math.random = random;
    delete show.full;
    delete show.free;
    Object.defineProperty(show, "fidNext", { configurable: true, writable: true, value: 3 });
    show.resize(show.frame, sharp); // the specs after this one measure the same app
  }
}

// Runs in the page: lying down moves marks, standing again every one of them is back at its own place.
async function home([who, spots, lie]) {
  const stage = window.__stage;
  const show = stage.show;
  stage.sleep();
  stage.chars.delete(who);
  show.character(await stage.built(show, who));
  show.petTool = false;
  Object.defineProperty(show, "full", { configurable: true, get: () => false }); // stands with all twelve on
  // No fidgets or games: a paw at a cheek moves the mark there, rightly, and it stays moved until the pose changes.
  show.fidNext = Infinity;
  Object.defineProperty(show, "free", { configurable: true, get: () => false });
  const click = (act) => {
    document.querySelector(`#devpanel [data-act="${act}"]`).click();
    stage.sleep();
  };
  // The size of each mark at every step: where one changes place it has to be next to nothing.
  const last = new Map();
  const jumps = [];
  const run = (seconds) => {
    for (let i = 0; i < seconds * 60; i++) {
      show.step(1 / 60);
      if (i % 6 === 5) show.draw();
      for (const it of show.marks.items.values()) {
        const now = { away: it.away ?? -1, size: it.g.visible ? it.g.matrix.getMaxScaleOnAxis() : 0 };
        const was = last.get(it.spot);
        if (was && was.away !== now.away) jumps.push(Math.max(was.size, now.size));
        last.set(it.spot, now);
      }
    }
  };
  const away = () => [...show.marks.items.values()].filter((it) => it.away !== undefined).map((it) => it.spot);
  click("reset");
  show.marked = spots.map((spot) => ({ spot, kind: "plaster" }));
  show.marks.set(show.marked);
  run(4);
  const out = { standing: away() };
  click(lie);
  run(4);
  out.lying = away();
  click("reset");
  run(6);
  out.after = away();
  out.jumps = jumps;
  show.fidNext = 3;
  delete show.free;
  return out;
}

let spots;
test.beforeEach(async ({ page }) => {
  await open(page);
  spots = await page.evaluate(() => window.__spots);
});

for (const who of CHARS)
  test(`${who}: marks are at their own places standing, and back there after lying down`, async ({ page }) => {
    for (const lie of ["ko", "motion:sleep", "motion:rest"]) {
      const out = await page.evaluate(home, [who, spots, lie]);
      expect([lie, out.standing, out.after]).toEqual([lie, [], []]);
      expect(out.lying.length).toBeGreaterThan(0);
      // Shrunk away, then popped up at the new place: never a jump from one to the other.
      expect(out.jumps.length).toBeGreaterThan(0);
      expect(Math.max(...out.jumps)).toBeLessThan(0.2);
    }
  });

for (const who of CHARS)
  for (let from = 0; from < POSES.length; from += 12) {
    const some = POSES.slice(from, from + 12);
    test(`${who}: every mark can be seen, ${some[0][0]} to ${some.at(-1)[0]}`, async ({ page }) => {
      const { out, error } = await page.evaluate(look, [who, some, spots, SEEN, !!process.env.E2E_SHOT]);
      expect(error).toBeUndefined();
      if (process.env.E2E_SHOT) mkdirSync(shots, { recursive: true });
      for (const m of out.filter((m) => m.picture))
        writeFileSync(join(shots, `${m.picture}.jpg`), Buffer.from(m.data.split(",")[1], "base64"));
      const rows = out.filter((m) => !m.picture);
      if (process.env.E2E_TABLE)
        for (const m of rows)
          console.log("POSE", who, m.act, m.t, m.id, m.set, m.spot, m.px, m.seen, m.face, +m.moved, +m.off, m.over);
      // A moved mark is not on the face by a single pixel. One at its own place is held to the looser bound.
      const bad = rows.filter(
        (m) => (!m.off && m.seen < SEEN) || m.over > 0 || (!m.moved && m.face > FACE && !m.act.startsWith("getup")),
      );
      expect(
        bad.map(
          (m) => `${m.act}@${m.t} ${m.set} ${m.spot}: seen ${m.seen} face ${m.face} moved ${m.moved} over ${m.over}`,
        ),
      ).toEqual([]);
      // Not being drawn is the last resort.
      expect(rows.filter((m) => m.off).length).toBeLessThanOrEqual(rows.length * OFF);
    });
  }
