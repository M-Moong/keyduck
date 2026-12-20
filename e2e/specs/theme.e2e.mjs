// The screen mode reaches the real windows: the page's prefers-color-scheme and the title bar's theme.
const set = (theme) =>
  browser.executeAsync((theme, done) => {
    const { invoke } = window.__TAURI__.core;
    invoke("get_settings")
      .then((settings) => invoke("set_settings", { settings: { ...settings, theme } }))
      .then(() => done(), done);
  }, theme);
const look = () =>
  browser.executeAsync((done) => {
    void window.__TAURI__.window
      .getCurrentWindow()
      .theme()
      .then((bar) => done([matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light", bar]));
  });
const becomes = (theme) =>
  browser.waitUntil(async () => (await look()).every((t) => t === theme), {
    timeoutMsg: `the window never became ${theme}`,
  });

describe("screen mode", () => {
  before(() => browser.switchToWindow("main"));
  after(() => set("system"));

  it("light and dark override the computer, and system gives it back", async () => {
    const [computer] = await look();
    const other = computer === "dark" ? "light" : "dark";
    await set(other);
    await becomes(other);
    await browser.switchToWindow("panel"); // every window, not only the one that asked
    await becomes(other);
    await browser.switchToWindow("main");
    await set(computer);
    await becomes(computer);
    await set(other);
    await set("system");
    await becomes(computer);
  });
});
