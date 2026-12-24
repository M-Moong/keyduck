import { Channel, invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Lang } from "./i18n";
import {
  $,
  anim,
  count,
  DEFAULTS,
  distance,
  fmt,
  roll,
  wheelTurns,
  compare,
  hourRange,
  keyLabel,
  MILESTONE,
  renderProgress,
  setText,
  showSize,
  state,
  stepLabel,
  t,
  translate,
  type Settings,
  type Shown,
  type TopKey,
} from "./shared";
import type { Report } from "./character/brawl";
import type { CharId } from "./character/chars";
import { WEAPONS } from "./character/hit";
import { HATS, lookOf, needOf, TITLES, type HatId, type Own, type TitleId } from "./character/look";
import { Bag, level } from "./character/mood";
import type { Fate } from "./character/brink";
import type { Blown } from "./character/rest";
import * as wounds from "./character/wounds";
import { AMBULANCE_AT, DOWN_S, KIT_AT, SPOTS, VISIT_FROM } from "./character/wounds";
import { Stage } from "./character/stage";
import { STILLS } from "./character/still";
import { Maker } from "./own";
import { bindOverlay, holding, OVERLAY, shareStage } from "./overlay";
import { TOOL_ICON } from "./tool-icons";
import { hatIcon } from "./hat-icons";
import {
  greetings,
  BRINK_LINES,
  FALLEN_LINES,
  HEAL_LINES,
  HIT_LINES,
  LINES,
  occasions,
  RAGE_LINES,
  REST_LINES,
  VISIT_LINES,
  type HitSay,
  type Line,
  type RageSay,
  type Say,
  SWOLLEN_LINES,
  swollen,
} from "./says";

interface HourKeys {
  keys: number;
  top: TopKey[];
  unranked: number; // presses from before per-key hourly counts were stored
}
interface Dashboard {
  running: boolean;
  total_keys: number;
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
  total_keys: number;
  clicks: { left: number; right: number; middle: number };
  distance_m: number;
  wheel_turns?: number;
  tracking_since?: string | null;
  top_keys?: TopKey[];
  hour: number[];
  hour_keys: HourKeys[];
  /** This window was off screen: what was counted meanwhile is for the numbers only. */
  catch_up?: boolean;
}
type Permission = "granted" | "denied";
type View = "onboarding" | "dashboard";
type SideTab = "look" | "overlay" | "general";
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

interface Rage {
  heat: number;
  next: Fate | null; // the ending settled on, near a full gauge
  rest: { boom: boolean; care: number } | null;
  left: number; // milliseconds of rest
}

interface HitStats {
  today: Record<string, number>;
  total: Record<string, number>;
}

const root = document.documentElement;
const VIEWS: View[] = ["onboarding", "dashboard"];
const SIDE_TABS: SideTab[] = ["look", "overlay", "general"];
const PANEL_W = 360; // the settings panel, in CSS pixels
const MIN_W = 800; // the smallest window (tauri.conf.json)
const IDLE_MS = 6000;
const AWAY_MS = 300_000; // a pause this long is a real break
const SAY_GAP = 45_000; // minimum gap between any two bubble lines
const SAY_REPEAT = 600_000; // same kind of line again only after this long

let settings = DEFAULTS;
let stage: Stage;
let maker: Maker;
let draft: Own | null = null; // the own character being made, shown on the stage until it is saved or given up
let view: View = "dashboard";
let sideOpen = false;
let sideCall = 0;
let running = false;
let shownRunning: boolean | null = null;
let loaded = false;
let totalKeys = 0; // keys ever counted: what opens hats and titles
let counts: Counts = { keys: 0, left: 0, right: 0, middle: 0, distance_m: 0, wheel: 0, since: null, top: [] };
let hourly: number[] = Array(24).fill(0);
let toastTimer = 0;
let trackingFailed = false;
let pendingMilestone: number | null = null; // milestone that arrived while hidden or unfocused; in memory only
let idleTimer = 0;
let lastSay = 0;
let currentSay: { line: Line; goal: number } | null = null;
const OVERLAY_SAY_MS = 4000; // over other apps a line does not stay up
let sayTimer = 0;
const bags: Partial<Record<Say, Bag<Line>>> = {};
const hitBags: Record<string, Bag<Line>> = {};
let hitStats: HitStats = { today: {}, total: {} };
let sulkAt = 0;
let lastActive = 0;
let activeSince = 0; // since the last real break
const saidAt: Partial<Record<Say, number>> = {};
let nearCycle = -1;
let recent: { t: number; n: number }[] = [];
let hourKeys: HourKeys[] = [];
const cols: HTMLDivElement[] = [];
let hovered: number | null = null;
let focused: number | null = null;
// Bumped by every tracking-changed event, so a dashboard read that started earlier cannot overwrite it.
let trackingSeq = 0;

// The "모션 보기" panel: `pnpm dev`, and builds made with VITE_DEV_PANEL=1 (the e2e build). Never in a release.
const DEV_PANEL = import.meta.env.DEV || !!import.meta.env.VITE_DEV_PANEL;

// This page is also the character over the desktop (overlay.ts), with everything else hidden.
let overlay = false;
const DOZE_AFTER = 120; // seconds without input

const clicksOf = (c: Counts) => c.left + c.right + c.middle;

// Waiting for the permission is not a pause.
const syncStage = () => stage.setRunning(running || view === "onboarding");

function showError(msg: string) {
  const el = $("error");
  el.textContent = msg;
  el.hidden = msg === "";
}

function showView(v: View) {
  view = v;
  root.dataset.view = v;
  for (const name of VIEWS) $(name).hidden = name !== v;
  syncStage();
}

function showSideTab(tab: SideTab) {
  for (const name of SIDE_TABS) {
    const on = name === tab;
    $(`stab-${name}`).setAttribute("aria-selected", String(on));
    $(`stab-${name}`).tabIndex = on ? 0 : -1;
    $(`spage-${name}`).hidden = !on;
  }
}

let grown = 0; // CSS pixels the window was made wider by for the panel

// A window resized with the panel open: the dashboard takes the new width, less what the window grew by. Never
// narrower than the smallest window, so the panel covers part of it instead.
function fitSide() {
  if (!sideOpen || !root.hasAttribute("data-side") || root.hasAttribute("data-glide")) return;
  const base = Math.max(Math.min(MIN_W, innerWidth), innerWidth - grown);
  setBase(base);
  root.style.setProperty("--cover", `${Math.max(0, base + PANEL_W - innerWidth)}px`);
}

