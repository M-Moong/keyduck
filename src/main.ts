import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Key, Lang } from "./i18n";
import { $, countTo, fmt, fmtDist, fmtWheel, compare, hourRange, keyLabel, MILESTONE, renderProgress, setText, state, t, translate, type Settings, type TopKey } from "./shared";
import { anim, celebrate, cheekPop, glance, hop, leafSway, motion, mountPet, setDoze, setSleep, startBlink, stopBlink, tapPaw } from "./pet";

interface HourKeys {
  keys: number;
  top: TopKey[];
  unranked: number; // presses from before per-key hourly counts were stored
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
  hour_keys: HourKeys[];
}
interface CountsPayload {
  keys: number;
  clicks: { left: number; right: number; middle: number };
  distance_m: number;
  wheel_turns?: number;
  tracking_since?: string | null;
  top_keys?: TopKey[];
  hour: number[];
  hour_keys: HourKeys[];
}
type Permission = "granted" | "denied";
type View = "onboarding" | "dashboard" | "settings";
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

const root = document.documentElement;
const VIEWS: View[] = ["onboarding", "dashboard", "settings"];
const IDLE_MS = 6000;
const FAST_KPS = 4; // keys per second that makes the character hop harder
const SAY_GAP = 120_000; // minimum gap between any two bubble lines
const SAY_REPEAT = 600_000; // same line again only after this long

let settings: Settings = { language: "en", milestone_notifications: true };
let view: View = "dashboard";
let running = false;
let shownRunning: boolean | null = null;
let loaded = false;
let counts: Counts = { keys: 0, left: 0, right: 0, middle: 0, distance_m: 0, wheel: 0, since: null, top: [] };
let hourly: number[] = Array(24).fill(0);
let toastTimer = 0;
let trackingFailed = false;
let pendingMilestone: number | null = null; // milestone that arrived while hidden or unfocused; in memory only
let idleTimer = 0;
let lastSay = 0;
let currentSay: Say | null = null;
const saidAt: Partial<Record<Say, number>> = {};
let nearCycle = -1;
let recent: { t: number; n: number }[] = [];
let hourKeys: HourKeys[] = [];
const cols: HTMLDivElement[] = [];
let hovered: number | null = null;
let focused: number | null = null;
// Bumped by every tracking-changed event, so a dashboard read that started earlier cannot overwrite it.
let trackingSeq = 0;

const clicksOf = (c: Counts) => c.left + c.right + c.middle;
const syncSleep = () => setSleep(!running && view !== "onboarding");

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

