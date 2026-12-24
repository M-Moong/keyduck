// Code both windows share: language, formatting and DOM translation.
import NumberFlow, { canAnimate } from "number-flow";
import type { CharId } from "./character/chars";
import type { HatId, TitleId } from "./character/look";
import type { Picture } from "./picture";
import { DICT, KEY_NAMES, KO_LETTERS, type Key, type Lang } from "./i18n";

export interface TopKey {
  key: string;
  count: number;
}
export interface Settings {
  language: Lang;
  milestone_notifications: boolean;
  character: CharId;
  layout: "default" | "hud";
  /** The user's own sticker character, worn while `on`; null until one is made. */
  picture: Picture | null;
  /** The hat every character wears, or "" for none. */
  hat: HatId | "";
  /** The title on the name tag, or "" for none. */
  title: TitleId | "";
  /** The sprout was being worn before hats had to be earned, so it stays open. The backend's to say. */
  sprout_kept: boolean;
  /** The character over the desktop, and its size. */
  overlay: boolean;
  /** Percent of the largest size (350 pt), from `SIZE_MIN` to `SIZE_MAX` in steps of `SIZE_STEP` (overlay.rs `PERCENTS`). */
  overlay_size: number;
  overlay_bubble: boolean;
  /** Whether the treatment buttons (marks, swollen hands) show. */
  show_cure: boolean;
  /** Screen mode. The backend sets the windows' theme from it; the stylesheet only sees prefers-color-scheme. */
  theme: "system" | "light" | "dark";
}
export const SIZE_MIN = 10;
export const SIZE_MAX = 100;
export const SIZE_STEP = 1;
/** The size bar's fill and the percent beside it (the next element), from its value. */
export function showSize(bar: HTMLInputElement) {
  bar.style.setProperty("--p", String((+bar.value - SIZE_MIN) / (SIZE_MAX - SIZE_MIN)));
  const label = bar.nextElementSibling;
  if (label) label.textContent = `${bar.value}%`;
}
export const DEFAULTS: Settings = {
  language: "en",
  milestone_notifications: true,
  character: "duck",
  layout: "default",
  picture: null,
  hat: "",
  title: "",
  sprout_kept: false,
  overlay: true,
  overlay_size: 50,
  overlay_bubble: true,
  show_cure: true,
  theme: "system",
};

export const MILESTONE = 10_000;
export const FIELD_M = 105; // football pitch length
export const ROUTE_M = 325_000; // Seoul–Busan, straight line

export const state = { lang: "en" as Lang };

export const $ = (id: string) => document.getElementById(id)!;
export const setText = (id: string, s: string) => {
  $(id).textContent = s;
};

const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
// WAAPI on transform/opacity only, each one-shot.
export function anim(el: Element, frames: Keyframe[], duration: number) {
  if (!reduceMotion) el.animate(frames, { duration, easing: "ease-out" });
}

// Rolling digits (number-flow). Every update rolls at once; one still running carries on from where it is.
const ROLL: EffectTiming = { duration: 180, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" };

export interface Shown {
  value: number;
  digits: number;
  group: boolean;
  prefix: string;
  suffix: string;
}
const numberFormat = (n: Shown) => ({
  minimumFractionDigits: n.digits,
  maximumFractionDigits: n.digits,
  useGrouping: n.group,
});
const numberText = (n: Shown) => n.prefix + n.value.toLocaleString(loc(), numberFormat(n)) + n.suffix;

const shownNumber = (value: number, digits = 0, group = true, suffix = ""): Shown => ({
  value,
  // A whole number after rounding has no ".0": "79", not "79.0".
  digits: Number.isInteger(Number(value.toFixed(digits))) ? 0 : digits,
  group,
  prefix: "",
  suffix,
});
export const count = (v: number) => shownNumber(Math.round(v));
export const distance = (m: number) =>
  m >= 1000 ? shownNumber(m / 1000, 2, false, " km") : shownNumber(m, 1, false, " m");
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
  at: number; // when the shown number last changed
  timer: number; // a coalesced update waiting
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
    el.opacityTiming = { duration: 100, easing: "ease-out" };
    $(id).replaceChildren(el);
    r = { el, raw, text: "", at: 0, timer: 0 };
    rollers.set(id, r);
    animate = false;
  }
  // A number-flow update costs ~12 ms of main thread, so it runs at most every 400 ms; a burst of
  // reports shows its latest value then, without rolling. Rolling only follows a pause.
  const now = performance.now();
  const wait = 400 - (now - r.at);
  if (animate && wait > 0 && text !== r.text) {
    r.raw = raw;
    clearTimeout(r.timer);
    r.timer = window.setTimeout(() => roll(id, raw, n, false), wait);
    return text;
  }
  clearTimeout(r.timer);
  const rolling = animate && raw >= r.raw && !document.hidden;
  r.raw = raw;
  if (text === r.text) return text;
  r.text = text;
  r.at = now;
  r.el.animated = rolling;
  r.el.locales = loc();
  r.el.format = numberFormat(n);
  r.el.numberPrefix = n.prefix;
  r.el.numberSuffix = n.suffix;
  r.el.update(n.value);
  return text;
}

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
  if (m >= ROUTE_M) return t("cmpRoute", { n: (m / ROUTE_M).toFixed(2).replace(/\.00$/, "") });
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
  // "KeyD.ko" and "KeyD.en" were typed in a known input language; plain "KeyD" was not.
  const [, letter, typed] = /^Key([A-Z])(?:\.(en|ko))?$/.exec(code) ?? [];
  if (letter) {
    if (typed) return typed === "ko" ? KO_LETTERS[letter] : letter;
    return state.lang === "ko" ? `${letter} ${KO_LETTERS[letter]}` : letter;
  }
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(code)?.[1];
  if (digit) return digit;
  // The same physical key is Cmd on a Mac and the Windows key on a PC.
  if (code.startsWith("Meta") && navigator.userAgent.includes("Windows")) return "Win";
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
