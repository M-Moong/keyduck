// The dashboard keeps the marks while it is open. Covered by other windows it draws no frames, so the character over
// the desktop has to take the record over, or a treatment there never takes anything off.
import { expect, test } from "@playwright/test";
import { open } from "./helpers.mjs";

// The two windows as one app: events go across, and the test plays the backend's part (overlay.rs `step`).
async function app(context) {
  const pages = { main: await context.newPage(), overlay: await context.newPage() };
  const hits = [];
  const emit = (page, event, payload) => page.evaluate(([e, p]) => window.__mock.emit(e, p), [event, payload]);
  for (const [label, page] of Object.entries(pages)) {
    await page.exposeFunction("__backend", async (cmd, args) => {
      if (cmd === "add_hit") hits.push(...args.kinds);
      if (cmd === "plugin:event|emit")
        await emit(pages[label === "main" ? "overlay" : "main"], args.event, args.payload);
      if (cmd === "overlay_seen")
        for (const p of Object.values(pages)) await emit(p, "holder", args.on ? "main" : "overlay");
    });
    await open(page, label === "main" ? "" : "&window=overlay");
    await page.evaluate(() => {
      const internals = window.__TAURI_INTERNALS__;
      const invoke = internals.invoke;
      internals.invoke = (cmd, args, options) => {
        void window.__backend(cmd, args);
        return invoke(cmd, args, options);
      };
    });
    await page.waitForTimeout(500); // its listeners are up
  }
  return { ...pages, hits };
}

const cover = (page, hidden) =>
  page.evaluate((h) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);

// What the windows tell each other is through: a person is never as quick as that.
const settle = (page) => page.waitForTimeout(600);

// The overlay keeps the record now, and has been handed what the dashboard had.
async function tookOver(overlay) {
  await overlay.waitForFunction(() => window.__stage.show.elsewhere === false);
  await settle(overlay);
}

// The same number of marks, in the storage both share, on both windows' pictures.
async function wear(main, overlay, count) {
  await main.evaluate((n) => {
    const marks = window.__spots.slice(0, n).map((spot) => ({ spot, kind: "plaster" }));
    localStorage.setItem("wounds.duck", JSON.stringify(marks));
    window.__stage.show.reload();
  }, count);
  await overlay.evaluate(() => window.__stage.show.reload());
  await settle(overlay);
}

const marksOn = (page) =>
  page.evaluate(() => ({ kept: window.__stage.show.marked.length, drawn: window.__stage.show.marks.items.size }));

for (const [name, count, kind] of [
  ["the first-aid kit", 6, "healed"],
  ["the ambulance", 10, "hospital"],
  ["the revive button", 12, "healed"],
])
  test(`${name} over the desktop takes the marks off while the dashboard is covered`, async ({ context }) => {
    const { main, overlay, hits } = await app(context);
    await wear(main, overlay, count);
    await cover(main, true);
    await tookOver(overlay);

    const kit = overlay.locator("#kit");
    await expect(kit).toBeVisible();
    await kit.dispatchEvent("click");
    await overlay.waitForFunction(() => window.__stage.treating);
    await overlay.waitForFunction(() => !window.__stage.treating, null, { timeout: 40_000 });
    await expect.poll(() => marksOn(overlay)).toEqual({ kept: 0, drawn: 0 });
    await expect(kit).toBeHidden();
    expect(hits).toEqual([kind]);

    await cover(main, false);
    await expect.poll(() => marksOn(main)).toEqual({ kept: 0, drawn: 0 });
    await expect(main.locator("#kit")).toBeHidden();
  });

test("a treatment asked in the dashboard goes on over the desktop when it is covered half way", async ({ context }) => {
  const { main, overlay, hits } = await app(context);
  await wear(main, overlay, 6);
  await main.locator("#kit").click();
  await overlay.waitForFunction(() => window.__stage.treating); // told of it
  await cover(main, true);
  await tookOver(overlay);
  await expect.poll(() => marksOn(overlay), { timeout: 40_000 }).toEqual({ kept: 0, drawn: 0 });
  expect(hits).toEqual(["healed"]);
  await cover(main, false);
  await expect.poll(() => marksOn(main)).toEqual({ kept: 0, drawn: 0 });
});
