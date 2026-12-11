// The dev-only "모션 보기" panel: where it sits, that every button puts the character into its state with no error
// and nothing recorded, and that a release build has none of it.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const rectOf = (sel) =>
  browser.execute((s) => {
    const r = document.querySelector(s).getBoundingClientRect();
    return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height };
  }, sel);
const GROUPS = 14;
const invoke = (cmd) => browser.executeAsync((c, done) => window.__TAURI__.core.invoke(c).then(done), cmd);
const click = (act) => browser.execute((a) => document.querySelector(`#devpanel [data-act="${a}"]`).click(), act);
const playing = () =>
  browser.execute(() => {
    const badge = document.querySelector("#devpanel-now");
    const buttons = [...document.querySelectorAll("#devpanel section button")];
    return {
      badge: badge.hidden ? "" : badge.textContent,
      off: buttons.filter((b) => b.disabled).length === buttons.length,
      on: buttons.filter((b) => b.disabled).length === 0,
      marked: buttons.filter((b) => b.classList.contains("playing")).map((b) => b.dataset.act),
      stop: !document.querySelector('#devpanel [data-act="reset"]').disabled,
    };
  });

// What the stage must be like after a button. Runs in the page.
const reached = (act, before) => {
  const { show, previewing } = window.__stage;
  const b = show.brawl;
  const [kind, a, c] = act.split(":");
  switch (kind) {
    case "motion":
      return show.id === a;
    case "getup":
      return show.id === "getup";
    case "heat":
      return show.heat === Number(a);
    case "rush":
      return show.id === "pant" || show.id === "fan";
    case "fidget":
      return !!show.fid;
    case "stir":
      return show.now - show.lastStir < 1;
    case "hit":
      return b.react?.weapon === a && b.react.outcome === "hit";
    case "crit":
      return b.react?.weapon === a && b.react.outcome === "crit";
    case "style":
      return b.react?.weapon === a && b.react.style.id === c;
    case "combo":
      return b.hits.combo >= 8;
    case "lump":
      return b.lumpLeft > 0;
    case "bruise":
      return b.patchLeft > 0;
    case "typinghit":
      return b.tears > 0;
    case "dizzy":
      return b.hits.dizzy === a;
    case "miss":
      return !!b.dodge;
    case "block":
    case "counter":
      return b.react?.outcome === kind;
    case "ko":
      return b.hits.down && show.id === "down";
    case "kick":
      return b.hits.down && b.react?.outcome === "down";
    case "pet":
      return b.rub.on && (a === "long" || a === "makeup" || b.rub.area === a);
    case "care":
      return previewing?.care === Number(a) && previewing.boom === (c === "boom") && show.id === "blown";
    case "marks":
      return a === "saved"
        ? show.marked.length === 0
        : show.marked.length === (a === "all" ? 12 : a === "1" ? before + 1 : Number(a));
    case "heal":
      return show.healing;
    case "healall":
      return show.marked.length === 0 && !show.healing;
    case "char":
      return show.ch.id === a && !show.away;
    case "twirl":
      return !!show.face;
    case "milestone":
      return (
        ["flip", "trophy", "disco"].includes(show.id) && document.querySelector("#toast").classList.contains("show")
      );
    case "reset":
      return show.id === "idle" && !previewing && !b.hits.down;
  }
  return false;
};