function renderNumbers(animate = false) {
  const clicks = clicksOf(counts);
  const into = counts.keys % MILESTONE;
  countTo("keys", counts.keys, fmt, animate);
  const stats: [string, number, (v: number) => string][] = [
    ["clicks", clicks, fmt],
    ["wheel", counts.wheel, fmtWheel],
    ["move", counts.distance_m, fmtDist],
  ];
  for (const [id, value, format] of stats) {
    // Size by the final text, so the font does not change while the number climbs.
    $(id).classList.toggle("long", format(value).length > 9);
    countTo(id, value, format, animate);
  }
  countTo("clk-l", counts.left, fmt, animate);
  countTo("clk-r", counts.right, fmt, animate);
  countTo("clk-m", counts.middle, fmt, animate);
  setText("compare", compare(counts.distance_m));
  renderProgress(counts.keys);
  const cycle = Math.floor(counts.keys / MILESTONE);
  if (into >= 8000 && cycle !== nearCycle) {
    nearCycle = cycle;
    say("near", true);
  }
  const since = counts.since ? new Date(counts.since) : null;
  const sinceEl = $("since");
  sinceEl.hidden = !since || isNaN(since.getTime());
  if (since && !sinceEl.hidden)
    sinceEl.textContent = t("since", { t: since.toLocaleTimeString(state.lang === "ko" ? "ko-KR" : "en-US", { hour: "numeric", minute: "2-digit" }) });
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
      // A hidden page never finishes the fade, so the label would stay half faded; set it plainly.
      if (entry && !document.hidden) anim(cap, [{ opacity: 0.2, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], 260);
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
  cols.forEach((col, h) => {
    col.querySelector<HTMLElement>(".hourbar")!.style.transform = `scaleY(${Math.max((hourly[h] ?? 0) / max, 0.03)})`;
    col.classList.toggle("now", h === now);
    const label = `${hourRange(h)}, ${t("hourKeys", { n: fmt(hourKeys[h]?.keys ?? 0) })}`;
    if (col.getAttribute("aria-label") !== label) col.setAttribute("aria-label", label);
  });
  renderTip();
}

// One tooltip element that is only rewritten, so live updates never close or flicker it.
function renderTip() {
  const h = hovered ?? focused;
  const tip = $("tip");
  cols.forEach((col, i) => col.classList.toggle("open", i === h));
  tip.hidden = h === null;
  if (h === null) return;
  const d = hourKeys[h] ?? { keys: 0, top: [], unranked: 0 };
  const el = (tag: string, text: string) => Object.assign(document.createElement(tag), { textContent: text });
  const parts: HTMLElement[] = [el("b", hourRange(h)), el("div", t("hourKeys", { n: fmt(d.keys) }))];
  if (d.top.length) {
    const list = document.createElement("ol");
    list.append(...d.top.map((k) => el("li", `${keyLabel(k.key)} · ${t("pressCount", { n: fmt(k.count) })}`)));
    parts.push(list);
    if (d.unranked) parts.push(el("small", t("hourPartial", { n: fmt(d.unranked) })));
  } else if (d.keys) parts.push(el("small", t("hourNoRank")));
  const html = parts.map((p) => p.outerHTML).join("");
  if (tip.innerHTML !== html) tip.replaceChildren(...parts);
  const col = cols[h];
  const chart = $("chart");
  const box = tip.parentElement!;
  const left = col.offsetLeft + col.offsetWidth / 2 - tip.offsetWidth / 2;
  tip.style.left = `${Math.max(0, Math.min(left, box.clientWidth - tip.offsetWidth))}px`;
  tip.style.bottom = `${box.clientHeight - chart.offsetTop + 4}px`;
}

function buildChart() {
  for (let h = 0; h < 24; h++) {
    const col = document.createElement("div");
    col.className = "hour";
    col.tabIndex = 0;
    col.setAttribute("role", "img");
    col.setAttribute("aria-describedby", "tip");
    col.innerHTML = `<div class="plot"><div class="hourbar"></div></div><span class="hourlbl">${h}</span>`;
    col.addEventListener("pointerenter", () => {
      hovered = h;
      renderTip();
    });
    col.addEventListener("pointerleave", () => {
      hovered = null;
      renderTip();
    });
    // A mouse click does not focus the column, so it cannot pin the tooltip; focus means keyboard.
    // (:focus-visible does not match a Tab-focused div in WebKit.)
    col.addEventListener("mousedown", (e) => e.preventDefault());
    col.addEventListener("focus", () => {
      focused = h;
      renderTip();
    });
    col.addEventListener("blur", () => {
      focused = null;
      renderTip();
    });
    $("chart").append(col);
    cols.push(col);
  }
}

function renderStatus() {
  setText("status", t(running ? "counting" : "stopped"));
  setText("toggle", t(running ? "pause" : "resume"));
  root.dataset.state = running ? "running" : "stopped";
  if (shownRunning !== null && shownRunning !== running) say(running ? "start" : "stopped", true);
  shownRunning = running;
  syncSleep();
  if (!running) {
    setDoze(false);
    clearTimeout(idleTimer);
    stopBlink();
  }
}

function renderSettings() {
  document.querySelectorAll<HTMLButtonElement>("[data-lang]").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.lang === settings.language));
  });
  ($("milestones") as HTMLInputElement).checked = settings.milestone_notifications;
}

function renderAll() {
  renderStatus();
  renderNumbers();
  renderChart();
  renderSettings();
}

function applyLang(l: Lang) {
  translate(l);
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
  setDoze(false);
  clearTimeout(idleTimer);
  idleTimer = window.setTimeout(() => {
    if (!running) return;
    setDoze(true);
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
    hourKeys = d.hour_keys;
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
  hourKeys = p.hour_keys;
  const dKeys = counts.keys - prev.keys;
  const dClicks = clicksOf(counts) - clicksOf(prev);
  const dWheel = counts.wheel - prev.wheel;
  const dDist = counts.distance_m - prev.distance_m;
  renderNumbers(loaded);
  renderChart();
  // Counts never change `running`; while paused they only update numbers, no reactions.
  if (!running) return;
  if (dKeys > 0) noteKeys(dKeys);
  if (dClicks > 0) motion("click", 300, cheekPop);
  if (dWheel > 0) motion("wheel", 500, leafSway);
  if (dDist > 0) motion("glance", 700, glance);
  if (dKeys > 0 || dClicks > 0 || dWheel > 0 || dDist > 0) markActive();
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
    showView("dashboard");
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
  mountPet($("stage"));

  // All listeners are registered and awaited before the first dashboard read, so no event is missed.
  try {
    await Promise.all([
      listen<CountsPayload>("counts-updated", (e) => onCounts(e.payload)),
      listen<{ keys: number }>("milestone", (e) => {
        if (document.hidden || !document.hasFocus()) pendingMilestone = e.payload.keys;
        else playMilestone(e.payload.keys);
      }),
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
        } else if (view === "settings") {
          showView("dashboard");
        }
      }),
    ]);
  } catch (e) {
    showError(String(e));
  }

  buildChart();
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
    say("onb", true);
  } else {
    await loadDashboard();
    showView("dashboard");
  }
}

void init();
