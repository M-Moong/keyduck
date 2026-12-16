// The chosen layout survives a restart of the app. How both layouts look is checked by ui/layout.spec.mjs.
const pick = async (layout) => {
  await $("#open-settings").click();
  await $(`[data-set-layout="${layout}"]`).click();
  await expect($(`[data-set-layout="${layout}"]`)).toHaveAttribute("aria-pressed", "true");
  await $("#close-settings").click();
};

describe("Layouts", () => {
  before(async () => {
    await browser.switchToWindow("main");
    await browser.waitUntil(() => browser.execute(() => document.visibilityState === "visible"));
  });

  it("the chosen layout is kept after the app is started again", async () => {
    await pick("hud");
    await browser.reloadSession();
    await browser.switchToWindow("main");
    await browser.waitUntil(() => browser.execute(() => document.documentElement.dataset.layout === "hud"), {
      timeout: 15000,
      timeoutMsg: "layout was not kept",
    });
    await pick("default");
    await browser.reloadSession();
    await browser.switchToWindow("main");
    await browser.waitUntil(() => browser.execute(() => document.documentElement.dataset.layout === "default"), {
      timeout: 15000,
      timeoutMsg: "layout was not kept",
    });
  });
});