function setBase(width: number) {
  root.style.setProperty("--base-w", `${width}px`);
  root.style.setProperty("--vw", `${width / 100}px`);
}

// "Open at login" is whatever the system says, read anew each time: nothing is kept here.
type Autostart = "on" | "off" | "approval" | "unsupported";
let autostartRead = 0;
let autostartFailed = false;

async function readAutostart(fresh = false) {
  if (fresh) autostartFailed = false;
  const call = ++autostartRead;
  const state = await invoke<Autostart>("get_autostart").catch(() => null);
  if (!state || call !== autostartRead) return;
  $("autostart-row").hidden = state === "unsupported";
  ($("autostart") as HTMLInputElement).checked = state === "on";
  const key = state === "approval" ? "autostartApproval" : autostartFailed ? "autostartFailed" : null;
  const note = $("autostart-note");
  note.hidden = !key;
  if (key) {
    note.dataset.i18n = key;
    note.textContent = t(key);
  }
  $("autostart-open").hidden = state !== "approval";
}

async function setAutostart(on: boolean) {
  const box = $("autostart") as HTMLInputElement;
  box.disabled = true;
  autostartFailed = false;
  try {
    await invoke("set_autostart", { on });
  } catch {
    autostartFailed = true;
  }
  await readAutostart();
  box.disabled = false;
}

// The settings panel grows the window to the right by its width (drawer.rs). The dashboard keeps its width meanwhile.
async function setSide(open: boolean, tab?: SideTab) {
  if (tab) showSideTab(tab);
  if (open === sideOpen) return;
  sideOpen = open;
  if (!open) maker.cancel();
  else {
    void readAutostart(true);
    renderHats();
    void dressTiles();
  }
  const call = ++sideCall;
  if (open && !root.style.getPropertyValue("--base-w")) setBase(innerWidth);
  $("open-settings").setAttribute("aria-expanded", String(open));
  // The panel moves when the window starts to, not before: otherwise it lies over the dashboard meanwhile.
  const started = new Channel<number>((cover) => {
    if (call !== sideCall) return;
    if (open) {
      grown = PANEL_W - cover;
      root.style.setProperty("--cover", `${cover}px`);
      $("settings").getBoundingClientRect(); // styles apply here, so the slide starts from this cover
    }
    root.toggleAttribute("data-glide", true);
    root.toggleAttribute("data-side", open);
  });
  try {
    await invoke("set_side_panel", { open, width: PANEL_W, started });
  } catch (e) {
    showError(String(e));
  }
  if (call !== sideCall) return;
  root.removeAttribute("data-glide");
  root.toggleAttribute("data-side", open);
  // The dashboard follows the window again only once it is back to its size.
  if (!open) {
    root.style.removeProperty("--base-w");
    root.style.removeProperty("--vw");
  }
}

const sayText = ({ line, goal }: { line: Line; goal: number }) =>
  line[state.lang === "ko" ? 0 : 1]
    .replace("{goal}", stepLabel(goal))
    .replace("{keys}", state.lang === "ko" && goal >= 10_000 ? `${Math.floor(goal / 10_000)}만` : fmt(goal));

// Speech bubble: one line of a fitting kind. Global gap plus a repeat window per kind; `force` for state changes.
function say(cats: Say | Say[], force = false, goal = (Math.floor(counts.keys / MILESTONE) + 1) * MILESTONE) {
  const now = Date.now();
  if (blown || fallen || (!force && now - lastSay < SAY_GAP)) return;
  const ready = [cats].flat().filter((c) => force || now - (saidAt[c] ?? 0) >= SAY_REPEAT);
  if (!ready.length) return;
  const cat = ready[(Math.random() * ready.length) | 0];
  lastSay = now;
  saidAt[cat] = now;
  // Only the ambient lines give way to the swollen hands: a forced one tells of a change.
  const sore = !force && !stage.treating && !stage.down ? swollen(swell, Math.random()) : undefined;
  bubble({
    line: sore
      ? (hitBags[sore] ??= new Bag<Line>(SWOLLEN_LINES[sore])).next()
      : (bags[cat] ??= new Bag<Line>(LINES[cat])).next(),
    goal,
  });
}

function bubble(said: { line: Line; goal: number }) {
  currentSay = said;
  const el = $("say");
  const next = sayText(currentSay);
  if (overlay) {
    const box = el.parentElement!;
    clearTimeout(sayTimer);
    box.classList.remove("gone");
    sayTimer = window.setTimeout(() => box.classList.add("gone"), OVERLAY_SAY_MS);
  }
  if (el.textContent === next) return;
  el.textContent = next;
  anim(
    el,
    [
      { opacity: 0, transform: "translateY(4px)" },
      { opacity: 1, transform: "none" },
    ],
    300,
  );
}

// Being hit or petted is answered in the character's own way. Quick blows leave the line up long enough to read;
// the big moments speak at once.
const HIT_SAY_GAP = 2500;
const BRINK_GAP = 20_000;
const AT_ONCE: HitSay[] = [
  "crit",
  "ko",
  "up",
  "kotype",
  "makeup",
  "petfirst",
  "petlong",
  "petcheek",
  "petbelly",
  "hint",
];
let hitSaidAt = 0;
// `pick` names one line of the category, for the lines that go with one particular motion.
function sayHit(cat: HitSay, pick?: number) {
  if (!AT_ONCE.includes(cat) && Date.now() - hitSaidAt < HIT_SAY_GAP) return;
  hitSaidAt = Date.now();
  const who = voice();
  const own: Partial<Record<HitSay, Line[]>> = HIT_LINES[who];
  lastSay = Date.now();
  const lines = own[cat] ?? HIT_LINES[who].dodge;
  bubble({
    line: pick === undefined ? (hitBags[who + cat] ??= new Bag<Line>(lines)).next() : lines[pick % lines.length],
    goal: 0,
  });
}

// The first time it has had a few hits and has never been petted, the character points at the petting hand. Once only.
const HINT_KEY = "petHint";
const HINT_AFTER = 5;
let hitsSeen = 0;
const hinted = () => {
  try {
    return localStorage.getItem(HINT_KEY) !== null;
  } catch {
    return false;
  }
};
function markHinted() {
  try {
    localStorage.setItem(HINT_KEY, "1");
  } catch {
    // no storage: it may say it once more next time
  }
}
// Whose lines it speaks: the animal's, or the photo keycap's own, which has no animal's cry.
const voice = () => (settings.picture?.on ? "own" : settings.character);
const petted = new Set<string>(); // who has been petted since the window opened

let mendedAt = 0;

