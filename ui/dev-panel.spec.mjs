import { expect, test } from "@playwright/test";
// The dev-only "모션 보기" panel: where it sits, that every button puts the character into its state with no error
// and nothing recorded, and that a release build has none of it.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { open, rectOf, resize, settled } from "./helpers.mjs";

const GROUPS = 18;
const invoke = (page, cmd) => page.evaluate((c) => window.__TAURI_INTERNALS__.invoke(c), cmd);
const click = (page, act) => page.evaluate((a) => document.querySelector(`#devpanel [data-act="${a}"]`).click(), act);
const playing = (page) =>
  page.evaluate(() => {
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
const reached = ([act, before]) => {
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
    case "critnow":
      return b.react?.outcome === "crit";
    case "style":
      return b.react?.weapon === a && b.react.style.id === c;
    case "combo":
      return b.hits.combo >= 8;
    case "bruise":
      return show.bruised.length > 0;
    case "typinghit":
      return b.tears > 0;
    case "dizzy":
      return b.hits.dizzy === a;
    case "miss":
      return !!b.dodge;
    case "block":
      return b.react?.outcome === kind;
    case "counter": // only a cat strikes back; the others just get out of the way
      return show.ch.id === "cat" ? b.react?.outcome === kind : !!b.dodge;
    case "ko":
      return b.hits.down && show.id === "down";
    case "kick":
      return b.hits.down && b.react?.outcome === "down";
    case "pet":
      return b.rub.on && (a === "long" || a === "makeup" || b.rub.area === a);
    case "brink":
    case "brinkstop":
      return show.brink.how === a && show.brink.level > 0.5;
    case "fall":
      return !!previewing && !previewing.cure && previewing.boom === (a === "boom") && show.id === "blown";
    case "care":
      return !!previewing?.cure && previewing.care === Number(a) && show.id === "blown";
    case "revive":
      return !!previewing?.revive && show.id === "blown";
    case "marks":
      return a === "saved"
        ? show.marked.length === 0
        : show.marked.length === (a === "all" ? 12 : a === "1" ? before + 1 : Number(a));
    case "swell":
      return show.swell.level === Number(a);
    case "heal":
      return !!previewing?.cure && !previewing.hospital && show.id === "blown";
    case "ambulance":
      return !!previewing?.hospital && show.id === "blown";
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

test.beforeEach(async ({ page }) => {
  await page.clock.install(); // runs as usual; the last test fast-forwards it
  await open(page);
  await page.evaluate(() => {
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
  test(`panel sits under the app at ${w}x${h}, every group open`, async ({ page }) => {
    await resize(page, w, h);
    for (const layout of ["default", "hud"]) {
      await page.evaluate((l) => (document.documentElement.dataset.layout = l), layout);
      await settled(page);
      const p = await page.evaluate(() => {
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
      const app = await rectOf(page, ".app");
      const panel = await rectOf(page, "#devpanel");
      expect(app.h).toBeGreaterThanOrEqual(700); // the dashboard keeps its room
      expect(panel.t).toBeGreaterThanOrEqual(app.b - 1);
      expect(panel.w).toBeGreaterThanOrEqual(p.w - 1);
      // Scrolled to the end, the last button is whole and on screen.
      const end = await page.evaluate(() => {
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
    await page.evaluate(() => (document.documentElement.dataset.layout = "default"));
  });
}

test("every button plays on the character, with no error and nothing recorded", async ({ page }) => {
  const hits = await invoke(page, "get_hits");
  const settings = await invoke(page, "get_settings");
  const acts = await page.evaluate(() =>
    [...document.querySelectorAll("#devpanel button[data-act]")].map((b) => b.dataset.act),
  );
  expect(acts.length).toBeGreaterThan(120);
  // "marks:saved" is checked against an empty store, and the reset button last.
  for (const act of [...acts.filter((a) => a !== "reset"), "reset"]) {
    const before = await page.evaluate(() => window.__stage.show.marked.length);
    await click(page, act);
    await expect
      .poll(() => page.evaluate(reached, [act, before]), {
        timeout: 8000,
        intervals: [40],
        message: `${act} did not reach its state`,
      })
      .toBe(true);
    // A blow has reported by the time it is reached; petting reports again as the stroking goes on.
    if (act.startsWith("pet:")) await page.waitForFunction(() => window.__stage.show.brawl.rub.nth >= 2);
    if (act.startsWith("char:")) await settled(page);
  }
  expect(await page.evaluate(() => window.__errors)).toEqual([]);
  expect(await invoke(page, "get_hits")).toEqual(hits);
  expect(await invoke(page, "get_settings")).toEqual(settings);
});

test("the real kit button over stuck-on marks records and saves nothing", async ({ page }) => {
  const hits = await invoke(page, "get_hits");
  const stored = () => page.evaluate(() => localStorage.getItem(`wounds.${window.__stage.show.ch.id}`));
  const before = await stored();
  await click(page, "marks:5");
  await page.click("#kit");
  await page.evaluate(() => (window.__stage.previewing.until = performance.now() + 500)); // on to its end
  await page.waitForFunction(() => !window.__stage.show.marked.length && !window.__stage.show.blown);
  expect(await invoke(page, "get_hits")).toEqual(hits);
  expect(JSON.parse((await stored()) ?? "[]")).toEqual(JSON.parse(before ?? "[]"));
});

test("goes back to normal by itself", async ({ page }) => {
  await click(page, "motion:stomp");
  expect(await page.evaluate(() => window.__stage.show.id)).toBe("stomp");
  const busy = { badge: "재생 중: 발 구르기", off: false, on: true, marked: ["motion:stomp"], stop: true };
  expect(await playing(page)).toEqual(busy);
  // Another button switches at once, while the first still plays.
  await click(page, "motion:dance");
  expect(await page.evaluate(() => window.__stage.show.id)).toBe("dance");
  expect((await playing(page)).marked).toEqual(["motion:dance"]);
  await click(page, "motion:stomp");
  await page.clock.runFor(3000);
  expect(await page.evaluate(() => window.__stage.show.id)).toBe("stomp"); // lasts, though nobody types
  await page.clock.runFor(5000);
  await page.waitForFunction(() => window.__stage.show.id === "idle");
  expect(await playing(page)).toEqual({ badge: "", off: false, on: true, marked: [], stop: true });
});

test("a release build has none of it", async () => {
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

test("with the settings open, the panel and the whole of the settings can both be used", async ({ page }) => {
  for (const [w, h] of [
    [880, 740],
    [800, 700],
    [1200, 1100],
  ]) {
    await resize(page, w, h);
    await page.evaluate(() => scrollTo(0, 0));
    await page.click("#open-settings");
    await settled(page);
    // The button furthest right, where the sheet is. A real click: it fails when something lies over it.
    const act = await page.evaluate(() => {
      const right = (b) => b.getBoundingClientRect().right;
      return [...document.querySelectorAll("#devpanel section button")].sort((a, b) => right(b) - right(a))[0].dataset
        .act;
    });
    await page.click(`#devpanel [data-act="${act}"]`, { timeout: 3000 });
    await expect(page.locator(`#devpanel [data-act="${act}"]`)).toHaveClass(/playing/);
    const side = await rectOf(page, "#settings");
    expect(side.b).toBeLessThanOrEqual((await rectOf(page, "#devpanel")).t + 1);
    await page.click("#close-settings");
    await settled(page);
  }
});

test("a short window leaves no hole under the settings", async ({ page }) => {
  await resize(page, 1240, 800);
  await open(page);
  await page.click("#open-settings");
  await settled(page);
  expect((await rectOf(page, "#settings")).b).toBe((await rectOf(page, ".app")).b);
});

test("the hand swelling buttons sit in their own 손 부음 group", async ({ page }) => {
  await open(page, "&dev");
  const acts = await page.evaluate(() => {
    const h = [...document.querySelectorAll("#devpanel h3")].find((e) => e.textContent === "손 부음");
    return [...h.parentElement.querySelectorAll("button")].map((b) => b.dataset.act);
  });
  expect(acts).toEqual(["swell:1", "swell:2", "swell:3", "swell:4", "swell:0"]);
});
