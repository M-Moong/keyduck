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
  hour: number[];
}
type Permission = "granted" | "denied";
type View = "onboarding" | "dashboard" | "settings";
interface Counts {
  keys: number;
  left: number;
  right: number;
  middle: number;
  distance_m: number;
}

const $ = (id: string) => document.getElementById(id)!;
const root = document.documentElement;
const VIEWS: View[] = ["onboarding", "dashboard", "settings"];
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const MILESTONE = 10_000;
const FIELD_M = 105; // football pitch length
const ROUTE_M = 325_000; // Seoul–Busan, straight line
const WINDOW_MS = 2000; // typing-speed window
const FAST_KPS = 6; // keys per second that reads as full heat
const IDLE_MS = 6000;

let lang: Lang = "en";
let settings: Settings = { language: "en", milestone_notifications: true };
let view: View = "dashboard";
let running = false;
let counts: Counts = { keys: 0, left: 0, right: 0, middle: 0, distance_m: 0 };
let hourly: number[] = Array(24).fill(0);
let toastTimer = 0;
let idleTimer = 0;
const bars: HTMLDivElement[] = [];
const lastBump: Record<string, number> = {};

function t(key: Key, vars: Record<string, string> = {}): string {
  let s: string = DICT[lang][key];
  for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, v);
  return s;
}
const fmt = (n: number) => Math.round(n).toLocaleString(lang === "ko" ? "ko-KR" : "en-US");
const fmtDist = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${m.toFixed(1)} m`);
function compare(m: number): string {
  if (m >= ROUTE_M) return t("cmpRoute", { n: (m / ROUTE_M).toFixed(2) });
  if (m >= FIELD_M) return t("cmpFields", { n: fmt(m / FIELD_M) });
  return t("cmpPct", { n: fmt((m / FIELD_M) * 100) });
}
const clicksOf = (c: Counts) => c.left + c.right + c.middle;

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
  tween("keys", counts.keys, fmt, animate);
  tween("clicks", clicksOf(counts), fmt, animate);
  tween("move", counts.distance_m, fmtDist, animate);
  $("clk-l").textContent = fmt(counts.left);
  $("clk-r").textContent = fmt(counts.right);
  $("clk-m").textContent = fmt(counts.middle);
  $("compare").textContent = compare(counts.distance_m);
  const into = counts.keys % MILESTONE;
  $("progress-fill").style.transform = `scaleX(${into / MILESTONE})`;
  $("progress-left").textContent = t("toGo", { n: fmt(MILESTONE - into) });
  root.toggleAttribute("data-empty", counts.keys + clicksOf(counts) + counts.distance_m === 0);
}

function renderChart() {
  const max = Math.max(1, ...hourly);
  const now = new Date().getHours();
  bars.forEach((bar, h) => {
    const v = hourly[h] ?? 0;
    bar.style.transform = `scaleY(${Math.max(v / max, 0.03)})`;
    bar.title = `${h}:00 — ${fmt(v)}`;
    bar.classList.toggle("now", h === now);
  });
}

function renderStatus() {
  $("status").textContent = running ? t("counting") : t("stopped");
  $("toggle").textContent = running ? t("stop") : t("start");
  root.dataset.state = running ? "running" : "stopped";
  if (!running) root.setAttribute("data-idle", "");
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
  root.lang = l;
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
  $("toast").querySelector(".toast-text")!.textContent = msg;
  $("toast").classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => $("toast").classList.remove("show"), 3500);
}

// Burst of particles around the hero number on a milestone. Transform and opacity only.
function celebrate() {
  if (reduceMotion) return;
  const host = $("celebrate");
  const colors = ["var(--c-keys)", "var(--c-click)", "var(--c-dist)"];
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    const d = 80 + ((i * 37) % 40);
    const p = document.createElement("i");
    p.style.background = colors[i % 3];
    host.append(p);
    p.animate(
      [
        { transform: "translate(0, 0) scale(0.6)", opacity: 1 },
        { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d}px) scale(1)`, opacity: 0 },
      ],
      { duration: 1000, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)", fill: "forwards" },
    ).onfinish = () => p.remove();
  }
}

