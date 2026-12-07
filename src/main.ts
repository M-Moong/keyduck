import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { DICT, KEY_NAMES, KO_LETTERS, type Key, type Lang } from "./i18n";

interface TopKey {
  key: string;
  count: number;
}
interface Dashboard {
  running: boolean;
  keys: number;
  left_clicks: number;
  right_clicks: number;
  middle_clicks: number;
  move_m: number;
  wheel_turns?: number;
  tracking_since?: string | null;
  top_keys?: TopKey[];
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
  wheel_turns?: number;
  tracking_since?: string | null;
  top_keys?: TopKey[];
  hour: number[];
}
type Permission = "granted" | "denied";
type View = "onboarding" | "notify" | "dashboard" | "settings";
type NotifStatus = "granted" | "denied" | "not_determined";
type Say = "start" | "zero" | "fast" | "idle" | "near" | "goal" | "stopped" | "onb" | "settings";
interface Counts {
  keys: number;
  left: number;
  right: number;
  middle: number;
  distance_m: number;
  wheel: number;
  since: string | null;
  top: TopKey[];
}

const SAY: Record<Say, Key> = {
  start: "sayStart",
  zero: "sayZero",
  fast: "sayFast",
  idle: "sayIdle",
  near: "sayNear",
  goal: "sayGoal",
  stopped: "sayStopped",
  onb: "sayOnb",
  settings: "saySettings",
};

const $ = (id: string) => document.getElementById(id)!;
const root = document.documentElement;
const pet = $("pet");
const VIEWS: View[] = ["onboarding", "notify", "dashboard", "settings"];
const NOTIFY_DONE_KEY = "desktrace.notifyStepDone";
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const MILESTONE = 10_000;
const FIELD_M = 105; // football pitch length
const ROUTE_M = 325_000; // Seoul–Busan, straight line
const IDLE_MS = 6000;
const FAST_KPS = 4; // keys per second that makes the character hop harder
const SAY_GAP = 120_000; // minimum gap between any two bubble lines
const SAY_REPEAT = 600_000; // same line again only after this long

let lang: Lang = "en";
let settings: Settings = { language: "en", milestone_notifications: true };
let view: View = "dashboard";
let running = false;
let shownRunning: boolean | null = null;
let loaded = false;
let counts: Counts = { keys: 0, left: 0, right: 0, middle: 0, distance_m: 0, wheel: 0, since: null, top: [] };
let hourly: number[] = Array(24).fill(0);
let toastTimer = 0;
let trackingFailed = false;
let notif: NotifStatus = "not_determined";
let pendingMilestone: number | null = null; // milestone that arrived while hidden or unfocused; in memory only
let idleTimer = 0;
let blinkTimer = 0;
let lastSay = 0;
let currentSay: Say | null = null;
const saidAt: Partial<Record<Say, number>> = {};
let nearCycle = -1;
let recent: { t: number; n: number }[] = [];
const lastMotion: Record<string, number> = {};
let pawSide = 0;
const bars: HTMLDivElement[] = [];

