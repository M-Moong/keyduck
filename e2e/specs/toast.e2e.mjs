// The update toast: nothing is cut off in any state, and only "installing" shows the spinner. Its window stays hidden.
const invoke = (cmd, args) => browser.execute((c, a) => window.__TAURI_INTERNALS__.invoke(c, a), cmd, args);

const look = () =>
  browser.execute(() => {
    const card = document.getElementById("card").getBoundingClientRect();
    const inside = (el) => {
      const r = el.getBoundingClientRect();
      return r.top >= card.top && r.bottom <= card.bottom && r.left >= card.left && r.right <= card.right;
    };
    const cut = ["t-title", "t-line", "t-install"].filter((id) => {
      const el = id === "t-line" ? document.getElementById(id).parentElement : document.getElementById(id);
      return el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight + 1 || !inside(el);
    });
    const spinner = getComputedStyle(document.getElementById("t-install"), "::before").content !== "none";
    return { cut, spinner };
  });

const waitText = (id, text) =>
  browser.waitUntil(() => browser.execute((i, t) => document.getElementById(i).textContent === t, id, text), {
    timeoutMsg: `${id} never read "${text}"`,
  });

describe("update toast", () => {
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
      expect(await look()).toEqual({ cut: [], spinner: false });

      await browser.execute(() => document.getElementById("t-install").click());
      await waitText("t-install", busy);
      expect(await look()).toEqual({ cut: [], spinner: true });

      await browser.execute(() => window.__release());
      await waitText("t-line", failed);
      expect(await look()).toEqual({ cut: [], spinner: false });
    });
  }
});
