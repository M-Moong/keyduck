// Every lying and resting pose of the "모션 보기" panel, with all marks on: each one can be seen (drawn on its own,
// then behind everything else on the stage). E2E_TABLE=1 prints every number, E2E_SHOT=1 keeps a picture of each.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { shots } from "../wdio.conf.mjs";

const CHARS = ["duck", "dog", "cat"];
const SEEN = 25; // percent of a mark that has to show for it to count as seen
const FACE = 60; // percent of a mark that may lie over the face: none is parked on it

// The panel's buttons and the moments, in seconds after the click, at which they are looked at.
const care = Array.from({ length: 11 }, (_, i) => i).flatMap((i) =>
  ["boom", "tired"].map((how) => {
    const from = how === "boom" ? 4.2 : 5.2; // see careFrom in rest.ts: before it the collapse, from it the care
    return [`care:${i}:${how}`, i === 10 ? [3.5, from + 3, 15] : [3.5, from + 4, 15]];
  }),
);
const POSES = [
  ...["motion:sleep", "motion:rest", "motion:bored", "motion:lounge", "motion:sit", "motion:pant", "motion:fan"].map((a) => [a, [3]]),
  ...["faceplant", "puddle", "timber", "soul", "crawl", "beetle"].map((m) => [`motion:${m}`, [3, 6]]),
  ["motion:overheat", [6]],
  ["motion:balloon", [5]],
  ["motion:cry", [3]],
  ["motion:strike", [3]],
  ["motion:guard", [3]],
  ["ko", [3, 6]], // it gets up by itself at 10 s
  ["kick", [3]],
  ...[0, 1, 2].map((v) => [`getup:${v}`, [1.2]]),
  ...["hand", "fist", "hammer", "cap", "fish"].map((w) => [`crit:${w}`, [2.2]]),
  ["lump", [2.5]],
  ["bruise", [2.5]],
  ...care,
];

// Runs in the page.
async function look(who, poses, spots, enough, picture, done) {
  const stage = window.__stage;
  const show = stage.show;
  stage.sleep();
  const random = Math.random;
  let seed = 1;
  Math.random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const out = [];
  const sharp = show.st.r.getPixelRatio();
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
        const wear = (list) => {
          show.marked = list;
          marks.set(list);
        };
        const run = (seconds) => {
          for (let i = 0; i < seconds * 60; i++) {
            if (blown) blown.until = performance.now() + (20 - Math.min(t, i / 60 + Math.max(0, t - seconds))) * 1000;
            show.step(1 / 60);
          }
        };
        if (blown) {
          blown.until = performance.now() + (20 - t) * 1000;
          for (let i = 0; i < 150; i++) {
            blown.until = performance.now() + (20 - t) * 1000;
            show.step(1 / 60);
          }
        } else run(Math.max(0, t - 1.5));
        const shown = show.id;
        for (const [set, list] of [
          ["wrapped", spots.map((spot, i) => ({ spot, kind: kinds[i % 4] }))],
          ["mixed", spots.filter((s) => s !== "cheekR").map((spot, i) => ({ spot, kind: kinds[(i + 1) % 4] }))],
        ]) {
          wear(list);
          for (let i = 0; i < 150; i++) { // a moment for hidden marks to find their way
            if (blown) blown.until = performance.now() + (20 - t) * 1000;
            show.step(1 / 60);
            if (i % 6 === 5) show.draw(); // the stage looks at what can be seen as it draws
          }
          show.draw();
          scene.updateMatrixWorld();
          const W = gl.drawingBufferWidth;
          const H = gl.drawingBufferHeight;
          const buf = new Uint8Array(W * H * 4);
          const drawn = [];
          scene.traverse((o) => (o.isMesh || o.isPoints || o.isLine || o.isSprite) && drawn.push([o, o.visible]));
          const only = (test) => {
            for (const [o, was] of drawn) o.visible = was && test(o);
          };
          const pixels = (also) => {
            gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, buf);
            let n = 0;
            for (let i = 3; i < buf.length; i += 4) if (buf[i] > 127 && (!also || also[i >> 2])) n++;
            return n;
          };
          const rows = list.map(({ spot }) => ({ act, t, id: shown, set, spot, px: 0, seen: 0, face: 0 }));
          // A swinging paw, or the body as it crawls, covers a mark for a moment: what is covered is looked at again
          // every 0.25 s, for up to a second.
          for (let again = 0; again < 5; again++) {
            if (again) {
              if (rows.every((m) => m.seen >= enough)) break;
              for (const [o, was] of drawn) o.visible = was;
              for (let i = 0; i < 15; i++) {
                if (blown) blown.until = performance.now() + (20 - t) * 1000;
                show.step(1 / 60);
              }
              show.draw();
              scene.updateMatrixWorld();
            }
            only((o) => within(o, show.ch.faceGroup));
            r.render(scene, cam);
            pixels();
            const onFace = Uint8Array.from({ length: W * H }, (_, i) => buf[i * 4 + 3] > 127);
            for (const m of rows.filter((m) => m.seen < enough)) {
              const g = marks.items.get(m.spot).g;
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
            const cut = Object.assign(document.createElement("canvas"), { width: 240, height: Math.round((240 * H * 0.7) / (W * 0.8)) });
            cut.getContext("2d").drawImage(r.domElement, W * 0.1, H * 0.2, W * 0.8, H * 0.7, 0, 0, cut.width, cut.height);
            out.push({ picture: `${who}-${act}-${t}`.replace(/[^\w.-]+/g, "-"), data: cut.toDataURL("image/jpeg", 0.5) });
          }
        }
      }
    document.querySelector('#devpanel [data-act="reset"]').click();
    done({ out });
  } catch (e) {
    done({ out, error: String(e && e.stack) + " " + String(e) });
  } finally {
    Math.random = random;
    show.resize(show.frame, sharp); // the specs after this one measure the same app
  }
}