function t(key: Key, vars: Record<string, string> = {}): string {
  let s: string = DICT[lang][key];
  for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, v);
  return s;
}
const loc = () => (lang === "ko" ? "ko-KR" : "en-US");
const fmt = (n: number) => Math.round(n).toLocaleString(loc());
const fmtDist = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${m.toFixed(1)} m`);
const fmtWheel = (v: number) => t("wheelVal", { n: v >= 100 ? fmt(v) : v.toFixed(1) });
function compare(m: number): string {
  if (m >= ROUTE_M) return t("cmpRoute", { n: (m / ROUTE_M).toFixed(2) });
  if (m >= FIELD_M) return t("cmpFields", { n: fmt(m / FIELD_M) });
  return t("cmpPct", { n: fmt((m / FIELD_M) * 100) });
}
const clicksOf = (c: Counts) => c.left + c.right + c.middle;
const setText = (id: string, s: string) => {
  $(id).textContent = s;
};

// Key name for a KeyboardEvent.code value, in the app language.
function keyLabel(code: string): string {
  const letter = /^Key([A-Z])$/.exec(code)?.[1];
  if (letter) return lang === "ko" ? `${letter} ${KO_LETTERS[letter]}` : letter;
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(code)?.[1];
  if (digit) return digit;
  const names = KEY_NAMES[code];
  return names ? names[lang === "ko" ? 1 : 0] : code;
}

function showError(msg: string) {
  const el = $("error");
  el.textContent = msg;
  el.hidden = msg === "";
}

function showView(v: View) {
  view = v;
  root.dataset.view = v;
  for (const name of VIEWS) $(name).hidden = name !== v;
  syncSleep();
}

// The character sleeps only when counting is paused on the dashboard, not during onboarding.
const syncSleep = () => pet.classList.toggle("sleep", !running && view !== "onboarding");

// Pet reactions: WAAPI on transform/opacity only, each one-shot.
function anim(el: Element, frames: Keyframe[], duration: number) {
  if (!reduceMotion) el.animate(frames, { duration, easing: "ease-out" });
}
// One reaction per `ms` at most, so 4-per-second events don't stack animations.
function motion(key: string, ms: number, fn: () => void) {
  const now = performance.now();
  if (now - (lastMotion[key] ?? 0) < ms) return;
  lastMotion[key] = now;
  fn();
}
const tapPaw = () => {
  anim($(pawSide ? "p1" : "p0"), [{ transform: "translateY(0)" }, { transform: "translateY(13px)" }, { transform: "translateY(0)" }], 220);
  pawSide ^= 1;
};
const hop = (px: number) =>
  anim($("bd"), [{ transform: "translateY(0)" }, { transform: `translateY(${-px}px)` }, { transform: "translateY(0)" }], 260);
const cheekPop = () =>
  ["cL", "cR"].forEach((id) =>
    anim($(id), [{ transform: "scale(1)" }, { transform: "scale(1.6)" }, { transform: "scale(1)" }], 220),
  );
const leafSway = () =>
  anim(pet.querySelector(".leaf")!, [
    { transform: "rotate(0deg)" },
    { transform: "rotate(-12deg)" },
    { transform: "rotate(7deg)" },
    { transform: "rotate(0deg)" },
  ], 520);
const glance = () =>
  anim($("eyes"), [{ transform: "translateX(0)" }, { transform: "translateX(3px)" }, { transform: "translateX(0)" }], 380);

function blink() {
  pet.querySelectorAll(".eye").forEach((eye) =>
    anim(eye, [{ transform: "scaleY(1)" }, { transform: "scaleY(0.1)" }, { transform: "scaleY(1)" }], 180),
  );
}
// Blinks only while there is input; stops on idle, stop or hidden.
function startBlink() {
  if (blinkTimer || reduceMotion || document.hidden) return;
  const next = () => {
    blinkTimer = window.setTimeout(() => {
      blink();
      next();
    }, 2500 + Math.random() * 3000);
  };
  next();
}
function stopBlink() {
  clearTimeout(blinkTimer);
  blinkTimer = 0;
}

function celebrate() {
  anim($("bd"), [
    { transform: "translateY(0)" },
    { transform: "translateY(-16px)" },
    { transform: "translateY(0)" },
    { transform: "translateY(-10px)" },
    { transform: "translateY(0)" },
  ], 700);
  const host = $("confetti");
  const colors = ["var(--c-keys)", "var(--c-click)", "var(--c-dist)"];
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    const d = 80 + ((i * 37) % 40);
    const p = document.createElement("i");
    p.style.background = colors[i % 3];
    host.append(p);
    if (reduceMotion) {
      p.remove();
      continue;
    }
    p.animate(
      [
        { transform: "translate(0, 0) scale(0.6)", opacity: 1 },
        { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d}px) scale(1)`, opacity: 0 },
      ],
      { duration: 1000, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)", fill: "forwards" },
    ).onfinish = () => p.remove();
  }
}

// Speech bubble: rare lines. Global gap plus a per-line repeat window; `force` for state changes.
function say(cat: Say, force = false) {
  const now = Date.now();
  if (!force && (now - lastSay < SAY_GAP || now - (saidAt[cat] ?? 0) < SAY_REPEAT)) return;
  lastSay = now;
  saidAt[cat] = now;
  currentSay = cat;
  const el = $("say");
  const next = t(SAY[cat]);
  if (el.textContent === next) return;
  el.textContent = next;
  anim(el, [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], 300);
}

function renderNumbers() {
  const clicks = clicksOf(counts);
  const into = counts.keys % MILESTONE;
  setText("keys", fmt(counts.keys));
  setText("clicks", fmt(clicks));
  setText("wheel", fmtWheel(counts.wheel));
  setText("move", fmtDist(counts.distance_m));
  for (const id of ["clicks", "wheel", "move"]) $(id).classList.toggle("long", $(id).textContent!.length > 9);
  setText("clk-l", fmt(counts.left));
  setText("clk-r", fmt(counts.right));
  setText("clk-m", fmt(counts.middle));
  setText("compare", compare(counts.distance_m));
  setText("keys-sub", t("toGo", { n: fmt(MILESTONE - into) }));
  $("progress-fill").style.transform = `scaleX(${into / MILESTONE})`;
  const cycle = Math.floor(counts.keys / MILESTONE);
  if (into >= 8000 && cycle !== nearCycle) {
    nearCycle = cycle;
    say("near", true);
  }
  const since = counts.since ? new Date(counts.since) : null;
  const sinceEl = $("since");
  sinceEl.hidden = !since || isNaN(since.getTime());
  if (since && !sinceEl.hidden)
    sinceEl.textContent = t("since", { t: since.toLocaleTimeString(loc(), { hour: "numeric", minute: "2-digit" }) });
  renderTop();
}