describe("Dev motion panel", function () {
  this.timeout(300_000); // one test goes through every button
  before(async () => {
    await browser.switchToWindow("main");
    await browser.waitUntil(() => browser.execute(() => document.visibilityState === "visible"));
    await $("#stage canvas").waitForExist({ timeout: 20000 });
    await browser.waitUntil(() => browser.execute(() => document.querySelector("#stage").classList.contains("live")), {
      timeout: 20000,
    });
    await browser.execute(() => {
      // This app hears the real keyboard of the machine it runs on: someone typing would keep the character typing.
      // The panel types through its own hold on stage.keys, so only real input stops here.
      window.__stage.keys = () => {};
      window.__errors = [];
      addEventListener("error", (e) => window.__errors.push(String(e.message)));
      addEventListener("unhandledrejection", (e) => window.__errors.push(String(e.reason)));
      const real = console.error;
      console.error = (...a) => (window.__errors.push(a.join(" ")), real(...a));
    });
  });

  for (const [w, h] of [
    [880, 740],
    [800, 700],
  ]) {
    it(`panel sits under the app at ${w}x${h}, every group open`, async () => {
      await browser.setWindowSize(w, h);
      for (const layout of ["default", "hud"]) {
        await browser.execute((l) => (document.documentElement.dataset.layout = l), layout);
        await browser.pause(900);
        const p = await browser.execute(() => {
          const panel = document.querySelector("#devpanel");
          const buttons = [...panel.querySelectorAll("button")];
          return {
            w: innerWidth,
            sideways: document.documentElement.scrollWidth > innerWidth || panel.scrollWidth > panel.clientWidth,
            folds: panel.querySelectorAll("details").length,
            groups: panel.querySelectorAll("section").length,
            shown: buttons.filter((b) => b.getBoundingClientRect().height > 0).length,
            buttons: buttons.length,
          };
        });
        expect([p.sideways, p.folds, p.groups]).toEqual([false, 0, GROUPS]);
        expect(p.shown).toBe(p.buttons);
        const app = await rectOf(".app");
        const panel = await rectOf("#devpanel");
        expect(app.h).toBeGreaterThanOrEqual(700); // the dashboard keeps its room
        expect(panel.t).toBeGreaterThanOrEqual(app.b - 1);
        expect(panel.w).toBeGreaterThanOrEqual(p.w - 1);
        // Scrolled to the end, the last button is whole and on screen.
        const end = await browser.execute(() => {
          const panel = document.querySelector("#devpanel");
          panel.scrollTop = panel.scrollHeight;
          scrollTo(0, document.documentElement.scrollHeight);
          const r = [...panel.querySelectorAll("button")].at(-1).getBoundingClientRect();
          const out = { t: r.top, b: r.bottom, h: innerHeight };
          panel.scrollTop = 0;
          scrollTo(0, 0);
          return out;
        });
        expect(end.t).toBeGreaterThanOrEqual(0);
        expect(end.b).toBeLessThanOrEqual(end.h);
      }
      await browser.execute(() => (document.documentElement.dataset.layout = "default"));
    });
  }

  it("every button plays on the character, with no error and nothing recorded", async () => {
    const hits = await invoke("get_hits");
    const settings = await invoke("get_settings");
    const acts = await browser.execute(() =>
      [...document.querySelectorAll("#devpanel button[data-act]")].map((b) => b.dataset.act),
    );
    expect(acts.length).toBeGreaterThan(120);
    // "marks:saved" is checked against an empty store, and the reset button last.
    for (const act of [...acts.filter((a) => a !== "reset"), "reset"]) {
      const before = await browser.execute(() => window.__stage.show.marked.length);
      await click(act);
      await browser.waitUntil(() => browser.execute(reached, act, before), {
        timeout: 8000,
        interval: 40,
        timeoutMsg: `${act} did not reach its state`,
      });
      if (/^(hit|crit|style|pet)/.test(act)) await browser.pause(act === "pet:makeup" ? 2500 : 300); // let it land and report
      if (act.startsWith("char:")) await browser.pause(600);
    }
    expect(await browser.execute(() => window.__errors)).toEqual([]);
    expect(await invoke("get_hits")).toEqual(hits);
    expect(await invoke("get_settings")).toEqual(settings);
  });

  it("the real kit button over stuck-on marks records and saves nothing", async () => {
    const hits = await invoke("get_hits");
    const stored = () => browser.execute(() => localStorage.getItem(`wounds.${window.__stage.show.ch.id}`));
    const before = await stored();
    await click("marks:5");
    await $("#kit").waitForDisplayed();
    await $("#kit").click();
    await $("#heal-all").waitForDisplayed();
    await $("#heal-all").click();
    await browser.pause(800);
    expect(await invoke("get_hits")).toEqual(hits);
    expect(JSON.parse((await stored()) ?? "[]")).toEqual(JSON.parse(before ?? "[]"));
  });

  it("goes back to normal by itself", async () => {
    await click("motion:stomp");
    expect(await browser.execute(() => window.__stage.show.id)).toBe("stomp");
    const busy = { badge: "재생 중: 발 구르기", off: false, on: true, marked: ["motion:stomp"], stop: true };
    expect(await playing()).toEqual(busy);
    // Another button switches at once, while the first still plays.
    await click("motion:dance");
    expect(await browser.execute(() => window.__stage.show.id)).toBe("dance");
    expect((await playing()).marked).toEqual(["motion:dance"]);
    await click("motion:stomp");
    await browser.pause(3000);
    expect(await browser.execute(() => window.__stage.show.id)).toBe("stomp"); // lasts, though nobody types
    await browser.waitUntil(() => browser.execute(() => window.__stage.show.id === "idle"), { timeout: 5000 });
    expect(await playing()).toEqual({ badge: "", off: false, on: true, marked: [], stop: true });
  });

  it("a release build has none of it", async () => {
    const out = mkdtempSync(join(tmpdir(), "keyduck-release-"));
    const env = { ...process.env };
    delete env.VITE_DEV_PANEL;
    delete env.NODE_ENV;
    execFileSync("pnpm", ["exec", "vite", "build", "--outDir", out, "--emptyOutDir"], { env, stdio: "ignore" });
    const text = readdirSync(out, { recursive: true })
      .filter((f) => /\.(js|css|html)$/.test(f))
      .map((f) => readFileSync(join(out, f), "utf8"))
      .join("\n");
    rmSync(out, { recursive: true, force: true });
    expect(text.length).toBeGreaterThan(100_000);
    for (const s of ["모션 보기", "개발 모드", "devpanel", "원래대로", "키보드 휘두르기", "__stage"])
      expect([s, text.includes(s)]).toEqual([s, false]);
  });
});
