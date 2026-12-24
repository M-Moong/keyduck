// Dev-only: fakes the Tauri IPC so the UI can be opened in a plain browser.
// main.ts loads this under `import.meta.env.DEV` only, outside a real Tauri window (`pnpm dev` in a browser), so it never reaches the production bundle.
// Query params: mock=active|zero|stopped|denied, lang=ko|en,
// grant (permission granted after 1.5s),
// milestone (fire a milestone), typing (simulate fast typing), page=settings,
// char=duck|dog|cat, hat=<id> (look.ts HATS), pic (an own picture is set),
// total=<keys ever typed> (2,000,000, every hat open, without it), title=<id> (look.ts NEEDS), kept (the sprout from before),
// update=latest|available (otherwise the check fails, as with no readable release),
// demo (a plausible working day for the README pictures; window.__mock.type(n) then presses n keys),
// window=overlay (the page of the character over the desktop; window.__mock.holder, room and cursor drive it),
// race (paused at launch; tracking-changed(true) arrives while the first get_dashboard is still in flight).
type Handler = (event: { event: string; id: number; payload: unknown }) => void;

export function installMock(params: URLSearchParams) {
  const scenario = params.get("mock") ?? "active";

  const handlers = new Map<number, Handler>();
  const listeners = new Map<string, number[]>();
  let nextId = 1;
  const zero = scenario === "zero";
  const dash = {
    running: scenario !== "stopped",
    keys: zero ? 0 : 4321,
    total_keys: Number(params.get("total") ?? 2_000_000),
    left_clicks: zero ? 0 : 812,
    right_clicks: zero ? 0 : 203,
    middle_clicks: zero ? 0 : 31,
    move_m: zero ? 0 : 1234.5,
    wheel_turns: zero ? 0 : 12.5,
    tracking_since: zero
      ? null
      : (() => {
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
      zero ? 0 : Math.round(260 * Math.max(0, Math.sin((h - 5) / 3.2)) + ((h * 37) % 90)),
    ),
  };
  if (params.has("demo")) {
    const ko = params.get("lang") === "ko";
    const day = [640, 1180, 1320, 310, 1050, 1490, 870]; // 9 AM to the 3 PM hour
    Object.assign(dash, {
      keys: day.reduce((a, b) => a + b),
      left_clicks: 1043,
      right_clicks: 186,
      middle_clicks: 27,
      move_m: 412.7,
      wheel_turns: 86.4,
      top_keys: [
        { key: "Space", count: 1021 },
        { key: ko ? "KeyD.ko" : "KeyE.en", count: 744 },
        { key: "Backspace", count: 512 },
      ],
      hourly: Array.from({ length: 24 }, (_, h) => day[h - 9] ?? 0),
    });
  }
  // 9시: recorded before the update (no ranking). 14시: the upgrade hour (partial). Others: complete.
  const hourKeys = () =>
    dash.hourly.map((keys, h) => ({
      keys,
      top:
        !keys || (h < 10 && !params.has("demo"))
          ? []
          : [
              { key: "Backspace", count: Math.ceil(keys / 5) },
              { key: "Space", count: Math.ceil(keys / 8) },
              { key: "KeyE", count: Math.ceil(keys / 12) },
            ],
      unranked: params.has("demo") ? 0 : h < 10 ? keys : h === 14 ? Math.ceil(keys / 3) : 0,
    }));
  if (params.has("big"))
    Object.assign(dash, {
      keys: 123456,
      left_clicks: 123456,
      right_clicks: 0,
      middle_clicks: 0,
      move_m: 123456.7,
      wheel_turns: 12345,
    });
  let permission = scenario === "denied" ? "denied" : "granted";
  // testfail = send_test_notification rejects, to show the error text.
  const settings = {
    language: params.get("lang") === "ko" ? "ko" : "en",
    milestone_notifications: true,
    character: params.get("char") ?? "duck",
    layout: params.get("layout") === "hud" ? "hud" : "default",
    // As a picture saved by 1.4 comes: no oval, no colour, no ears.
    picture: params.has("pic") ? { id: 1, on: true, region: null, color: "", ears: "", zoom: 1, x: 0, y: 0 } : null,
    hat: params.get("hat") ?? "",
    title: params.get("title") ?? "",
    sprout_kept: params.has("kept"),
    overlay: true,
    overlay_size: 50,
    overlay_bubble: !params.has("quiet"),
    show_cure: !params.has("nocure"),
    theme: "system",
  };
  const label = params.get("window") ?? "main";
  // What the page told the backend about the character over the desktop, for the tests to read.
  const sent: [string, unknown][] = [];
  const autostart = { os: params.get("autostart") ?? "off" };
  const note = (cmd: string) => (args: unknown) => void sent.push([cmd, args]);
  let picture = params.has("pic") ? samplePicture() : new Uint8Array();

  const emit = (event: string, payload: unknown) =>
    (listeners.get(event) ?? []).forEach((id) => handlers.get(id)?.({ event, id, payload }));
  const emitCounts = () =>
    emit("counts-updated", {
      keys: dash.keys,
      total_keys: dash.total_keys,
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

  const hits: { today: Record<string, number>; total: Record<string, number> } = params.has("demo")
    ? {
        today: {
          hit: 128,
          crit: 5,
          combo: 23,
          ko: 3,
          pet: 11,
          hand: 82,
          hammer: 41,
          cap: 12,
          rubber: 23,
          plunger: 9,
          boom: 4,
          tired: 2,
          hospital: 1,
          healed: 3,
        },
        total: {
          hit: 12840,
          crit: 402,
          combo: 57,
          ko: 233,
          pet: 918,
          hand: 8200,
          hammer: 4100,
          cap: 1240,
          rubber: 2300,
          plunger: 900,
          boom: 1204,
          tired: 893,
          hospital: 122,
          healed: 1530,
        },
      }
    : { today: {}, total: {} };

  const commands: Record<string, (args: any) => unknown> = {
    get_hits: () => structuredClone(hits),
    get_rage: () => ({ heat: 0, rest: null, left: 0, next: null }),
    hold_rage: note("hold_rage"),
    add_hit: ({ kinds, combo }: { kinds: string[]; combo: number }) => {
      for (const side of [hits.today, hits.total]) {
        for (const k of kinds) side[k] = (side[k] ?? 0) + 1;
        side.combo = Math.max(side.combo ?? 0, combo);
      }
      return structuredClone(hits);
    },
    get_dashboard: () => ({ ...dash, hour_keys: hourKeys() }),
    permission_status: () => permission,
    get_settings: () => settings,
    set_settings: (a: { settings: typeof settings }) => Object.assign(settings, a.settings),
    set_picture: (png: Uint8Array) => {
      picture = png;
      return {
        ...settings,
        picture: { id: Date.now(), on: true, region: null, color: "", ears: "", zoom: 1, x: 0, y: 0 },
      };
    },
    // Set by a test to what the system would answer; without it nothing is found, as on Windows.
    cut_picture: async (png: Uint8Array) => (await (window as any).__cut?.(png)) ?? new ArrayBuffer(0),
    remove_picture: () => Object.assign(settings, { picture: null }),
    get_picture: () => picture.buffer,
    clear_records: ({ all }: { all: boolean }) => {
      Object.assign(dash, { keys: 0, left_clicks: 0, right_clicks: 0, middle_clicks: 0, move_m: 0, wheel_turns: 0 });
      Object.assign(dash, { top_keys: [], hourly: Array(24).fill(0), tracking_since: null });
      hits.today = {};
      if (all) hits.total = {};
    },
    start_tracking: () => setRunning(true),
    stop_tracking: () => setRunning(false),
    open_permission_settings: () => undefined,
    open_main: () => undefined,
    // The window does not move here: the page is told it starts, and has arrived at once.
    set_side_panel: ({ started, ...a }: { started: { id: number } }) => {
      note("set_side_panel")(a);
      handlers.get(started.id)?.({ index: 0, message: 0 } as never);
    },
    // "Open at login": autostart.os stands for the system's own record; autostartfail refuses changes.
    get_autostart: () => autostart.os,
    set_autostart: ({ on }: { on: boolean }) => {
      note("set_autostart")({ on });
      if (params.has("autostartfail")) return Promise.reject("mock: not permitted");
      autostart.os = on ? "on" : "off";
    },
    open_login_items: note("open_login_items"),
    get_overlay: () => ({ holder: "main", room: null }),
    overlay_hit: note("overlay_hit"),
    overlay_hand: note("overlay_hand"),
    overlay_seen: note("overlay_seen"),
    overlay_drag: note("overlay_drag"),
    overlay_resting: note("overlay_resting"),
    overlay_menu: note("overlay_menu"),
    overlay_settings: note("overlay_settings"),
    toast_ready: note("toast_ready"),
    hide_panel: () => undefined,
    send_test_notification: () =>
      params.has("testfail") ? Promise.reject("mock: notification not allowed") : undefined,
    restart_app: () => undefined,
    "plugin:app|version": () => "1.1.0",
    check_update: () =>
      new Promise((resolve, reject) =>
        setTimeout(() => {
          const u = params.get("update");
          if (u === "latest") resolve(null);
          else if (u === "available") resolve("1.2.0");
          else reject("mock: no release");
        }, 400),
      ),
    install_update: () => new Promise(() => {}),
  };

  Object.assign(window, {
    __TAURI_INTERNALS__: {
      metadata: { currentWindow: { label }, currentWebview: { label, windowLabel: label } },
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
        if (cmd === "plugin:event|emit") {
          note(args.event)(args.payload);
          return Promise.resolve(emit(args.event, args.payload));
        }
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

  Object.assign(window, {
    __mock: {
      settings,
      autostart,
      sent,
      emit,
      rage(
        heat: number,
        rest: { boom: boolean; care: number } | null = null,
        left = 10_000,
        next: { boom: boolean; care: number } | null = null,
      ) {
        emit("rage", { heat, rest, left, next });
      },
      key(code: string) {
        emit("last-key", code);
      },
      type(n: number) {
        dash.keys += n;
        dash.total_keys += n;
        dash.hourly[new Date().getHours()] += n;
        emitCounts();
      },
    },
  });

  // Screenshot helpers: show final static states instead of mid-animation frames.
  if (params.has("still")) {
    const style = document.createElement("style");
    style.textContent = "*,*::before,*::after{transition:none!important;animation:none!important}";
    document.head.append(style);
    Element.prototype.animate = () =>
      ({ cancel() {}, finished: Promise.resolve(), onfinish: null }) as unknown as Animation;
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
  if (params.has("typing"))
    setInterval(() => {
      dash.keys += 3;
      dash.hourly[new Date().getHours()] += 3;
      emitCounts();
    }, 250);
}

// A fried egg with a face.
function samplePicture(): Uint8Array {
  const c = document.createElement("canvas");
  c.width = 600;
  c.height = 450;
  const x = c.getContext("2d")!;
  const dot = (a: number, b: number, r: number, fill: string) => {
    x.fillStyle = fill;
    x.beginPath();
    x.arc(a, b, r, 0, 7);
    x.fill();
  };
  x.fillStyle = "#4aa3df";
  x.fillRect(0, 0, 600, 450);
  for (const [a, b, r] of [
    [300, 235, 170],
    [190, 170, 85],
    [410, 170, 90],
    [410, 320, 85],
    [200, 325, 80],
  ])
    dot(a, b, r, "#fffdf6");
  dot(300, 235, 115, "#ffc12e");
  dot(258, 230, 14, "#3a2415");
  dot(342, 230, 14, "#3a2415");
  x.lineWidth = 9;
  x.strokeStyle = "#3a2415";
  x.beginPath();
  x.arc(300, 255, 28, 0.3, 2.84);
  x.stroke();
  return Uint8Array.from(atob(c.toDataURL("image/png").split(",")[1]), (ch) => ch.charCodeAt(0));
}