function onPet(r: Extract<Report, { type: "pet" }>) {
  markHinted();
  const who = settings.character;
  // The line for a mark that has just come off is left up.
  if (blown || Date.now() - mendedAt < HIT_SAY_GAP) return;
  if (r.makeup) sayHit("makeup");
  else if (r.nth === 1 && !petted.has(who)) sayHit("petfirst");
  else if (r.area !== "head" && (r.nth === 1 || r.nth % 3 === 0)) sayHit(r.area === "cheek" ? "petcheek" : "petbelly");
  else if (r.nth === 8) sayHit("petlong");
  else if (r.nth % 4 === 1) sayHit("pet");
  petted.add(who);
}

// The gauge. The backend decides; here it is only shown and talked about.
let blown: Blown | null = null;
let heatLevel = 0;
let visit: number[] = [];

const rageLine = (key: string, lines: Line[], goal = 0, line = (hitBags[key] ??= new Bag<Line>(lines)).next()) => {
  lastSay = Date.now();
  bubble({ line, goal });
};
const sayRage = (cat: RageSay) => rageLine(`rage${voice()}${cat}`, RAGE_LINES[voice()][cat]);
// Quick keys or blows during the rest leave a line up long enough to read.
function sayResting(cat: "keys" | "patient") {
  if (Date.now() - hitSaidAt < HIT_SAY_GAP) return;
  hitSaidAt = Date.now();
  rageLine(`rest${cat}`, REST_LINES[cat]);
}

// Once as it starts and once as the keys stop short, and not again for a while however often that goes on.
const brinkSaid = { brink: 0, phew: 0 };
function sayBrink(at: keyof typeof brinkSaid) {
  if (Date.now() - brinkSaid[at] < BRINK_GAP) return;
  brinkSaid[at] = Date.now();
  rageLine(at, BRINK_LINES[at]);
}

// The doctor's visit is a short talk, timed as from the start of a rest.
function startVisit(since: number) {
  const who = voice();
  const talk: [number, string, Line[]][] = [
    [7.6, "greet", VISIT_LINES.greet],
    [9.2, "consult", VISIT_LINES.consult],
    [10.8, "reply", VISIT_LINES[who]],
    [12.8, "advice", VISIT_LINES.advice],
  ];
  visit = talk
    .filter(([at]) => at > since)
    .map(([at, key, lines]) =>
      window.setTimeout(() => rageLine(`visit${who}${key}`, lines, counts.keys), (at - since) * 1000),
    );
}

function onRage(r: Rage) {
  const next = level(r.heat);
  stage.brink(r.next);
  if (r.rest) {
    const since = DOWN_S - r.left / 1000;
    const fresh = !blown;
    blown = { ...r.rest, hospital: false, until: performance.now() + r.left };
    visit.forEach(clearTimeout);
    stage.rage(r.heat, blown);
    if (fresh) {
      // The window may be opened in the middle of a rest.
      if (since < 2) sayRage(r.rest.boom ? "boom" : "tired");
      else rageLine("restkeys", REST_LINES.keys);
      if (!$("page-hits").hidden) void loadHits();
    }
  } else {
    const was = blown;
    blown = null;
    stage.rage(r.heat, null);
    if (!stage.treating) visit.forEach(clearTimeout); // the talk of a visit by ambulance goes on
    // One that stays down is not "back": updateKit has the word then.
    if (was) {
      if (!isFallen()) sayRage("back");
    } else if (next > heatLevel && running) sayRage((["warm", "hot", "boiling"] as const)[next - 1]);
  }
  heatLevel = next;
  updateKit();
}

// First aid: the kit shows up with enough marks. A click on it, and the character looks after itself; with every
// spot taken it lies there, and the button revives it.
let marks = 0;
let swell = 0; // how swollen the hands are, 0 to 4
const ICE_AT = 3; // the ice button shows from this step
let fallen = false; // the chosen character has every mark it can have
let held: boolean | null = null; // as the backend was last told
let asking = false;
const isFallen = () => wounds.wrapped(wounds.load(localStorage, settings.character));
function updateKit() {
  fallen = isFallen();
  // Nothing fills the gauge of one that cannot get up.
  if (fallen !== held) void invoke("hold_rage", { on: (held = fallen) });
  const ice = $("ice");
  ice.hidden = swell < ICE_AT || !!blown || stage.treating || stage.down;
  ice.dataset.tip = t("iceHands");
  const kit = $("kit");
  kit.hidden = marks < KIT_AT || !!blown || stage.treating || stage.down;
  const name = marks >= SPOTS.length ? "revive" : marks >= AMBULANCE_AT ? "ambulance" : "kit";
  kit.classList.toggle("loud", name === "ambulance"); // too many to treat at home
  kit.classList.toggle("revive", name === "revive");
  kit.dataset.i18nLabel = name;
  kit.setAttribute("aria-label", t(name));
  kit.dataset.tip = t(name);
  // It asks once, when the button to revive it comes up.
  const asks = name === "revive" && !kit.hidden;
  if (asks && !asking) rageLine("fallen", FALLEN_LINES.asks);
  asking = asks;
}

function treat() {
  const far = marks >= AMBULANCE_AT && marks < SPOTS.length;
  if (!(marks >= SPOTS.length ? stage.revive() : far ? stage.ambulance() : stage.selfCare())) return;
  visit.forEach(clearTimeout);
  if (far) startVisit(VISIT_FROM);
  updateKit();
}

function iceHands() {
  if (!stage.iceHands()) return;
  visit.forEach(clearTimeout);
  updateKit();
}

function playFall(care: number, boom: boolean) {
  if (!stage.preview({ care, boom, hospital: false, preview: true })) return false;
  visit.forEach(clearTimeout);
  sayRage(boom ? "boom" : "tired");
  return true;
}

