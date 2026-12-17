// Mock-up boards of the keycap body: `node ui/mockup/keycap.mjs`. Images go to ui/shots/keycap.
// One Vite server per look (VITE_CAP), the app's own rig, material and lights in headless WebKit.
import { webkit } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";

const OUT = new URL("../shots/keycap/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const LOOKS = [
  ["now", "지금", ""],
  ["a", "가", "a"],
  ["b", "나", "b"],
];
const POSES = [
  ["sit", "앉기"],
  ["fall", "쓰러지기"],
  ["hang", "매달리기"],
  ["hurt", "상처"],
];
const only = process.argv[2];

// In the page: a character on the app's stage, seen from `eye`.
async function portraits({ ids, views, px }) {
  const { charShapes } = await import("/src/character/chars.ts");
  const { Character, REST } = await import("/src/character/rig.ts");
  const { makeStage } = await import("/src/character/scene.ts");
  const out = {};
  const canvas = document.createElement("canvas");
  const st = makeStage(canvas, 2048);
  st.r.setPixelRatio(1);
  st.r.setSize(px, px, false);
  for (const id of ids) {
    const ch = new Character(id, charShapes(id));
    st.scene.add(ch.root);
    ch.nextBlink = 1e9;
    for (let i = 0; i < 90; i++) ch.apply({ ...REST }, 1 / 60);
    st.blobs[0].set(0, 0, 0.3, 1);
    st.shape[0].set(1, 1, 0, 0);
    for (const [name, eye, at] of views) {
      st.look(eye, at);
      st.r.render(st.scene, st.cam);
      out[`${id}-${name}`] = canvas.toDataURL();
    }
    st.scene.remove(ch.root);
  }
  return out;
}

// In the page: the app's own stage, put into one of the poses and drawn.
async function pose(name) {
  const stage = window.__stage;
  const show = stage.show;
  stage.setRunning(true);
  if (name === "sit") show.play("rest");
  if (name === "fall") show.play("timber");
  if (name === "hang") {
    stage.setWalls({ top: 1.55 });
    show.play("hang");
  }
  if (name === "hurt") {
    const { SPOTS, KINDS } = await import("/src/character/wounds.ts");
    const list = SPOTS.map((spot, i) => ({ spot, kind: KINDS[i % KINDS.length] })).slice(0, 11);
    show.marks.set((show.marked = list));
  }
  const seconds = { sit: 2.5, fall: 2.2, hang: 1.4, hurt: 1.5 }[name];
  // Held still: the loop of the page would move on while the picture is taken.
  stage.sleep();
  stage.start = stage.wake = () => {};
  for (let t = 0; t < seconds; t += 1 / 60) show.step(1 / 60);
  show.draw();
  // The lower part only: the top of the stage is room for jumps.
  const from = document.querySelector("#stage canvas:not(.still canvas)");
  const cut = Object.assign(document.createElement("canvas"), { width: from.width, height: from.height * 0.45 });
  cut.getContext("2d").drawImage(from, 0, -from.height * 0.3);
  return cut.toDataURL();
}

const serve = async (cap, port) => {
  const server = spawn("node_modules/.bin/vite", ["--port", String(port), "--strictPort"], {
    env: { ...process.env, VITE_CAP: cap },
    stdio: "ignore",
  });
  const url = `http://localhost:${port}`;
  for (let i = 0; i < 100; i++) {
    if (
      await fetch(url)
        .then((r) => r.ok)
        .catch(() => false)
    )
      return { url, server };
    await new Promise((r) => setTimeout(r, 100));
  }
  server.kill();
  throw new Error("vite did not start");
};

