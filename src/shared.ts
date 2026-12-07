// Code both windows share: language, formatting and DOM translation.
import { DICT, KEY_NAMES, KO_LETTERS, type Key, type Lang } from "./i18n";

export interface TopKey {
  key: string;
  count: number;
}
export interface Settings {
  language: Lang;
  milestone_notifications: boolean;
}

export const MILESTONE = 10_000;
export const FIELD_M = 105; // football pitch length
export const ROUTE_M = 325_000; // Seoul–Busan, straight line

export const state = { lang: "en" as Lang };

export const $ = (id: string) => document.getElementById(id)!;
export const setText = (id: string, s: string) => {
  $(id).textContent = s;
};

// Counting-up numbers. A new value continues from the one on screen and arrives within TWEEN_MS, so it
// never falls further behind the 250ms updates. A lower value (new day) is set directly.
const TWEEN_MS = 300;
const tweens = new Map<string, { shown: number; raf: number; finish: () => void }>();

export function countTo(id: string, to: number, format: (v: number) => string, animate: boolean) {
  const prev = tweens.get(id);
  if (prev) cancelAnimationFrame(prev.raf);
  const from = prev?.shown ?? to;
  const write = (v: number) => {
    tw.shown = v;
    setText(id, format(v));
  };
  const tw = { shown: from, raf: 0, finish: () => write(to) };
  tweens.set(id, tw);
  if (!animate || to <= from || document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches) return write(to);
  const start = performance.now();
  const step = (now: number) => {
    const p = Math.min(1, Math.max(0, (now - start) / TWEEN_MS));
    write(from + (to - from) * p);
    if (p < 1) tw.raf = requestAnimationFrame(step);
  };
  step(start);
}

// A hidden page gets no animation frames, so finish at once.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) return;
  for (const tw of tweens.values()) {
    cancelAnimationFrame(tw.raf);
    tw.finish();
  }
});

export function t(key: Key, vars: Record<string, string> = {}): string {
  let s: string = DICT[state.lang][key];
  for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, v);
  return s;
}
export const loc = () => (state.lang === "ko" ? "ko-KR" : "en-US");
export const fmt = (n: number) => Math.round(n).toLocaleString(loc());
export const fmtDist = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${m.toFixed(1)} m`);
export const fmtWheel = (v: number) => t("wheelVal", { n: v >= 100 ? fmt(v) : v.toFixed(1) });
// Step label for a multiple of 10,000 keys: "0", "1만" / "0", "10,000".
export function stepLabel(n: number): string {
  if (n === 0) return "0";
  return state.lang === "ko" ? `${Math.round(n / MILESTONE)}만` : fmt(n);
}

// Progress toward the next 10,000 step. The bar always spans the current step, ends labelled.
let shownStart = -1;
export function renderProgress(keys: number) {
  const start = Math.floor(keys / MILESTONE) * MILESTONE;
  const end = start + MILESTONE;
  const fill = $("progress-fill");
  // A new step, or a hidden page (transitions do not run there), jumps without animating.
  const instant = document.hidden || start !== shownStart;
  shownStart = start;
  if (instant) fill.style.transition = "none";
  fill.style.transform = `scaleX(${(keys - start) / MILESTONE})`;
  if (instant) {
    void fill.offsetWidth; // apply the jump before the CSS transition comes back
    fill.style.transition = "";
  }
  setText("bar-start", stepLabel(start));
  setText("bar-end", stepLabel(end));
  const sub = document.getElementById("keys-sub"); // not in the panel
  if (sub) sub.textContent = t("toGo", { n: fmt(end - keys), goal: stepLabel(end) });
}

export function compare(m: number): string {
  if (m >= ROUTE_M) return t("cmpRoute", { n: (m / ROUTE_M).toFixed(2) });
  if (m >= FIELD_M) return t("cmpFields", { n: fmt(m / FIELD_M) });
  return t("cmpPct", { n: fmt((m / FIELD_M) * 100) });
}

// "14시 ~ 15시" / "2 PM to 3 PM".
export function hourRange(h: number): string {
  const en = (x: number) => `${x % 12 || 12} ${x % 24 < 12 ? "AM" : "PM"}`;
  return state.lang === "ko" ? `${h}시 ~ ${h + 1}시` : `${en(h)} to ${en(h + 1)}`;
}

// Key name for a KeyboardEvent.code value, in the app language.
export function keyLabel(code: string): string {
  const letter = /^Key([A-Z])$/.exec(code)?.[1];
  if (letter) return state.lang === "ko" ? `${letter} ${KO_LETTERS[letter]}` : letter;
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(code)?.[1];
  if (digit) return digit;
  const names = KEY_NAMES[code];
  return names ? names[state.lang === "ko" ? 1 : 0] : code;
}

// Sets the language and writes every data-i18n text and label on the page.
export function translate(lang: Lang) {
  state.lang = lang;
  document.documentElement.lang = lang;
  document.querySelectorAll<HTMLElement>("[data-i18n]").forEach((el) => {
    el.textContent = t(el.dataset.i18n as Key);
  });
  document.querySelectorAll<HTMLElement>("[data-i18n-label]").forEach((el) => {
    el.setAttribute("aria-label", t(el.dataset.i18nLabel as Key));
  });
}
