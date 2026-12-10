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
      cut,
      lines,
      // Hidden (milestone) has no box.
      button: button.hidden
        ? null
        : {
            width: Math.round(b.width),
            gapToClose: Math.round(close.left - b.right),
            offCentre: Math.round(Math.abs((b.top + b.bottom - card.top - card.bottom) / 2)),
          },
      spinner: !button.hidden && getComputedStyle(button, "::before").content !== "none",
    };
  });

const full = (spinner) => ({ cut: [], lines: [1, 1], button: { width: 108, gapToClose: 10, offCentre: 0 }, spinner });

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

  for (const [language, install, busy, failed] of [
    ["ko", "설치", "설치하는 중…", "업데이트에 실패했어요. 다시 눌러 주세요."],
    ["en", "Install", "Installing…", "Update failed. Try again."],
  ]) {
    it(`shows every state in full (${language})`, async () => {
      await invoke("set_settings", { settings: { ...settings, language } });
      await invoke("plugin:event|emit", { event: "toast-update", payload: { version: "10.10.10" } });
      await waitText("t-install", install);
      expect(await look()).toEqual(full(false));

      await browser.execute(() => document.getElementById("t-install").click());
      await waitText("t-install", busy);
      expect(await look()).toEqual(full(true));

      await browser.execute(() => window.__release());
      await waitText("t-line", failed);
      expect(await look()).toEqual(full(false));
    });

    it(`shows the milestone card in full (${language})`, async () => {
      await invoke("set_settings", { settings: { ...settings, language } });
      for (const test of [false, true]) {
        await invoke("plugin:event|emit", { event: "toast-show", payload: { keys: 10_000_000, test } });
        await browser.waitUntil(() => browser.execute((t) => document.getElementById("t-tag").hidden !== t, test));
        await browser.waitUntil(() => browser.execute(() => document.getElementById("t-install").hidden));
        expect(await look()).toEqual({ cut: [], lines: [1, 1], button: null, spinner: false });
      }
    });
  }
});
