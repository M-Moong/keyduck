// Milestone toast: a small card the backend shows over other apps. It never takes focus.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { lookOf, needOf, type Look, type TitleId } from "./character/look";
import { Still } from "./character/still";
import { Bag } from "./character/mood";
import { hatIcon } from "./hat-icons";
import { LINES, type Line } from "./says";
import { $, MILESTONE, setText, state, stepLabel, t, translate, type Settings } from "./shared";

const SHOW_MS = 4000; // exit starts here; the backend hides the window at 5 s
const EXIT_MS = 260; // matches the exit animation in toast.css
let timer = 0;
let still: Still;
let look: Look = { character: "duck", own: null, hat: "" };
const popup = new Bag<Line>(LINES.popup);
let offering = false; // the card offers an update: it stays, and a click does not open the dashboard
// What the card on screen tells of: one that arrives while it is up joins it.
let told: { keys: number; hats: TitleId[] } = { keys: 0, hats: [] };
let drawn: string | undefined; // the picture of the look taken on the spot, for a hat or the user's own
let drawing = 0;

// The stored picture first; the one with the hat on, or of the user's own, takes about half a second.
async function dress(wear: Look) {
  const call = ++drawing;
  drawn = undefined;
  still.set(wear);
  if (!wear.hat && !wear.own) return;
  let src: string;
  try {
    [src] = await (await import("./character/topcap")).frontStills([wear]);
  } catch (e) {
    console.warn("toast without a picture of its own", e); // no WebGL
    if (!told.hats.length) return;
    src = hatIcon(told.hats[told.hats.length - 1]);
  }
  if (call !== drawing) return;
  drawn = src;
  still.set(wear, false, drawn);
}

function exit(then?: () => void) {
  clearTimeout(timer);
  told = { keys: 0, hats: [] };
  const card = $("card");
  card.classList.remove("in");
  card.classList.add("out");
  window.setTimeout(() => then?.(), EXIT_MS);
}

function words(test: boolean) {
  const { keys, hats } = told;
  // The newest of them is named, and the rest counted.
  const hat = hats[hats.length - 1];
  const more = String(hats.length - 1);
  const vars = hat ? { hat: t(hat), title: t(`title_${hat}`), more, n: stepLabel(needOf(hat)) } : null;
  const many = hats.length > 1;
  const line = $("t-line");
  // A test below the first step shows 10,000 / 1만, never "0".
  const step = Math.max(MILESTONE, Math.floor(keys / MILESTONE) * MILESTONE);
  line.parentElement!.classList.toggle("wrap", !!vars);
  if (vars && !keys && !test) {
    setText("t-title", many ? t("toastHats", { hat: vars.hat, n: more }) : t("toastHat", vars));
    line.textContent = t(many ? "toastHatsLine" : "toastHatLine", vars);
    return;
  }
  setText("t-title", t("toastTitle", { n: stepLabel(step) }));
  if (vars) line.textContent = t(many ? "toastAlsoHats" : "toastAlsoHat", vars).replace(/\{more\}/g, more);
  else line.textContent = test ? t("toastTestLine") : popup.next()[state.lang === "ko" ? 0 : 1];
}

async function show(p: { keys: number; hats: TitleId[]; test: boolean }) {
  offering = false;
  if (p.test) told = { keys: 0, hats: [] };
  told = { keys: Math.max(p.keys, told.keys), hats: [...told.hats, ...p.hats] };
  $("stage").classList.remove("dance");
  $("t-install").hidden = true;
  let wear = look;
  try {
    const s = await invoke<Settings>("get_settings");
    translate(s.language);
    wear = look = await lookOf(s);
  } catch {
    // keep the current language and character
  }
  // A hat that has just opened is shown on the character; it is not put on.
  if (told.hats.length) wear = { ...look, hat: told.hats[told.hats.length - 1] };
  void dress(wear);
  words(p.test);
  $("t-tag").hidden = !p.test;

  const card = $("card");
  card.classList.remove("in", "out");
  void card.offsetWidth; // restart the entrance
  card.classList.add("in");
  still.hop();
  clearTimeout(timer);
  timer = window.setTimeout(() => exit(), SHOW_MS);
}

async function offer(version: string) {
  told = { keys: 0, hats: [] };
  try {
    const s = await invoke<Settings>("get_settings");
    translate(s.language);
    look = await lookOf(s);
    void dress(look);
  } catch {
    // keep the current language and character
  }
  offering = true;
  $("t-line").parentElement!.classList.remove("wrap");
  setText("t-title", t("updateTitle"));
  setText("t-line", t("updateLine", { v: version }));
  $("t-tag").hidden = true;
  const install = $("t-install") as HTMLButtonElement;
  install.hidden = false;
  install.disabled = false;
  install.removeAttribute("aria-busy");
  install.removeAttribute("aria-label");
  install.textContent = t("updateInstall");
  $("stage").classList.remove("dance");
  const card = $("card");
  card.classList.remove("in", "out");
  void card.offsetWidth;
  card.classList.add("in");
  still.hop();
  clearTimeout(timer);
}

async function install() {
  const button = $("t-install") as HTMLButtonElement;
  button.disabled = true;
  button.setAttribute("aria-busy", "true"); // draws the spinner (toast.css)
  button.setAttribute("aria-label", t("toastUpdating"));
  button.textContent = "";
  setText("t-title", t("toastUpdating"));
  still.set(look, true, drawn);
  $("stage").classList.add("dance");
  try {
    await invoke("install_update"); // the app restarts when this succeeds
  } catch {
    button.disabled = false;
    button.removeAttribute("aria-busy");
    button.removeAttribute("aria-label");
    button.textContent = t("updateInstall");
    setText("t-title", t("updateTitle"));
    setText("t-line", t("updateFailed"));
    still.set(look, false, drawn);
    $("stage").classList.remove("dance");
  }
}

async function init() {
  if (import.meta.env.DEV && !("__TAURI_INTERNALS__" in window))
    (await import("./dev-mock")).installMock(new URLSearchParams(location.search));
  still = new Still($("stage"));
  $("t-install").addEventListener("click", (e) => {
    e.stopPropagation();
    void install();
  });
  $("card").addEventListener("click", () => {
    if (offering) return;
    void invoke("open_main", { view: "dashboard" });
  });
  $("t-close").addEventListener("click", (e) => {
    e.stopPropagation();
    exit(() => void invoke("hide_toast").catch(() => {}));
  });
  await listen<{ version: string }>("toast-update", (e) => void offer(e.payload.version));
  await listen<{ keys: number; hats: TitleId[]; test: boolean }>("toast-show", (e) => void show(e.payload));
  await invoke("toast_ready").catch(() => {});
}

void init();
