// The e2e build's window is invisible, so tests drive the page by script: no screen needed. browser, $ and expect are wdio globals.
// number-flow keeps its digits in a shadow root, so a counter's text is read from the element itself.
const shown = (sel) =>
  browser.execute((s) => {
    const n = document.querySelector(s + " number-flow");
    return n ? String(n.valueAsString ?? n.value) : document.querySelector(s).textContent;
  }, sel);
const pets = async () =>
  Number(await browser.execute(() => document.querySelector('[data-today="pet"]').textContent.replace(/\D/g, "")));

describe("Keyduck", () => {
  before(async () => {
    await browser.switchToWindow("main"); // the service starts on the first window it finds, which can be the toast or panel
    await browser.waitUntil(() => browser.execute(() => document.visibilityState === "visible"), {
      timeoutMsg: "page never became visible",
    });
  });

  it("dashboard shows the numbers", async () => {
    for (const id of ["#keys", "#clicks", "#wheel", "#move"]) expect(await shown(id)).toMatch(/^\d/);
  });

  it("character canvas is drawn", async () => {
    const canvas = await $("#stage canvas");
    await canvas.waitForExist({ timeout: 20000 });
    const { width, height } = await canvas.getSize();
    expect(width).toBeGreaterThan(100);
    expect(height).toBeGreaterThan(100);
    // The scene is animating (about 60 frames a second when the page is visible).
    const frames = await browser.executeAsync((done) => {
      let n = 0;
      requestAnimationFrame(function f() {
        n++;
        requestAnimationFrame(f);
      });
      setTimeout(() => done(n), 500);
    });
    expect(frames).toBeGreaterThan(10);
  });

  it("switches to the second tab", async () => {
    await $("#tab-hits").click();
    await expect($("#page-hits")).toBeDisplayed();
    await expect($("#page-typing")).not.toBeDisplayed();
    await $("#tab-typing").click();
  });

  it("selects a weapon", async () => {
    await $('#weapons [data-weapon="hammer"]').click();
    await expect($('#weapons [data-weapon="hammer"]')).toHaveAttribute("aria-pressed", "true");
  });

  it("the palm is the first weapon, and there is no fist", async () => {
    const list = () =>
      browser.execute(() => [...document.querySelectorAll("#weapons button")].map((b) => b.dataset.weapon));
    expect(await list()).toEqual(["pet", "hand", "hammer", "cap", "fish", "plunger"]);
    // Someone who had the fist chosen gets the palm.
    await browser.execute(() => {
      localStorage.setItem("weapon", "fist");
      location.reload();
    });
    await browser.waitUntil(() => browser.execute(() => !!window.__stage?.show?.ch), { timeout: 20000 });
    await expect($('#weapons [data-weapon="hand"]')).toHaveAttribute("aria-pressed", "true");
  });

  it("a slap with the palm is felt and recorded as hand", async () => {
    const counts = () =>
      browser.execute(() =>
        ["today", "total"].flatMap((d) =>
          ["hit", "hand"].map((k) =>
            Number(document.querySelector(`[data-${d}="${k}"]`).textContent.replace(/\D/g, "")),
          ),
        ),
      );
    await $("#tab-hits").click(); // loads the records
    await $("#tab-typing").click();
    const before = await counts();
    await browser.execute(() => {
      window.__random = Math.random;
      Math.random = () => 0.999; // no dodge, no critical
    });
    await (await $("#stage canvas")).click();
    await browser.waitUntil(() => browser.execute(() => window.__stage.show.brawl.react?.weapon === "hand"), {
      timeout: 5000,
      timeoutMsg: "no reaction to the palm",
    });
    await browser.execute(() => (Math.random = window.__random));
    await browser.waitUntil(async () => (await counts()).every((n, i) => n === before[i] + 1), {
      timeout: 5000,
      timeoutMsg: `hit and hand did not go up by one from ${before}`,
    });
  });

  it("stroking the character counts one petting", async () => {
    await $('#weapons [data-weapon="pet"]').click();
    const before = await pets();
    const canvas = await $("#stage canvas");
    await browser
      .action("pointer")
      .move({ origin: canvas })
      .down()
      .move({ origin: canvas, x: 20, y: 10, duration: 200 })
      .move({ origin: canvas, x: -20, y: 10, duration: 200 })
      .move({ origin: canvas, x: 0, y: 0, duration: 200 })
      .up()
      .perform();
    await browser.waitUntil(async () => (await pets()) === before + 1, {
      timeout: 5000,
      timeoutMsg: `pet count did not go from ${before} to ${before + 1}`,
    });
  });
});