// Three fixed rows; a key change pops its row once, counts update in place.
function renderTop() {
  document.querySelectorAll<HTMLElement>("#toplist li").forEach((row, i) => {
    const entry = counts.top[i];
    const cap = row.querySelector<HTMLElement>(".cap")!;
    const key = entry?.key ?? "";
    if (cap.dataset.key !== key) {
      cap.dataset.key = key;
      cap.textContent = entry ? keyLabel(entry.key) : "–";
      if (entry) anim(cap, [{ opacity: 0.2, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], 260);
    }
    row.querySelector<HTMLElement>(".count")!.textContent = entry ? t("pressCount", { n: fmt(entry.count) }) : "";
    row.classList.toggle("empty", !entry);
  });
  $("toplist").hidden = counts.top.length === 0;
  $("top-empty").hidden = counts.top.length > 0;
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
  setText("status", t(running ? "counting" : "stopped"));
  setText("toggle", t(running ? "pause" : "resume"));
  root.dataset.state = running ? "running" : "stopped";
  if (shownRunning !== null && shownRunning !== running) say(running ? "start" : "stopped", true);
  shownRunning = running;
  syncSleep();
  if (!running) {
    pet.classList.remove("doze");
    clearTimeout(idleTimer);
    stopBlink();
  }
}

function renderSettings() {
  document.querySelectorAll<HTMLButtonElement>("[data-lang]").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.lang === settings.language));
  });
  ($("milestones") as HTMLInputElement).checked = settings.milestone_notifications;
  setText("notif-state", t(notif === "granted" ? "notifOn" : notif === "denied" ? "notifOff" : "notifAsk"));
  const action = $("notif-action");
  action.hidden = notif === "granted";
  action.textContent = t(notif === "denied" ? "openNotifSettings" : "notifyAllow");
}