function onReport(r: Report) {
  if (r.type === "pop") return;
  if (r.type === "brink" || r.type === "phew") return sayBrink(r.type);
  updateKit(); // down, up again, or cured: the button goes by it
  if (r.type === "stroked") return void record(["pet"], 0); // one petting: from the hand coming down to its lifting
  if (r.type === "mended") {
    mendedAt = Date.now();
    return rageLine("mend", HEAL_LINES.stroke);
  }
  if (r.type === "healed" || r.type === "visited") {
    if (r.type === "healed" && r.hand) rageLine("healice", HEAL_LINES.ice);
    else rageLine("healdone", HEAL_LINES.done);
    return void record([r.type === "healed" ? "healed" : "hospital"], 0);
  }
  if (r.type === "patient") return sayResting("patient");
  if (r.type === "up") return fallen ? undefined : sayHit("up", r.variant);
  if (r.type === "sulk") {
    if (Date.now() - sulkAt < 3500) return;
    sulkAt = Date.now();
    return sayHit("kotype");
  }
  if (r.type === "pet") return onPet(r);
  // Lying down it is only poked: it groans and the hit is counted, but nothing piles up.
  if (r.outcome === "down") {
    sayHit("groan");
    return void record(["hit", r.weapon], 0);
  }
  if (r.outcome !== "hit" && r.outcome !== "crit") return sayHit(r.outcome === "miss" ? "dodge" : r.outcome);
  sayHit(r.ko ? "ko" : r.typing ? "typing" : r.outcome === "crit" ? "crit" : r.combo >= 5 ? "combo" : "hit");
  if (++hitsSeen === HINT_AFTER && !hinted()) {
    markHinted();
    sayHit("hint");
  }
  void record(["hit", r.weapon, ...(r.outcome === "crit" ? ["crit"] : []), ...(r.ko ? ["ko"] : [])], r.combo);
}

let quietUntil = 0; // the dev panel's motions are not recorded
async function record(kinds: string[], combo: number) {
  if (performance.now() < quietUntil) return;
  try {
    hitStats = await invoke<HitStats>("add_hit", { kinds, combo });
    renderHits();
  } catch (e) {
    showError(String(e));
  }
}

async function loadHits() {
  try {
    hitStats = await invoke<HitStats>("get_hits");
    renderHits();
  } catch (e) {
    showError(String(e));
  }
}

function renderHits() {
  const { today, total } = hitStats;
  for (const el of document.querySelectorAll<HTMLElement>("[data-today]"))
    el.textContent = fmt(today[el.dataset.today!] ?? 0);
  for (const el of document.querySelectorAll<HTMLElement>("[data-total]"))
    el.textContent = t(el.dataset.total === "combo" ? "bestEver" : "allTime", {
      n: fmt(total[el.dataset.total!] ?? 0),
    });
  const most = Math.max(1, ...WEAPONS.map((w) => total[w] ?? 0));
  const ranked = [...WEAPONS].sort((a, b) => (total[b] ?? 0) - (total[a] ?? 0));
  ranked.forEach((w, i) => {
    const row = document.querySelector<HTMLElement>(`#weapon-rank [data-weapon="${w}"]`)!;
    row.style.order = String(i);
    row.classList.toggle("first", i === 0 && !!total[w]);
    row.querySelector<HTMLElement>(".bar i")!.style.transform = `scaleX(${(total[w] ?? 0) / most})`;
  });
}

function showTab(hits: boolean) {
  $("page-typing").hidden = hits;
  $("page-hits").hidden = !hits;
  $("tab-typing").setAttribute("aria-selected", String(!hits));
  $("tab-hits").setAttribute("aria-selected", String(hits));
  if (hits) void loadHits();
}

const WEAPON_KEY = "weapon"; // remembered in this window only
const TOOLS = [...WEAPONS, "pet"] as const;
function chooseWeapon(w: (typeof TOOLS)[number], tell = true) {
  const changed = stage.tool !== w;
  stage.tool = w;
  if (changed && tell) void emit("tool", w); // the other window has the same picker
  document
    .querySelectorAll<HTMLElement>("#weapons button")
    .forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.weapon === w)));
  try {
    localStorage.setItem(WEAPON_KEY, w);
  } catch {
    // no storage: the choice lasts until the window closes
  }
}

function savedWeapon() {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(WEAPON_KEY);
  } catch {
    // keep the palm
  }
  return TOOLS.find((w) => w === saved) ?? "hand";
}

function bindHits() {
  document
    .querySelectorAll<HTMLButtonElement>("#weapons button")
    .forEach((b) => b.addEventListener("click", () => chooseWeapon(b.dataset.weapon as (typeof TOOLS)[number])));
  chooseWeapon(savedWeapon());
  $("tab-typing").addEventListener("click", () => showTab(false));
  $("tab-hits").addEventListener("click", () => showTab(true));
}

function clock() {
  const d = new Date();
  return { hour: d.getHours(), weekday: d.getDay() };
}
const greet = () => greetings(clock());

function renderNumbers(animate = false) {
  const cycle = Math.floor(counts.keys / MILESTONE);
  if (counts.keys % MILESTONE >= 8000 && cycle !== nearCycle) {
    nearCycle = cycle;
    say("near", true);
  }
  if (overlay) return; // the numbers are not shown there
  const clicks = clicksOf(counts);
  roll("keys", counts.keys, count(counts.keys), animate);
  const stats: [string, number, Shown][] = [
    ["clicks", clicks, count(clicks)],
    ["wheel", counts.wheel, wheelTurns(counts.wheel)],
    ["move", counts.distance_m, distance(counts.distance_m)],
  ];
  for (const [id, raw, shown] of stats) $(id).classList.toggle("long", roll(id, raw, shown, animate).length > 9);
  roll("clk-l", counts.left, count(counts.left), animate);
  roll("clk-r", counts.right, count(counts.right), animate);
  roll("clk-m", counts.middle, count(counts.middle), animate);
  setText("compare", compare(counts.distance_m));
  renderProgress(counts.keys);
  renderSince();
  renderTop();
}

function renderSince() {
  const since = counts.since ? new Date(counts.since) : null;
  const sinceEl = $("since");
  sinceEl.hidden = !since || isNaN(since.getTime());
  if (!since || sinceEl.hidden) return;
  const from = t("since", {
    t: since.toLocaleTimeString(state.lang === "ko" ? "ko-KR" : "en-US", { hour: "numeric", minute: "2-digit" }),
  });
  sinceEl.textContent = running ? from : `${from} · ${t("slacking")}`;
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
      if (entry && !document.hidden)
        anim(
          cap,
          [
            { opacity: 0.2, transform: "translateY(6px)" },
            { opacity: 1, transform: "none" },
          ],
          260,
        );
    }
    row.querySelector<HTMLElement>(".count")!.textContent = entry ? t("pressCount", { n: fmt(entry.count) }) : "";
    row.classList.toggle("empty", !entry);
  });
  $("toplist").hidden = counts.top.length === 0;
  $("top-empty").hidden = counts.top.length > 0;
}