// Runs in the page: lying down moves marks, standing again every one of them is back at its own place.
async function home(who, spots, lie, done) {
  const stage = window.__stage;
  const show = stage.show;
  stage.sleep();
  stage.chars.delete(who);
  show.character(await stage.built(show, who));
  show.petTool = false;
  const click = (act) => {
    document.querySelector(`#devpanel [data-act="${act}"]`).click();
    stage.sleep();
  };
  const run = (seconds) => {
    for (let i = 0; i < seconds * 60; i++) {
      show.step(1 / 60);
      if (i % 6 === 5) show.draw();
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
  done(out);
}

describe("Wounds in every pose", () => {
  let spots;
  before(async () => {
    await browser.switchToWindow("main");
    await browser.setWindowSize(880, 740);
    await browser.waitUntil(() => browser.execute(() => !!window.__stage?.show?.ch && !!document.querySelector("#devpanel")), { timeout: 20000, timeoutMsg: "no stage" });
    await browser.setTimeout({ script: 120000 });
    spots = await browser.execute(() => window.__spots);
  });

  for (const who of CHARS)
    it(`${who}: marks are at their own places standing, and back there after lying down`, async function () {
      this.timeout(60000);
      for (const lie of ["ko", "motion:sleep", "motion:rest"]) {
        const out = await browser.executeAsync(home, who, spots, lie);
        expect([lie, out.standing, out.after]).toEqual([lie, [], []]);
        expect(out.lying.length).toBeGreaterThan(0);
      }
    });

  for (const who of CHARS)
    for (let from = 0; from < POSES.length; from += 12) {
      const some = POSES.slice(from, from + 12);
      it(`${who}: every mark can be seen, ${some[0][0]} to ${some.at(-1)[0]}`, async function () {
        this.timeout(120000);
        const { out, error } = await browser.executeAsync(look, who, some, spots, SEEN, !!process.env.E2E_SHOT);
        expect(error).toBeUndefined();
        for (const m of out.filter((m) => m.picture)) writeFileSync(join(shots, `${m.picture}.jpg`), Buffer.from(m.data.split(",")[1], "base64"));
        const rows = out.filter((m) => !m.picture);
        if (process.env.E2E_TABLE) for (const m of rows) console.log("POSE", who, m.act, m.t, m.id, m.set, m.spot, m.px, m.seen, m.face);
        // Getting up is a turn from one pose into another: what faces where changes faster than marks move.
        const bad = rows.filter((m) => m.seen < SEEN || (m.face > FACE && !m.act.startsWith("getup")));
        expect(bad.map((m) => `${m.act}@${m.t} ${m.set} ${m.spot}: seen ${m.seen} face ${m.face}`)).toEqual([]);
      });
    }
});
