// The toast: nothing is cut off or wraps in any state, the button sits left of the close button, and only
// "installing" shows the spinner. Its window stays hidden.
const invoke = (cmd, args) => browser.execute((c, a) => window.__TAURI_INTERNALS__.invoke(c, a), cmd, args);

const look = () =>
  browser.execute(() => {
    // The hidden window may leave the entrance half way (scaled), so jump to its end.
    document
      .getElementById("card")
      .getAnimations()
      .forEach((a) => a.finish());
    const card = document.getElementById("card").getBoundingClientRect();
    const inside = (el) => {
      const r = el.getBoundingClientRect();
      return r.top >= card.top && r.bottom <= card.bottom && r.left >= card.left && r.right <= card.right;
    };
    const cut = ["t-title", "t-line", "t-install"].filter((id) => {
      const el = id === "t-line" ? document.getElementById(id).parentElement : document.getElementById(id);
      return !el.hidden && (el.scrollWidth > el.clientWidth || !inside(el));
    });
    const lines = ["t-title", "t-line"].map((id) => {
      const el = document.getElementById(id);
      const range = document.createRange();
      range.selectNodeContents(el);
      return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
    });
    const button = document.getElementById("t-install");
    const b = button.getBoundingClientRect();
    const close = document.getElementById("t-close").getBoundingClientRect();
    return {
      narrow: window.innerWidth <= 400,
      cut,
      lines,
      // Hidden (milestone) has no box.
      button: button.hidden
        ? null
        : {
            width: Math.round(b.width),
            gapToClose: Math.round(close.left - b.right),
            rightOfCard: Math.round(card.right - b.right),
            offCentre: Math.round(Math.abs((b.top + b.bottom - card.top - card.bottom) / 2)),
          },
      spinner: !button.hidden && getComputedStyle(button, "::before").content !== "none",
    };
  });

const button = { width: 60, gapToClose: 8, rightOfCard: 41, offCentre: 0 };
const full = (spinner) => ({ narrow: true, cut: [], lines: [1, 1], button, spinner });

const pet = () =>
  browser.execute(() => ({
    text: document.getElementById("t-install").textContent,
    // The last picture is the one fading in.
    happy: [...document.querySelectorAll("#stage .still img")].at(-1).src.includes("happy"),
    dance: getComputedStyle(document.getElementById("stage")).animationName,
  }));

// "Reduce motion" cannot be switched on from here, so its rule is applied to every screen for a moment.
async function reduced(read) {
  const set = (from, to) =>
    browser.execute(
      (a, b) => {
        for (const sheet of document.styleSheets)
          for (const rule of sheet.cssRules) if (rule.media?.mediaText === a) rule.media.mediaText = b;
      },
      from,
      to,
    );
  await set("(prefers-reduced-motion: reduce)", "screen");
  const seen = await read();
  await set("screen", "(prefers-reduced-motion: reduce)");
  return seen;
}

const waitText = (id, text) =>
  browser.waitUntil(() => browser.execute((i, t) => document.getElementById(i).textContent === t, id, text), {
    timeoutMsg: `${id} never read "${text}"`,
  });

describe("toast", () => {
  let settings;
  before(async () => {
    await browser.switchToWindow("toast");
    settings = await invoke("get_settings");
    // Holds the install request until the test lets it go; with no update waiting, it then fails.
    await browser.execute(() => {
      const real = window.fetch.bind(window);
      window.fetch = (url, opts) =>
        String(url).includes("install_update")
          ? new Promise((done) => (window.__release = () => done(real(url, opts))))
          : real(url, opts);
    });
  });
  after(() => invoke("set_settings", { settings }));

  for (const [language, install, title, busy, failed] of [
    ["ko", "설치", "업데이트 있어요", "업데이트 중…", "실패! 다시 눌러 주세요"],
    ["en", "Install", "Update available", "Updating…", "Failed. Try again."],
  ]) {
    it(`shows every state in full (${language})`, async () => {
      await invoke("set_settings", { settings: { ...settings, language } });
      await invoke("plugin:event|emit", { event: "toast-update", payload: { version: "10.10.10" } });
      await waitText("t-install", install);
      expect(await look()).toEqual(full(false));

      await browser.execute(() => document.getElementById("t-install").click());
      await waitText("t-title", busy);
      expect(await pet()).toEqual({ text: "", happy: true, dance: "t-dance" });
      expect(await reduced(pet)).toEqual({ text: "", happy: true, dance: "none" });
      expect(await look()).toEqual(full(true));

      await browser.execute(() => window.__release());
      await waitText("t-line", failed);
      await waitText("t-title", title);
      expect(await pet()).toEqual({ text: install, happy: false, dance: "none" });
      expect(await look()).toEqual(full(false));
    });

    it(`shows the milestone card in full (${language})`, async () => {
      await invoke("set_settings", { settings: { ...settings, language } });
      for (const test of [false, true]) {
        await invoke("plugin:event|emit", { event: "toast-show", payload: { keys: 10_000_000, test } });
        await browser.waitUntil(() => browser.execute((t) => document.getElementById("t-tag").hidden !== t, test));
        await browser.waitUntil(() => browser.execute(() => document.getElementById("t-install").hidden));
        expect(await look()).toEqual({ narrow: true, cut: [], lines: [1, 1], button: null, spinner: false });
      }
    });
  }
});