function renderChart() {
  if (overlay) return;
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
  const opening = tip.hidden && h !== null;
  tip.hidden = h === null;
  if (h === null) return;
  const d = hourKeys[h] ?? { keys: 0, top: [], unranked: 0 };
  const el = (tag: string, text: string, className = "") =>
    Object.assign(document.createElement(tag), { textContent: text, className });
  const parts: HTMLElement[] = [el("div", hourRange(h), "tip-hour"), el("b", t("hourKeys", { n: fmt(d.keys) }))];
  if (d.top.length) {
    const list = document.createElement("ol");
    list.append(
      ...d.top.map((k, i) => {
        const row = document.createElement("li");
        const bar = el("i", "");
        bar.style.transform = `scaleX(${k.count / d.top[0].count})`;
        row.append(
          el("span", String(i + 1), "medal"),
          el("span", keyLabel(k.key), "tip-key"),
          el("span", t("pressCount", { n: fmt(k.count) }), "tip-count"),
          bar,
        );
        return row;
      }),
    );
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
  if (opening)
    anim(
      tip,
      [
        { opacity: 0, transform: "translateY(6px) scale(0.97)" },
        { opacity: 1, transform: "none" },
      ],
      140,
    );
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
  setText("status", t(running ? "watching" : "slacking"));
  ($("toggle") as HTMLInputElement).checked = running;
  renderSince();
  root.dataset.state = running ? "running" : "stopped";
  if (shownRunning !== null && shownRunning !== running) say(running ? greet() : "stopped", true);
  shownRunning = running;
  syncStage();
  if (!running) clearTimeout(idleTimer);
}

function renderSettings() {
  document.querySelectorAll<HTMLButtonElement>("[data-lang]").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.lang === settings.language));
  });
  ($("milestones") as HTMLInputElement).checked = settings.milestone_notifications;
  ($("overlay-on") as HTMLInputElement).checked = settings.overlay;
  $("overlay-toggle").setAttribute("aria-pressed", String(settings.overlay));
  $("overlay-toggle").textContent = t(settings.overlay ? "overlayOn" : "overlayOff");
  ($("overlay-bubble") as HTMLInputElement).checked = settings.overlay_bubble;
  ($("show-cure") as HTMLInputElement).checked = settings.show_cure;
  document.querySelectorAll<HTMLButtonElement>("[data-set-theme]").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.setTheme === settings.theme));
  });
  ($("overlay-size") as HTMLInputElement).value = String(settings.overlay_size);
  showSize($("overlay-size") as HTMLInputElement);
  renderHats();
  renderNameTag();
  void dressTiles();
  document.querySelectorAll<HTMLButtonElement>("[data-char]").forEach((b) => {
    const on = b.dataset.char === settings.character;
    b.setAttribute("aria-checked", String(on && !settings.picture?.on));
    b.tabIndex = on ? 0 : -1;
    b.querySelector("span")!.textContent = t(b.dataset.char as CharId);
  });
  maker.render();
  renderUpdate();
}

const locked = (hat: HatId | "") => totalKeys < needOf(hat) && !(hat === "sprout" && settings.sprout_kept);
const titleOpen = (id: TitleId) => totalKeys >= needOf(id);
/** The count a hat opens at, short enough for a tile: "10만", "100K". */
const shortCount = (n: number) =>
  state.lang === "ko" ? stepLabel(n) : n.toLocaleString("en-US", { notation: "compact" });

// The hats and titles as far as they are open. Also run as the count rises while the settings are open.
function renderHats() {
  document.querySelectorAll<HTMLButtonElement>("[data-hat]").forEach((b) => {
    const id = b.dataset.hat as HatId | "";
    const shut = locked(id);
    const on = id === settings.hat;
    const name = t(id || "hatNone");
    b.setAttribute("aria-checked", String(on));
    b.setAttribute("aria-disabled", String(shut));
    b.tabIndex = on ? 0 : -1;
    b.querySelector("span")!.textContent = name;
    const title = needOf(id) && titleOpen(id as TitleId) ? t(`title_${id as TitleId}`) : "";
    b.querySelector("small")!.textContent = shut ? t("hatNeed", { n: shortCount(needOf(id)) }) : title;
    if (shut) b.setAttribute("aria-label", t("hatLocked", { hat: name, n: fmt(needOf(id)) }));
    else b.removeAttribute("aria-label");
  });
  const next = TITLES.find((id) => !titleOpen(id));
  setText(
    "hat-progress",
    next
      ? t("hatNext", { n: fmt(totalKeys), hat: t(next), left: fmt(needOf(next) - totalKeys) })
      : t("hatAll", { n: fmt(totalKeys) }),
  );
  document.querySelectorAll<HTMLButtonElement>("[data-title]").forEach((b) => {
    const id = b.dataset.title as TitleId | "";
    const on = id === settings.title;
    b.hidden = !!id && !titleOpen(id);
    b.setAttribute("aria-checked", String(on));
    b.tabIndex = on ? 0 : -1;
    b.textContent = id ? t(`title_${id}`) : t("hatNone");
  });
}

// Under the character: its name, and the one title chosen.
function renderNameTag() {
  const tag = $("nametag");
  tag.querySelector("b")!.textContent = t(settings.picture?.on ? "own" : settings.character);
  const title = tag.querySelector("span")!;
  title.hidden = !settings.title;
  title.textContent = settings.title ? t(`title_${settings.title}`) : "";
}

// The note under the version. "available" and later states turn the button into Install.
const UPDATE_NOTE = {
  idle: null,
  checking: "updateChecking",
  latest: "updateLatest",
  failed: "updateCheckFailed",
  available: "updateTitle",
  installing: "updateBusy",
  installFailed: "updateFailed",
} as const;
let update: keyof typeof UPDATE_NOTE = "idle";
let appVersion = "";

function renderUpdate() {
  const note = UPDATE_NOTE[update];
  const install = update === "available" || update === "installing" || update === "installFailed";
  setText("version", t("version", { v: appVersion }));
  setText("update-result", note ? t(note) : "");
  setText("update", t(install ? "updateInstall" : "updateCheck"));
  ($("update") as HTMLButtonElement).disabled = update === "checking" || update === "installing";
}

async function onUpdateClick() {
  const install = update === "available" || update === "installFailed";
  update = install ? "installing" : "checking";
  renderUpdate();
  try {
    if (install)
      await invoke("install_update"); // the app restarts when this succeeds
    else update = (await invoke<string | null>("check_update")) ? "available" : "latest";
  } catch {
    update = install ? "installFailed" : "failed";
  }
  renderUpdate();
}

// Shows the character that the settings ask for. A change made while a picture loads wins.
async function applyLook() {
  const wanted = settings;
  const look = await lookOf(wanted);
  if (wanted !== settings) return;
  stage.setLook(draft ? { ...look, own: draft } : look);
  updateKit();
}

