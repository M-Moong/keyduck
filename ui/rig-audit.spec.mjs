// Rig audit: every motion of the "모션 보기" panel (and the overlay's own), on each character, at 12 moments of each
// (AUDIT=full: 24). Face parts must sit on the skin, square to it; hands and feet must hold to the arms and legs, stay
// out of the body, stand on their ground and bend no further than a joint can. What judge() lets through, and why,
// is in audit-lib.mjs. A failure prints the table: act, character, moment, part, what, how much.
import { expect, test } from "@playwright/test";
import { open } from "./helpers.mjs";
import { judge, measure } from "./audit-lib.mjs";

const N = process.env.AUDIT === "full" ? 24 : 12;
const CHARS = ["duck", "dog", "cat"];

// The same dice every run, so that what fails is what failed.
const seed = (page) =>
  page.evaluate(() => {
    let n = 1;
    Math.random = () => (n = (n * 48271) % 2147483647) / 2147483647;
  });

async function prepare(page, who, swell) {
  page.on("pageerror", (e) => {
    throw e;
  });
  await open(page);
  await page.evaluate(
    async ([who, swell]) => {
      const stage = window.__stage;
      stage.chars.delete(who);
      stage.show.character(await stage.built(stage.show, who));
      if (swell) {
        localStorage.setItem(`swell.${who}`, JSON.stringify({ level: 4, at: Date.now(), dropped: false }));
        stage.show.reload();
      }
    },
    [who, swell],
  );
  await page.evaluate((src) => (window.__measure = new Function("return " + src)()), measure.toString());
  await seed(page);
  // Virtual time: a whole motion goes by in a blink, with the panel's own timers and key presses.
  await page.clock.install();
  await page.waitForTimeout(300);
}

// Plays one act for `seconds` of virtual time and returns the rows measured at N moments of it.
const play = (page, act, seconds) =>
  page
    .evaluate(
      async ([act, seconds, N]) => {
        const { show } = window.__stage;
        window.__rows = [];
        const t0 = performance.now();
        let k = 0;
        document.querySelector('#devpanel [data-act="reset"]').click();
        document.querySelector(`#devpanel [data-act="${act}"]`).click();
        show.draw = () => {
          const t = (performance.now() - t0) / 1000;
          for (; k < N && t >= (seconds * (k + 0.5)) / N; k++)
            for (const r of window.__measure()) window.__rows.push({ ...r, u: (k + 0.5) / N, id: show.id });
        };
      },
      [act, seconds, N],
    )
    .then(() => page.clock.runFor(seconds * 1000 + 50))
    .then(() => page.evaluate(() => window.__rows));

function report(found, total) {
  // The first moments of an act blend in from the one before: they are not looked at.
  found = found.filter((f) => f.u * f.D >= 0.4);
  expect(total, "nothing was measured").toBeGreaterThan(1000);
  const lines = found.map((f) => `${f.who} ${f.a} @${(f.u * f.D).toFixed(2)}s ${f.part} ${f.kind} ${f.amount}`);
  expect(lines, "parts off the body:\n" + lines.join("\n")).toEqual([]);
}

for (const swell of [false, true])
  for (const who of CHARS)
    test(`rig audit, dashboard, ${who}${swell ? ", swollen hands" : ""}`, async ({ page }) => {
      test.setTimeout(600_000);
      await prepare(page, who, swell);
      const acts = await page.evaluate(() =>
        [...document.querySelectorAll("#devpanel section button")]
          .map((b) => b.dataset.act)
          .filter((a) => !/^(marks:|char:|reset)/.test(a)),
      );
      const found = [];
      let total = 0;
      for (const a of acts) {
        const D = await page.evaluate(async (a) => {
          const { MOTIONS, FIDGETS } = await import("/src/character/motions.ts");
          const m = a.startsWith("motion:") && MOTIONS[a.slice(7)];
          if (m) return m.dur ?? { nook: 26, ceil: 13, mask: 10, pillow: 8 }[a.slice(7)] ?? 5;
          if (a.startsWith("fall:")) return 13;
          if (a.startsWith("brinkstop:")) return 5;
          if (a.startsWith("brink:")) return 8;
          if (/^(care:|heal|ambulance|revive)/.test(a)) return 18;
          if (/^(ko|kick|pet:makeup)$/.test(a)) return 8;
          if (a === "pet:long") return 11;
          if (/^(crit|critnow)/.test(a)) return 3.5;
          if (a === "bruise") return 6;
          if (a.startsWith("fidget:")) return FIDGETS[a.slice(7)].d + 0.3;
          return 5;
        }, a);
        const rows = await play(page, a, D);
        total += rows.length;
        for (const r of rows) for (const b of judge({ ...r, a })) found.push({ who, a, D, ...r, ...b });
      }
      report(found, total);
    });

// The character over the desktop: the same motions, with room all round and with a wall close on two sides.
const rooms = {
  roomy: { size: 190, left: 700, right: 700, top: 500, bottom: 500 },
  tight: { size: 190, left: 40, right: 700, top: 40, bottom: 500 },
};
for (const [room, box] of Object.entries(rooms))
  for (const who of CHARS)
    test(`rig audit, overlay, ${room}, ${who}`, async ({ page }) => {
      test.setTimeout(600_000);
      await page.setViewportSize({ width: 320, height: 370 });
      await open(page, "&window=overlay");
      await expect(async () => {
        await page.evaluate((b) => window.__mock.emit("overlay-room", b), box);
        expect(await page.evaluate(() => document.documentElement.style.getPropertyValue("--box"))).toBe("190px");
      }).toPass();
      await page.evaluate(() => window.__mock.emit("holder", "overlay"));
      await page.evaluate(async (who) => {
        const stage = window.__stage;
        stage.chars.delete(who);
        stage.show.character(await stage.built(stage.show, who));
      }, who);
      await page.evaluate((src) => (window.__measure = new Function("return " + src)()), measure.toString());
      await seed(page);
      await page.clock.install();
      await page.waitForTimeout(300);
      const ids = await page.evaluate(async () => {
        const { MOTIONS } = await import("/src/character/motions.ts");
        return Object.entries(MOTIONS)
          .filter(([id]) => id !== "blown")
          .map(([id, m]) => [id, m.group, m.dur ?? 5]);
      });
      const found = [];
      let total = 0;
      for (const [id, group, D] of ids) {
        const rows = await page
          .evaluate(
            ([id, group, D, N]) => {
              const { show } = window.__stage;
              window.__rows = [];
              window.__timer && clearInterval(window.__timer);
              show.setRunning(true);
              show.play(id);
              // Typing motions only go on while keys come in.
              const pace = { slow: 500, normal: 200, fast: 100 }[group];
              if (pace) window.__timer = setInterval(() => show.keys(1, 0.1), pace);
              const t0 = performance.now();
              let k = 0;
              show.draw = () => {
                const t = (performance.now() - t0) / 1000;
                for (; k < N && t >= (D * (k + 0.5)) / N; k++)
                  for (const r of window.__measure()) window.__rows.push({ ...r, u: (k + 0.5) / N });
              };
            },
            [id, group, D, N],
          )
          .then(() => page.clock.runFor(D * 1000 + 50))
          .then(() => page.evaluate(() => window.__rows));
        total += rows.length;
        for (const r of rows)
          for (const b of judge({ ...r, a: "motion:" + id })) found.push({ who, a: id, D, ...r, ...b });
      }
      report(found, total);
    });
