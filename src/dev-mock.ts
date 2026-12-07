// Dev-only: fakes the Tauri IPC so the UI can be opened in a plain browser.
// main.ts loads this under `import.meta.env.DEV` only, so it never reaches the production bundle.
// Query params: mock=active|zero|stopped|denied, theme=light|dark, lang=ko|en,
// opened (click "Open System Settings"), grant (permission granted after 1.5s),
// milestone (fire a milestone), typing (simulate fast typing), page=settings,
// race (paused at launch; tracking-changed(true) arrives while the first get_dashboard is still in flight).
type Handler = (event: { event: string; id: number; payload: unknown }) => void;

export function installMock(params: URLSearchParams) {
  const scenario = params.get("mock") ?? "active";
  const theme = params.get("theme");
  if (theme) document.documentElement.dataset.theme = theme;

  const handlers = new Map<number, Handler>();
  const listeners = new Map<string, number[]>();
  let nextId = 1;
  const zero = scenario === "zero";
  const dash = {
    running: scenario !== "stopped",
    keys: zero ? 0 : 4321,
    left_clicks: zero ? 0 : 812,
    right_clicks: zero ? 0 : 203,
    middle_clicks: zero ? 0 : 31,
    move_m: zero ? 0 : 1234.5,
    wheel_turns: zero ? 0 : 12.5,
    tracking_since: zero ? null : (() => {
      const d = new Date();
      d.setHours(9, 21, 0, 0);
      return d.toISOString();
    })(),
    top_keys: zero
      ? []
      : [
          { key: "Space", count: 812 },
          { key: "KeyE", count: 640 },
          { key: "Backspace", count: 233 },
        ],
    hourly: Array.from({ length: 24 }, (_, h) =>
      zero ? 0 : Math.round(260 * Math.max(0, Math.sin((h - 5) / 3.2)) + (h * 37) % 90),
    ),
  };
  // 9시: recorded before the update (no ranking). 14시: the upgrade hour (partial). Others: complete.
  const hourKeys = () =>
    dash.hourly.map((keys, h) => ({
      keys,
      top:
        !keys || h < 10
          ? []
          : [
              { key: "Backspace", count: Math.ceil(keys / 5) },
              { key: "Space", count: Math.ceil(keys / 8) },
              { key: "KeyE", count: Math.ceil(keys / 12) },
            ],
      unranked: h < 10 ? keys : h === 14 ? Math.ceil(keys / 3) : 0,
    }));
  if (params.has("big")) Object.assign(dash, { keys: 123456, left_clicks: 123456, right_clicks: 0, middle_clicks: 0, move_m: 123456.7, wheel_turns: 12345 });
  let permission = scenario === "denied" ? "denied" : "granted";
  // testfail = send_test_notification rejects, to show the error text.
  const settings = { language: params.get("lang") === "ko" ? "ko" : "en", milestone_notifications: true };

  const emit = (event: string, payload: unknown) =>
    (listeners.get(event) ?? []).forEach((id) => handlers.get(id)?.({ event, id, payload }));
  const emitCounts = () =>
    emit("counts-updated", {
      keys: dash.keys,
      clicks: { left: dash.left_clicks, right: dash.right_clicks, middle: dash.middle_clicks },
      distance_m: dash.move_m,
      wheel_turns: dash.wheel_turns,
      tracking_since: dash.tracking_since,
      top_keys: dash.top_keys,
      hour: dash.hourly,
      hour_keys: hourKeys(),
    });

  const setRunning = (on: boolean) => {
    dash.running = on;
    emit("tracking-changed", on);
  };

  const commands: Record<string, (args: any) => unknown> = {
    get_dashboard: () => ({ ...dash, hour_keys: hourKeys() }),
    permission_status: () => permission,
    get_settings: () => settings,
    set_settings: (a: { settings: typeof settings }) => Object.assign(settings, a.settings),
    start_tracking: () => setRunning(true),
    stop_tracking: () => setRunning(false),
    open_permission_settings: () => undefined,
    open_main: () => undefined,
    hide_panel: () => undefined,
    send_test_notification: () =>
      params.has("testfail") ? Promise.reject("mock: notification not allowed") : undefined,
    restart_app: () => undefined,
  };

  Object.assign(window, {
    __TAURI_INTERNALS__: {
      metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
      transformCallback(cb: Handler) {
        const id = nextId++;
        handlers.set(id, cb);
        return id;
      },
      unregisterCallback(id: number) {
        handlers.delete(id);
      },
      invoke(cmd: string, args: any) {
        if (cmd === "plugin:event|listen") {
          listeners.set(args.event, [...(listeners.get(args.event) ?? []), args.handler]);
          return Promise.resolve(args.handler);
        }
        if (cmd === "plugin:event|unlisten") return Promise.resolve();
        const fn = commands[cmd];
        if (!fn) return Promise.reject(`mock: unknown command ${cmd}`);
        // Race: the read answers 150ms late with the snapshot it took at call time (running false).
        if (cmd === "get_dashboard" && params.has("race")) {
          const snap = fn(args);
          return new Promise((resolve) => setTimeout(() => resolve(snap), 150));
        }
        return Promise.resolve(fn(args));
      },
    },
  });

  // Screenshot helpers: show final static states instead of mid-animation frames.
  if (params.has("still")) {
    const style = document.createElement("style");
    style.textContent = "*,*::before,*::after{transition:none!important;animation:none!important}";
    document.head.append(style);
    Element.prototype.animate = () => ({ cancel() {}, finished: Promise.resolve(), onfinish: null }) as unknown as Animation;
  }
  if (params.has("opened")) document.getElementById("restart-block")!.hidden = false;
  if (params.has("doze")) {
    const style = document.createElement("style");
    style.textContent = ".pet .eye{transform:scaleY(0.3)!important}";
    document.head.append(style);
  }
  if (params.has("grant"))
    setTimeout(() => {
      permission = "granted";
      emit("permission-changed", "granted");
    }, 1500);
  if (params.has("race")) {
    dash.running = false;
    setTimeout(() => setRunning(true), 60);
  }
  if (params.has("milestone")) setTimeout(() => emit("milestone", { keys: 10000 }), 300);
  if (params.get("page") === "settings") setTimeout(() => emit("navigate", "settings"), 200);
  if (params.has("typing")) setInterval(() => {
    dash.keys += 3;
    dash.hourly[new Date().getHours()] += 3;
    emitCounts();
  }, 250);
}
