// The own keycap character is kept after the app is started again. How it is made and looks is checked by
// ui/own.spec.mjs. Reads what is saved rather than what is drawn, so it also runs while the screen is locked.
const click = async (sel) => {
  await browser.waitUntil(() => browser.execute((s) => !!document.querySelector(s)?.checkVisibility(), sel), {
    timeoutMsg: `${sel} did not show`,
  });
  await browser.execute((s) => document.querySelector(s).click(), sel);
};
const kept = () =>
  browser.executeAsync((done) => {
    const { invoke } = window.__TAURI__.core;
    Promise.all([invoke("get_settings"), invoke("get_picture").catch(() => null)]).then(([s, photo]) =>
      done(s.picture && photo ? `${s.picture.on} ${s.picture.color} ${s.picture.ears} ${s.picture.deco}` : ""),
    );
  });
const WANT = "true #8f86c9 floppy sprout";

describe("Own character", () => {
  before(async () => {
    await browser.switchToWindow("main");
  });

  it("is made of a photo and still there after the app is started again", async () => {
    await click("#open-settings");
    await browser.execute(() => {
      const c = Object.assign(document.createElement("canvas"), { width: 400, height: 300 });
      const g = c.getContext("2d");
      g.fillStyle = "#e8a33a";
      g.beginPath();
      g.arc(200, 150, 120, 0, 7);
      g.fill();
      c.toBlob((blob) => {
        const input = document.querySelector("#own-file");
        const files = new DataTransfer();
        files.items.add(new File([blob], "photo.png"));
        input.files = files.files;
        input.dispatchEvent(new Event("change"));
      });
    });
    await click('[data-own-step="2"]');
    await click("#own-next");
    await click(".own-swatch:nth-child(4)");
    await click("#own-next");
    await click('[data-own-ears="floppy"]');
    await click('[data-own-deco="sprout"]');
    await click("#own-next");
    await click("#own-art");
    await click("#own-next");
    await browser.waitUntil(async () => (await kept()) === WANT, { timeoutMsg: "the character was not saved" });
    await browser.reloadSession();
    await browser.switchToWindow("main");
    await browser.waitUntil(async () => (await kept()) === WANT, {
      timeout: 15000,
      timeoutMsg: "the character was not kept",
    });
  });

  // One app serves every spec, so what this one leaves behind (the open panel, the photo) is what the next one starts
  // with. Puts both back, and waits until the stage has turned back into the duck.
  after(async () => {
    await click("#close-settings");
    await browser.execute(() => window.__TAURI__.core.invoke("remove_picture"));
    await browser.waitUntil(
      () => browser.execute(() => window.__stage.show.change.phase === "done" && !window.__stage.show.ch.own),
      { timeout: 10000, timeoutMsg: "the stage did not go back to the duck" },
    );
  });
});
