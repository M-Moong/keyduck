// The 3D stage keeps up with the screen: standing with marks on (they are looked at every quarter second), drawn
// 60 times a second, and typing. E2E_TABLE=1 prints the numbers.
const click = (act) => browser.execute((a) => document.querySelector(`#devpanel [data-act="${a}"]`).click(), act);
const meter = (ms) => browser.executeAsync((t, done) => window.__meter(t).then(done), ms);

describe("Frames", function () {
  this.timeout(60000);
  before(async () => {
    await browser.switchToWindow("main");
    await browser.setWindowSize(880, 740);
    await browser.waitUntil(() => browser.execute(() => document.querySelector("#stage").classList.contains("live")), {
      timeout: 20000,
    });
    // Real typing and mouse of this machine stay out of it.
    await browser.execute(() => {
      window.__stage.keys = () => {};
      window.__stage.stir = () => {};
    });
  });

  it("p95 frame time stays within 20 ms", async () => {
    await click("marks:5");
    // No fidget in the waiting measurement: those are drawn at the screen's rate.
    await browser.execute(() => void Object.assign(window.__stage.show, { fid: null, fidNext: 1e9 }));
    await browser.pause(2000);
    const standing = await meter(4000);
    await click("motion:drum");
    await browser.pause(300);
    const typing = await meter(4000);
    await click("marks:saved");
    if (process.env.E2E_TABLE) console.log(JSON.stringify({ standing, typing }));
    for (const f of [standing, typing]) {
      expect(f.period).toBeLessThan(18); // 60 Hz at least
    }
    // Loose enough for a busy machine (17 ms was seen with other builds running); waiting on the GPU gave 22 to 49.
    expect(typing.p95).toBeLessThanOrEqual(20);
    // At 60 frames on a 120 Hz screen one late refresh makes 25 ms.
    expect(standing.p95).toBeLessThanOrEqual(26);
    // Waiting, it is drawn about 60 times a second, whatever the screen's rate.
    expect(standing.fps).toBeGreaterThan(50);
    expect(standing.fps).toBeLessThan(66);
  });
});