const browser = await webkit.launch();
const shots = {};
for (const [key, , cap] of LOOKS) {
  const { url, server } = await serve(cap, 1490 + Object.keys(shots).length);
  try {
    const page = await browser.newPage({ viewport: { width: 880, height: 712 }, deviceScaleFactor: 2 });
    page.on("pageerror", (e) => console.log(key, e.message));
    const open = async () => {
      await page.goto(`${url}/?lang=ko`);
      await page.waitForFunction(() => !!window.__stage?.show?.ch);
      await page.waitForTimeout(800);
    };
    await open();
    const views = [
      ["front", [0, 2.5, 8.4], [0, 0.95, 0]],
      ["high", [3.2, 7, 5.4], [0, 0.85, 0]],
    ];
    shots[key] = await page.evaluate(portraits, { ids: ["duck", "dog", "cat"], views, px: 640 });
    // The overlay's smallest size: the box of 105 points is 3.5 world units wide.
    const d = 8.6;
    const fov = (2 * Math.atan(3.5 / 2 / d) * 180) / Math.PI;
    shots[key].tiny = await page.evaluate(
      async ({ fov, d }) => {
        const { makeStage } = await import("/src/character/scene.ts");
        const { charShapes } = await import("/src/character/chars.ts");
        const { Character, REST } = await import("/src/character/rig.ts");
        const out = {};
        for (const id of ["duck", "dog", "cat"]) {
          const canvas = document.createElement("canvas");
          const st = makeStage(canvas);
          st.r.setPixelRatio(2);
          st.r.setSize(105, 105, false);
          st.cam.fov = fov;
          st.cam.updateProjectionMatrix();
          const ch = new Character(id, charShapes(id));
          st.scene.add(ch.root);
          ch.nextBlink = 1e9;
          for (let i = 0; i < 90; i++) ch.apply({ ...REST }, 1 / 60);
          st.blobs[0].set(0, 0, 0.3, 1);
          st.look([0, 2.4, d], [0, 1.05, 0]);
          st.r.render(st.scene, st.cam);
          out[id] = canvas.toDataURL();
          st.r.dispose();
          st.r.forceContextLoss();
        }
        return out;
      },
      { fov, d },
    );
    if (key !== "now")
      for (const [name] of POSES) {
        await open();
        shots[key][name] = await page.evaluate(pose, name);
      }
    await page.close();
  } finally {
    server.kill();
  }
}

// Boards, 2000 px wide.
const page = await browser.newPage({ viewport: { width: 1000, height: 100 }, deviceScaleFactor: 2 });
const style = `<style>body{margin:0;width:1000px;background:#dcefe6;font:800 26px system-ui,"Apple SD Gothic Neo";color:#14332a;text-align:center}
.g{display:grid;gap:6px;padding:10px;align-items:center}.g img{width:100%;display:block;background:#eef8f3;border-radius:10px}</style>`;
const board = async (file, cols, cells) => {
  if (only && !file.includes(only)) return;
  await page.setContent(
    `${style}<div class="g" style="grid-template-columns:repeat(${cols},1fr)">${cells.join("")}</div>`,
  );
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  await page.screenshot({ path: `${OUT}${file}.png`, fullPage: true });
};
const img = (src) => `<img src="${src}">`;
const head = LOOKS.map(([, label]) => `<div>${label}</div>`);
const rows = (id) => ["front", "high"].flatMap((v) => LOOKS.map(([k]) => img(shots[k][`${id}-${v}`])));
await board("1-duck", 3, [...head, ...rows("duck")]);
for (const id of ["dog", "cat"]) await board(`2-${id}`, 3, [...head, ...rows(id)]);
await board("3-tiny", 3, [
  ...head,
  // Real size: 105 points, on a 2x screen.
  ...["duck", "dog", "cat"].flatMap((id) =>
    LOOKS.map(([k]) => `<div><img src="${shots[k].tiny[id]}" style="width:105px;margin:auto"></div>`),
  ),
  // Enlarged without smoothing: the same pixels.
  ...["duck", "dog", "cat"].flatMap((id) =>
    LOOKS.map(([k]) => `<img src="${shots[k].tiny[id]}" style="image-rendering:pixelated">`),
  ),
]);
for (const [name] of POSES)
  await board(
    `4-${name}`,
    2,
    LOOKS.slice(1)
      .map(([, label]) => `<div>${label}</div>`)
      .concat(LOOKS.slice(1).map(([k]) => img(shots[k][name]))),
  );
await browser.close();