function buildTiles() {
  const ids = Object.keys(STILLS) as CharId[];
  const choose = (id: CharId) => {
    const { picture } = settings;
    if (id === settings.character && !picture?.on) return;
    // An animal takes the place of the own character, which stays saved.
    void saveSettings({ ...settings, character: id, picture: picture && { ...picture, on: false } });
    say(id, true);
  };
  ids.forEach((id, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "tile";
    b.dataset.char = id;
    b.setAttribute("role", "radio");
    b.innerHTML = `<img src="${STILLS[id]}" alt="" draggable="false"><span></span>`;
    b.addEventListener("click", () => choose(id));
    b.addEventListener("keydown", (e) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const next = ids[(i + step + ids.length) % ids.length];
      choose(next);
      document.querySelector<HTMLElement>(`[data-char="${next}"]`)!.focus();
    });
    $("tiles").append(b);
  });
}

const LOCK = `<svg class="lock" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6"><path d="M8 11V8a4 4 0 0 1 8 0v3"/><rect x="5" y="11" width="14" height="9" rx="2.5" fill="currentColor"/></svg>`;
const NO_HAT = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8"/><path d="M6.5 17.5l11-11"/></svg>`;

// The arrows go round a group of radio buttons, those out of sight left out; `act` chooses the one arrived at.
function radioArrows(b: HTMLButtonElement, act: (next: HTMLButtonElement) => void) {
  b.addEventListener("keydown", (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const all = [...b.parentElement!.children].filter((c): c is HTMLButtonElement => !(c as HTMLElement).hidden);
    const next = all[(all.indexOf(b) + step + all.length) % all.length];
    act(next);
    next.focus();
  });
}

function buildHats() {
  // A locked one can be reached, to hear what opens it, but not put on.
  const choose = (hat: HatId | "") => {
    if (hat !== settings.hat && !locked(hat)) void saveSettings({ ...settings, hat });
  };
  for (const id of ["", ...HATS] as const) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "tile";
    b.dataset.hat = id;
    b.setAttribute("role", "radio");
    const picture = id ? `<img src="${hatIcon(id)}" alt="" draggable="false">` : NO_HAT;
    b.innerHTML = `${picture}${LOCK}<span></span><small></small>`;
    b.addEventListener("click", () => choose(id));
    radioArrows(b, (next) => choose(next.dataset.hat as HatId | ""));
    $("hats").append(b);
  }
  for (const id of ["", ...TITLES] as const) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip";
    b.dataset.title = id;
    b.setAttribute("role", "radio");
    const choose = (title: TitleId | "") => {
      if (title !== settings.title) void saveSettings({ ...settings, title });
    };
    b.addEventListener("click", () => choose(id));
    radioArrows(b, (next) => choose(next.dataset.title as TitleId | ""));
    $("titles").append(b);
  }
}

// The character tiles show the chosen hat. Drawn only while the settings are open: it takes a 3D scene of its own.
let tilesHat: HatId | "" = "";
async function dressTiles() {
  const hat = settings.hat;
  if (!sideOpen || hat === tilesHat) return;
  tilesHat = hat;
  const ids = Object.keys(STILLS) as CharId[];
  let pictures: string[] = ids.map((id) => STILLS[id]);
  if (hat)
    try {
      pictures = await (await import("./character/topcap")).hatStills(ids, hat);
    } catch (e) {
      console.warn("tiles without the hat", e); // no WebGL: the plain pictures stay
    }
  if (hat !== tilesHat) return;
  ids.forEach((id, i) => (document.querySelector<HTMLImageElement>(`[data-char="${id}"] img`)!.src = pictures[i]));
}

function renderAll() {
  renderStatus();
  renderNumbers();
  renderChart();
  renderSettings();
  renderHits();
}

// The layout is a plain attribute on the page; the stylesheet does the rest. The window over the desktop has none:
// the "hud" rules would place its character by the dashboard's window and push it out of its own.
function applyLayout() {
  if (!overlay) root.dataset.layout = settings.layout;
  root.toggleAttribute("data-quiet", !settings.overlay_bubble);
  // Only the character over the desktop: the dashboard always offers a treatment.
  root.toggleAttribute("data-no-cure", overlay && settings.show_cure === false);
  document
    .querySelectorAll<HTMLButtonElement>("[data-set-layout]")
    .forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.setLayout === settings.layout)));
}

function applyLang(l: Lang) {
  translate(l);
  if (currentSay) setText("say", sayText(currentSay));
  renderAll();
}

async function saveSettings(next: Settings) {
  const prev = settings;
  settings = next;
  applyLang(next.language);
  applyLayout();
  void applyLook();
  try {
    await invoke("set_settings", { settings: next });
  } catch (e) {
    settings = prev;
    applyLang(prev.language);
    applyLayout();
    void applyLook();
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
  const now = Date.now();
  if (now - lastActive > AWAY_MS) {
    activeSince = now;
    if (lastActive) say("back", true);
  }
  lastActive = now;
  clearTimeout(idleTimer);
  idleTimer = window.setTimeout(() => {
    if (running) say("idle");
  }, IDLE_MS);
}

function noteKeys(n: number) {
  const now = performance.now();
  recent = recent.filter((s) => now - s.t < 2000);
  recent.push({ t: now, n });
  const kps = recent.reduce((a, s) => a + s.n, 0) / 2;
  stage.keys(n);
  if (blown) return sayResting("keys");
  say(
    occasions({
      ...clock(),
      keys: counts.keys,
      clicks: clicksOf(counts),
      metres: counts.distance_m,
      wheel: counts.wheel,
      top: counts.top[0]?.key,
      minutes: activeSince ? (Date.now() - activeSince) / 60_000 : 0,
      rate: kps,
      character: voice(),
    }),
  );
}

let lastKeyTimer = 0;
// One keycap for the latest key only; its text leaves the page about a second after typing stops.
function showLastKey(code: string | null) {
  const el = $("lastkey");
  clearTimeout(lastKeyTimer);
  el.classList.remove("out");
  el.textContent = code && !document.hidden ? keyLabel(code) : "";
  if (!el.textContent) return;
  anim(
    el,
    [
      { opacity: 0.5, transform: "translateY(3px) scale(0.92)" },
      { opacity: 1, transform: "none" },
    ],
    120,
  );
  lastKeyTimer = window.setTimeout(() => {
    el.classList.add("out");
    lastKeyTimer = window.setTimeout(() => showLastKey(null), 200);
  }, 1000);
}

function setRunning(next: boolean) {
  if (!next) showLastKey(null);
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
    totalKeys = d.total_keys;
    renderAll();
    markActive();
    if (!loaded) {
      loaded = true;
      say(running ? (counts.keys === 0 ? "zero" : greet()) : "stopped", true);
    }
  } catch (e) {
    showError(String(e));
  }
}