function renderAll() {
  renderStatus();
  renderNumbers();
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
  if (currentSay) setText("say", t(SAY[currentSay]));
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

function markActive() {
  if (!running) return;
  pet.classList.remove("doze");
  clearTimeout(idleTimer);
  idleTimer = window.setTimeout(() => {
    if (!running) return;
    pet.classList.add("doze");
    stopBlink();
    say("idle");
  }, IDLE_MS);
  startBlink();
}

// Typing rate drives the taps and the hop. Each key event taps one paw.
function noteKeys(n: number) {
  const now = performance.now();
  recent = recent.filter((s) => now - s.t < 2000);
  recent.push({ t: now, n });
  const kps = recent.reduce((a, s) => a + s.n, 0) / 2;
  tapPaw();
  if (kps >= 3) motion("hop", 250, () => hop(kps >= FAST_KPS ? 8 : 4));
  if (kps >= FAST_KPS) say("fast");
}

// Bumped by every tracking-changed event, so a dashboard read that started earlier cannot overwrite it.
let trackingSeq = 0;
function setRunning(next: boolean) {
  trackingSeq++;
  running = next;
  renderStatus();
}

async function loadDashboard() {
  const seq = trackingSeq;
  try {
    const d = await invoke<Dashboard>("get_dashboard");
    hourly = d.hourly;
    counts = {
      keys: d.keys,
      left: d.left_clicks,
      right: d.right_clicks,
      middle: d.middle_clicks,
      distance_m: d.move_m,
      wheel: d.wheel_turns ?? 0,
      since: d.tracking_since ?? null,
      top: d.top_keys ?? [],
    };
    if (seq === trackingSeq) running = d.running;
    renderAll();
    markActive();
    if (!loaded) {
      loaded = true;
      say(running ? (counts.keys === 0 ? "zero" : "start") : "stopped", true);
    }
  } catch (e) {
    showError(String(e));
  }
}

function onCounts(p: CountsPayload) {
  if (trackingFailed) {
    trackingFailed = false;
    showError("");
  }
  const prev = counts;
  counts = {
    keys: p.keys,
    left: p.clicks.left,
    right: p.clicks.right,
    middle: p.clicks.middle,
    distance_m: p.distance_m,
    wheel: p.wheel_turns ?? 0,
    since: p.tracking_since ?? null,
    top: p.top_keys ?? [],
  };
  hourly = p.hour;
  const dKeys = counts.keys - prev.keys;
  const dClicks = clicksOf(counts) - clicksOf(prev);
  const dWheel = counts.wheel - prev.wheel;
  const dDist = counts.distance_m - prev.distance_m;
  renderNumbers();
  renderChart();
  // Counts never change `running`; while paused they only update numbers, no reactions.
  if (!running) return;
  if (dKeys > 0) noteKeys(dKeys);
  if (dClicks > 0) motion("click", 300, cheekPop);
  if (dWheel > 0) motion("wheel", 500, leafSway);
  if (dDist > 0) motion("glance", 700, glance);
  if (dKeys > 0 || dClicks > 0 || dWheel > 0 || dDist > 0) markActive();
}

function notifyStepDone(): boolean {
  try {
    return localStorage.getItem(NOTIFY_DONE_KEY) === "1";
  } catch {
    return false;
  }
}
function markNotifyStepDone() {
  try {
    localStorage.setItem(NOTIFY_DONE_KEY, "1");
  } catch {
    // no storage: the step may show once more, which is harmless
  }
}
// The step is shown once, only while macOS has not been asked yet.
const needNotifyStep = () => !notifyStepDone() && notif === "not_determined";

function setNotif(s: NotifStatus) {
  notif = s;
  renderSettings();
  if (view !== "notify") return;
  if (s === "granted") finishNotifyStep();
  else if (s === "denied") $("notify-denied").hidden = false;
}

function finishNotifyStep() {
  markNotifyStepDone();
  showView("dashboard");
  void loadDashboard();
}

function playMilestone(keys: number) {
  celebrate();
  say("goal", true);
  if (settings.milestone_notifications) toast(t("milestoneToast", { n: fmt(keys) }));
}

// A milestone seen while hidden or unfocused plays once, on the next focus.
function flushMilestone() {
  if (pendingMilestone === null || document.hidden) return;
  const keys = pendingMilestone;
  pendingMilestone = null;
  playMilestone(keys);
}

function applyPermission(p: Permission) {
  if (p === "denied") {
    if (view !== "onboarding") {
      showView("onboarding");
      say("onb", true);
    }
  } else if (view === "onboarding") {
    void loadDashboard();
    showView(needNotifyStep() ? "notify" : "dashboard");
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
  $("open-settings").addEventListener("click", () => {
    showView("settings");
    say("settings", true);
  });
  $("back").addEventListener("click", () => {
    showView("dashboard");
    say(running ? "start" : "stopped", true);
  });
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
  $("notify-allow").addEventListener("click", async () => {
    markNotifyStepDone();
    try {
      setNotif(await invoke<NotifStatus>("request_notifications"));
    } catch (e) {
      showError(String(e));
    }
  });
  $("notify-later").addEventListener("click", finishNotifyStep);
  $("notify-continue").addEventListener("click", finishNotifyStep);
  $("notify-settings").addEventListener("click", () => invoke("open_notification_settings").catch((e) => showError(String(e))));
  $("notif-action").addEventListener("click", async () => {
    try {
      if (notif === "denied") await invoke("open_notification_settings");
      else setNotif(await invoke<NotifStatus>("request_notifications"));
    } catch (e) {
      showError(String(e));
    }
  });
  $("test-notif").addEventListener("click", async () => {
    setText("test-result", "");
    try {
      await invoke("send_test_notification");
      setText("test-result", t("testSent"));
    } catch (e) {
      setText("test-result", String(e));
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
  document.addEventListener("visibilitychange", () => {
    root.toggleAttribute("data-paused", document.hidden);
    if (document.hidden) stopBlink();
    flushMilestone();
  });
  window.addEventListener("focus", flushMilestone);
}

async function init() {
  if (import.meta.env.DEV) (await import("./dev-mock")).installMock(new URLSearchParams(location.search));

  // All listeners are registered and awaited before the first dashboard read, so no event is missed.
  try {
    await Promise.all([
      listen<CountsPayload>("counts-updated", (e) => onCounts(e.payload)),
      listen<{ keys: number }>("milestone", (e) => {
        if (document.hidden || !document.hasFocus()) pendingMilestone = e.payload.keys;
        else playMilestone(e.payload.keys);
      }),
      listen<NotifStatus>("notification-changed", (e) => setNotif(e.payload)),
      listen<string>("tracking-error", () => {
        trackingFailed = true;
        showError(t("trackingError"));
      }),
      listen<boolean>("tracking-changed", (e) => setRunning(e.payload)),
      listen<Permission>("permission-changed", (e) => applyPermission(e.payload)),
      listen<string>("navigate", (e) => {
        if (e.payload === "settings") {
          showView("settings");
          say("settings", true);
        }
      }),
    ]);
  } catch (e) {
    showError(String(e));
  }

  for (let h = 0; h < 24; h++) {
    const bar = document.createElement("div");
    bar.className = "col";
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
  try {
    notif = await invoke<NotifStatus>("notification_status");
  } catch {
    // backend without notifications: keep the default
  }
  if (perm === "denied") {
    showView("onboarding");
    say("onb", true);
  } else {
    await loadDashboard();
    showView(needNotifyStep() ? "notify" : "dashboard");
  }
}

void init();
