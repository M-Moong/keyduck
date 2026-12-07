// Code both windows share: language, formatting and DOM translation.
import NumberFlow, { canAnimate } from "number-flow";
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

// Rolling digits (number-flow). While typing, updates come every 250ms: at most one roll per ROLL_GAP_MS is
// started and it ends before the next, so digits come to rest between rolls. The latest value is never dropped.
const ROLL_GAP_MS = 500;
const ROLL: EffectTiming = { duration: 350, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" };

export interface Shown {
  value: number;
  digits: number;
  group: boolean;
  prefix: string;
  suffix: string;
}
const numberFormat = (n: Shown) => ({ minimumFractionDigits: n.digits, maximumFractionDigits: n.digits, useGrouping: n.group });
const numberText = (n: Shown) => n.prefix + n.value.toLocaleString(loc(), numberFormat(n)) + n.suffix;

const shownNumber = (value: number, digits = 0, group = true, suffix = ""): Shown => ({ value, digits, group, prefix: "", suffix });
export const count = (v: number) => shownNumber(Math.round(v));
export const distance = (m: number) => (m >= 1000 ? shownNumber(m / 1000, 2, false, " km") : shownNumber(m, 1, false, " m"));
export const wheelTurns = (v: number) => shownNumber(v, v >= 100 ? 0 : 1, true, t("wheelVal", { n: "" }));
// Puts a number into a sentence such as "{n} clicks".
export function within(key: Key, slot: string, n: Shown): Shown {
  const [before, after] = t(key).split(slot);
  return { ...n, prefix: before + n.prefix, suffix: n.suffix + after };
}

interface Roller {
  el: NumberFlow;
  raw: number;
  text: string;
  at: number;
  timer: number;
  apply: (animate: boolean) => void;
}
const rollers = new Map<string, Roller>();

/// Shows `n` in element `id` and returns its full text. `raw` is the unconverted count: when it falls
/// (a new day) the value is set without rolling.
export function roll(id: string, raw: number, n: Shown, animate: boolean): string {
  const text = numberText(n);
  if (!canAnimate) {
    setText(id, text);
    return text;
  }
  let r = rollers.get(id);
  if (!r) {
    const el = document.createElement("number-flow") as NumberFlow;
    el.trend = 1;
    el.transformTiming = el.spinTiming = ROLL;
    el.opacityTiming = { duration: 200, easing: "ease-out" };
    $(id).replaceChildren(el);
    r = { el, raw, text: "", at: 0, timer: 0, apply: () => {} };
    rollers.set(id, r);
    animate = false;
  }
  const roller = r;
  const instant = !animate || raw < roller.raw || document.hidden;
  const changed = text !== roller.text;
  roller.raw = raw;
  roller.text = text;
  const lang = loc();
  roller.apply = (rolling) => {
    clearTimeout(roller.timer);
    roller.timer = 0;
    roller.at = performance.now();
    const el = roller.el;
    el.animated = rolling;
    el.locales = lang;
    el.format = numberFormat(n);
    el.numberPrefix = n.prefix;
    el.numberSuffix = n.suffix;
    el.update(n.value);
  };
  if (instant) {
    if (changed || roller.timer) roller.apply(false);
  } else if (changed && !roller.timer) {
    const wait = roller.at + ROLL_GAP_MS - performance.now();
    if (wait <= 0) roller.apply(true);
    else roller.timer = window.setTimeout(() => roller.apply(true), wait);
  }
  return text;
}

// A hidden page throttles timers, so show waiting values at once.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) return;
  for (const r of rollers.values()) if (r.timer) r.apply(false);
});

export function t(key: Key, vars: Record<string, string> = {}): string {
  let s: string = DICT[state.lang][key];
  for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, v);
  return s;
}
export const loc = () => (state.lang === "ko" ? "ko-KR" : "en-US");
export const fmt = (n: number) => Math.round(n).toLocaleString(loc());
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
