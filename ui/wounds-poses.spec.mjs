// Every lying and resting pose of the "모션 보기" panel, with all marks on: each one stays drawn at its own spot, never
// moved, shrunk or made again; what the body is in front of is hidden by depth alone, and most of them still show.
// E2E_TABLE=1 prints every number, E2E_SHOT=1 keeps a picture of each.
import { expect, test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { open, shots } from "./helpers.mjs";

const CHARS = ["duck", "dog", "cat"];
const SEEN = 25; // percent of a mark that has to show for it to count as seen
const FACE = 60; // percent of a mark that may lie over the face
// Where the face is under a paw (guard) or tipped towards the viewer with the forehead above it (face down, a fall that
// ends that way): a mark on the paw or the forehead lies over it, as the body part it sits on does.
const OVER_FACE = ["motion:guard", "motion:faceplant", "fall:0", "getup:2"];
// The body, a paw or the floor hides marks by depth: nearly always most of them show, and a pose that hid almost all
// of them would have its marks put in the wrong places.
const SHOWN = 0.25; // share of the marks of a pose that have to show at least SEEN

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
            drawn: false,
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
              // Drawn, at its own place, whatever the body is in front of.
              m.drawn = g.visible;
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
              // How much of it is drawn over the eyes, nose, bill or mouth.
              if (seen >= m.seen) Object.assign(m, { px: all, seen, face: share(pixels(onFace)) });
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

// Runs in the page: lying down and standing again leave every mark where it is, drawn, and not made again.
async function home([who, spots, lie]) {
  const stage = window.__stage;
  const show = stage.show;
  stage.sleep();
  stage.chars.delete(who);
  show.character(await stage.built(show, who));
  show.petTool = false;
  Object.defineProperty(show, "full", { configurable: true, get: () => false }); // stands with all twelve on
  show.fidNext = Infinity;
  Object.defineProperty(show, "free", { configurable: true, get: () => false });
  const click = (act) => {
    document.querySelector(`#devpanel [data-act="${act}"]`).click();
    stage.sleep();
  };
  const out = { moved: 0, hidden: 0, again: 0, made: 0 };
  const last = new Map();
  const run = (seconds) => {
    for (let i = 0; i < seconds * 60; i++) {
      show.step(1 / 60);
      if (i % 6 === 5) show.draw();
      for (const it of show.marks.items.values()) {
        const was = last.get(it.spot);
        if (was && was.it !== it) out.made++;
        if (was && it.age < was.age) out.again++;
        if (it.away !== undefined || it.leave !== undefined) out.moved++;
        if (!it.g.visible) out.hidden++;
        last.set(it.spot, { it, age: it.age });
      }
    }
  };
  click("reset");
  show.marked = spots.map((spot) => ({ spot, kind: "plaster" }));
  show.marks.set(show.marked);
  run(4);
  click(lie);
  run(4);
  click("reset");
  run(6);
  out.count = last.size;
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
  test(`${who}: marks stay where they are, drawn and not made again, lying down and standing up`, async ({ page }) => {
    for (const lie of ["ko", "motion:sleep", "motion:rest"]) {
      const out = await page.evaluate(home, [who, spots, lie]);
      expect([lie, out]).toEqual([lie, { moved: 0, hidden: 0, again: 0, made: 0, count: spots.length }]);
    }
  });

for (const who of CHARS)
  for (let from = 0; from < POSES.length; from += 12) {
    const some = POSES.slice(from, from + 12);
    test(`${who}: every mark stays at its place, ${some[0][0]} to ${some.at(-1)[0]}`, async ({ page }) => {
      const { out, error } = await page.evaluate(look, [who, some, spots, SEEN, !!process.env.E2E_SHOT]);
      expect(error).toBeUndefined();
      if (process.env.E2E_SHOT) mkdirSync(shots, { recursive: true });
      for (const m of out.filter((m) => m.picture))
        writeFileSync(join(shots, `${m.picture}.jpg`), Buffer.from(m.data.split(",")[1], "base64"));
      const rows = out.filter((m) => !m.picture);
      if (process.env.E2E_TABLE)
        for (const m of rows) console.log("POSE", who, m.act, m.t, m.id, m.set, m.spot, m.px, m.seen, m.face, +m.drawn);
      // Always drawn; over the face only where the body part it sits on is.
      const bad = rows.filter((m) => !m.drawn || (m.face > FACE && !OVER_FACE.some((a) => m.act.startsWith(a))));
      expect(
        bad.map((m) => `${m.act}@${m.t} ${m.set} ${m.spot}: drawn ${m.drawn} seen ${m.seen} face ${m.face}`),
      ).toEqual([]);
      // What the body hides is hidden by depth: in a pose most marks still show.
      const poses = Map.groupBy(rows, (m) => `${m.act}@${m.t} ${m.set}`);
      const hidden = [...poses].filter(([, r]) => r.filter((m) => m.seen >= SEEN).length < r.length * SHOWN);
      expect(hidden.map(([k, r]) => `${k}: ${r.filter((m) => m.seen >= SEEN).length}/${r.length} show`)).toEqual([]);
    });
  }
