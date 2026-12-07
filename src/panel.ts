// Menu bar summary panel: today's numbers at a glance, controls, and the milestone badges.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Lang } from "./i18n";
import { $, countTo, fmt, fmtDist, fmtWheel, keyLabel, MILESTONE, renderProgress, setText, stepLabel, t, translate, type Settings, type TopKey } from "./shared";
import { celebrate, cheekPop, mountPet, setDoze, setSleep, startBlink, stopBlink, tapPaw } from "./pet";

interface Dashboard {
  running: boolean;
  keys: number;
  left_clicks: number;
  right_clicks: number;
  middle_clicks: number;
  move_m: number;
  wheel_turns?: number;
  top_keys?: TopKey[];
}
interface CountsPayload {
  keys: number;
  clicks: { left: number; right: number; middle: number };
  distance_m: number;
  wheel_turns?: number;
  top_keys?: TopKey[];
}
type Permission = "granted" | "denied";

const root = document.documentElement;
const MAX_BADGES = 3; // tiles that fit in one 320px row with the longest labels; older ones collapse into "+n"

let running = false;
let perm: Permission = "granted";
let settings: Settings = { language: "en", milestone_notifications: true };
let keys = 0;
let clicks = 0;
let wheel = 0;
let distance = 0;
let top: TopKey[] = [];
let badgeCount = 0;
// Bumped by every tracking-changed event, so a read that started earlier cannot overwrite it.
let trackingSeq = 0;

// One badge per 10,000 keys passed today, labelled like the progress bar ends; newest last.

function renderBadges() {
  const host = $("badges");
  const n = Math.floor(keys / MILESTONE);
  host.replaceChildren();
  host.hidden = n === 0;
  setText("badge-line", n === 0 ? t("badgeNone") : t("badgeLine", { n: fmt(n) }));
  if (n > MAX_BADGES) {
    const more = document.createElement("span");
    more.className = "badge more";
    more.textContent = `+${fmt(n - MAX_BADGES)}`;
    host.append(more);
  }
  for (let k = Math.max(1, n - MAX_BADGES + 1); k <= n; k++) {
    const tile = document.createElement("span");
    tile.className = k === n ? "badge new" : "badge";
    tile.textContent = stepLabel(k * MILESTONE);
    host.append(tile);
  }
  if (n > badgeCount && n > 0 && !document.hidden) {
    const newest = host.querySelector(".badge.new");
    newest?.animate([{ transform: "scale(0.5)" }, { transform: "scale(1.15)" }, { transform: "scale(1)" }], { duration: 400, easing: "ease-out" });
  }
  badgeCount = n;
}

function renderTop() {
  const first = top[0];
  setText("top", first ? t("topLine", { k: keyLabel(first.key), n: t("pressCount", { n: fmt(first.count) }) }) : t("topKeysEmpty"));
}

function render(animate = false) {
  setText("status", t(running ? "counting" : "stopped"));
  setText("toggle", t(running ? "pause" : "resume"));
  root.dataset.state = running ? "running" : "stopped";
  setSleep(!running);
  if (!running) {
    setDoze(false);
    stopBlink();
  }
  countTo("keys", keys, fmt, animate);
  $("keys").classList.toggle("long", fmt(keys).length > 6);
  renderProgress(keys);
  const stats: [string, number, (v: number) => string][] = [
    ["clicks", clicks, fmt],
    ["wheel", wheel, fmtWheel],
    ["move", distance, fmtDist],
  ];
  for (const [id, value, format] of stats) {
    $(id).classList.toggle("long", format(value).length > 9);
    countTo(id, value, format, animate);
  }
  renderBadges();
  renderTop();
  $("perm").hidden = perm !== "denied";
}

function applyLang(l: Lang) {
  translate(l);
  render();
}

function applyDashboard(d: Dashboard) {
  keys = d.keys;
  clicks = d.left_clicks + d.right_clicks + d.middle_clicks;
  wheel = d.wheel_turns ?? 0;
  distance = d.move_m;
  top = d.top_keys ?? [];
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
    settings = s;
    translate(s.language);
    render();
    if (running) startBlink();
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
  distance = p.distance_m;
  top = p.top_keys ?? [];
  render(true);
  // Reactions only while visible and counting; a hidden panel stays still.
  if (!running || document.hidden) return;
  if (dKeys > 0) tapPaw();
  if (dClicks > 0) cheekPop();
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
  if (import.meta.env.DEV) (await import("./dev-mock")).installMock(new URLSearchParams(location.search));
  mountPet($("stage"));

  try {
    await Promise.all([
      listen<CountsPayload>("counts-updated", (e) => onCounts(e.payload)),
      listen<boolean>("tracking-changed", (e) => {
        trackingSeq++;
        running = e.payload;
        render();
        if (running) startBlink();
      }),
      listen<{ keys: number }>("milestone", () => celebrate()),
      listen<Permission>("permission-changed", (e) => {
        perm = e.payload;
        render();
      }),
      listen<Settings>("settings-changed", (e) => {
        settings = e.payload;
        applyLang(settings.language);
      }),
      // Each time the panel opens: pull fresh numbers, since it may have been hidden for a while.
      listen("panel-shown", () => void refresh()),
    ]);
  } catch {
    // the panel still works from its first read
  }

  document.addEventListener("visibilitychange", () => {
    root.toggleAttribute("data-paused", document.hidden);
    if (document.hidden) stopBlink();
    else if (running) startBlink();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") void hidePanel();
  });
  $("toggle").addEventListener("click", async () => {
    try {
      await invoke(running ? "stop_tracking" : "start_tracking");
    } catch {
      // the next tracking-changed or refresh shows the real state
    }
    await refresh();
  });
  $("go-dashboard").addEventListener("click", () => void openMain("dashboard"));
  $("go-settings").addEventListener("click", () => void openMain("settings"));
  $("open-main-perm").addEventListener("click", () => void openMain("dashboard"));
  $("quit").addEventListener("click", () => invoke("quit_app"));

  translate(settings.language);
  await refresh();
}

void init();
