// The settings panel grows the real window to the right, moves it left only as far as the screen needs, and the way back
// leaves it where it was. The window is invisible in this build; numbers come from the page's own Tauri window API.
const geometry = () =>
  browser.executeAsync(async (done) => {
    const w = window.__TAURI__.window.getCurrentWindow();
    const [at, size, outer, monitor] = await Promise.all([
      w.outerPosition(),
      w.innerSize(),
      w.outerSize(),
      window.__TAURI__.window.currentMonitor(),
    ]);
    done({
      x: at.x,
      y: at.y,
      w: size.width,
      h: size.height,
      right: at.x + outer.width,
      work: monitor.workArea,
      scale: monitor.scaleFactor,
    });
  });
const settle = () => browser.pause(700); // the glide is 230 ms

// Puts the window `free` physical pixels short of the right edge of its work area, `room` from the left one.
const place = (free, w) =>
  browser.executeAsync(
    async (free, w, done) => {
      const { getCurrentWindow, currentMonitor, PhysicalPosition, PhysicalSize } = window.__TAURI__.window;
      const win = getCurrentWindow();
      const m = await currentMonitor();
      const outer = await win.outerSize();
      const inner = await win.innerSize();
      if (w) await win.setSize(new PhysicalSize(w, inner.height));
      const width = (w ?? inner.width) + (outer.width - inner.width);
      const at = await win.outerPosition();
      await win.setPosition(new PhysicalPosition(m.workArea.position.x + m.workArea.size.width - free - width, at.y));
      done();
    },
    free,
    w,
  );

// Notes what the page shows every few ms while the window moves.
const watch = () =>
  browser.execute(() => {
    const root = document.documentElement;
    const box = (s) => document.querySelector(s).getBoundingClientRect();
    window.__frames = [];
    window.__watch = setInterval(() => {
      window.__frames.push({
        w: innerWidth,
        app: box(".app").width,
        shown: getComputedStyle(document.querySelector("#settings")).visibility === "visible",
        l: box("#settings").left,
        r: box("#settings").right,
        cover: parseFloat(root.style.getPropertyValue("--cover")) || 0,
        glide: root.hasAttribute("data-glide"),
      });
    }, 8);
  });
// The dashboard keeps its width, the panel lies over it no further than the screen forces, and no strip of the wider
// window is ever left empty.
const whole = async (base) => {
  const frames = await browser.execute(() => {
    clearInterval(window.__watch);
    return window.__frames;
  });
  expect(frames.filter((f) => f.glide).length).toBeGreaterThan(2);
  const broken = frames.filter(
    (f) =>
      Math.abs(f.app - base) > 1 ||
      (f.shown && (f.l < base - f.cover - 1 || f.r < f.w - 1)) ||
      (f.w > base + 1 && !(f.shown && f.l <= base + 1)),
  );
  expect(broken).toEqual([]);
};

describe("Settings panel", () => {
  before(async () => {
    await browser.switchToWindow("main");
    await browser.waitUntil(() => browser.execute(() => document.visibilityState === "visible"));
  });

  const run = async (free, w) => {
    await place(free, w);
    await settle();
    const before = await geometry();
    await watch();
    await $("#open-settings").click();
    await settle();
    await whole(before.w / before.scale);
    const open = await geometry();
    const need = Math.round(360 * before.scale);
    const left = before.work.position.x;
    const edge = left + before.work.size.width;
    const room = before.x - left;
    const shift = Math.min(Math.max(need - (edge - before.right), 0), room);
    expect(before.x - open.x).toBe(shift);
    expect(open.w - before.w).toBe(Math.min(need, edge - before.right + shift));
    expect(open.right).toBeLessThanOrEqual(edge);
    await expect($("#settings")).toBeDisplayed();
    // The dashboard keeps its width in the page.
    const app = await browser.execute(() => document.querySelector(".app").getBoundingClientRect().width);
    expect(app).toBe(before.w / before.scale);
    await watch();
    await $("#close-settings").click();
    await settle();
    await whole(before.w / before.scale);
    expect(await geometry()).toMatchObject({ x: before.x, y: before.y, w: before.w, h: before.h });
    return { before, open };
  };

  it("widens to the right where there is room, and goes back on close", async () => {
    const { before, open } = await run(1000, null);
    expect(open.x).toBe(before.x);
  });

  it("moves left only as far as the screen falls short", async () => {
    const { before, open } = await run(100, null);
    expect(before.x - open.x).toBe(Math.round(360 * before.scale) - 100);
  });

  it("with too little room even then, takes what there is and the panel covers the rest", async () => {
    const wide = (await geometry()).work.size.width - 200;
    const { before, open } = await run(100, wide);
    expect(open.right).toBeLessThanOrEqual(before.work.position.x + before.work.size.width);
    expect(open.w - before.w).toBeLessThan(Math.round(360 * before.scale));
  });

  it("opened and shut in a hurry, ends where it began", async () => {
    await place(1000, 1760);
    await settle();
    const before = await geometry();
    await browser.executeAsync(async (done) => {
      const gear = document.querySelector("#open-settings");
      for (let i = 0; i < 4; i++) {
        gear.click();
        await new Promise((r) => setTimeout(r, 60));
      }
      done();
    });
    await settle();
    await expect($("#settings")).not.toBeDisplayed();
    expect(await geometry()).toMatchObject({ x: before.x, y: before.y, w: before.w, h: before.h });
  });
});