let countsDay = new Date().toDateString();
function onCounts(p: CountsPayload) {
  // A new day: the hit records of "today" start over too.
  if (countsDay !== (countsDay = new Date().toDateString())) void loadHits();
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
  totalKeys = p.total_keys;
  if (sideOpen) renderHats();
  const dKeys = counts.keys - prev.keys;
  const dClicks = clicksOf(counts) - clicksOf(prev);
  const dWheel = counts.wheel - prev.wheel;
  const dDist = counts.distance_m - prev.distance_m;
  renderNumbers(loaded);
  renderChart();
  // Counts never change `running`; while paused they only update numbers, no reactions.
  if (!running) return;
  if (p.catch_up) {
    // Typing went on while away: no "welcome back" for the next key.
    if (lastActive && (dKeys > 0 || dClicks > 0 || dWheel > 0 || dDist > 0)) lastActive = Date.now();
    return;
  }
  if (dKeys > 0) noteKeys(dKeys);
  if (dClicks > 0 || dWheel > 0 || dDist > 0) stage.stir(dClicks > 0 ? 1.2 : 0);
  if (dKeys > 0 || dClicks > 0 || dWheel > 0 || dDist > 0) markActive();
}

function playMilestone(keys: number) {
  stage.celebrate();
  say("goal", true, Math.floor(keys / MILESTONE) * MILESTONE);
  if (settings.milestone_notifications) toast(t("milestoneToast", { n: fmt(keys) }));
}

// A milestone seen while hidden or unfocused plays once, on the next focus.
function flushMilestone() {
  if (pendingMilestone === null || document.hidden || !holding) return;
  const keys = pendingMilestone;
  pendingMilestone = null;
  playMilestone(keys);
}

function applyPermission(p: Permission) {
  if (overlay) return;
  if (p === "denied") {
    if (view !== "onboarding") {
      $("open-perm").dataset.i18n = "openSettings";
      setText("open-perm", t("openSettings"));
      showView("onboarding");
    }
  } else if (view === "onboarding") {
    void loadDashboard();
    showView("dashboard");
  }
}

let clearingAll = false;
function askClear(all: boolean) {
  clearingAll = all;
  const dialog = $("confirm") as HTMLDialogElement;
  setText("confirm-text", t(all ? "confirmAll" : "confirmToday"));
  dialog.returnValue = ""; // Esc keeps the last value
  dialog.showModal();
}

async function clearRecords() {
  showError("");
  try {
    await invoke("clear_records", { all: clearingAll });
  } catch (e) {
    return showError(String(e));
  }
  pendingMilestone = null;
  nearCycle = -1;
  showLastKey(null);
  await Promise.all([loadDashboard(), loadHits()]);
}

