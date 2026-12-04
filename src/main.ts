import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { DICT, type Key, type Lang } from "./i18n";

interface Dashboard {
  running: boolean;
  keys: number;
  left_clicks: number;
  right_clicks: number;
  middle_clicks: number;
  move_m: number;
  hourly: number[];
}
interface Settings {
  language: Lang;
  milestone_notifications: boolean;
}
interface CountsPayload {
  keys: number;
  clicks: { left: number; right: number; middle: number };
  distance_m: number;
  hour: number;
}
type Permission = "granted" | "denied";
type View = "onboarding" | "dashboard" | "settings";

const $ = (id: string) => document.getElementById(id)!;
const VIEWS: View[] = ["onboarding", "dashboard", "settings"];
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

let lang: Lang = "en";
let settings: Settings = { language: "en", milestone_notifications: true };
let view: View = "dashboard";
let running = false;
let nowHour = new Date().getHours();
let counts = { keys: 0, left: 0, right: 0, middle: 0, distance_m: 0 };
let hourly: number[] = Array(24).fill(0);
let hourlyTimer = 0;
let toastTimer = 0;
const bars: HTMLDivElement[] = [];

function t(key: Key, vars: Record<string, string> = {}): string {
  let s: string = DICT[lang][key];
  for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, v);
  return s;
}
const fmt = (n: number) => Math.round(n).toLocaleString(lang === "ko" ? "ko-KR" : "en-US");
const fmtDist = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${m.toFixed(1)} m`);

function showError(msg: string) {
  const el = $("error");
  el.textContent = msg;
  el.hidden = msg === "";
}

function showView(v: View) {
  view = v;
  for (const name of VIEWS) $(name).hidden = name !== v;
}

// Count-up tween. Each call bumps a run id so an older animation stops writing.
const shown: Record<string, number> = {};
const runs: Record<string, number> = {};
function tween(id: string, to: number, format: (n: number) => string, animate = true) {
  const from = shown[id] ?? 0;
  shown[id] = to;
  const el = $(id);
  const run = (runs[id] = (runs[id] ?? 0) + 1);
  if (!animate || reduceMotion || from === to) {
    el.textContent = format(to);
    return;
  }
  const start = performance.now();
  const step = (now: number) => {
    if (runs[id] !== run) return;
    const p = Math.min(1, (now - start) / 450);
    el.textContent = format(from + (to - from) * (1 - (1 - p) ** 3));
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function renderNumbers(animate: boolean) {
  const { left, right, middle } = counts;
  tween("keys", counts.keys, fmt, animate);
  tween("clicks", left + right + middle, fmt, animate);
  tween("move", counts.distance_m, fmtDist, animate);
  $("clicks-detail").textContent =
    `${t("left")} ${fmt(left)} · ${t("right")} ${fmt(right)} · ${t("middle")} ${fmt(middle)}`;
}

function renderChart() {
  const max = Math.max(1, ...hourly);
  bars.forEach((bar, h) => {
    const v = hourly[h] ?? 0;
    bar.style.height = `${(v / max) * 100}%`;
    bar.title = `${h}:00 — ${fmt(v)}`;
    bar.classList.toggle("now", h === nowHour);
  });
}

function renderStatus() {
  $("status").textContent = running ? t("counting") : t("stopped");
  $("status").classList.toggle("on", running);
  $("toggle").textContent = running ? t("stop") : t("start");
}

function renderSettings() {
  document.querySelectorAll<HTMLButtonElement>("[data-lang]").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.lang === settings.language));
  });
  ($("milestones") as HTMLInputElement).checked = settings.milestone_notifications;
}

function renderAll() {
  renderStatus();
  renderNumbers(false);
  renderChart();
  renderSettings();
}

function applyLang(l: Lang) {
  lang = l;
  document.documentElement.lang = l;
  document.querySelectorAll<HTMLElement>("[data-i18n]").forEach((el) => {
    el.textContent = t(el.dataset.i18n as Key);
  });
  document.querySelectorAll<HTMLElement>("[data-i18n-label]").forEach((el) => {
    el.setAttribute("aria-label", t(el.dataset.i18nLabel as Key));
  });
  renderAll();
}

async function saveSettings(next: Settings) {
  const prev = settings;
  settings = next;
  applyLang(next.language);
  try {
    await invoke("set_settings", { settings: next });
  } catch (e) {
    settings = prev;
    applyLang(prev.language);
    showError(String(e));
  }
}

function toast(msg: string) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove("show"), 3500);
}

async function loadDashboard(full: boolean) {
  try {
    const d = await invoke<Dashboard>("get_dashboard");
    running = d.running;
    hourly = d.hourly;
    if (full) {
      counts = {
        keys: d.keys,
        left: d.left_clicks,
        right: d.right_clicks,
        middle: d.middle_clicks,
        distance_m: d.move_m,
      };
      renderNumbers(true);
    }
    renderStatus();
    renderChart();
  } catch (e) {
    showError(String(e));
  }
}

// The counts event has no hourly breakdown, so re-read the hourly totals at most once a second.
function scheduleHourly() {
  if (hourlyTimer) return;
  hourlyTimer = window.setTimeout(() => {
    hourlyTimer = 0;
    void loadDashboard(false);
  }, 1000);
}

function onCounts(p: CountsPayload) {
  counts = {
    keys: p.keys,
    left: p.clicks.left,
    right: p.clicks.right,
    middle: p.clicks.middle,
    distance_m: p.distance_m,
  };
  nowHour = p.hour;
  renderNumbers(true);
  renderChart();
  scheduleHourly();
}

function applyPermission(p: Permission) {
  if (p === "denied") {
    showView("onboarding");
  } else if (view === "onboarding") {
    showView("dashboard");
    void loadDashboard(true);
  }
}

function bindUi() {
  $("toggle").addEventListener("click", async () => {
    showError("");
    try {
      await invoke(running ? "stop_tracking" : "start_tracking");
    } catch (e) {
      showError(String(e));
    }
    await loadDashboard(true);
  });
  $("open-settings").addEventListener("click", () => showView("settings"));
  $("back").addEventListener("click", () => showView("dashboard"));
  $("open-perm").addEventListener("click", async () => {
    showError("");
    try {
      await invoke("open_permission_settings");
    } catch (e) {
      showError(String(e));
    }
  });
  document.querySelectorAll<HTMLButtonElement>("[data-lang]").forEach((b) => {
    b.addEventListener("click", () => {
      if (b.dataset.lang !== settings.language) {
        void saveSettings({ ...settings, language: b.dataset.lang as Lang });
      }
    });
  });
  $("milestones").addEventListener("change", (e) => {
    void saveSettings({
      ...settings,
      milestone_notifications: (e.target as HTMLInputElement).checked,
    });
  });
}

async function init() {
  // Listen before the first invoke so no event is missed.
  void listen<CountsPayload>("counts-updated", (e) => onCounts(e.payload));
  void listen<{ keys: number }>("milestone", (e) => {
    if (settings.milestone_notifications) toast(t("milestoneToast", { n: fmt(e.payload.keys) }));
  });
  void listen<Permission>("permission-changed", (e) => applyPermission(e.payload));
  void listen<string>("navigate", (e) => {
    if (e.payload === "settings") showView("settings");
  });

  for (let h = 0; h < 24; h++) {
    const bar = document.createElement("div");
    bar.className = "bar";
    $("chart").append(bar);
    bars.push(bar);
  }
  bindUi();

  try {
    settings = await invoke<Settings>("get_settings");
  } catch {
    // keep English defaults when the backend has no settings yet
  }
  applyLang(settings.language);

  let perm: Permission = "granted";
  try {
    perm = await invoke<Permission>("permission_status");
  } catch {
    // assume granted when the status command is unavailable
  }
  if (perm === "denied") {
    showView("onboarding");
  } else {
    showView("dashboard");
    await loadDashboard(true);
  }
}

void init();
