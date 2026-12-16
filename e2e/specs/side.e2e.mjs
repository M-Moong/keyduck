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

describe("Settings panel", () => {
  before(async () => {
    await browser.switchToWindow("main");
    await browser.waitUntil(() => browser.execute(() => document.visibilityState === "visible"));
  });

  const run = async (free, w) => {
    await place(free, w);
    await settle();
    const before = await geometry();
    await $("#open-settings").click();
    await settle();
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
    await $("#close-settings").click();
    await settle();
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
});