function bindUi() {
  $("toggle").addEventListener("change", async () => {
    showError("");
    try {
      await invoke(running ? "stop_tracking" : "start_tracking");
    } catch (e) {
      showError(String(e));
    }
    await loadDashboard();
  });
  $("overlay-toggle").addEventListener("click", () => {
    void saveSettings({ ...settings, overlay: !settings.overlay });
  });
  $("open-settings").addEventListener("click", () => {
    void setSide(!sideOpen);
    if (sideOpen) say("settings", true);
  });
  $("close-settings").addEventListener("click", () => void setSide(false));
  $("autostart").addEventListener("change", (e) => void setAutostart((e.target as HTMLInputElement).checked));
  $("autostart-open").addEventListener("click", () => void invoke("open_login_items"));
  // It may have been changed in System Settings or Task Manager meanwhile.
  window.addEventListener("focus", () => {
    if (sideOpen) void readAutostart();
  });
  addEventListener("resize", fitSide);
  document.querySelectorAll<HTMLButtonElement>("[data-stab]").forEach((b, i, all) => {
    b.addEventListener("click", () => showSideTab(b.dataset.stab as SideTab));
    b.addEventListener("keydown", (e) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const next = all[(i + step + all.length) % all.length];
      showSideTab(next.dataset.stab as SideTab);
      next.focus();
    });
  });
  // One button: opens System Settings, then offers the restart that macOS may need to apply the grant.
  const perm = $("open-perm");
  perm.addEventListener("click", async () => {
    showError("");
    try {
      if (perm.dataset.i18n === "restartBtn") return await invoke("restart_app");
      await invoke("open_permission_settings");
      perm.dataset.i18n = "restartBtn";
      setText("open-perm", t("restartBtn"));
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
  $("clear-today").addEventListener("click", () => askClear(false));
  $("clear-all").addEventListener("click", () => askClear(true));
  $("confirm").addEventListener("close", () => {
    if (($("confirm") as HTMLDialogElement).returnValue === "ok") void clearRecords();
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
  $("update").addEventListener("click", () => void onUpdateClick());
  document.querySelectorAll<HTMLButtonElement>("[data-lang]").forEach((b) => {
    b.addEventListener("click", () => {
      if (b.dataset.lang !== settings.language) {
        void saveSettings({ ...settings, language: b.dataset.lang as Lang });
      }
    });
  });
  document.querySelectorAll<HTMLButtonElement>("[data-set-layout]").forEach((b) => {
    b.addEventListener("click", () => {
      if (b.dataset.setLayout !== settings.layout)
        void saveSettings({ ...settings, layout: b.dataset.setLayout as Settings["layout"] });
    });
  });
  $("tab-hours").addEventListener("click", () => {
    const open = $("tab-hours").getAttribute("aria-expanded") !== "true";
    $("tab-hours").setAttribute("aria-expanded", String(open));
    root.toggleAttribute("data-hours", open);
  });
  $("overlay-size").addEventListener("input", (e) => {
    const bar = e.target as HTMLInputElement;
    showSize(bar);
    void saveSettings({ ...settings, overlay_size: +bar.value });
  });
  document.querySelectorAll<HTMLButtonElement>("[data-set-theme]").forEach((b) => {
    b.addEventListener("click", () => {
      if (b.dataset.setTheme !== settings.theme)
        void saveSettings({ ...settings, theme: b.dataset.setTheme as Settings["theme"] });
    });
  });
  $("overlay-on").addEventListener("change", (e) => {
    void saveSettings({ ...settings, overlay: (e.target as HTMLInputElement).checked });
  });
  $("overlay-bubble").addEventListener("change", (e) => {
    void saveSettings({ ...settings, overlay_bubble: (e.target as HTMLInputElement).checked });
  });
  $("show-cure").addEventListener("change", (e) => {
    void saveSettings({ ...settings, show_cure: (e.target as HTMLInputElement).checked });
  });
  $("milestones").addEventListener("change", (e) => {
    void saveSettings({
      ...settings,
      milestone_notifications: (e.target as HTMLInputElement).checked,
    });
  });
  document.addEventListener("visibilitychange", () => {
    root.toggleAttribute("data-paused", document.hidden);
    if (document.hidden) showLastKey(null);
    flushMilestone();
  });
  window.addEventListener("focus", flushMilestone);
}

async function init() {
  if (import.meta.env.DEV && !("__TAURI_INTERNALS__" in window))
    (await import("./dev-mock")).installMock(new URLSearchParams(location.search));
  const label = getCurrentWindow().label;
  overlay = label === OVERLAY;
  if (overlay) root.dataset.overlay = "";
  root.style.setProperty("--panel-w", `${PANEL_W}px`);
  stage = new Stage($("stage"));
  if (overlay) stage.dozeAfter = DOZE_AFTER;
  if (DEV_PANEL) Object.assign(window, { __stage: stage, __spots: SPOTS }); // for looking at motions from a test page and from pnpm e2e
  stage.onReport = onReport;
  stage.onPoke = () => (blown ? sayResting("patient") : running ? sayHit("hit") : say("stopped", true));
  stage.popWord = (boom) => t(boom ? "popBoom" : "popSpent");
  stage.onMarks = (n) => {
    marks = n;
    updateKit();
  };
  stage.onSwell = (n) => {
    swell = n;
    updateKit();
  };
  window.setInterval(() => stage.settleSwell(), 60_000);
  stage.onTreatEnd = () => {
    visit.forEach(clearTimeout);
    updateKit();
  };
  $("kit").addEventListener("click", treat);
  $("ice").addEventListener("click", iceHands);
  buildTiles();
  buildHats();
  maker = new Maker({
    t,
    settings: () => settings,
    save: saveSettings,
    preview: (own) => {
      if (own === draft) return;
      draft = own;
      void applyLook();
    },
  });
  bindHits();
  if (DEV_PANEL && !overlay)
    (await import("./dev-panel")).mountDevPanel({
      stage,
      fall: playFall,
      hush: () => visit.forEach(clearTimeout),
      milestone: () => playMilestone((Math.floor(counts.keys / MILESTONE) + 1) * MILESTONE),
      wear: (character) => {
        settings = { ...settings, character };
        renderSettings();
        void applyLook();
      },
      sync: syncStage,
      quiet: (ms) => (quietUntil = performance.now() + ms),
    });

  // All listeners are registered and awaited before the first dashboard read, so no event is missed.
  try {
    await Promise.all([
      // Sent to each window on screen by itself.
      listen<CountsPayload>("counts-updated", (e) => onCounts(e.payload), { target: label }),
      listen<Rage>("rage", (e) => onRage(e.payload)),
      listen<string>("last-key", (e) => showLastKey(e.payload)),
      listen<{ keys: number }>("milestone", (e) => {
        // The window the character is on celebrates. The overlay is never focused.
        if (!holding) pendingMilestone = null;
        else if (document.hidden || (!overlay && !document.hasFocus())) pendingMilestone = e.payload.keys;
        else playMilestone(e.payload.keys);
      }),
      listen<string>("tracking-error", () => {
        trackingFailed = true;
        showError(t("trackingError"));
      }),
      listen<boolean>("tracking-changed", (e) => setRunning(e.payload)),
      listen<Permission>("permission-changed", (e) => applyPermission(e.payload)),
      listen<Settings>("settings-changed", (e) => {
        settings = e.payload;
        applyLang(settings.language);
        applyLayout();
        void applyLook();
      }),
      listen<string>("navigate", (e) => {
        if (overlay) return;
        if (e.payload === "settings" || e.payload === "overlay-settings") {
          void setSide(true, e.payload === "overlay-settings" ? "overlay" : undefined);
          say("settings", true);
        } else void setSide(false);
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
  appVersion = await getVersion().catch(() => "");
  applyLang(settings.language);
  applyLayout();
  void applyLook();

  let perm: Permission = "granted";
  try {
    perm = await invoke<Permission>("permission_status");
  } catch {
    // assume granted when the status command is unavailable
  }
  if (perm === "denied" && !overlay) {
    showView("onboarding");
  } else {
    await loadDashboard();
    showView("dashboard");
  }
  // A rest may be under way: the window can be opened at any time.
  await invoke<Rage>("get_rage").then(onRage, () => {});

  try {
    await shareStage(label, stage, {
      // Timers of the doctor's talk stop here and start again there.
      pack: () => {
        visit.forEach(clearTimeout);
        const milestone = pendingMilestone;
        pendingMilestone = null;
        return { milestone, lastActive, activeSince };
      },
      unpack: ({ milestone, ...active }) => {
        ({ lastActive, activeSince } = active);
        chooseWeapon(savedWeapon()); // chosen in the dashboard
        if (stage.visiting !== null) startVisit(stage.visiting);
        updateKit();
        if (!overlay) void loadHits();
        pendingMilestone ??= milestone;
        flushMilestone();
      },
    });
    // Picked from the menu over the desktop: both windows with a character take it.
    await listen<string>("tool", ({ payload }) => {
      const tool = TOOLS.find((w) => w === payload);
      if (tool) chooseWeapon(tool, false);
    });
    if (overlay)
      await bindOverlay(stage, () => ({
        words: {
          items: t("menuItems"),
          screen: t("menuScreen"),
          size: t("menuSize"),
          bubble: t("menuBubble"),
          settings: t("menuSettings"),
          hide: t("menuHide"),
        },
        tools: TOOLS.map((w) => [w, TOOL_ICON[w], t(w === "pet" ? "petHand" : w)]),
        tool: savedWeapon(),
        size: settings.overlay_size,
        bubble: settings.overlay_bubble,
        pickTool: (w) => chooseWeapon(w as (typeof TOOLS)[number]),
        setSize: (percent) => void saveSettings({ ...settings, overlay_size: percent }),
        setBubble: (on) => void saveSettings({ ...settings, overlay_bubble: on }),
        openSettings: () => void invoke("overlay_settings"),
        hide: () => void saveSettings({ ...settings, overlay: false }),
      }));
  } catch (e) {
    showError(String(e));
  }
}

void init();