// Key-rate heat: a rAF loop that runs only while typing decays, then stops.
let typing: { t: number; n: number }[] = [];
let heat = 0;
let heatRaf = 0;
function noteTyping(n: number) {
  if (reduceMotion) return;
  typing.push({ t: performance.now(), n });
  if (!heatRaf) heatRaf = requestAnimationFrame(stepHeat);
}
function stepHeat(now: number) {
  typing = typing.filter((s) => now - s.t < WINDOW_MS);
  const kps = typing.reduce((a, s) => a + s.n, 0) / (WINDOW_MS / 1000);
  heat += (Math.min(1, kps / FAST_KPS) - heat) * 0.12;
  if (typing.length === 0 && heat < 0.01) {
    heat = 0;
    root.style.setProperty("--heat", "0");
    heatRaf = 0;
    return;
  }
  root.style.setProperty("--heat", heat.toFixed(3));
  heatRaf = requestAnimationFrame(stepHeat);
}

// Scale pop on a card when its own count rises, at most once per 700ms.
function bump(id: string) {
  const now = performance.now();
  if (reduceMotion || now - (lastBump[id] ?? 0) < 700) return;
  lastBump[id] = now;
  $(id).animate(
    [{ transform: "scale(1)" }, { transform: "scale(1.035)" }, { transform: "scale(1)" }],
    { duration: 300, easing: "ease-out" },
  );
}

function markActive() {
  root.removeAttribute("data-idle");
  clearTimeout(idleTimer);
  idleTimer = window.setTimeout(() => root.setAttribute("data-idle", ""), IDLE_MS);
}

async function loadDashboard() {
  try {
    const d = await invoke<Dashboard>("get_dashboard");
    running = d.running;
    hourly = d.hourly;
    counts = {
      keys: d.keys,
      left: d.left_clicks,
      right: d.right_clicks,
      middle: d.middle_clicks,
      distance_m: d.move_m,
    };
    renderNumbers(true);
    renderStatus();
    renderChart();
  } catch (e) {
    showError(String(e));
  }
}

function onCounts(p: CountsPayload) {
  const prev = counts;
  counts = {
    keys: p.keys,
    left: p.clicks.left,
    right: p.clicks.right,
    middle: p.clicks.middle,
    distance_m: p.distance_m,
  };
  hourly = p.hour;
  if (counts.keys > prev.keys) {
    noteTyping(counts.keys - prev.keys);
    bump("card-keys");
  }
  if (clicksOf(counts) > clicksOf(prev)) bump("card-clicks");
  if (counts.distance_m > prev.distance_m) bump("card-dist");
  renderNumbers(true);
  renderChart();
  markActive();
}

function applyPermission(p: Permission) {
  if (p === "denied") {
    showView("onboarding");
  } else if (view === "onboarding") {
    showView("dashboard");
    void loadDashboard();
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
    await loadDashboard();
  });
  $("open-settings").addEventListener("click", () => showView("settings"));
  $("back").addEventListener("click", () => showView("dashboard"));
  $("open-perm").addEventListener("click", async () => {
    showError("");
    try {
      await invoke("open_permission_settings");
      $("restart-block").hidden = false;
    } catch (e) {
      showError(String(e));
    }
  });
  $("restart").addEventListener("click", async () => {
    showError("");
    try {
      await invoke("restart_app");
    } catch (e) {
      showError(String(e));
    }
  });
  // Users often come back from System Settings by switching windows, so re-check then.
  window.addEventListener("focus", () => {
    if (view !== "onboarding") return;
    invoke<Permission>("permission_status")
      .then(applyPermission)
      .catch(() => {});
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
  // Stop animation work while the window is hidden; the rAF loops also pause on their own.
  document.addEventListener("visibilitychange", () => {
    root.toggleAttribute("data-paused", document.hidden);
  });
}

async function init() {
  if (import.meta.env.DEV) (await import("./dev-mock")).installMock(new URLSearchParams(location.search));

  // Listen before the first invoke so no event is missed.
  void listen<CountsPayload>("counts-updated", (e) => onCounts(e.payload));
  void listen<{ keys: number }>("milestone", (e) => {
    celebrate();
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
  markActive();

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
    await loadDashboard();
  }
}

void init();
