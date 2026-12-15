// Menu bar summary panel: one small card. Clicking it opens the dashboard.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  $,
  count,
  DEFAULTS,
  distance,
  renderProgress,
  roll,
  setText,
  t,
  translate,
  wheelTurns,
  within,
  type Settings,
} from "./shared";
import { lookOf } from "./character/look";
import { Keycap } from "./character/keycap";

interface Dashboard {
  running: boolean;
  keys: number;
  left_clicks: number;
  right_clicks: number;
  middle_clicks: number;
  move_m: number;
  wheel_turns?: number;
}
interface CountsPayload {
  keys: number;
  clicks: { left: number; right: number; middle: number };
  distance_m: number;
  wheel_turns?: number;
  catch_up?: boolean;
}
type Permission = "granted" | "denied";
interface Rage {
  heat: number;
  rest: object | null;
}

const root = document.documentElement;

let running = false;
let perm: Permission = "granted";
let settings = DEFAULTS;
let cap: Keycap;
let keys = 0;
let clicks = 0;
let wheel = 0;
let moved = 0;
// Bumped by every tracking-changed event, so a read that started earlier cannot overwrite it.
let trackingSeq = 0;

function render(animate = false) {
  root.dataset.state = running ? "running" : "stopped";
  roll("keys", keys, count(keys), animate);
  renderProgress(keys);
  roll("clicks", clicks, within("panelClicks", "{n}", count(clicks)), animate);
  roll("wheel", wheel, within("panelWheel", "{v}", wheelTurns(wheel)), animate);
  roll("move", moved, distance(moved), animate);
  // A missing permission or a pause replaces the quiet line.
  const notice = perm === "denied" ? t("permLine") : running ? "" : t("panelPaused");
  setText("notice", notice);
  $("notice").hidden = !notice;
  $("stats").hidden = !!notice;
}

function applySettings(s: Settings) {
  settings = s;
  translate(s.language);
  render();
  void lookOf(s).then((look) => {
    if (s === settings) void cap.set(look);
  });
}

function applyDashboard(d: Dashboard) {
  keys = d.keys;
  clicks = d.left_clicks + d.right_clicks + d.middle_clicks;
  wheel = d.wheel_turns ?? 0;
  moved = d.move_m;
}

// A read that started before a tracking-changed event must not overwrite it.
async function refresh() {
  const seq = trackingSeq;
  try {
    const [d, s, p] = await Promise.all([
      invoke<Dashboard>("get_dashboard"),
      invoke<Settings>("get_settings"),
      invoke<Permission>("permission_status"),
    ]);
    applyDashboard(d);
    if (seq === trackingSeq) running = d.running;
    perm = p;
    applySettings(s);
    const r = await invoke<Rage>("get_rage");
    cap.rage(r.heat, !!r.rest);
  } catch {
    // keep what is on screen; the next event or open refreshes it
  }
}

function onCounts(p: CountsPayload) {
  const dKeys = p.keys - keys;
  const dClicks = p.clicks.left + p.clicks.right + p.clicks.middle - clicks;
  keys = p.keys;
  clicks = p.clicks.left + p.clicks.right + p.clicks.middle;
  wheel = p.wheel_turns ?? 0;
  moved = p.distance_m;
  render(true);
  if (!running || p.catch_up) return;
  // Keys tire the character while the panel is covered, too; it moves only while visible.
  if (dKeys > 0) cap.keys(dKeys, !document.hidden);
  else if (dClicks > 0 && !document.hidden) cap.click();
}

async function hidePanel() {
  try {
    await invoke("hide_panel");
  } catch {
    // nothing to hide when the window is not the panel
  }
}

async function openMain(view: "dashboard" | "settings") {
  try {
    await invoke("open_main", { view });
  } finally {
    void hidePanel();
  }
}

async function init() {
  if (import.meta.env.DEV && !("__TAURI_INTERNALS__" in window))
    (await import("./dev-mock")).installMock(new URLSearchParams(location.search));
  cap = new Keycap($("stage"));

  try {
    await Promise.all([
      listen<CountsPayload>("counts-updated", (e) => onCounts(e.payload), { target: "panel" }),
      listen<Rage>("rage", (e) => cap.rage(e.payload.heat, !!e.payload.rest)),
      listen<boolean>("tracking-changed", (e) => {
        trackingSeq++;
        running = e.payload;
        if (!running) cap.rest();
        render();
      }),
      listen<{ keys: number }>("milestone", () => cap.hop()),
      listen<Permission>("permission-changed", (e) => {
        perm = e.payload;
        render();
      }),
      listen<Settings>("settings-changed", (e) => applySettings(e.payload)),
      // Each time the panel opens: pull fresh numbers, since it may have been hidden for a while.
      listen("panel-shown", () => void refresh()),
    ]);
  } catch {
    // the panel still works from its first read
  }

  document.addEventListener("visibilitychange", () => {
    root.toggleAttribute("data-paused", document.hidden);
    cap.wake();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") void hidePanel();
    // Enter with nothing focused does what a click on the card does.
    else if (e.key === "Enter" && document.activeElement === document.body) void openMain("dashboard");
  });
  $("go-dashboard").addEventListener("click", () => void openMain("dashboard"));
  $("go-settings").addEventListener("click", () => void openMain("settings"));

  translate(settings.language);
  await refresh();
}

void init();
